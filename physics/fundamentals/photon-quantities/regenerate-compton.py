"""Generate the offline Compton diagram and its static exports.

Run without arguments to write the HTML and SVG alongside this script.
ImageMagick, when available, also writes a 2× PNG.
The PowerPoint builder consumes the same track geometry via --scene-json.
"""

import argparse
from html import escape
import json
from math import cos, hypot, pi, sin, sqrt
from pathlib import Path
import re
from shutil import which
from subprocess import run

ROOT = Path(__file__).resolve().parent
BLUE, RED, PURPLE = "#15588b", "#a23430", "#70528b"
INK, MUTED, GREY = "#172c42", "#465d70", "#5d6f7e"
EDGE, PALE = "#8395a3", "#f3f7fa"

WIDTH, HEIGHT = 670, 326
TITLE = "Photon quantities in one Compton history"
JOURNAL = "https://doi.org/10.1093/jicru/ndr005"
AAPM = "https://www.aapm.org/pubs/reports/RPT_85.pdf#page=16"
ASSUMPTIONS = (
    "The scattered photon and the bremsstrahlung photon emitted inside V escape "
    "without another interaction in V. The δ electron stops inside V. "
    "The schematic neglects atomic binding and recoil corrections."
)
NORMALISATION = "Divide each of the first four energy contributions by the mass m of V."
SPECIFIC_ENERGY = "z{V} = ε{V} / m"
MEAN_DOSE = "D̄{V} = ⟨ε{V}⟩ / m"

VIEWS = [
    {
        "name": "TERMA",
        "balance": "E{γ,in}",
        "summary": "Energy removed from the primary beam",
        "expansion": "Total energy released per unit mass",
        "detail": "The interaction removes the entire incident photon energy from the primary beam.",
        "cue": "Ask why the full incident energy is counted even though a scattered photon carries energy away.",
        "source": f"AAPM Report 85, § III.A, pp. 10–11. {AAPM}",
    },
    {
        "name": "Kerma",
        "balance": "E{e,0} = E{γ,in} − E{γ,scattered}",
        "summary": "Kinetic energy transferred to the recoil electron at birth",
        "detail": "The energy difference between the two photons becomes recoil electron kinetic energy.",
        "cue": "Point to the interaction vertex. The remainder of the recoil electron’s track is revealed on the next slide.",
        "source": f"ICRU Report 85a, § 5.1.1, pp. 23–24. {JOURNAL}",
    },
    {
        "name": "Collision kerma",
        "balance": "E{e,0} − E{γ,br,in} − E{γ,br,out}",
        "summary": "Energy available for collisions along the electron track",
        "detail": "Subtract the bremsstrahlung energy emitted along the full electron track, including beyond V.",
        "cue": "Trace the electron outside the ellipse. Ask why this contribution is still scored where the photon transferred its energy.",
        "source": f"ICRU Report 85a, § 5.1.1, pp. 23–24. {JOURNAL}",
    },
    {
        "name": "Radiative kerma",
        "balance": "E{γ,br,in} + E{γ,br,out}",
        "summary": "Energy emitted as bremsstrahlung along the electron track",
        "detail": "Attribute both bremsstrahlung losses to the photon interaction in V, wherever emission occurs.",
        "cue": "Add the collision and radiative contributions from the two slides to recover the recoil electron’s initial kinetic energy.",
        "source": f"ICRU Report 85a, § 5.1.1, pp. 23–24. {JOURNAL}",
    },
    {
        "name": "Energy imparted",
        "balance": "ε{V} = E{e,0} − E{γ,br,in} − E{e,exit}",
        "summary": "Energy deposited within the scoring volume",
        "detail": "The δ electron stops in V, so its initial kinetic energy is included in ε{V}.",
        "cue": "Trace what crosses the boundary. The scattered photon is already accounted for in the initial recoil energy. The outside bremsstrahlung is emitted after the electron crosses the boundary, so that energy is already included in the electron’s exit energy.",
        "source": f"ICRU Report 85a, §§ 5.2.1–2 and 5.2.4–5, pp. 26–27. {JOURNAL}",
    },
]


def text(x, y, value, size=18, colour=INK, bold=False):
    return dict(kind="text", x=x, y=y, value=value, size=size, colour=colour, bold=bold)


