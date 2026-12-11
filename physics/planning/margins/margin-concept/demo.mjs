import { connectFractionPlayer } from "./fraction-player.mjs";
import { offsets, requiredFields, scene, svgLayers } from "./scene.mjs";

const total = offsets.length;
const layers = document.getElementById("layers");
const count = document.getElementById("count");
const threshold = document.getElementById("threshold");

connectFractionPlayer(document.querySelector(".controls"), total, fraction => {
  layers.innerHTML = svgLayers(scene(fraction));
  count.textContent = `${fraction} / ${total}`;
  threshold.textContent = fraction
    ? `Orange encloses points reached by at least ${requiredFields(fraction)} of the ${fraction} delivered ${fraction === 1 ? "field" : "fields"}.`
    : "Advance a fraction to see the coverage contour.";
});
