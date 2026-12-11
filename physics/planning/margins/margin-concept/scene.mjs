export const background = "#111827";
export const colours = {
  ctv: "#4ade80",
  ptv: "#60a5fa",
  field: "#a48b4d",
  recent: "#fbbf24",
  coverage: "#fb923c",
  quiet: "#cbd5e1",
  white: "#f8fafc",
};
export const ctvRadius = 90;
export const ptvRadius = 134;
export const frameWidth = 420;
export const frameHeight = 410;
export const offsets = [
  [-34, 15], [24, -20], [12, 33], [-18, -28], [41, 4],
  [-27, -8], [8, -39], [31, 25], [-44, 10], [2, 29],
  [19, -11], [-12, 19], [28, -31], [-33, -22], [5, 8],
  [37, -5], [-21, 36], [14, -24], [-10, -12], [0, 0],
];

export const legend = [
  { label: "Clinical target volume (CTV)", stroke: colours.ctv, weight: 3 },
  { label: "Planning target volume (PTV)", stroke: colours.ptv, weight: 3, dash: true },
  { label: "Delivered fields", stroke: colours.field, weight: 2 },
  { label: "At least 95% of delivered fractions", stroke: colours.coverage, weight: 3.5 },
];

export function requiredFields(fraction) {
  return Math.ceil(0.95 * fraction);
}

// Every field in the supplied example contains the origin. Along a ray the
// kth-farthest circle exit bounds the region covered by at least k fields.
function coverageBoundaries(fields, counts) {
  const boundaries = new Map(counts.map(count => [count, []]));
  for (let angle = 0; angle < 240; angle += 1) {
    const theta = angle * Math.PI / 120;
    const ux = Math.cos(theta);
    const uy = Math.sin(theta);
    const distances = fields.map(([x, y]) => {
      const along = x * ux + y * uy;
      const across = -x * uy + y * ux;
      return along + Math.sqrt(ptvRadius ** 2 - across ** 2);
    }).sort((a, b) => b - a);

    for (const [count, points] of boundaries) {
      const r = distances[count - 1];
      points.push([frameWidth / 2 + r * ux, frameHeight / 2 + r * uy]);
    }
  }
  return boundaries;
}

export function scene(fraction) {
  const fields = offsets.slice(0, fraction);
  const centreX = frameWidth / 2;
  const centreY = frameHeight / 2;
  // When several levels require the same number of fields, use the strongest shade.
  const shades = new Map();
  const bands = [
    [0.10, "#25262c"], [0.25, "#39312b"], [0.50, "#4b3b2b"],
    [0.75, "#624a2c"], [0.95, "#77562c"],
  ];
  if (fraction > 0) {
    for (const [level, fill] of bands) shades.set(Math.ceil(level * fraction), fill);
  }
  const contours = coverageBoundaries(fields, [...shades.keys()]);
  const layers = [...shades].map(([count, fill]) => ({
    kind: "polygon", name: `Coverage from at least ${count} fields`, points: contours.get(count), fill,
  }));
  fields.forEach(([dx, dy], i) => {
    const last = i === fields.length - 1;
    const cx = centreX + dx;
    const cy = centreY + dy;
    layers.push({
      kind: "circle", name: `Field ${i + 1}`, cx, cy, r: ptvRadius,
      stroke: last ? colours.recent : colours.field, weight: last ? 1.7 : 1,
    }, {
      kind: "circle", name: `Field centre ${i + 1}`, cx, cy, r: last ? 2.9 : 1.7,
      fill: last ? colours.recent : colours.field,
    });
  });
  layers.push({
    kind: "circle", name: "PTV", cx: centreX, cy: centreY, r: ptvRadius,
    stroke: colours.ptv, weight: 3, dash: true,
  });
  if (fraction > 0) {
    layers.push({
      kind: "polygon", name: "95% fraction coverage", points: contours.get(requiredFields(fraction)),
      stroke: colours.coverage, weight: 3.5,
    });
  }
  layers.push({
    kind: "circle", name: "CTV", cx: centreX, cy: centreY, r: ctvRadius,
    stroke: colours.ctv, weight: 3,
  });
  return layers;
}

export function svgLayers(layers) {
  return layers.map(layer => {
    const style = `fill="${layer.fill ?? "none"}" stroke="${layer.stroke ?? "none"}" stroke-width="${layer.weight ?? 0}" stroke-linejoin="round"`;
    const dash = layer.dash ? ' stroke-dasharray="7 6"' : "";
    if (layer.kind === "circle") {
      return `<circle cx="${layer.cx}" cy="${layer.cy}" r="${layer.r}" ${style}${dash}/>`;
    }
    const points = layer.points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
    return `<polygon points="${points}" ${style}${dash}/>`;
  }).join("\n");
}
