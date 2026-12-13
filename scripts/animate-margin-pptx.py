"""Group the editable fraction frames and attach one native Appear effect per click."""

import io
import itertools
from pathlib import Path
import re
import sys
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile


P = "http://schemas.openxmlformats.org/presentationml/2006/main"
A = "http://schemas.openxmlformats.org/drawingml/2006/main"
FRAME_NAME = re.compile(r"Frame (\d+): (.+)")
SLIDE = "ppt/slides/slide1.xml"


def child(parent, name, attributes=None):
    return ET.SubElement(parent, f"{{{P}}}{name}", attributes or {})


def add_group(tree, shape_id, fraction, shapes):
    group = child(tree, "grpSp")
    nonvisual = child(group, "nvGrpSpPr")
    child(nonvisual, "cNvPr", {"id": str(shape_id), "name": f"Fraction {fraction}"})
    child(nonvisual, "cNvGrpSpPr")
    child(nonvisual, "nvPr")
    props = child(group, "grpSpPr")

    # Identical parent and child coordinates keep every shape in place.
    transforms = [shape.find(f"{{{P}}}spPr/{{{A}}}xfrm") for shape in shapes]
    offsets = [part.find(f"{{{A}}}off") for part in transforms]
    extents = [part.find(f"{{{A}}}ext") for part in transforms]
    left = min(int(offset.get("x")) for offset in offsets)
    top = min(int(offset.get("y")) for offset in offsets)
    right = max(int(o.get("x")) + int(e.get("cx")) for o, e in zip(offsets, extents))
    bottom = max(int(o.get("y")) + int(e.get("cy")) for o, e in zip(offsets, extents))
    position = {"x": str(left), "y": str(top)}
    size = {"cx": str(right - left), "cy": str(bottom - top)}
    transform = ET.SubElement(props, f"{{{A}}}xfrm")
    for tag, attributes in (("off", position), ("ext", size), ("chOff", position), ("chExt", size)):
        ET.SubElement(transform, f"{{{A}}}{tag}", attributes)
    group.extend(shapes)


def group_frames(tree, total):
    next_id = 1 + max(int(shape.get("id")) for shape in tree.iter(f"{{{P}}}cNvPr"))
    shapes_by_frame = [[] for _ in range(total + 1)]
    for shape in tree.findall(f"{{{P}}}sp"):
        data = shape.find(f"{{{P}}}nvSpPr/{{{P}}}cNvPr")
        match = FRAME_NAME.fullmatch(data.get("name", ""))
        if match:
            fraction, name = match.groups()
            data.set("name", name)
            if name.startswith("Background "):
                # Sample the current slide background, including patterned fills.
                shape.set("useBgFill", "1")
            shapes_by_frame[int(fraction)].append(shape)
            tree.remove(shape)
    if not all(shapes_by_frame):
        raise ValueError("Expected editable shapes for every fraction frame")
    ids = list(range(next_id, next_id + total + 1))
    for fraction, (shape_id, shapes) in enumerate(zip(ids, shapes_by_frame)):
        add_group(tree, shape_id, fraction, shapes)
    return ids[1:]


def add_click_sequence(slide, shape_ids):
    # PresentationML timing model for whole-shape, on-click entrance effects.
    # https://learn.microsoft.com/en-us/office/open-xml/presentation/working-with-animation
    ids = itertools.count(1)

    def time_node(parent, **attributes):
        return child(parent, "cTn", {"id": str(next(ids)), **attributes})

    def start(node, delay):
        child(child(node, "stCondLst"), "cond", {"delay": delay})

    timing = ET.Element(f"{{{P}}}timing")
    extension = slide.find(f"{{{P}}}extLst")
    slide.insert(list(slide).index(extension) if extension is not None else len(slide), timing)
    root = time_node(child(child(timing, "tnLst"), "par"), dur="indefinite", restart="never", nodeType="tmRoot")
    sequence = child(child(root, "childTnLst"), "seq", {"concurrent": "1", "nextAc": "seek"})
    main = time_node(sequence, dur="indefinite", nodeType="mainSeq")
    steps = child(main, "childTnLst")

    for shape_id in shape_ids:
        click = time_node(child(steps, "par"), fill="hold")
        start(click, "indefinite")
        parallel = time_node(child(child(click, "childTnLst"), "par"), fill="hold")
        start(parallel, "0")
        effect = time_node(
            child(child(parallel, "childTnLst"), "par"),
            presetID="1", presetClass="entr", presetSubtype="0",
            fill="hold", grpId="0", nodeType="clickEffect",
        )
        start(effect, "0")
        reveal = child(child(effect, "childTnLst"), "set")
        behaviour = child(reveal, "cBhvr")
        start(time_node(behaviour, dur="1", fill="hold"), "0")
        child(child(behaviour, "tgtEl"), "spTgt", {"spid": str(shape_id)})
        child(child(behaviour, "attrNameLst"), "attrName").text = "style.visibility"
        child(child(reveal, "to"), "strVal", {"val": "visible"})

    for tag, event in (("prevCondLst", "onPrev"), ("nextCondLst", "onNext")):
        condition = child(child(sequence, tag), "cond", {"evt": event, "delay": "0"})
        child(child(condition, "tgtEl"), "sldTgt")


def animate(source, output, total):
    with ZipFile(source) as original, ZipFile(output, "x", compression=ZIP_DEFLATED) as result:
        for name in original.namelist():
            data = original.read(name)
            if name == SLIDE:
                for _, (prefix, uri) in ET.iterparse(io.BytesIO(data), events=["start-ns"]):
                    ET.register_namespace(prefix, uri)
                slide = ET.fromstring(data)
                tree = slide.find(f"{{{P}}}cSld/{{{P}}}spTree")
                add_click_sequence(slide, group_frames(tree, total))
                data = ET.tostring(slide, encoding="UTF-8", xml_declaration=True)
            result.writestr(name, data)


if __name__ == "__main__":
    source, output, total = sys.argv[1:]
    animate(Path(source), Path(output), int(total))
