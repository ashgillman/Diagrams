import assert from "node:assert/strict";
import test from "node:test";
import {
  ctvRadius, doseAtPoint, makeCourse, minimumCtvDose, thresholdEdges,
} from "../physics/planning/margins/margin-concept-vanherk/course.mjs";
import { marginModel, presets } from "../physics/planning/margins/margin-concept-vanherk/model.mjs";

test("the planned 95% dose edge coincides with the PTV", () => {
  const result = marginModel([0, 0, 0, 0, 0, 3.2, 0]);
  const course = makeCourse(result, 0, true);
  assert.equal(course.ptvRadius, ctvRadius);
  assert.ok(Math.abs(doseAtPoint(course.ptvRadius, 0, course.fields, course) - 0.95) < 1e-6);
  assert.ok(Math.abs(doseAtPoint(course.radius50, 0, course.fields, course) - 0.5) < 1e-10);
  assert.ok(Math.abs(minimumCtvDose(course, course.fields) - 0.95) < 1e-6);
});

test("fixed target bias shifts the delivered field oppositely in the CTV frame", () => {
  const course = makeCourse(marginModel([0, 0, 0, 0, 0, 0, 4]), 0, true);
  for (const [x, y] of course.fields) {
    assert.equal(x, -4);
    assert.ok(y === 0);
  }
  assert.equal(doseAtPoint(-ctvRadius, 0, course.fields, course), 1);
  assert.equal(doseAtPoint(ctvRadius, 0, course.fields, course), 0);
});

test("a sharp centred field covers the entire CTV through its boundary", () => {
  const course = makeCourse(marginModel([0, 0, 0, 0, 0, 0, 0]), 0, false);
  assert.equal(minimumCtvDose(course, course.fields), 1);
});

test("mean delivered dose is the average of fraction doses", () => {
  const course = makeCourse(marginModel(presets["figure-6"].values), 2, true);
  const fields = course.fields.slice(0, 3);
  const samples = fields.map(field => doseAtPoint(25, 0, [field], course));
  assert.ok(Math.abs(doseAtPoint(25, 0, fields, course)
    - samples.reduce((sum, dose) => sum + dose, 0) / samples.length) < 1e-12);
});

test("the default course crosses 95% with its margin and misses without it", () => {
  const result = marginModel(presets["figure-6"].values);
  const expanded = makeCourse(result, 2, true);
  const unexpanded = makeCourse(result, 2, false);
  assert.deepEqual(expanded.fields, unexpanded.fields);
  assert.equal(expanded.extent, unexpanded.extent);
  assert.ok(minimumCtvDose(expanded, expanded.fields) >= 0.95);
  assert.ok(minimumCtvDose(unexpanded, unexpanded.fields) < 0.95);
});

test("contour positions interpolate crossings between dose samples", () => {
  const segments = [...thresholdEdges(Float64Array.of(1, 0.9, 1, 0.9), 2)];
  assert.equal(segments.length, 1);
  for (const [x, y] of segments[0]) {
    assert.ok(Math.abs(x - 0.5) < 1e-10);
    assert.ok(y === 0 || y === 1);
  }
});
