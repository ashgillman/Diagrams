'use strict';

const physics = TransportLab;
const { NX, NZ, STEP, WIDTH, BEAMLETS, METHODS, MATERIALS } = physics;
const el = id => document.getElementById(id);
const phases = [...document.querySelectorAll('[data-phase]')];
const colors = { a: '#1d1d1d', b: '#385b73', ochre: '#875c1b', lines: '#bbb', text: '#383838' };
const materialColors = [[250, 250, 250], [237, 240, 237], [240, 234, 230]];
const palette = [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]];
const stageText = [
  'The aperture opens a contiguous subset of the 11 incident beamlets. The bars show fluence accumulated across apertures.',
  'Trace the uncollided primary along each column. The heatmap shows energy entering each cell before the next attenuation step.',
  'Follow a unit input from the crosshair. Each panel scales its own deposited-energy map to its final probe maximum.',
  'Watch the current aperture contribute dose. Both maps use the same scale, fixed to the larger completed-field maximum.',
];
const descriptions = {
  pencil: 'Shared centreline release and depth spread, followed by the same water lateral kernel on both sides of the ray.',
  anisotropic: 'Shared centreline release and depth spread, then separate left and right density-scaled lateral kernels.',
  cone: 'Released energy is divided into eight sectors. Each sector deposits along its representative ray as radiological distance grows.',
  discrete: 'Each sweep transfers fractional energy between cells, directions and particle groups before tallying electron losses.',
  monteCarlo: 'Photon and electron histories sample the same cell-to-cell transitions as deterministic transport.',
};
const probeDescriptions = {
  ...descriptions,
  discrete: 'Fractional energy moves among cells, directions and states. Ochre ticks mark the stronger electron states in the current sweep.',
  monteCarlo: 'One depositing sample history. Black marks the high photon group, blue the lower photon group, and ochre the electron state.',
};
const durations = [4200, 2800, 5700, 6900];
const box = { x: 50, y: 54, w: 396, h: 352 };
const raster = document.createElement('canvas');
raster.width = NX;
raster.height = NZ;
const rasterContext = raster.getContext('2d');
const rasterImage = rasterContext.createImageData(NX, NZ);
const phantoms = new Map(['water', 'slab', 'edge', 'bone'].map(name => [name, physics.phantom(name)]));
const cache = new Map();
let probeCache = new Map();
let segments = [];
let segmentControls = [];
let seed = 2026;
let phase = 3;
let progress = 1;
let playing = false;
let lastTime;
let frame;
let pixel;

const loadOptions = (select, entries) => {
  select.replaceChildren(...entries.map(([value, label]) => new Option(label, value)));
};
const beamOptions = Array.from({ length: BEAMLETS }, (_, i) => [i, i + 1]);
const beamSelect = el('beam-select');
const topBeamSelect = el('beam-select-top');
for (const select of [beamSelect, topBeamSelect]) loadOptions(select, beamOptions);
beamSelect.value = 5;
const sides = [
  { id: 'left', color: colors.a, select: el('method-left'), canvas: el('map-left'), caption: el('caption-left') },
  { id: 'right', color: colors.b, select: el('method-right'), canvas: el('map-right'), caption: el('caption-right') },
];
for (const side of sides) loadOptions(side.select, Object.entries(METHODS));
sides[0].select.value = 'pencil';
sides[1].select.value = 'cone';

const beamButtons = beamOptions.map(([beam, label]) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', () => selectBeam(beam));
  el('beamlets').append(button);
  return button;
});

function selectBeam(beam) {
  beamSelect.value = beam;
  pixel = undefined;
  redraw();
}