def ellipse(name, cx, cy, rx, ry, fill, stroke, weight):
    return dict(kind="ellipse", name=name, cx=cx, cy=cy, rx=rx, ry=ry,
                fill=fill, stroke=stroke, weight=weight)


def track(name, points, stroke, weight=3, dashed=False):
    return dict(kind="track", name=name, points=points, stroke=stroke,
                weight=weight, dashed=dashed)


def photon(name, start, end, colour):
    """Make a wave and open arrowhead along the same photon direction."""
    dx, dy = end[0] - start[0], end[1] - start[1]
    length = hypot(dx, dy)
    cycles = round(length / 21)
    steps = 14 * cycles
    path = []
    for i in range(steps + 1):
        t = i / steps
        wave = 3.8 * sin(t * 2 * pi * cycles)
        path.append((
            start[0] + dx * t - wave * dy / length,
            start[1] + dy * t + wave * dx / length,
        ))
    angle = .49
    left = (
        end[0] - 12 * (cos(angle) * dx + sin(angle) * dy) / length,
        end[1] - 12 * (cos(angle) * dy - sin(angle) * dx) / length,
    )
    right = (
        end[0] - 12 * (cos(angle) * dx - sin(angle) * dy) / length,
        end[1] - 12 * (cos(angle) * dy + sin(angle) * dx) / length,
    )
    return [track(name, path, colour), track(f"{name} arrowhead", (left, end, right), colour)]


def named_energy(x, y, name, variable, colour):
    return [text(x, y, name, colour=colour), text(x, y + 21, variable, colour=colour, bold=True)]


def compton(i):
    cx, cy, rx, ry = 305, 174, 165, 101
    vertex = (225, 170)
    exit_y = 153
    exit_point = (cx + rx * sqrt(1 - ((exit_y - cy) / ry) ** 2), exit_y)
    inside = [vertex, (285, 150), (338, 132), (400, 142), exit_point]
    outside = [exit_point, (529, 174), (612, 196)]
    geometry = [ellipse("Scoring volume V", cx, cy, rx, ry, PALE, EDGE, 2)]
    labels = [text(305, 256, "V", 22, MUTED, True)]

    photon_colour = GREY if i in (2, 3) else BLUE
    geometry += photon("Incident photon", (36, 170), vertex, photon_colour)
    labels += named_energy(36, 116, "Incident photon", "E{γ,in}", photon_colour)
    if i >= 1:
        geometry += photon("Scattered photon", vertex, (487, 268), photon_colour)
        labels += named_energy(478, 292, "Scattered photon", "E{γ,scattered}", photon_colour)

        recoil_colour = GREY if i == 3 else RED
        if i == 1:
            geometry.append(track("Recoil electron at birth", inside[:2], recoil_colour))
        else:
            geometry.append(track("Recoil electron inside V", inside, recoil_colour))
            geometry.append(track(
                "Recoil electron outside V", outside, RED if i == 2 else GREY
            ))
        labels += named_energy(36, 226, "Recoil electron", "E{e,0}", recoil_colour)
        geometry.append(track("Recoil electron label leader", [(167, 220), (219, 177)], recoil_colour, 1))

    if i >= 2:
        geometry += photon("Bremsstrahlung from inside V", (338, 132), (400, 58), PURPLE)
        labels += named_energy(349, 26, "Bremsstrahlung inside V", "E{γ,br,in}", PURPLE)

    if i in (2, 3):
        geometry += photon("Bremsstrahlung from outside V", (529, 174), (610, 107), PURPLE)
        labels += named_energy(462, 72, "Bremsstrahlung outside V", "E{γ,br,out}", PURPLE)

    if i == 4:
        stop = (264, 94)
        geometry.append(track("Delta electron", [(285, 150), (270, 125), stop], RED, 2, True))
        geometry.append(ellipse("Delta electron stopping point", *stop, 4, 4, "white", RED, 2))
        geometry.append(track("Delta electron label leader", [(245, 67), (260, 87)], RED, 1))
        labels += named_energy(145, 32, "δ electron (stops in V)", "E{δ,0}", RED)
        geometry.append(ellipse("Recoil electron crossing V", *exit_point, 5, 5, "white", RED, 2))
        geometry.append(track("Electron exit label leader", [(492, 125), (471, 148)], RED, 1))
        labels += named_energy(496, 102, "Electron at exit", "E{e,exit}", RED)

    geometry.append(ellipse("Compton interaction", *vertex, 4.7, 4.7, INK, "none", 0))
    return geometry + labels


