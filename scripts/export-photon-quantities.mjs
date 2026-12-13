import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { bodyFont, foreground, headingFont, officeFontPolicy, useOfficeTheme } from "./powerpoint-theme.mjs";

const { RUNTIME_NODE_MODULES, SKILL_DIR, RUNTIME_PYTHON = "python3" } = process.env;
const require = RUNTIME_NODE_MODULES
  ? createRequire(path.join(RUNTIME_NODE_MODULES, "_resolver.cjs"))
  : createRequire(import.meta.url);
const { Presentation, PresentationFile } = await import(
  pathToFileURL(require.resolve("@oai/artifact-tool")).href
);
const output = fileURLToPath(new URL("../physics/fundamentals/photon-quantities/", import.meta.url));
const { stdout } = await promisify(execFile)(RUNTIME_PYTHON, [
  path.join(output, "regenerate-compton.py"), "--scene-json",
]);
const scene = JSON.parse(stdout);

const helpers = SKILL_DIR && path.join(SKILL_DIR, "container_tools");
const [validation, layouts] = helpers ? await Promise.all([
  import(pathToFileURL(path.join(helpers, "artifact_tool_utils.mjs")).href),
  import(pathToFileURL(path.join(helpers, "native_layout_slots.mjs")).href),
]) : [];

const width = 1280;
const height = 720;
const clear = { style: "solid", fill: "none", width: 0 };
const deck = Presentation.create({ slideSize: { width, height } });
useOfficeTheme(deck);

function box(left, top, width, height) {
  return { left, top, width, height };
}

function textStyle({ pt, colour = foreground, bold = false, wrap = "none", font = bodyFont }) {
  return {
    typeface: font, fontSize: `${pt}pt`, color: colour, bold, wrap,
    insets: 0, verticalAlignment: "top",
  };
}

function addText(slide, name, text, position, options) {
  const style = textStyle(options);
  const shape = slide.shapes.add({
    name, geometry: "textbox", position, fill: "none", line: clear,
  });
  shape.text.style = style;
  if (text.includes("{")) {
    // A fractional baseline offset exports as a native DrawingML subscript.
    const runs = text.split(/\{([^}]+)\}/).map((run, index) => ({
      run,
      style: index % 2 ? { ...style, baseline: -.25 } : style,
    }));
    shape.text.set([runs.filter(({ run }) => run)]);
  } else {
    shape.text = text;
  }
}

function layout(name, specs) {
  if (!layouts) return { specs };
  const master = deck.masters.add(`${name} master`);
  master.background.ref = { index: 1001, schemeColor: "bg1" };
  const layout = deck.layouts.add(name);
  layout.setParentLayoutId(master.id);
  const slots = specs.map(({ name, type, position, options }, index) => layouts.defineLayoutSlot(layout, {
    name, type, index, position, style: textStyle(options),
  }));
  return { id: layout.id, slots };
}

function newSlide(layout, values) {
  const slide = deck.slides.add(layout.id ? { layoutId: layout.id } : undefined);
  values.forEach((value, i) => {
    if (layout.slots) {
      layouts.fillLayoutSlot(slide, layout.slots[i], value);
    } else {
      const { name, position, options } = layout.specs[i];
      addText(slide, name, value, position, options);
    }
  });
  return slide;
}

function addTrack(slide, element, { x, y, scale }) {
  const { kind, name, stroke, weight } = element;
  const line = {
    style: element.dashed ? "dashed" : "solid", fill: stroke, width: weight * scale,
  };
  if (kind === "ellipse") {
    const { cx, cy, rx, ry, fill } = element;
    slide.shapes.add({
      name, geometry: "ellipse", line,
      fill: name === "Scoring volume V" ? "tx1/6" : fill,
      position: box(x + (cx - rx) * scale, y + (cy - ry) * scale, 2 * rx * scale, 2 * ry * scale),
    });
    return;
  }

  const points = element.points.map(([px, py]) => [px * scale, py * scale]);
  const left = Math.min(...points.map(([px]) => px));
  const top = Math.min(...points.map(([, py]) => py));
  const width = Math.max(1, Math.max(...points.map(([px]) => px)) - left);
  const height = Math.max(1, Math.max(...points.map(([, py]) => py)) - top);
  const commands = points.map(([px, py], i) => ({
    [i === 0 ? "moveTo" : "lineTo"]: { x: px - left, y: py - top },
  }));
  slide.shapes.add({
    name, geometry: "custom", fill: "none", line, position: box(x + left, y + top, width, height),
    customPaths: [{ width, height, commands }],
  });
}

function addScene(slide, elements, transform) {
  const { x, y, scale } = transform;
  for (const element of elements) {
    if (element.kind === "text") {
      const pt = Math.round(element.size * scale * 1.5) / 2;
      // SVG text uses a baseline and PowerPoint uses the top of the text box.
      const position = box(x + element.x * scale, y + (element.y - element.size) * scale, 218 * scale, 26 * scale);
      const name = element.value.includes("{") ? "Track energy" : element.value;
      const colour = element.value === "V" ? foreground : element.colour;
      addText(slide, name, element.value, position, { pt, colour, bold: element.bold });
    } else {
      addTrack(slide, element, transform);
    }
  }
}

