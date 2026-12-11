import { offsets } from "../margin-concept/scene.mjs";
import { doseAt } from "./model.mjs";

export const ctvRadius = 25;
export const coverageLevel = 0.95;
export const fractionCount = offsets.length;
const normal95 = 1.644853626951;

// Reuse the introductory example's sequence and set its two component means
// to zero and its SDs to one. The controls then isolate the selected errors.
const axes = [0, 1].map(axis => {
  const values = offsets.map(offset => offset[axis]);
  const mean = values.reduce((sum, value) => sum + value, 0) / fractionCount;
  const sd = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / fractionCount);
  return values.map(value => (value - mean) / sd);
});

export function makeCourse({ systematic, random, penumbra, margin, bias }, systematicFactor, useMargin) {
  const courseShift = systematicFactor * systematic;
  const targetOffset = courseShift + bias;
  const fields = offsets.map((_, i) => [
    random * axes[0][i] - targetOffset,
    random * axes[1][i],
  ]);
  const appliedMargin = useMargin ? margin : 0;
  const ptvRadius = ctvRadius + appliedMargin;
  const penumbraWidth = normal95 * penumbra;
  const radius50 = ptvRadius + penumbraWidth;
  // Keep the view fixed when switching between expanded and unexpanded fields.
  const farthest = Math.max(...fields.map(([x, y]) => Math.hypot(x, y)));
  const extent = 5 * Math.ceil((ctvRadius + margin + farthest + penumbraWidth + 2 * penumbra + 3) / 5);
  return { appliedMargin, ptvRadius, radius50, courseShift, bias, targetOffset, penumbra, fields, extent };
}

export function doseAtPoint(x, y, fields, { radius50, penumbra }) {
  let sum = 0;
  for (const [cx, cy] of fields) {
    const dx = x - cx;
    const dy = y - cy;
    const edgeDistance = Math.sqrt(dx * dx + dy * dy) - radius50;
    if (penumbra === 0) sum += Number(edgeDistance <= 1e-10);
    else if (edgeDistance < -7 * penumbra) sum += 1;
    else if (edgeDistance < 7 * penumbra) sum += doseAt(edgeDistance, penumbra);
  }
  return sum / fields.length;
}

export function samplePlane(course, fields, size) {
  const step = 2 * course.extent / (size - 1);
  const dose = new Float64Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      dose[y * size + x] = doseAtPoint(
        x * step - course.extent, y * step - course.extent, fields, course,
      );
    }
  }
  return dose;
}

const targetSamples = [];
for (let y = -ctvRadius; y <= ctvRadius; y += 0.625) {
  for (let x = -ctvRadius; x <= ctvRadius; x += 0.625) {
    if (x * x + y * y <= ctvRadius ** 2) targetSamples.push([x, y]);
  }
}
for (let i = 0; i < 360; i += 1) {
  const angle = i * Math.PI / 180;
  targetSamples.push([ctvRadius * Math.cos(angle), ctvRadius * Math.sin(angle)]);
}

export function minimumCtvDose(course, fields) {
  let minimum = 1;
  for (const [x, y] of targetSamples) {
    minimum = Math.min(minimum, doseAtPoint(x, y, fields, course));
  }
  // Include each field's farthest point on the target boundary. This catches
  // thin uncovered crescents when the user sets the penumbra to zero.
  for (const [cx, cy] of fields) {
    const distance = Math.hypot(cx, cy);
    if (distance > 0) {
      const scale = -ctvRadius / distance;
      minimum = Math.min(minimum, doseAtPoint(cx * scale, cy * scale, fields, course));
    }
  }
  return minimum;
}

const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];

// Marching squares with linear interpolation at each crossed grid edge.
export function* thresholdEdges(dose, size, level = coverageLevel) {
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const start = y * size + x;
      const values = [dose[start], dose[start + 1], dose[start + size + 1], dose[start + size]];
      const inside = values.map(value => value >= level);
      if (inside.every(value => value === inside[0])) continue;
      const crossings = [];
      for (let i = 0; i < 4; i += 1) {
        const j = (i + 1) % 4;
        if (inside[i] === inside[j]) continue;
        const t = (level - values[i]) / (values[j] - values[i]);
        const [ax, ay] = corners[i];
        const [bx, by] = corners[j];
        crossings.push([x + ax + t * (bx - ax), y + ay + t * (by - ay)]);
      }
      if (crossings.length === 2) {
        yield crossings;
      } else {
        const centreInside = values.reduce((sum, value) => sum + value, 0) / 4 >= level;
        if (centreInside === inside[0]) {
          yield [crossings[0], crossings[1]];
          yield [crossings[2], crossings[3]];
        } else {
          yield [crossings[3], crossings[0]];
          yield [crossings[1], crossings[2]];
        }
      }
    }
  }
}
