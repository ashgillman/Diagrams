import assert from "node:assert/strict";
import { copyFile, mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  background, colours, legend, offsets, requiredFields, scene, svgLayers,
} from "../physics/planning/margins/margin-concept/scene.mjs";

const { RUNTIME_NODE_MODULES, SKILL_DIR, RUNTIME_PYTHON } = process.env;
const require = RUNTIME_NODE_MODULES
  ? createRequire(path.join(RUNTIME_NODE_MODULES, "_resolver.cjs"))
  : createRequire(import.meta.url);
const { Presentation, PresentationFile } = await import(pathToFileURL(require.resolve("@oai/artifact-tool")).href);
const sharp = require("sharp");

const width = 1280;
const height = 720;
const font = "Arial";
const n = offsets.length;
const plot = { x: 56, y: 124, scale: 1.26 };
const layers = scene(n);
const words = [
  { name: "Title", value: "The margin concept", x: 76, y: 51, w: 1100, h: 65, pt: 37, bold: true },
  { name: "Counter label", value: "Fractions delivered", x: 645, y: 162, w: 530, h: 32, pt: 18 },
  { name: "Fraction count", value: `${n} / ${n}`, x: 641, y: 192, w: 530, h: 80, pt: 55, bold: true },
  { name: "Explanation 1", value: "Each fraction delivers a PTV-sized field", x: 645, y: 297, w: 555, h: 31, pt: 18 },
  { name: "Explanation 2", value: "with a different position.", x: 645, y: 328, w: 555, h: 31, pt: 18 },
  { name: "Coverage result", value: `Orange encloses points reached by at least ${requiredFields(n)} fields.`, x: 645, y: 382, w: 580, h: 31, pt: 17, colour: "#fdba74" },
  ...legend.map(({ label }, index) => ({
    name: label, value: label, x: 715, y: 442 + 38 * index, w: 490, h: 29, pt: 16,
  })),
  { name: "Model note", value: "Brighter shading indicates more fields. Each point is either inside or outside a field.", x: 76, y: 657, w: 1110, h: 25, pt: 13 },
];
const keys = legend.map((item, i) => ({ ...item, y: 455 + i * 38 }));
const output = fileURLToPath(new URL("../physics/planning/margins/margin-concept/", import.meta.url));
const build = await mkdtemp(path.join(tmpdir(), "margin-export-"));
console.log(`Draft and validation files: ${build}`);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="title desc">
<title id="title">The margin concept</title>
<desc id="desc">At the end of 20 fractions the orange outline encloses points reached by at least 19 of the shifted fields. The clinical target volume is green and the planning target volume is dashed blue.</desc>
<rect width="${width}" height="${height}" fill="${background}"/>
<g transform="translate(${plot.x} ${plot.y}) scale(${plot.scale})">
${svgLayers(layers)}
</g>
<g font-family="${font}, sans-serif">
${words.map(({ value, x, y, h, pt, bold, colour }) =>
  `<text x="${x}" y="${y + h / 2}" dominant-baseline="central" font-size="${pt}pt" font-weight="${bold ? "700" : "400"}" fill="${colour ?? (bold ? colours.white : colours.quiet)}">${value}</text>`).join("\n")}
</g>
${keys.map(({ y, stroke, weight, dash }) =>
  `<line x1="645" x2="699" y1="${y}" y2="${y}" stroke="${stroke}" stroke-width="${weight}"${dash ? ' stroke-dasharray="7 6"' : ""}/>`).join("\n")}