function setNotes(slide, cues, sources) {
  slide.speakerNotes.text = validation
    ? validation.makeSpeakerNotesParagraphs({ cues, sources })
    : [...cues, ...sources].join("\n\n");
}

const coverLayout = layout("Photon quantities cover", [
  { name: "Title", type: "title", position: box(58, 221, 665, 143), options: { pt: 39, font: headingFont, bold: true } },
  { name: "Subtitle", type: "subtitle", position: box(61, 395, 550, 58), options: { pt: 20 } },
]);
const cover = newSlide(coverLayout, ["Photon quantities\nin one Compton history", "Five energy balances in a fixed scoring volume"]);
const coverTracks = scene.views[4].elements.filter(element =>
  element.kind !== "text" && !element.name.includes("label leader")
  && !element.name.includes("Delta") && !element.name.includes("crossing")
);
for (const element of coverTracks) addTrack(cover, element, { x: 705, y: 188, scale: .84 });
setNotes(cover, [
  "Keep the scoring volume fixed and advance one slide at a time. Ask what energy each view counts.",
  scene.assumptions,
  "The diagram is schematic. Start by locating the incident photon and the Compton vertex.",
], [scene.views[0].source, scene.views[1].source, scene.views[4].source]);

const bodyLayout = layout("Photon quantity", [
  { name: "Title", type: "title", position: box(60, 46, 1160, 61), options: { pt: 36, font: headingFont, bold: true } },
  { name: "Subtitle", type: "subtitle", position: box(61, 113, 1160, 42), options: { pt: 21 } },
  { name: "Source", type: "body", position: box(61, 677, 1160, 24), options: { pt: 10.5 } },
]);

for (const [i, view] of scene.views.entries()) {
  const energyImparted = i === scene.views.length - 1;
  const source = view.source.split(". https:")[0];
  const slide = newSlide(bodyLayout, [view.name, view.expansion ?? view.summary, source]);
  addScene(slide, view.elements, { x: 22, y: 195, scale: 1.12 });

  const side = 800;
  const sideWidth = 448;
  addText(slide, "Equation heading", energyImparted ? "Energy imparted in one history (J)" : "Energy contribution in one history (J)",
    box(side, 216, sideWidth, 29), { pt: 14.5 });
  addText(slide, "Energy balance", view.balance, box(side, 254, sideWidth, 54), { pt: 24, bold: true });
  addText(slide, "Explanation", view.detail, box(side, 328, sideWidth, 88),
    { pt: 17, wrap: "square" });

  if (energyImparted) {
    addText(slide, "Specific energy label", "Specific energy in this history (Gy)",
      box(side, 421, sideWidth, 27), { pt: 14.5 });
    addText(slide, "Specific energy", scene.specificEnergy,
      box(side, 452, sideWidth, 38), { pt: 20, bold: true });
    addText(slide, "Absorbed dose label", "Volume-mean absorbed dose (Gy)",
      box(side, 507, sideWidth, 27), { pt: 14.5 });
    addText(slide, "Volume-mean absorbed dose", scene.meanDose,
      box(side, 538, sideWidth, 38), { pt: 20, bold: true });
    addText(slide, "Scoring mass and history mean", "Here m is the mass of V and ⟨ε{V}⟩ is the mean over histories.",
      box(61, 622, 1158, 28), { pt: 13 });
    addText(slide, "Schematic assumptions", "Photons escape V without reinteracting. The model neglects atomic binding and recoil corrections.",
      box(61, 649, 1158, 20), { pt: 10.5 });
  } else {
    addText(slide, "Scoring mass", "Divide this energy contribution by the mass m of V to score it per unit mass.",
      box(61, 628, 1158, 34), { pt: 13 });
  }
  setNotes(slide, [view.cue, ...(energyImparted ? [scene.assumptions] : [])], [view.source]);
}

const staging = await mkdtemp(path.join(tmpdir(), "photon-quantities-"));
const candidate = path.join(staging, "draft.pptx");
const verified = path.join(staging, "verified");
await mkdir(verified);
const final = path.join(verified, "photon-quantities.pptx");
await (await PresentationFile.exportPptx(deck)).save(candidate);

if (validation) {
  await validation.finalizePresentation({
    workspaceDir: staging, candidatePath: candidate, finalPath: final,
    pythonExecutable: RUNTIME_PYTHON,
    integrityValidatorPath: path.join(helpers, "inspect_presentation_package_integrity.py"),
    layoutValidatorPath: path.join(helpers, "inspect_presentation_layout_geometry.py"),
    layoutArgs: ["--expected-slide-size-emu", "12192000,6858000", "--validate-bullet-geometry"],
    requestedContentSlideCount: scene.views.length,
    fontPolicy: officeFontPolicy,
    verifyArtifactToolImport: true,
    receiptPath: path.join(staging, "checks.json"),
  });
} else {
  await copyFile(candidate, final);
}
await copyFile(final, path.join(output, "photon-quantities.pptx"));
console.log(`PowerPoint and validation files built in ${staging}`);
