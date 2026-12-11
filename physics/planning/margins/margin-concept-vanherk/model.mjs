export const presets = {
  "figure-6": {
    values: [3.9, 0, 0, 2.6, 0, 3.2, 0],
    combined: true,
    note: "Published isotropic example, Fig. 6. The paper gives combined SDs directly: Σ = 3.9 mm, σ = 2.6 mm and σₚ = 3.2 mm.",
  },
  "prostate-lr": {
    values: [2.6, 0.9, 1.7, 2.0, 0.9, 3.2, 0],
    note: "Historical prostate data, Table 1. Left–right translation. The systematic setup estimate assumes no correction protocol.",
  },
  "prostate-si": {
    values: [2.4, 1.7, 2.0, 1.8, 1.7, 3.2, 0],
    note: "Historical prostate data, Table 1. Superior–inferior translation away from the apex and seminal vesicles. The systematic setup estimate assumes no correction protocol.",
  },
  "prostate-si-apex": {
    values: [2.4, 1.7, 3.5, 1.8, 1.7, 3.2, 0],
    note: "Historical prostate data, Table 1. Superior–inferior translation at the apex and seminal vesicles. The systematic setup estimate assumes no correction protocol.",
  },
  "prostate-ap": {
    values: [2.4, 2.7, 2.0, 1.7, 2.7, 3.2, 0],
    note: "Historical prostate data, Table 1. Anterior–posterior translation. The systematic setup estimate assumes no correction protocol.",
  },
  "bias": {
    values: [3.9, 0, 0, 2.6, 0, 3.2, 2],
    combined: true,
    note: "Illustrative comparison. The Fig. 6 spreads are unchanged and the population mean target position shifts by +2 mm along the axis shown.",
  },
  "random": {
    values: [0, 0, 0, 4, 0, 3.2, 0],
    combined: true,
    note: "Illustrative comparison. With random variation alone, the margin restores the 95% dose edge after blurring.",
  },
};

export function marginModel([setupSystematic, motionSystematic, delineation, setupRandom, motionRandom, penumbra, bias]) {
  const systematic = Math.hypot(setupSystematic, motionSystematic, delineation);
  const random = Math.hypot(setupRandom, motionRandom);
  const blurred = Math.hypot(random, penumbra);
  const systematicMargin = 2.5 * systematic;
  const blurMargin = 1.64 * (blurred - penumbra);
  const margin = systematicMargin + blurMargin;
  return {
    systematic, random, penumbra, blurred, systematicMargin, blurMargin, margin, bias,
    negativeSide: Math.max(0, margin - bias),
    positiveSide: Math.max(0, margin + bias),
    approximate: systematicMargin + 0.7 * random,
    approximationApplies: penumbra === 3.2 && random <= 5,
  };
}

// Error-function approximation for the normal CDF (Abramowitz & Stegun 7.1.26).
export function doseAt(x, sd) {
  if (sd === 0) return x < 0 ? 1 : x === 0 ? 0.5 : 0;
  const z = Math.abs(x / (sd * Math.SQRT2));
  const t = 1 / (1 + 0.3275911 * z);
  const q = (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return (1 - Math.sign(x) * (1 - q * Math.exp(-z * z))) / 2;
}