def notation(value, subscript, normal=escape):
    return "".join(
        subscript(part) if i % 2 else normal(part)
        for i, part in enumerate(re.split(r"\{([^}]+)\}", value))
    )


def svg_element(element):
    if element["kind"] == "text":
        x, y, value, size, colour, bold = (
            element[key] for key in ("x", "y", "value", "size", "colour", "bold")
        )
        shift = round(size * .23)
        markup = notation(value, lambda sub: (
            f'<tspan dy="{shift}" font-size="{round(size * .68)}">{escape(sub)}</tspan>'
            f'<tspan dy="-{shift}">&#8203;</tspan>'
        ))
        return (
            f'<text x="{x}" y="{y}" font-size="{size}" fill="{colour}" '
            f'font-weight="{700 if bold else 400}">{markup}</text>'
        )
    if element["kind"] == "ellipse":
        cx, cy, rx, ry, fill, stroke, weight = (
            element[key] for key in ("cx", "cy", "rx", "ry", "fill", "stroke", "weight")
        )
        return (
            f'<ellipse cx="{cx:.3f}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{fill}" '
            f'stroke="{stroke}" stroke-width="{weight}"/>'
        )

    coords = " ".join(f"{x:.2f},{y:.2f}" for x, y in element["points"])
    dash = ' stroke-dasharray="6 4"' if element["dashed"] else ""
    return (
        f'<polyline points="{coords}" fill="none" stroke="{element["stroke"]}" '
        f'stroke-width="{element["weight"]}" stroke-linecap="round" stroke-linejoin="round"{dash}/>'
    )


def svg_layers(elements):
    return "\n".join(map(svg_element, elements))


def svg(body, title, width, height):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'width="{width}" height="{height}" role="img" aria-label="{escape(title, quote=True)}">\n'
        f'<title>{escape(title)}</title>\n'
        f'<rect width="{width}" height="{height}" fill="white"/>\n'
        f'<g font-family="Arial, Helvetica, sans-serif">\n{body}\n</g>\n</svg>'
    )


def write_static():
    title = svg_layers([
        text(42, 60, TITLE, 43, INK, True),
        text(42, 94, "Five energy balances for the same scoring volume V", 22, MUTED),
    ])
    positions = [(25, 151), (520, 151), (1015, 151), (273, 476), (768, 476)]
    panels = []
    for i, ((x, y), view) in enumerate(zip(positions, VIEWS)):
        panels.append(
            f'<g transform="translate({x} {y})">\n'
            + svg_element(text(17, 0, view["name"], 28, INK, True))
            + '\n<g transform="translate(0 16) scale(.69)">\n'
            + svg_layers(compton(i))
            + "\n</g>\n"
            + svg_layers([
                text(17, 247, view["balance"], 23, INK, True),
                text(17, 273, view["summary"], 16, MUTED),
            ])
            + "\n</g>"
        )
    footer = svg_layers([
        text(42, 802, "The equations show energy contributions for one history. " + NORMALISATION, 18, MUTED),
        text(42, 831, f"Specific energy  {SPECIFIC_ENERGY}", 18, MUTED),
        text(318, 831, f"Volume-mean absorbed dose  {MEAN_DOSE}", 18, MUTED),
        text(42, 860, "The photons escape V without reinteracting. Atomic binding and recoil corrections are neglected.", 16, MUTED),
    ])
    body = "\n".join([title, *panels, footer])
    svg_path = ROOT / "05-compton-accounting.svg"
    svg_path.write_text(svg(body, TITLE, 1500, 884) + "\n", encoding="utf-8")
    magick = which("magick")
    if magick:
        run(
            [magick, "-density", "192", str(svg_path), "-background",
             "white", "-alpha", "remove", "-strip", str(svg_path.with_suffix(".png"))],
            check=True,
        )


def html_notation(value):
    return notation(value, lambda sub: f"<sub>{escape(sub)}</sub>")