function buildApertures() {
  segments = physics.DELIVERY[el('delivery').value].map(segment => ({ ...segment }));
  el('segments').replaceChildren();
  segmentControls = segments.map((segment, i) => {
    const row = document.createElement('div');
    row.className = 'segment';
    const title = document.createElement('span');
    title.textContent = `Aperture ${i + 1}`;
    row.append(title);
    const endpoints = {};
    for (const end of ['left', 'right']) {
      const label = document.createElement('label');
      label.textContent = end === 'left' ? 'First' : 'Last';
      const select = document.createElement('select');
      select.setAttribute('aria-label', `Aperture ${i + 1} ${end === 'left' ? 'first' : 'last'} beamlet`);
      loadOptions(select, beamOptions);
      select.value = segment[end];
      select.addEventListener('change', () => {
        segment[end] = Number(select.value);
        if (el('delivery').value === 'narrow') segment.right = segment.left;
        else if (segment.left > segment.right) segment[end === 'left' ? 'right' : 'left'] = segment[end];
        endpoints.left.value = segment.left;
        endpoints.right.value = segment.right;
        redraw();
      });
      endpoints[end] = select;
      label.append(select);
      row.append(label);
    }
    endpoints.right.disabled = el('delivery').value === 'narrow';
    const label = document.createElement('label');
    label.textContent = 'Weight';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = 0;
    slider.max = 1.5;
    slider.step = 0.05;
    slider.value = segment.weight;
    slider.setAttribute('aria-label', `Aperture ${i + 1} weight`);
    const value = document.createElement('output');
    value.textContent = segment.weight.toFixed(2);
    slider.addEventListener('input', () => {
      segment.weight = Number(slider.value);
      value.textContent = segment.weight.toFixed(2);
      redraw();
    });
    label.append(slider, value);
    row.append(label);
    el('segments').append(row);
    return row;
  });
}

const peak = values => values.reduce((high, value) => Math.max(high, value), 0);
const sum = values => values.reduce((total, value) => total + value, 0);
const fmt = (value, digits = 3) => value.toLocaleString('en-AU', { maximumFractionDigits: digits });
const lateral = col => ((col + 0.5) * STEP - NX * STEP / 2).toFixed(2);
const toX = col => box.x + (col + 0.5) / NX * box.w;
const toY = depth => box.y + (depth + 0.5) / NZ * box.h;

function heatColor(value) {
  const paletteIndex = Math.min(value, 1) * (palette.length - 1);
  const a = Math.min(Math.floor(paletteIndex), palette.length - 2);
  const fraction = paletteIndex - a;
  return palette[a].map((channel, i) => channel + fraction * (palette[a + 1][i] - channel));
}

function rasterize(context, medium, data, maximum, throughDepth) {
  const image = rasterImage.data;
  for (let cell = 0; cell < NX * NZ; cell++) {
    const material = materialColors[medium.material[cell]];
    const value = Math.floor(cell / NX) <= throughDepth && maximum > 0 ? data?.[cell] / maximum || 0 : 0;
    const alpha = Math.min(1, Math.sqrt(Math.max(0, value)) * 1.15);
    const heat = value > 0 ? heatColor(value) : material;
    for (let channel = 0; channel < 3; channel++) image[cell * 4 + channel] = (1 - alpha) * material[channel] + alpha * heat[channel];
    image[cell * 4 + 3] = 255;
  }
  rasterContext.putImageData(rasterImage, 0, 0);
  context.imageSmoothingEnabled = false;
  context.drawImage(raster, box.x, box.y, box.w, box.h);
  context.beginPath();
  const dx = box.w / NX;
  const dz = box.h / NZ;
  for (let z = 0; z < NZ; z++) {
    for (let x = 0; x < NX; x++) {
      const i = z * NX + x;
      if (x > 0 && medium.material[i] !== medium.material[i - 1]) {
        context.moveTo(box.x + x * dx, box.y + z * dz);
        context.lineTo(box.x + x * dx, box.y + (z + 1) * dz);
      }
      if (z > 0 && medium.material[i] !== medium.material[i - NX]) {
        context.moveTo(box.x + x * dx, box.y + z * dz);
        context.lineTo(box.x + (x + 1) * dx, box.y + z * dz);
      }
    }
  }
  mapStroke(context, '#777', 0.8);
}

function mapStroke(context, color, width) {
  context.strokeStyle = '#fff';
  context.lineWidth = width + 1.4;
  context.stroke();
  context.strokeStyle = color;
  context.lineWidth = width;
  context.stroke();
}

