import { connectFractionPlayer } from "../margin-concept/fraction-player.mjs";
import { background, colours } from "../margin-concept/scene.mjs";
import {
  coverageLevel, ctvRadius, fractionCount, makeCourse, minimumCtvDose, samplePlane, thresholdEdges,
} from "./course.mjs";

const plotSize = 420;
const gridSize = 165;
const latestColour = "#facc69";
const byId = id => document.getElementById(id);
const formatOffset = value => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(1)} mm`;

export function connectDeliveryDemo(onInputChange) {
  const canvas = byId("fields");
  const ctx = canvas.getContext("2d");
  ctx.scale(canvas.width / plotSize, canvas.height / plotSize);

  const raster = document.createElement("canvas");
  raster.width = raster.height = gridSize;
  const rasterCtx = raster.getContext("2d");
  const pixels = rasterCtx.createImageData(gridSize, gridSize);
  const margin = byId("course-margin");
  const systematic = byId("course-systematic");
  const slider = byId("course-penumbra");
  const sliderValue = byId("course-penumbra-value");
  const penumbraWidth = byId("course-penumbra-width");
  const randomSlider = byId("course-random");
  const randomValue = byId("course-random-value");
  const randomLabel = byId("course-random-label");
  const randomNote = byId("course-random-note");
  const count = byId("count");
  const doseReadout = byId("minimum-dose");
  const coverage = byId("coverage-status");
  let course;
  let recipe;
  let randomSetting;

  function render(fraction) {
    if (!course) return;
    const delivered = course.fields.slice(0, fraction);
    count.textContent = `${fraction} / ${fractionCount}`;
    if (delivered.length) {
      const minimum = minimumCtvDose(course, delivered);
      const meets = minimum >= coverageLevel - 1e-6;
      const rounded = `${(100 * minimum).toFixed(1)}%`;
      doseReadout.textContent = !meets && rounded === "95.0%" ? "<95.0%" : rounded;
      coverage.textContent = meets ? "Meets 95%" : "Below 95%";
      coverage.dataset.coverage = meets ? "meets" : "misses";
    } else {
      doseReadout.textContent = "—";
      coverage.textContent = "Advance a fraction";
      delete coverage.dataset.coverage;
    }
    drawCourse(ctx, raster, rasterCtx, pixels, course, delivered);
  }

  const redraw = connectFractionPlayer(byId("fraction-controls"), fractionCount, render);

  function update(result, setting) {
    recipe = result;
    randomSetting = setting;
    course = makeCourse(recipe, Number(systematic.value), margin.value === "expanded");
    slider.value = recipe.penumbra;
    sliderValue.textContent = `${recipe.penumbra.toFixed(1)} mm`;
    slider.setAttribute("aria-valuetext", sliderValue.textContent);
    penumbraWidth.textContent = `95% to 50% edge width ${(course.radius50 - course.ptvRadius).toFixed(1)} mm`;
    randomSlider.value = setting.randomInput;
    randomValue.textContent = `${setting.randomInput.toFixed(1)} mm`;
    randomSlider.setAttribute("aria-valuetext", randomValue.textContent);
    randomLabel.textContent = setting.combined ? "Random shift SD" : "Random setup SD";
    randomNote.textContent = setting.combined ? "Combined random errors" : `Total random SD ${recipe.random.toFixed(1)} mm`;
    byId("applied-margin").textContent = `${course.appliedMargin.toFixed(2)} mm`;
    byId("course-shift").textContent = `Mean target shift ${formatOffset(course.targetOffset)}`;
    redraw();
  }

  margin.addEventListener("change", () => update(recipe, randomSetting));
  systematic.addEventListener("change", () => update(recipe, randomSetting));
  slider.addEventListener("input", () => onInputChange("penumbra", slider.valueAsNumber));
  randomSlider.addEventListener("input", () => onInputChange("r-setup", randomSlider.valueAsNumber));
  return update;
}

function drawCourse(ctx, raster, rasterCtx, pixels, course, delivered) {
  const scale = plotSize / (2 * course.extent);
  const screen = position => plotSize / 2 + position * scale;
  const latest = delivered.at(-1);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, plotSize, plotSize);

  const map = latest ? samplePlane(course, delivered, gridSize) : null;
  if (map) {
    for (let i = 0; i < map.length; i += 1) {
      // Leave the low-dose background quiet so the fraction outlines stay legible.
      const amount = map[i] ** 0.85;
      pixels.data[i * 4] = 17 + 95 * amount;
      pixels.data[i * 4 + 1] = 24 + 53 * amount;
      pixels.data[i * 4 + 2] = 39 + 12 * amount;
      pixels.data[i * 4 + 3] = 255;
    }
    rasterCtx.putImageData(pixels, 0, 0);
    const cell = plotSize / (gridSize - 1);
    ctx.drawImage(raster, -cell / 2, -cell / 2, plotSize + cell, plotSize + cell);
  }

  function ring(x, y, radius, colour, weight, dash = []) {
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.arc(screen(x), screen(y), radius * scale, 0, Math.PI * 2);
    ctx.lineWidth = weight;
    ctx.strokeStyle = colour;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (latest) {
    const [x, y] = latest;
    if (course.penumbra > 0) {
      const inner = course.ptvRadius * scale;
      const outer = course.radius50 * scale;
      const falloff = ctx.createRadialGradient(screen(x), screen(y), inner, screen(x), screen(y), outer);
      falloff.addColorStop(0, "rgba(250,204,105,.22)");
      falloff.addColorStop(1, "rgba(250,204,105,.04)");
      ctx.beginPath();
      ctx.arc(screen(x), screen(y), outer, 0, Math.PI * 2);
      ctx.moveTo(screen(x) + inner, screen(y));
      ctx.arc(screen(x), screen(y), inner, 0, Math.PI * 2, true);
      ctx.fillStyle = falloff;
      ctx.fill();
      ring(x, y, course.radius50, latestColour, 1.4, [3, 4]);
    }
    ring(x, y, course.ptvRadius, latestColour, 1.6);
    for (const field of delivered) {
      ctx.beginPath();
      ctx.arc(screen(field[0]), screen(field[1]), field === latest ? 3 : 1.6, 0, Math.PI * 2);
      ctx.fillStyle = field === latest ? latestColour : "#ab925f";
      ctx.fill();
    }
  }

  ring(0, 0, course.ptvRadius, colours.ptv, 2.2, [6, 5]);
  if (map) {
    const cell = plotSize / (gridSize - 1);
    ctx.beginPath();
    for (const [[ax, ay], [bx, by]] of thresholdEdges(map, gridSize)) {
      ctx.moveTo(ax * cell, ay * cell);
      ctx.lineTo(bx * cell, by * cell);
    }
    ctx.strokeStyle = colours.coverage;
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.lineCap = "butt";
  }
  ring(0, 0, ctvRadius, colours.ctv, 2.6);

  // Physical scale and positive horizontal direction for the bias example.
  const tick = 10 * scale;
  ctx.strokeStyle = colours.quiet;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(19, 393);
  ctx.lineTo(19 + tick, 393);
  ctx.lineTo(19 + tick, 389);
  ctx.moveTo(19, 393);
  ctx.lineTo(19, 389);
  ctx.stroke();
  ctx.fillStyle = colours.quiet;
  ctx.font = "12px system-ui";
  ctx.fillText("10 mm", 19, 410);
  ctx.fillText("+x →", plotSize - 47, 410);
}
