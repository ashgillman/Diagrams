import { connectDeliveryDemo } from "./delivery.mjs";
import { doseAt, marginModel, presets } from "./model.mjs";

const byId = id => document.getElementById(id);
const inputs = ["s-setup", "s-motion", "s-delineation", "r-setup", "r-motion", "penumbra", "bias"].map(byId);
const preset = byId("preset");
const entry = document.querySelector("form");
const toMm = value => `${value.toFixed(2)} mm`;
let combined;
const updateDelivery = connectDeliveryDemo((id, value) => {
  byId(id).value = value;
  updateCustomInputs();
});

function setText(id, value) {
  byId(id).textContent = value;
}

function loadPreset(key) {
  const selected = presets[key];
  combined = Boolean(selected.combined);
  preset.value = key;
  inputs.forEach((input, i) => { input.value = selected.values[i]; });
  byId("motion-row").hidden = combined;
  byId("delineation-row").hidden = combined;
  const source = combined ? "Combined" : "Setup";
  setText("setup-label", source);
  inputs[0].setAttribute("aria-label", `${source} systematic SD in mm`);
  inputs[3].setAttribute("aria-label", `${source} random SD in mm`);
  setText("example-note", selected.note);
  render();
}

function render() {
  const hasInvalid = inputs.some(input => !input.validity.valid);
  byId("input-error").hidden = !hasInvalid;
  if (hasInvalid) return;
  const result = marginModel(inputs.map(input => input.valueAsNumber));

  setText("systematic-variance", (result.systematic ** 2).toFixed(2));
  setText("random-variance", (result.random ** 2).toFixed(2));
  setText("combined-sds", `Σ = ${toMm(result.systematic)}, σ = ${toMm(result.random)}`);
  setText("penumbra-result", `Penumbra variance σₚ² = ${(result.penumbra ** 2).toFixed(2)} mm². Blurred width = ${toMm(result.blurred)} SD.`);
  setText("margin", result.margin.toFixed(2));
  setText("systematic-margin", toMm(result.systematicMargin));
  setText("blur-margin", toMm(result.blurMargin));
  setText("negative-side", toMm(result.negativeSide));
  setText("positive-side", toMm(result.positiveSide));
  setText("comparison", result.approximationApplies
    ? `At σₚ = 3.2 mm, the approximation 2.5Σ + 0.7σ gives ${toMm(result.approximate)}.`
    : "The 0.7σ approximation was fitted for σₚ = 3.2 mm and σ up to about 5 mm.");
  byId("systematic-bar").style.flexGrow = result.systematicMargin;
  byId("blur-bar").style.flexGrow = result.blurMargin;
  drawMeans(result);
  drawDose(result);
  updateDelivery(result, { combined, randomInput: byId("r-setup").valueAsNumber });
}

const grid = "#dbe3ed";
const ink = "#354b64";
const blue = "#306abb";
const orange = "#b45116";
const line = (x1, y1, x2, y2, stroke, extra = "") =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" ${extra}/>`;
const text = (x, y, label, extra = "") =>
  `<text x="${x}" y="${y}" text-anchor="middle" font-size="14" fill="${ink}" ${extra}>${label}</text>`;

function axes(reach, label) {
  const tick = [2, 5, 10, 20, 30, 50].find(step => 2 * step >= reach);
  const left = 49;
  const right = 425;
  const top = 26;
  const bottom = 176;
  const scaleX = value => left + (right - left) * (value + 2 * tick) / (4 * tick);
  const scaleY = value => bottom - (bottom - top) * value;
  let markup = line(left, bottom, right, bottom, ink);
  for (const value of [-2 * tick, -tick, 0, tick, 2 * tick]) {
    const x = scaleX(value);
    markup += line(x, bottom, x, bottom + 5, ink) + text(x, bottom + 21, value);
  }
  markup += text((left + right) / 2, 220, label);
  return { left, right, top, bottom, scaleX, scaleY, extent: 2 * tick, markup };
}

function profile(axis, fn, colour) {
  const points = Array.from({ length: 241 }, (_, i) => {
    const value = axis.extent * (i / 120 - 1);
    return `${axis.scaleX(value).toFixed(2)},${axis.scaleY(fn(value)).toFixed(2)}`;
  });
  return `<polyline points="${points.join(" ")}" fill="none" stroke="${colour}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function drawMeans({ systematic, bias }) {
  const axis = axes(Math.max(8, Math.abs(bias) + 3 * systematic), "Mean target offset (mm)");
  const zero = axis.scaleX(0);
  const mean = axis.scaleX(bias);
  const zeroLine = line(zero, axis.top, zero, axis.bottom, "#8695a7", 'stroke-dasharray="5 4"');
  const meanLine = line(mean, axis.top, mean, axis.bottom, blue, 'stroke-dasharray="3 3"');
  const curve = systematic > 0
    ? profile(axis, x => Math.exp(-0.5 * ((x - bias) / systematic) ** 2), blue)
    : line(mean, axis.top, mean, axis.bottom, blue, 'stroke-width="3"');
  const meanLabel = bias === 0 ? "b = 0" : `b = ${bias > 0 ? "+" : "−"}${Math.abs(bias)}`;
  byId("means-plot").innerHTML = axis.markup + zeroLine + meanLine + curve + text(mean, 18, meanLabel);
}

function drawDose({ penumbra, blurred, blurMargin }) {
  const axis = axes(Math.max(8, 2.7 * blurred), "Distance from planned 50% edge (mm)");
  const guides = [0, 0.5, 0.95].map(value => {
    const y = axis.scaleY(value);
    return line(axis.left, y, axis.right, y, grid) + text(axis.left - 7, y + 4, `${100 * value}%`, 'text-anchor="end"');
  }).join("");
  const x50 = axis.scaleX(0);
  const planned95 = axis.scaleX(-1.64 * penumbra);
  const blurred95 = axis.scaleX(-1.64 * blurred);
  const y95 = axis.scaleY(0.95);
  const dot = (x, colour) => `<circle cx="${x}" cy="${y95}" r="4.5" fill="#fff" stroke="${colour}" stroke-width="2.5"/>`;
  const label = blurMargin > 0 ? `${toMm(blurMargin)} retreat` : "No retreat";
  const edge = (sd, colour) => sd > 0
    ? profile(axis, x => doseAt(x, sd), colour)
    : `<path d="M${axis.left} ${axis.top}H${x50}V${axis.bottom}H${axis.right}" fill="none" stroke="${colour}" stroke-width="2.8"/>`;
  byId("dose-plot").innerHTML = guides + axis.markup
    + line(x50, axis.top, x50, axis.bottom, "#8695a7", 'stroke-dasharray="5 4"')
    + edge(penumbra, blue)
    + (blurMargin ? edge(blurred, orange) + line(blurred95, y95, planned95, y95, orange) + dot(blurred95, orange) : "")
    + dot(planned95, blue)
    + text((planned95 + blurred95) / 2, 20, label);
}

function updateCustomInputs() {
  preset.value = "custom";
  setText("example-note", combined
    ? "Custom values. Adjust the combined SDs, or select a Table 1 example to edit individual components."
    : "Custom values. Edit the individual component SDs.");
  render();
}

preset.addEventListener("change", () => loadPreset(preset.value));
entry.addEventListener("submit", event => event.preventDefault());
inputs.forEach(input => input.addEventListener("input", updateCustomInputs));

const initialPreset = new URLSearchParams(location.search).get("preset");
loadPreset(Object.hasOwn(presets, initialPreset) ? initialPreset : "figure-6");