def write_interactive():
    buttons = "\n".join(
        f'<button type="button" aria-controls="case-{i}" '
        f'aria-pressed="{str(i == 0).lower()}">{escape(view["name"])}</button>'
        for i, view in enumerate(VIEWS)
    )
    panels = []
    for i, view in enumerate(VIEWS):
        if i == 4:
            mass_note = (
                f'Specific energy for this history is {html_notation(SPECIFIC_ENERGY)}. '
                f'Volume-mean absorbed dose is {html_notation(MEAN_DOSE)}, with angle brackets denoting the mean.'
            )
        else:
            mass_note = "Divide the contribution by the mass <i>m</i> of <i>V</i> to express it per unit mass."
        explanation = view["detail"]
        if "expansion" in view:
            explanation = f'{view["name"]} stands for {view["expansion"].lower()}. {explanation}'
        panels.append(
            f'<section id="case-{i}"{" hidden" if i else ""} aria-label="{escape(view["name"])}">\n'
            f'{svg(svg_layers(compton(i)), view["name"] + " particle tracks", WIDTH, HEIGHT)}\n'
            f'<div class="balance"><strong>{html_notation(view["balance"])}</strong>\n'
            f'<p>{html_notation(explanation)}</p>\n'
            f'<p class="note">{mass_note}</p></div>\n</section>'
        )

    html = """<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="Compare five photon energy balances for one Compton interaction in a fixed scoring volume.">
<title>Photon quantities in one Compton history</title>
<style>
:root{color-scheme:light;color:#172c42;background:#fff;font:17px/1.5 system-ui,sans-serif}
body{max-width:900px;margin:32px auto;padding:0 20px 24px}
a{color:#15588b;text-underline-offset:.15em}
h1{font-size:clamp(1.8rem,5vw,2.5rem);line-height:1.12;margin:22px 0 .3em}
nav, .note, footer{font-size:.88rem;color:#465d70}
p{margin:.6em 0}
.controls{display:flex;flex-wrap:wrap;gap:8px;margin:24px 0 18px}
button{font:inherit;padding:7px 13px;background:white;border:1px solid #8395a3;
       border-radius:5px;color:inherit;cursor:pointer}
button[aria-pressed=true]{background:#15588b;color:white;border-color:#15588b}
button:focus-visible,a:focus-visible{outline:2px solid #15588b;outline-offset:3px}
section{max-width:800px}
section svg{width:100%;height:auto;display:block}
.balance{border-left:3px solid #15588b;background:#f3f7fa;padding:12px 16px}
.balance strong{font-size:clamp(1.22rem,4.5vw,1.6rem);line-height:1.4}
footer{border-top:1px solid #cbd6de;margin-top:22px;padding-top:10px}
.downloads a{margin-right:1em}
</style>
</head>
<body>
<main>
<nav aria-label="Diagrams"><a href="../../../">← Diagrams</a></nav>
<h1>Photon quantities in one Compton history</h1>
<p>Compare what each quantity counts for the same photon interaction in scoring volume <i>V</i>.</p>
<div class="controls" role="group" aria-label="Energy balance">
""" + buttons + "\n</div>\n" + "\n".join(panels) + f"""
<noscript><p><a href="./05-compton-accounting.svg">See all five views in the static figure.</a></p></noscript>
<footer>
<p>{ASSUMPTIONS}</p>
<p>Definitions in <a href="{JOURNAL}">ICRU Report 85a, § 5</a> and <a href="{AAPM}">AAPM Report 85, § III.A</a>.</p>
<p class="downloads">Downloads
<a href="./photon-quantities.pptx" download>PowerPoint</a>
<a href="./05-compton-accounting.svg" download>SVG</a>
<a href="./05-compton-accounting.png" download>PNG</a></p>
</footer>
</main>
<script>
const buttons = [...document.querySelectorAll(".controls button")];
for (const button of buttons) {{
  button.addEventListener("click", () => {{
    for (const other of buttons) {{
      const active = other === button;
      other.setAttribute("aria-pressed", String(active));
      document.getElementById(other.getAttribute("aria-controls")).hidden = !active;
    }}
  }});
}}
</script>
</body>
</html>
"""
    (ROOT / "index.html").write_text(html, encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scene-json", action="store_true", help="print the shared PowerPoint scene")
    if parser.parse_args().scene_json:
        print(json.dumps({
            "title": TITLE,
            "assumptions": ASSUMPTIONS,
            "normalisation": NORMALISATION,
            "specificEnergy": SPECIFIC_ENERGY,
            "meanDose": MEAN_DOSE,
            "views": [dict(view, elements=compton(i)) for i, view in enumerate(VIEWS)],
        }))
    else:
        write_static()
        write_interactive()