function mapAxes(context) {
  context.strokeStyle = colors.lines;
  context.lineWidth = 1;
  context.strokeRect(box.x, box.y, box.w, box.h);
  context.font = '12px system-ui';
  context.fillStyle = colors.text;
  for (const depth of [0, 4, 8, 12, 16]) {
    context.textAlign = 'right';
    context.fillText(depth, box.x - 6, box.y + box.h * depth / 16 + 4);
  }
  context.textAlign = 'center';
  for (const x of [-8, -4, 0, 4, 8]) {
    context.fillText(x, box.x + (x + 9) * box.w / 18, box.y + box.h + 15);
  }
  context.fillText('Lateral position (cm)', box.x + box.w / 2, box.y + box.h + 28);
  context.save();
  context.translate(15, box.y + box.h / 2);
  context.rotate(-Math.PI / 2);
  context.fillText('Depth (cm)', 0, 0);
  context.restore();
}

function rayGuide(context, method, probe, frameIndex) {
  const stateColors = [colors.a, colors.b, colors.ochre];
  for (const track of probe.tracks) {
    for (let i = 1; i < track.length; i++) {
      const point = track[i];
      if (point.tick > frameIndex || (method === 'discrete' && point.tick !== frameIndex)) continue;
      const previous = track[i - 1];
      context.beginPath();
      context.moveTo(toX(previous.x), toY(previous.z));
      context.lineTo(toX(point.x), toY(point.z));
      mapStroke(context, stateColors[point.state], method === 'monteCarlo' ? 2 : 1.15);
    }
  }
  if (method === 'monteCarlo') {
    const current = probe.tracks[0][frameIndex];
    context.fillStyle = stateColors[current.state];
    context.beginPath();
    context.arc(toX(current.x), toY(current.z), 3.7, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = '#fff';
    context.lineWidth = 1;
    context.stroke();
  }
  const x = toX(probe.x);
  const y = toY(probe.z);
  context.beginPath();
  context.moveTo(x - 5, y); context.lineTo(x + 5, y);
  context.moveTo(x, y - 5); context.lineTo(x, y + 5);
  mapStroke(context, colors.a, 1);
}

function drawMap(side, medium, beam, depth, weights, active, model, max, probe) {
  const { canvas } = side;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  const frameIndex = probe ? Math.floor(progress * (probe.frames.length - 1)) : 0;
  const data = [null, model?.[el('primary-map').value], probe?.frames[frameIndex], model?.dose][phase];
  rasterize(context, medium, data, max, phase === 1 ? Math.floor(progress * NZ) - 1 : NZ);

  for (let i = 0; i < BEAMLETS; i++) {
    const x = toX(physics.beamletStart(i)) - box.w / NX / 2;
    const width = WIDTH * box.w / NX;
    if (active && i >= active.left && i <= active.right && (el('scope').value === 'field' || i === beam)) {
      const ray = x + width / 2;
      const end = phase === 0 ? 23 + 28 * ((progress * segments.length) % 1) : 51;
      context.strokeStyle = colors.ochre;
      context.lineWidth = 1.5;
      context.beginPath();
      context.moveTo(ray, 24); context.lineTo(ray, end);
      context.lineTo(ray - 2.5, end - 3.5); context.moveTo(ray, end); context.lineTo(ray + 2.5, end - 3.5);
      context.stroke();
    }
    context.fillStyle = weights[i] > 0 ? '#8499a8' : '#e3e3e3';
    context.fillRect(x + 1, box.y - 8, width - 2, 7);
    if (i === beam) {
      context.strokeStyle = side.color;
      context.lineWidth = 1.5;
      context.strokeRect(x + 1, box.y - 10, width - 2, 9);
    }
    context.textAlign = 'center';
    context.font = '11px system-ui';
    context.fillStyle = colors.text;
    context.fillText(i + 1, x + width / 2, 18);
  }

  context.save();
  context.beginPath();
  context.rect(box.x, box.y, box.w, box.h);
  context.clip();
  if (phase === 2) rayGuide(context, side.select.value, probe, frameIndex);
  if (phase === 3) {
    context.setLineDash([5, 5]);
    context.beginPath();
    context.moveTo(box.x, toY(depth));
    context.lineTo(box.x + box.w, toY(depth));
    mapStroke(context, '#555', 0.85);
  }
  context.restore();
  mapAxes(context);
}

function drawInspection(medium, method, probe, tick, point, direction) {
  const canvas = el('walk-map');
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  rasterize(context, medium, probe.frames[tick], peak(probe.frames.at(-1)), NZ);
  context.save();
  context.beginPath();
  context.rect(box.x, box.y, box.w, box.h);
  context.clip();
  rayGuide(context, method, probe, tick);
  if (method === 'cone') {
    context.beginPath();
    for (const [i, step] of probe.tracks[direction].slice(0, tick + 1).entries()) {
      if (i === 0) context.moveTo(toX(step.x), toY(step.z));
      else context.lineTo(toX(step.x), toY(step.z));
    }
    mapStroke(context, colors.ochre, 2);
  }
  if (method === 'pencil' || method === 'anisotropic') {
    context.setLineDash([4, 4]);
    context.beginPath();
    context.moveTo(box.x, toY(point.z));
    context.lineTo(box.x + box.w, toY(point.z));
    mapStroke(context, colors.ochre, 0.85);
    context.setLineDash([]);
  }
  if (point) {
    context.beginPath();
    context.rect(toX(point.x) - 4, toY(point.z) - 4, 8, 8);
    mapStroke(context, colors.ochre, 1.6);
  }
  context.restore();
  mapAxes(context);
}

function drawProfile(results, maximum, depth) {
  const canvas = el('profile');
  const ctx = canvas.getContext('2d');
  const left = 53, right = 610, top = 15, bottom = 175;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = '13px system-ui';
  ctx.fillStyle = colors.text;
  ctx.strokeStyle = colors.lines;
  for (let i = 0; i <= 4; i++) {
    const y = bottom - (bottom - top) * i / 4;
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(fmt(maximum * i / 4, 2), left - 7, y + 4);
  }
  ctx.textAlign = 'center';
  for (const offset of [-8, -4, 0, 4, 8]) ctx.fillText(offset, left + (offset + 9) * (right - left) / 18, bottom + 19);
  ctx.fillText('Lateral position (cm)', (left + right) / 2, bottom + 39);
  results.forEach((model, i) => {
    ctx.strokeStyle = sides[i].color;
    ctx.lineWidth = 2.1;
    ctx.setLineDash(i === 1 ? [5, 3] : []);
    ctx.beginPath();
    for (let x = 0; x < NX; x++) {
      const fraction = maximum ? model.dose[depth * NX + x] / maximum : 0;
      const px = left + (x + 0.5) * (right - left) / NX;
      const py = bottom - fraction * (bottom - top);
      if (x === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  });
  ctx.setLineDash([]);
}

function resetSamplingCache() {
  for (const key of cache.keys()) if (key.includes('/monteCarlo/')) cache.delete(key);
  probeCache.clear();
}

function getProbe(medium, method, beam, depth, sampleSeed) {
  const key = [medium.which, method, beam, depth, sampleSeed].join('/');
  if (!probeCache.has(key)) {
    if (probeCache.size >= 8) probeCache.delete(probeCache.keys().next().value);
    probeCache.set(key, physics.probe(medium, method, beam, depth, sampleSeed));
  }
  return probeCache.get(key);
}

const walkthrough = createWalkthrough(physics, {
  getProbe,
  draw: drawInspection,
  setBeam: selectBeam,
  setDepth(depth) {
    el('depth').value = depth;
    pixel = undefined;
    redraw();
  },
});

function redraw() {
  const med = phantoms.get(el('phantom').value);
  const beam = Number(beamSelect.value);
  topBeamSelect.value = beam;
  const depth = Number(el('depth').value);
  const scope = values => el('scope').value === 'single' ? values.map((value, i) => i === beam ? value : 0) : values;
  const options = { histories: Number(el('histories').value), seed };
  const finalWeights = scope(physics.fluence(segments, segments.length));
  const deliveryProgress = phase === 0 || phase === 3 ? progress * segments.length : segments.length;
  const weights = scope(physics.fluence(segments, deliveryProgress));
  const activeIndex = (phase === 0 || phase === 3) && progress < 1 ? Math.floor(deliveryProgress) : -1;
  const active = segments[activeIndex];
  const methods = sides.map(side => side.select.value);
  const calculate = (method, values) => physics.calculate(med, method, values, options, cache);
  const final = methods.map(method => calculate(method, finalWeights));
  const current = phase === 3 && progress < 1 ? methods.map(method => calculate(method, weights)) : final;
  const finalPeak = Math.max(...final.map(model => peak(model.dose)));
  const releaseShown = el('primary-map').value === 'released';
  const primaryPeak = peak(final[0][el('primary-map').value]);

  sides.forEach((side, i) => {
    const method = methods[i];
    let probe;
    let maximum = phase === 1 ? primaryPeak : finalPeak;
    if (phase === 2) {
      probe = getProbe(med, method, beam, depth, seed);
      maximum = peak(probe.frames.at(-1));
    }
    drawMap(side, med, beam, depth, weights, active, current[i], maximum, probe);
    if (phase === 0) side.caption.textContent = 'Beamlet footprints at the entrance plane. Ochre arrows mark the open beamlets.';
    if (phase === 1) side.caption.textContent = releaseShown
      ? 'The energy removed from the high photon group becomes the kernel input. It includes energy that could continue in scattered photons.'
      : 'Both methods show the same reference for uncollided primary energy. The map excludes scattered photons and electrons.';
    if (phase === 2) {
      const source = ['discrete', 'monteCarlo'].includes(method) ? 'Unit photon-group input.' : 'Unit release site.';
      const detail = maximum ? probeDescriptions[method] : 'The probe scored no energy inside the phantom from this origin.';
      side.caption.textContent = `${source} ${detail}`;
    }
    if (phase === 3) side.caption.textContent = `${descriptions[method]} ${method === 'monteCarlo' ? `Dose map uses ${fmt(options.histories)} histories per active beamlet.` : ''}`;
  });

  const maxFluence = peak(finalWeights);
  beamButtons.forEach((button, i) => {
    button.style.setProperty('--fill', `${maxFluence ? 100 * weights[i] / maxFluence : 0}%`);
    button.setAttribute('aria-pressed', String(i === beam));
    button.setAttribute('aria-label', `Beamlet ${i + 1}, accumulated weight ${fmt(weights[i], 2)}`);
    button.dataset.open = String(Boolean(active && i >= active.left && i <= active.right));
  });
  const centre = (physics.beamletStart(beam) + WIDTH / 2) * STEP - NX * STEP / 2;
  el('beam-detail').textContent = `Beamlet ${beam + 1} · centre ${fmt(centre)} cm · width ${fmt(WIDTH * STEP)} cm · direction 0° from depth axis · weight ${fmt(weights[beam], 2)} / ${fmt(finalWeights[beam], 2)}`;
  segmentControls.forEach((row, i) => { row.dataset.active = String(i === activeIndex); });
  const depthCm = ((depth + 0.5) * STEP).toFixed(2);
  el('depth-value').textContent = `${depthCm} cm`;
  el('seed-value').textContent = `Seed ${seed}`;
  el('primary-control').hidden = phase !== 1;
  el('stage-description').textContent = phase === 1 && releaseShown
    ? 'Follow the energy removed from the uncollided primary in each cell, before the model redistributes that energy.'
    : stageText[phase];
  el('progress').value = Math.round(progress * 1000);
  el('progress-value').textContent = `${Math.round(progress * 100)}%`;
  el('play').textContent = playing ? 'Pause' : 'Play walkthrough';
  phases.forEach((button, i) => button.setAttribute('aria-pressed', String(i === phase)));

  el('material-legend').replaceChildren(...[...new Set(med.material)].map(id => {
    const label = document.createElement('span');
    const patch = document.createElement('span');
    patch.className = 'swatch';
    patch.style.background = `rgb(${materialColors[id].join(',')})`;
    label.append(patch, `${MATERIALS[id].name} (${MATERIALS[id].density.toFixed(2)} g/cm³)`);
    return label;
  }));
  el('scale-legend').hidden = phase === 0;
  el('scale-start').textContent = '0';
  el('scale-end').textContent = phase === 2 ? 'panel peak' : fmt(phase === 1 ? primaryPeak : finalPeak, 3);
  el('scale-unit').textContent = ['', releaseShown ? 'Released energy / cell' : 'Primary energy / cell', 'Deposited energy / cell', 'Dose (arb. units)'][phase];
  el('profile-description').textContent = `Depth ${depthCm} cm · ${phase === 3 ? 'current' : 'completed'} dose in arbitrary units · A solid, B dashed`;
  drawProfile(current, finalPeak, depth);
  const col = pixel ?? physics.beamletStart(beam) + Math.floor(WIDTH / 2);
  el('pixel').textContent = `Cell at x ${lateral(col)} cm · ${MATERIALS[med.material[depth * NX + col]].name} · A ${fmt(current[0].dose[depth * NX + col])} · B ${fmt(current[1].dose[depth * NX + col])}`;
  const energetics = current.map((model, i) => `${i ? 'B' : 'A'} ${fmt(sum(model.deposited), 2)} deposited + ${fmt(model.escaped, 2)} escaped${model.remaining > 0.005 ? ` + ${fmt(model.remaining, 3)} remaining` : ''}`);
  el('balance').textContent = `${fmt(sum(phase === 3 ? weights : finalWeights), 2)} incident energy units · ${energetics.join(' · ')}`;
  walkthrough.update(med, beam, depth, seed);
}

function animate(time) {
  if (!playing) return;
  lastTime ??= time;
  const elapsed = time - lastTime;
  if (elapsed >= 32) {
    lastTime = time;
    progress = Math.min(1, progress + Math.min(elapsed, 100) / durations[phase]);
    redraw();
    if (progress === 1 && phase < 3) {
      phase++;
      progress = 0;
    } else if (progress === 1) {
      playing = false;
      redraw();
      return;
    }
  }
  frame = requestAnimationFrame(animate);
}

function pause() {
  playing = false;
  cancelAnimationFrame(frame);
  lastTime = undefined;
}

el('play').addEventListener('click', () => {
  if (playing) pause();
  else {
    if (progress === 1) {
      phase = 0;
      progress = 0;
    }
    playing = true;
    frame = requestAnimationFrame(animate);
  }
  redraw();
});
el('progress').addEventListener('input', event => { pause(); progress = Number(event.target.value) / 1000; redraw(); });
phases.forEach(button => button.addEventListener('click', () => {
  pause();
  phase = Number(button.dataset.phase);
  progress = phase === 0 ? 0 : 1;
  redraw();
}));
el('delivery').addEventListener('change', () => { buildApertures(); redraw(); });
for (const select of [beamSelect, topBeamSelect]) {
  select.addEventListener('change', event => selectBeam(Number(event.target.value)));
}
el('histories').addEventListener('change', () => { resetSamplingCache(); redraw(); });
el('seed').addEventListener('click', () => { seed++; resetSamplingCache(); redraw(); });
for (const control of [el('phantom'), el('scope'), el('primary-map'), ...sides.map(side => side.select)]) control.addEventListener('change', redraw);
el('depth').addEventListener('input', () => { pixel = undefined; redraw(); });
for (const { canvas } of sides) {
  canvas.addEventListener('click', event => {
    const rect = canvas.getBoundingClientRect();
    const col = Math.floor(((event.clientX - rect.left) * canvas.width / rect.width - box.x) / box.w * NX);
    const row = Math.floor(((event.clientY - rect.top) * canvas.height / rect.height - box.y) / box.h * NZ);
    if (col < 0 || col >= NX || row < 0 || row >= NZ) return;
    pixel = col;
    el('depth').value = row;
    if (phase === 2) {
      const beam = Math.floor((col - physics.beamletStart(0)) / WIDTH);
      if (beam >= 0 && beam < BEAMLETS) beamSelect.value = beam;
    }
    redraw();
  });
}

buildApertures();
redraw();