</svg>
`;

const deck = Presentation.create({ slideSize: { width, height } });
const slide = deck.slides.add();
slide.background.fill = background;
const invisible = { style: "solid", fill: "none", width: 0 };

for (const layer of layers) {
  const { name, fill = "none", weight = 0, stroke = "none", dash } = layer;
  const line = { style: dash ? "dashed" : "solid", fill: stroke, width: weight * plot.scale };
  if (layer.kind === "circle") {
    const { cx, cy, r } = layer;
    slide.shapes.add({
      name, geometry: "ellipse", fill, line,
      position: {
        left: plot.x + (cx - r) * plot.scale, top: plot.y + (cy - r) * plot.scale,
        width: 2 * r * plot.scale, height: 2 * r * plot.scale,
      },
    });
  } else {
    const points = layer.points.map(([x, y]) => ({ x: x * plot.scale, y: y * plot.scale }));
    const left = Math.min(...points.map(({ x }) => x));
    const top = Math.min(...points.map(({ y }) => y));
    const width = Math.max(...points.map(({ x }) => x)) - left;
    const height = Math.max(...points.map(({ y }) => y)) - top;
    const [first, ...rest] = points.map(({ x, y }) => ({ x: x - left, y: y - top }));
    slide.shapes.add({
      name, geometry: "custom", fill, line,
      position: { left: plot.x + left, top: plot.y + top, width, height },
      customPaths: [{ width, height, commands: [
        { moveTo: first }, ...rest.map(point => ({ lineTo: point })), { close: {} },
      ] }],
    });
  }
}

for (const { name, value, x, y, w, h, pt, bold, colour } of words) {
  const box = slide.shapes.add({
    name, geometry: "textbox", fill: "none", line: invisible,
    position: { left: x, top: y, width: w, height: h },
  });
  box.text = value;
  box.text.style = {
    typeface: font, fontSize: `${pt}pt`, bold, insets: 0,
    color: colour ?? (bold ? colours.white : colours.quiet),
    verticalAlignment: "middle", wrap: "none",
  };
}

for (const { y, stroke, weight, dash, label } of keys) {
  slide.shapes.add({
    name: `Legend line for ${label}`, geometry: "line", fill: "none",
    position: { left: 645, top: y, width: 54, height: 0 },
    line: { style: dash ? "dashed" : "solid", fill: stroke, width: weight },
  });
}

const candidate = path.join(build, "margin-concept-draft.pptx");
const verified = path.join(build, "verified");
await mkdir(verified);
const final = path.join(verified, "margin-concept.pptx");
if (SKILL_DIR && RUNTIME_PYTHON) {
  const helpers = path.join(SKILL_DIR, "container_tools");
  const { makeSpeakerNotesParagraphs, finalizePresentation } = await import(pathToFileURL(path.join(helpers, "artifact_tool_utils.mjs")).href);
  slide.speakerNotes.text = makeSpeakerNotesParagraphs({ cues: [
    "This is the last frame of the 20-fraction example. Explain that the 95% contour at this point is the region reached by at least 19 fields.",
    "Each fraction contributes one unit inside its shifted disc and zero outside. Ask the audience to trace the CTV edge against the orange contour.",
  ] });
  await (await PresentationFile.exportPptx(deck)).save(candidate);
  const result = await finalizePresentation({
    workspaceDir: build,
    candidatePath: candidate,
    finalPath: final,
    pythonExecutable: RUNTIME_PYTHON,
    integrityValidatorPath: path.join(helpers, "inspect_presentation_package_integrity.py"),
    layoutValidatorPath: path.join(helpers, "inspect_presentation_layout_geometry.py"),
    layoutArgs: ["--expected-slide-size-emu", "12192000,6858000"],
    requestedSlideCount: 1,
    fontPolicy: { basis: "design", families: [font] },
    verifyArtifactToolImport: true,
    receiptPath: path.join(build, "checks.json"),
  });
  assert.ok(result);
} else {
  await (await PresentationFile.exportPptx(deck)).save(final);
}
const preview = await deck.export({ slide, format: "png", scale: 1 });
await writeFile(path.join(build, "slide-preview.png"), new Uint8Array(await preview.arrayBuffer()));

await mkdir(output, { recursive: true });
await copyFile(final, path.join(output, "margin-concept.pptx"));
await writeFile(path.join(output, "margin-concept.svg"), svg);
await sharp(Buffer.from(svg), { density: 108 }).png().toFile(path.join(output, "margin-concept.png"));
