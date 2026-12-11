import { offsets, requiredFields, scene, svgLayers } from "./scene.mjs";

const total = offsets.length;
const layers = document.getElementById("layers");
const previous = document.getElementById("previous");
const play = document.getElementById("play");
const next = document.getElementById("next");
const slider = document.getElementById("fraction");
const count = document.getElementById("count");
const threshold = document.getElementById("threshold");
let fraction = 0;
let timer;

function render(value) {
  fraction = value;
  layers.innerHTML = svgLayers(scene(fraction));
  count.textContent = `${fraction} / ${total}`;
  threshold.textContent = fraction
    ? `Orange encloses points reached by at least ${requiredFields(fraction)} of the ${fraction} delivered ${fraction === 1 ? "field" : "fields"}.`
    : "Advance a fraction to see the coverage contour.";
  previous.disabled = fraction === 0;
  next.disabled = fraction === total;
  slider.value = fraction;
  slider.setAttribute("aria-valuetext", `${fraction} of ${total} fractions`);
}

function pause() {
  clearInterval(timer);
  timer = undefined;
  play.textContent = fraction === total ? "Replay" : "Play";
}

function move(value) {
  render(value);
  pause();
}

play.addEventListener("click", () => {
  if (timer !== undefined) {
    pause();
    return;
  }
  if (fraction === total) render(0);
  play.textContent = "Pause";
  timer = setInterval(() => {
    render(fraction + 1);
    if (fraction === total) pause();
  }, 480);
});

previous.addEventListener("click", () => move(fraction - 1));
next.addEventListener("click", () => move(fraction + 1));
slider.addEventListener("input", () => move(slider.valueAsNumber));
render(0);
