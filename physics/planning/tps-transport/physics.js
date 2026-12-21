'use strict';

// Synthetic energy-per-cell model. All materials and transport coefficients are illustrative.
const TransportLab = (() => {
  const NX = 72;
  const NZ = 64;
  const STEP = 0.25; // cm
  const SIZE = NX * NZ;
  const BEAMLETS = 11;
  const WIDTH = 4; // cells per beamlet
  const MAX_STEPS = 112;
  const METHODS = {
    pencil: 'Pencil beam',
    anisotropic: 'Anisotropic pencil kernel',
    cone: 'Collapsed sectors',
    discrete: 'Deterministic transport',
    monteCarlo: 'Monte Carlo transport',
  };
  const MATERIALS = [
    { name: 'Water', density: 1.00, high: 0.095, low: 0.19, loss: 1.45, transfer: 0.62 },
    { name: 'Lung-like', density: 0.27, high: 0.026, low: 0.05, loss: 0.39, transfer: 0.62 },
    { name: 'Bone-like', density: 1.70, high: 0.17, low: 0.39, loss: 2.52, transfer: 0.74 },
  ];
  const segment = (left, right, weight) => ({ left, right, weight });
  const DELIVERY = {
    modulated: [segment(1, 9, 0.35), segment(2, 5, 0.75), segment(5, 8, 0.50), segment(4, 6, 0.95)],
    open: [segment(1, 9, 1)],
    narrow: [segment(5, 5, 1)],
  };
  // Angle 0 is forward. The directions are lattice hops, with longer diagonal paths.
  const DIRECTIONS = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
  const CONE_FRACTIONS = [0.33, 0.18, 0.09, 0.05, 0.03, 0.05, 0.09, 0.18];
  const HOP = DIRECTIONS.map(([x, z]) => STEP * Math.hypot(x, z));
  const HIGH = 0;
  const LOW = 1;
  const ELECTRON = 2;
  const index = (x, z) => z * NX + x;
  const onGrid = (x, z) => x >= 0 && x < NX && z >= 0 && z < NZ;
  const beamletStart = beam => (NX - WIDTH * BEAMLETS) / 2 + beam * WIDTH;
  const array = () => new Float64Array(SIZE);
  const sum = values => values.reduce((total, value) => total + value, 0);
  const releaseFraction = (coefficient, distance) => -Math.expm1(-coefficient * distance);

  /** Build an illustrative material grid for a named teaching phantom. */
  function phantom(which) {
    const material = new Uint8Array(SIZE);
    for (let z = 0; z < NZ; z++) {
      for (let x = 0; x < NX; x++) {
        if (which === 'slab' && z >= 17 && z < 43) material[index(x, z)] = 1;
        if (which === 'edge' && z >= 14 && z < 51 && x >= 35 && x < 63) material[index(x, z)] = 1;
        if (which === 'bone' && z >= 16 && z < 35 && x >= 22 && x < 48) material[index(x, z)] = 2;
      }
    }
    return { which, material, density: Float64Array.from(material, id => MATERIALS[id].density) };
  }

  /** Sum delivered aperture weights for each beamlet at the given sequence progress. */
  function fluence(segments, progress) {
    const weights = Array(BEAMLETS).fill(0);
    segments.forEach(({ left, right, weight }, i) => {
      const fraction = Math.max(0, Math.min(1, progress - i));
      for (let beam = left; beam <= right; beam++) weights[beam] += weight * fraction;
    });
    return weights;
  }

  function primaryRay(medium, beam) {
    const primary = array();
    const released = array();
    let exited = 0;
    const left = beamletStart(beam);
    for (let x = left; x < left + WIDTH; x++) {
      let energy = 1 / WIDTH;
      for (let z = 0; z < NZ; z++) {
        const cell = index(x, z);
        primary[cell] = energy;
        released[cell] = energy * releaseFraction(MATERIALS[medium.material[cell]].high, STEP);
        energy -= released[cell];
      }
      exited += energy;
    }
    return { primary, released, exited };
  }

  function pencilDeposit(medium, method, x, z, energy, deposit, inspect) {
    let remaining = energy;
    let lateralEscape = 0;
    for (let depth = z; depth < NZ; depth++) {
      const width = 0.32 + 0.04 * depth * STEP;
      const centre = index(x, depth);
      const incoming = remaining;
      const distance = STEP * medium.density[centre];
      const longitudinal = incoming * releaseFraction(2.7, distance);
      remaining -= longitudinal;
      const scale = cell => method === 'anisotropic' ? medium.density[cell] : 1;
      const half = STEP * scale(centre) / 2;
      const tail = 0.5 * Math.exp(-half / width);
      const centreScore = longitudinal * (1 - 2 * tail);
      deposit(centre, centreScore, depth - z);
      let leftTail = tail;
      let rightTail = tail;
      for (const side of [-1, 1]) {
        let survival = tail;
        for (let target = x + side; target >= 0 && target < NX; target += side) {
          const cell = index(target, depth);
          const removed = survival * releaseFraction(1 / width, STEP * scale(cell));
          deposit(cell, longitudinal * removed, depth - z);
          survival -= removed;
        }
        lateralEscape += longitudinal * survival;
        if (side < 0) leftTail = survival;
        else rightTail = survival;
      }
      if (inspect) {
        const lateralDistance = side => [1, 2, 3].reduce((distance, offset) => {
          const col = x + side * offset;
          return onGrid(col, depth) ? distance + STEP * scale(index(col, depth)) : distance;
        }, 0);
        inspect({ x, z: depth, incoming, distance, width, released: longitudinal,
          outgoing: remaining, centre: centreScore, left: longitudinal * (tail - leftTail),
          right: longitudinal * (tail - rightTail), escaped: longitudinal * (leftTail + rightTail),
          leftCm: lateralDistance(-1), rightCm: lateralDistance(1) });
      }
    }
    return remaining + lateralEscape;
  }

  function coneDeposit(medium, x, z, energy, deposit, tracks, inspect) {
    let escaped = 0;
    DIRECTIONS.forEach(([dx, dz], direction) => {
      const share = CONE_FRACTIONS[direction];
      let remaining = energy * share;
      const track = tracks ? [{ x, z, tick: 0, state: ELECTRON }] : undefined;
      for (let step = 0, col = x, depth = z; onGrid(col, depth); step++, col += dx, depth += dz) {
        const cell = index(col, depth);
        const fraction = step === 0 ? 0.5 : 1;
        const radiological = HOP[direction] * medium.density[cell] * fraction;
        const coefficient = direction === 0 ? 1.65 : 2.1;
        const incoming = remaining;
        const removed = incoming * releaseFraction(coefficient, radiological);
        deposit(cell, removed, step);
        remaining -= removed;
        if (track && step > 0) track.push({ x: col, z: depth, tick: step, state: ELECTRON });
        if (inspect) inspect(step, { x: col, z: depth, direction, fraction: share,
          distance: radiological, coefficient, incoming, scored: removed, outgoing: remaining });
      }
      tracks?.push(track);
      escaped += remaining;
    });
    return escaped;
  }

  function kernelSolver(medium, method, { released, exited }) {
    const deposited = array();
    let escaped = exited;
    const record = (cell, energy) => { deposited[cell] += energy; };
    for (let cell = 0; cell < SIZE; cell++) {
      if (!released[cell]) continue;
      const x = cell % NX;
      const z = Math.floor(cell / NX);
      if (method === 'cone') escaped += coneDeposit(medium, x, z, released[cell], record);
      else escaped += pencilDeposit(medium, method, x, z, released[cell], record);
    }
    return { deposited, escaped, remaining: 0 };
  }

  function transitionTables(medium) {
    // Three alternatives for a photon hop: uncollided, scattered low group, electron.
    // For an electron hop, score continuous loss and split residual energy in angle.
    const tables = MATERIALS.map(material => DIRECTIONS.map((_, direction) => {
      const step = HOP[direction];
      return [
        releaseFraction(material.high, step), releaseFraction(material.low, step),
        releaseFraction(material.loss, step), material.transfer,
      ];
    }));
    const next = new Int32Array(SIZE * 8).fill(-1);
    for (let cell = 0; cell < SIZE; cell++) {
      const x = cell % NX;
      const z = Math.floor(cell / NX);
      DIRECTIONS.forEach(([dx, dz], direction) => {
        if (onGrid(x + dx, z + dz)) next[cell * 8 + direction] = index(x + dx, z + dz);
      });
    }
    return { tables, next, material: medium.material };
  }

  function deterministic(transport, input, diagnostic) {
    const deposited = array();
    let escaped = 0;
    let current = new Float64Array(SIZE * 24);
    let next = new Float64Array(current.length);
    let active = [];
    let nextActive = [];
    const stateIndex = (cell, state, direction) => (cell * 3 + state) * 8 + direction;
    for (const [cell, energy] of input) {
      const slot = stateIndex(cell, HIGH, 0);
      current[slot] = energy;
      active.push(slot);
    }
    let cell;
    let branchTrace;
    let sweep;
    const send = (energy, state, direction) => {
      if (energy === 0) return;
      const dest = transport.next[cell * 8 + direction];
      branchTrace?.push({ energy, state, direction, x: dest < 0 ? null : dest % NX, z: dest < 0 ? null : Math.floor(dest / NX) });
      if (dest < 0) {
        escaped += energy;
        return;
      }
      if (sweep) sweep.arrivals++;
      const slot = stateIndex(dest, state, direction);
      if (next[slot] === 0) nextActive.push(slot);
      next[slot] += energy;
    };
    for (let tick = 0; tick < MAX_STEPS && active.length; tick++) {
      const arrows = [];
      const strongest = diagnostic ? active.reduce((largest, slot) => current[slot] > current[largest] ? slot : largest) : -1;
      sweep = diagnostic ? { frameScored: 0, states: active.length, nextStates: 0, arrivals: 0 } : undefined;
      const escapedBefore = escaped;
      for (const slot of active) {
        const energy = current[slot];
        current[slot] = 0;
        cell = Math.floor(slot / 24);
        const state = Math.floor(slot / 8) % 3;
        const direction = slot % 8;
        const probabilities = transport.tables[transport.material[cell]][direction];
        const left = (direction + 7) % 8;
        const right = (direction + 1) % 8;
        branchTrace = slot === strongest ? [] : undefined;
        if (branchTrace) Object.assign(sweep, { x: cell % NX, z: Math.floor(cell / NX), state, direction,
          incoming: energy, probability: probabilities[state], branches: branchTrace, scored: 0 });
        if (diagnostic && energy >= (state === ELECTRON ? 0.0005 : 0.002)) {
          const x = cell % NX;
          const z = Math.floor(cell / NX);
          const [dx, dz] = DIRECTIONS[direction];
          arrows.push([{ x, z, tick, state }, { x: x + dx, z: z + dz, tick, state }]);
        }
        if (state === ELECTRON) {
          const loss = energy * probabilities[ELECTRON];
          deposited[cell] += loss;
          if (sweep) sweep.frameScored += loss;
          if (branchTrace) sweep.scored = loss;
          const residual = energy - loss;
          send(residual * 0.70, ELECTRON, direction);
          send(residual * 0.15, ELECTRON, left);
          send(residual * 0.15, ELECTRON, right);
        } else {
          const collision = energy * probabilities[state];
          const transferred = state === LOW ? collision : collision * probabilities[3];
          const scattered = collision - transferred;
          send(energy - collision, state, direction);
          send(scattered * 0.5, LOW, left);
          send(scattered * 0.5, LOW, right);
          send(transferred * 0.5, ELECTRON, direction);
          send(transferred * 0.25, ELECTRON, left);
          send(transferred * 0.25, ELECTRON, right);
        }
      }
      if (diagnostic) {
        sweep.nextStates = nextActive.length;
        sweep.escaped = escaped - escapedBefore;
        diagnostic(deposited, arrows, sweep);
      }
      [current, next] = [next, current];
      [active, nextActive] = [nextActive, active];
      nextActive.length = 0;
    }
    return { deposited, escaped, remaining: sum(current) };
  }

  function random(seed) {
    let value = seed >>> 0;
    return () => {
      value = (value + 0x6d2b79f5) >>> 0;
      let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
    };
  }

  function history(transport, rng, cell, energy, deposited, diagnostic) {
    let state = HIGH;
    let direction = 0;
    for (let tick = 0; tick < MAX_STEPS; tick++) {
      const probabilities = transport.tables[transport.material[cell]][direction];
      const enteringState = state;
      const enteringDirection = direction;
      const incoming = energy;
      const probability = probabilities[state];
      let draw, routeDraw, turnDraw;
      let loss = 0;
      if (state === ELECTRON) {
        loss = energy * probability;
        deposited[cell] += loss;
        energy -= loss;
        turnDraw = rng();
        direction = (direction + (turnDraw < 0.15 ? 7 : turnDraw < 0.30 ? 1 : 0)) % 8;
      } else if ((draw = rng()) < probability) {
        if (state === LOW || (routeDraw = rng()) < probabilities[3]) {
          state = ELECTRON;
          turnDraw = rng();
          direction = (direction + (turnDraw < 0.25 ? 7 : turnDraw < 0.50 ? 1 : 0)) % 8;
        } else {
          state = LOW;
          turnDraw = rng();
          direction = (direction + (turnDraw < 0.5 ? 7 : 1)) % 8;
        }
      }
      const next = transport.next[cell * 8 + direction];
      if (diagnostic) {
        const point = { x: cell % NX, z: Math.floor(cell / NX), tick, state: enteringState };
        diagnostic(deposited, point, { ...point, direction: enteringDirection, nextState: state,
          nextDirection: direction, next, probability, draw, routeDraw, routeThreshold: probabilities[3],
          turnDraw, incoming, scored: loss, frameScored: loss, outgoing: energy });
      }
      cell = next;
      if (cell < 0) return { escaped: energy, remaining: 0 };
    }
    return { escaped: 0, remaining: energy };
  }

  function monteCarlo(transport, beam, histories, seed) {
    const deposited = array();
    let escaped = 0;
    let remaining = 0;
    const rng = random(seed + beam * 7919);
    for (let i = 0; i < histories; i++) {
      const x = beamletStart(beam) + Math.floor(rng() * WIDTH);
      const tally = history(transport, rng, index(x, 0), 1 / histories, deposited);
      escaped += tally.escaped;
      remaining += tally.remaining;
    }
    return { deposited, escaped, remaining };
  }

  const transportByPhantom = new WeakMap();
  function transportFor(medium) {
    if (!transportByPhantom.has(medium)) transportByPhantom.set(medium, transitionTables(medium));
    return transportByPhantom.get(medium);
  }

  /** Calculate synthetic field energy and dose using cached unit beamlet responses. */
  function calculate(medium, method, weights, { histories = 1800, seed = 2026 } = {}, cache = new Map()) {
    const key = [medium.which, method, method === 'monteCarlo' ? `${histories}:${seed}` : ''].join('/');
    if (!cache.has(key)) cache.set(key, []);
    const basis = cache.get(key);
    const deposited = array();
    const primary = array();
    const released = array();
    let escaped = 0;
    let remaining = 0;
    weights.forEach((weight, beam) => {
      if (weight === 0) return;
      if (!basis[beam]) {
        const ray = primaryRay(medium, beam);
        let tally;
        if (method === 'discrete') {
          const entries = Array.from({ length: WIDTH }, (_, i) => [beamletStart(beam) + i, 1 / WIDTH]);
          tally = deterministic(transportFor(medium), entries);
        } else if (method === 'monteCarlo') {
          tally = monteCarlo(transportFor(medium), beam, histories, seed);
        } else {
          tally = kernelSolver(medium, method, ray);
        }
        basis[beam] = { ...ray, ...tally };
      }
      const tally = basis[beam];
      for (let cell = 0; cell < SIZE; cell++) {
        deposited[cell] += weight * tally.deposited[cell];
        primary[cell] += weight * tally.primary[cell];
        released[cell] += weight * tally.released[cell];
      }
      escaped += weight * tally.escaped;
      remaining += weight * tally.remaining;
    });
    return { deposited, primary, released, escaped, remaining, dose: doseOf(medium, deposited) };
  }

  /** Convert deposited energy to the lab's arbitrary mass-normalised dose. */
  function doseOf(medium, deposited) {
    return deposited.map((energy, cell) => energy / (medium.density[cell] * STEP ** 2));
  }

  /** Build teaching frames and tracks for a unit probe at the selected position. */
  function probe(medium, method, beam, depth, seed) {
    const x = beamletStart(beam) + Math.floor(WIDTH / 2);
    const z = depth;
    const origin = index(x, z);
    const frames = [];
    const tracks = [];
    const steps = [];
    if (method === 'discrete') {
      deterministic(transportFor(medium), [[origin, 1]], (deposited, arrows, sweep) => {
        frames.push(deposited.slice());
        tracks.push(...arrows);
        steps.push(sweep);
      });
    } else if (method === 'monteCarlo') {
      const rng = random(seed);
      // Find a depositing example for the walkthrough. Full-dose histories include all escapes.
      for (let attempt = 0; attempt < 64; attempt++) {
        frames.length = 0;
        steps.length = 0;
        const track = [];
        const deposited = array();
        history(transportFor(medium), rng, origin, 1, deposited, (values, point, step) => {
          frames.push(values.slice());
          track.push(point);
          steps.push(step);
        });
        if (sum(deposited) > 0 || attempt === 63) {
          tracks.push(track);
          break;
        }
      }
    } else {
      const increments = [];
      const score = (cell, energy, tick) => {
        increments[tick] ??= array();
        increments[tick][cell] += energy;
      };
      if (method === 'cone') coneDeposit(medium, x, z, 1, score, tracks, (tick, ray) => {
        steps[tick] ??= [];
        steps[tick].push(ray);
      });
      else {
        pencilDeposit(medium, method, x, z, 1, score, step => steps.push(step));
        tracks.push(Array.from({ length: NZ - z }, (_, tick) => ({ x, z: z + tick, tick, state: ELECTRON })));
      }
      const deposited = array();
      for (const increment of increments) {
        increment.forEach((value, cell) => { deposited[cell] += value; });
        frames.push(deposited.slice());
      }
    }
    return { frames, tracks, steps, x, z };
  }

  return { NX, NZ, STEP, BEAMLETS, WIDTH, METHODS, MATERIALS, DELIVERY, beamletStart, phantom, fluence, calculate, doseOf, probe };
})();

if (typeof module === 'object') module.exports = TransportLab;
