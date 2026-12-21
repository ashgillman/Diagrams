const test = require('node:test');
const assert = require('node:assert/strict');
const lab = require('./physics.js');

const close = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) < tolerance, `${a} vs ${b}`);
const total = values => values.reduce((a, b) => a + b, 0);
const water = lab.phantom('water');
const split = lab.phantom('edge');
const weights = Array(lab.BEAMLETS).fill(0);
weights[5] = 1;

for (const method of Object.keys(lab.METHODS)) {
  test(`${method} accounts for incident energy and is linear in beamlet weight`, () => {
    const model = lab.calculate(split, method, weights, { histories: 1200, seed: 42 });
    close(total(model.deposited) + model.escaped + model.remaining, 1, 1e-7);
    assert.ok(model.deposited.every(value => value >= 0));
    assert.ok(model.dose.every(Number.isFinite));
    const double = lab.calculate(split, method, weights.map(value => value * 2), { histories: 1200, seed: 42 });
    double.dose.forEach((value, i) => close(value, 2 * model.dose[i]));
    assert.equal(total(lab.calculate(split, method, weights.map(() => 0)).dose), 0);
  });
}

test('pencil and anisotropic kernels coincide in water and separate at a lateral interface', () => {
  for (const [medium, identical] of [[water, true], [split, false]]) {
    const pencil = lab.calculate(medium, 'pencil', weights);
    const anisotropic = lab.calculate(medium, 'anisotropic', weights);
    assert.equal(pencil.dose.every((value, i) => Math.abs(value - anisotropic.dose[i]) < 1e-10), identical);
  }
});

test('primary survival follows the material attenuation along each beamlet', () => {
  const model = lab.calculate(water, 'pencil', weights);
  const last = (lab.NZ - 1) * lab.NX + lab.beamletStart(5);
  close(model.primary[last], Math.exp(-(lab.NZ - 1) * lab.STEP * lab.MATERIALS[0].high) / lab.WIDTH);
});

test('sampling the same transport rules approaches the deterministic energy tallies', () => {
  const exact = lab.calculate(split, 'discrete', weights);
  const options = { histories: 12000, seed: 2217 };
  const sample = lab.calculate(split, 'monteCarlo', weights, options);
  assert.deepEqual(lab.calculate(split, 'monteCarlo', weights, options).deposited, sample.deposited);
  close(total(exact.deposited), total(sample.deposited), 0.015);
  const regional = result => total(result.deposited.slice(26 * lab.NX, 45 * lab.NX));
  close(regional(exact), regional(sample), 0.012);
});

test('weighted apertures sum to the displayed beamlet fluence and dose', () => {
  const steps = lab.DELIVERY.modulated;
  const partial = lab.fluence(steps, 1.5);
  const delivered = lab.fluence(steps, steps.length);
  close(total(delivered), total(steps.map(step => (step.right - step.left + 1) * step.weight)));
  assert.ok(partial.every((value, i) => value <= delivered[i]));
  assert.ok(partial.some((value, i) => value < delivered[i]));
  const cache = new Map();
  const whole = lab.calculate(water, 'cone', delivered, {}, cache);
  const pieces = steps.map(step => lab.calculate(water, 'cone', lab.fluence([step], 1), {}, cache));
  whole.dose.forEach((value, i) => close(value, total(pieces.map(piece => piece.dose[i]))));
});

test('transport probes use the model itself and increase with trace length', () => {
  for (const method of Object.keys(lab.METHODS)) {
    const { frames, tracks } = lab.probe(split, method, 5, 25, 42);
    assert.ok(frames.length > 1);
    assert.ok(total(frames.at(-1)) > 0);
    assert.ok(tracks.some(track => track.length > 1));
    for (const [i, frame] of frames.entries()) {
      if (i > 0) assert.ok(frame.every((value, j) => value >= frames[i - 1][j] - 1e-12));
    }
  }
});

test('pencil and cone probe steps reconcile with the energy scored in the same frame', () => {
  for (const method of ['pencil', 'anisotropic', 'cone']) {
    const { frames, steps } = lab.probe(split, method, 5, 26, 42);
    assert.equal(steps.length, frames.length);
    steps.forEach((step, i) => {
      const delta = total(frames[i]) - (i ? total(frames[i - 1]) : 0);
      if (method === 'cone') {
        if (!i) close(total(step.map(ray => ray.fraction)), 1);
        step.forEach(ray => close(ray.incoming, ray.scored + ray.outgoing));
        close(delta, total(step.map(ray => ray.scored)));
      } else {
        close(step.incoming, step.released + step.outgoing);
        close(step.released, step.left + step.centre + step.right + step.escaped);
        close(delta, step.left + step.centre + step.right);
      }
    });
  }
  const fixed = lab.probe(split, 'pencil', 5, 26, 42).steps[0];
  const scaled = lab.probe(split, 'anisotropic', 5, 26, 42).steps[0];
  assert.equal(fixed.leftCm, fixed.rightCm);
  assert.ok(scaled.leftCm > scaled.rightCm);
});

test('deterministic sweep and sampled hop expose the transport actually scored', () => {
  const deterministic = lab.probe(split, 'discrete', 5, 26, 42);
  const first = deterministic.steps[0];
  close(first.incoming, 1);
  close(total(first.branches.map(branch => branch.energy)), first.incoming - first.scored);
  assert.equal(first.branches.length, 6);
  assert.ok(first.branches.some(branch => branch.state === 1));
  assert.ok(first.branches.some(branch => branch.state === 2));
  const monteCarlo = lab.probe(split, 'monteCarlo', 5, 26, 42);
  for (const { steps, frames } of [deterministic, monteCarlo]) {
    assert.equal(steps.length, frames.length);
    steps.forEach((step, i) => {
      const delta = total(frames[i]) - (i ? total(frames[i - 1]) : 0);
      close(delta, step.frameScored);
    });
  }
  for (const step of monteCarlo.steps) {
    close(step.incoming, step.outgoing + step.scored);
    if (step.draw !== undefined) assert.equal(step.draw < step.probability, step.state !== step.nextState);
  }
});
