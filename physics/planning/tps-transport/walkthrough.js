'use strict';

const transportSequences = {
  pencil: [
    ['Start with primary release', 'A centreline photon calculation supplies removed primary energy in each cell. This probe starts with one unit of released energy at the marked cell.'],
    ['Feed a depth layer', 'Take a fraction 1 − exp(−2.7 sᵥ) of the energy still travelling down the centreline, where sᵥ is the cell’s density-scaled depth in cm. The rest advances to the next layer.'],
    ['Apply the water lateral kernel', 'Integrate an exponential tail across the finite bins on both sides. The distance for the lateral integration is geometric, giving the same spread on each side before clipping.'],
    ['Add the deposits', 'Add that layer’s deposits to the grid, carry the remaining centreline energy to the next layer, then repeat for all release sites. The lateral tails outside the phantom escape.'],
  ],
  anisotropic: [
    ['Start with primary release', 'The uncollided primary source and depth rule are shared with the fixed pencil. The unit probe isolates the response of one release site.'],
    ['Feed a depth layer', 'The centreline hands off 1 − exp(−2.7 sᵥ) of its remaining energy to each successive layer. The displayed width is the layer’s exponential lateral scale.'],
    ['Scale the two lateral paths', 'Advance to the left and right through the cells in the layer. The kernel sees each cell width multiplied by its relative density, so the two equal physical paths can have different scaled lengths.'],
    ['Integrate and add the bins', 'The difference in survival between bin edges gives its deposit. The two half-bin integrals give the centre score. The grid accumulates energy from all layers and release sites.'],
  ],
  cone: [
    ['Start at a point release', 'The probe represents one unit of energy removed from the primary at a point inside the phantom. The completed field repeats this calculation for all release cells.'],
    ['Split into angular shares', 'Collapse the angular shares onto eight rays. At frame 1 each ray starts with its allocated energy and deposits over half a hop inside the origin.'],
    ['Advance and deposit on a ray', 'A ray carries energy across each intersected cell. Deposit Eᵢₙ[1 − exp(−a sᵥ)] in that cell, with ray-dependent coefficient a and density-scaled step sᵥ. Select a ray to follow its accounting.'],
    ['Sum over sectors and origins', 'Add each ray’s deposit to the receiving cell. A ray leaving the grid takes its remaining energy with it. The final field superposes these kernels at every release site.'],
  ],
  discrete: [
    ['Seed the transport grid', 'Inject one unit into the high photon state in the forward direction. Every active entry is indexed by cell, particle group and direction.'],
    ['Route every fraction', 'A high photon state can survive, scatter into the low photon group or feed the electron state. The table traces each outgoing branch from the largest entering state in this sweep.'],
    ['Merge matching arrivals', 'Add arrivals addressed to the same destination cell, group and direction before the next sweep. The two counts expose how many routed contributions share those destinations.'],
    ['Tally electron loss', 'An electron deposits a fraction of its entering energy continuously within the cell. The rest advances into angular states. The readout distinguishes the largest entering state’s own deposit from the tally across the sweep.'],
  ],
  monteCarlo: [
    ['Launch a weighted packet', 'Start a high photon packet at the probe origin. This displayed example is selected to show a deposit when one is available. Full-field dose uses every sampled history.'],
    ['Draw and select an outcome', 'Compare the displayed uniform draw with the local interaction probability. On a high photon collision, a second draw chooses the lower photon group or the electron state. The angular draw then selects a direction.'],
    ['Follow and score the electron', 'The electron loses a fixed fraction of its entering energy in this cell. Sample the next direction, carry the rest forward and score the actual loss in the grid.'],
    ['Finish and average histories', 'Continue until the packet exits or reaches the hop limit. For the beamlet dose, start histories across its incident footprint and combine their scores at weight 1/N.'],
  ],
};

function createWalkthrough(physics, { getProbe, draw, setBeam, setDepth }) {
  const local = id => document.getElementById(`walk-${id}`);
  const directions = ['Forward (0°)', 'Forward right (45°)', 'Right (90°)', 'Back right (135°)',
    'Back (180°)', 'Back left (225°)', 'Left (270°)', 'Forward left (315°)'];
  const states = ['High photon', 'Low photon', 'Electron'];
  const selector = local('method');
  const frameControl = local('tick');
  const figure = local('figure');
  const highlight = local('highlight');
  const directionControl = local('direction');
  const beamControl = local('beam');
  const depthControl = local('depth');
  const number = value => value === 0 ? '0' : Math.abs(value) < 0.0001 ? value.toExponential(3) : String(Number(value.toPrecision(5)));
  const energy = value => `${number(value)} energy units`;
  const distance = value => `${number(value)} cm`;
  const position = ({ x, z }) => x === null ? 'Outside grid' : `x ${number((x + 0.5 - physics.NX / 2) * physics.STEP)} cm · depth ${number((z + 0.5) * physics.STEP)} cm`;
  const stepButtons = Array.from({ length: 4 }, (_, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.addEventListener('click', () => selectStory(index, true));
    local('steps').append(button);
    return button;
  });
  selector.replaceChildren(...Object.entries(physics.METHODS).map(([key, label]) => new Option(label, key)));
  selector.value = 'anisotropic';
  beamControl.replaceChildren(...Array.from({ length: physics.BEAMLETS }, (_, i) => new Option(i + 1, i)));
  directionControl.replaceChildren(...directions.map((label, i) => new Option(label, i)));
  let context;
  let probe;
  let story = 0;
  let tick = 0;
  let interval;

  function pauseTransport() {
    clearInterval(interval);
    interval = undefined;
    local('play').textContent = 'Play transport';
  }

  function chooseFrame(find, fallback = 0) {
    const match = probe.steps.findIndex(find);
    return match < 0 ? fallback : match;
  }

  function selectStory(next, scroll) {
    pauseTransport();
    story = next;
    const last = probe.steps.length - 1;
    const suggestions = {
      pencil: [0, 0, 0, last],
      anisotropic: [0, 0, chooseFrame(step => step.leftCm !== step.rightCm), last],
      cone: [0, 0, 1, last],
      discrete: [0, 0, chooseFrame(step => step.arrivals > step.nextStates),
        chooseFrame(step => step.state === 2, chooseFrame(step => step.frameScored > 0))],
      monteCarlo: [0, chooseFrame(step => step.draw < step.probability), chooseFrame(step => step.state === 2), last],
    };
    tick = Math.min(last, suggestions[selector.value][story]);
    highlight.style.left = `${(12 + story * 230) / 920 * 100}%`;
    const explanation = transportSequences[selector.value][story][1];
    local('explanation').textContent = explanation;
    stepButtons.forEach((button, i) => {
      button.textContent = `${i + 1}. ${transportSequences[selector.value][i][0]}`;
      button.setAttribute('aria-pressed', String(i === story));
    });
    if (scroll) {
      const viewport = local('scroll');
      const centre = (12 + story * 230 + 103) * figure.clientWidth / 920;
      viewport.scrollLeft = Math.max(0, centre - viewport.clientWidth / 2);
    }
    renderFrame();
  }

  function refresh(resetStory = false) {
    if (!context) return;
    pauseTransport();
    const method = selector.value;
    const asset = `figures/${method === 'monteCarlo' ? 'monte-carlo' : method}-sequence.svg`;
    figure.src = asset;
    figure.alt = `${physics.METHODS[method]} sequence. ${transportSequences[method].map(([title]) => title).join('; ')}.`;
    local('open-figure').href = asset;
    const { medium, beam, depth, seed } = context;
    beamControl.value = beam;
    depthControl.value = depth;
    local('depth-value').textContent = `${((depth + 0.5) * physics.STEP).toFixed(2)} cm`;
    probe = getProbe(medium, method, beam, depth, seed);
    frameControl.max = probe.steps.length - 1;
    local('direction-label').hidden = method !== 'cone';
    selectStory(resetStory ? 0 : story, resetStory);
  }

  function writeValues(rows) {
    local('values').replaceChildren(...rows.flatMap(([term, value]) => {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = term;
      dd.textContent = value;
      return [dt, dd];
    }));
  }

  function writeBranches(branches) {
    const region = local('branches');
    region.replaceChildren();
    if (!branches) return;
    const table = document.createElement('table');
    table.createCaption().textContent = 'Outgoing branches from the largest entering state';
    const row = table.createTHead().insertRow();
    for (const title of ['Group', 'Direction', 'Destination', 'Energy']) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = title;
      row.append(cell);
    }
    const body = table.createTBody();
    for (const branch of branches) {
      const cells = body.insertRow();
      [states[branch.state], directions[branch.direction], position(branch), number(branch.energy)].forEach(value => {
        cells.insertCell().textContent = value;
      });
    }
    region.append(table);
  }

  function renderFrame() {
    const method = selector.value;
    const current = probe.steps[tick];
    const direction = Number(directionControl.value);
    const point = method === 'cone' ? current.find(ray => ray.direction === direction) : current;
    let rows;
    if (method === 'cone') {
      const original = probe.steps[0].find(ray => ray.direction === direction);
      rows = [['Initial angular share', `${number(100 * original.fraction)}%`],
        ['This frame’s deposit over all rays', energy(current.reduce((sum, ray) => sum + ray.scored, 0))]];
      if (point) rows.push(['Density-scaled step', distance(point.distance)], ['Kernel coefficient', `${point.coefficient} cm⁻¹`],
        ['Ray energy entering', energy(point.incoming)], ['Cell deposit', energy(point.scored)], ['Ray energy leaving', energy(point.outgoing)]);
      else {
        const last = probe.steps[probe.tracks[direction].length - 1].find(ray => ray.direction === direction);
        rows.push(['Remaining ray energy at escape', energy(last.outgoing)]);
      }
    } else if (method === 'discrete') {
      rows = [['Dominant entering state', `${states[current.state]} · ${directions[current.direction]}`],
        ['Energy in that state', energy(current.incoming)],
        [current.state === 2 ? 'Local electron loss fraction' : 'Local photon interaction probability', number(current.probability)],
        ['Deposit from that state', energy(current.scored)],
        ['All states entering this sweep', current.states], ['In-grid arrivals → distinct next states', `${current.arrivals} → ${current.nextStates}`],
        ['Electron deposit over the sweep', energy(current.frameScored)], ['Escape over the sweep', energy(current.escaped)]];
    } else if (method === 'monteCarlo') {
      rows = [['Entering group and direction', `${states[current.state]} · ${directions[current.direction]}`],
        ['Entering packet energy', energy(current.incoming)]];
      if (current.draw !== undefined) rows.push(['Interaction draw / threshold', `${number(current.draw)} / ${number(current.probability)}`]);
      else rows.push(['Electron loss fraction', number(current.probability)]);
      if (current.routeDraw !== undefined) rows.push(['Electron branch draw / threshold', `${number(current.routeDraw)} / ${number(current.routeThreshold)}`]);
      if (current.turnDraw !== undefined) rows.push(['Direction draw', number(current.turnDraw)]);
      rows.push(['Outgoing group and direction', `${states[current.nextState]} · ${directions[current.nextDirection]}`],
        ['Energy deposited here', energy(current.scored)],
        [current.next < 0 ? 'Energy escaping' : 'Remaining packet energy', energy(current.outgoing)]);
    } else {
      rows = [['Energy entering the depth row', energy(current.incoming)], ['Density-scaled centreline step', distance(current.distance)],
        ['Handed to lateral kernel', energy(current.released)], ['Carried to next depth', energy(current.outgoing)],
        ['Lateral exponential scale', distance(current.width)],
        ['Distance used across up to 3 neighbouring bins (left / right)', `${number(current.leftCm)} / ${distance(current.rightCm)}`],
        ['Deposited left / centre / right', `${number(current.left)} / ${number(current.centre)} / ${energy(current.right)}`],
        ['Lateral escape', energy(current.escaped)]];
    }
    const material = point ? physics.MATERIALS[context.medium.material[point.z * physics.NX + point.x]].name : '';
    local('cell').textContent = point ? `${position(point)} · ${material}` : `${directions[direction]} ray has exited`;
    writeValues(rows);
    writeBranches(method === 'discrete' ? current.branches : undefined);
    draw(context.medium, method, probe, tick, point, direction);
    frameControl.value = tick;
    local('tick-value').textContent = `${tick + 1} / ${probe.steps.length}`;
    local('prev').disabled = tick === 0;
    local('next').disabled = tick === probe.steps.length - 1;
    local('play').disabled = probe.steps.length === 1;
  }

  function changeFrame(next) {
    pauseTransport();
    tick = next;
    renderFrame();
  }

  selector.addEventListener('change', () => refresh(true));
  directionControl.addEventListener('change', renderFrame);
  beamControl.addEventListener('change', () => setBeam(Number(beamControl.value)));
  depthControl.addEventListener('input', () => setDepth(Number(depthControl.value)));
  frameControl.addEventListener('input', () => changeFrame(Number(frameControl.value)));
  local('prev').addEventListener('click', () => changeFrame(tick - 1));
  local('next').addEventListener('click', () => changeFrame(tick + 1));
  local('play').addEventListener('click', () => {
    if (interval) {
      pauseTransport();
      return;
    }
    if (tick === probe.steps.length - 1) changeFrame(0);
    local('play').textContent = 'Pause transport';
    interval = setInterval(() => {
      tick++;
      renderFrame();
      if (tick === probe.steps.length - 1) pauseTransport();
    }, 145);
  });

  return {
    update(medium, beam, depth, seed) {
      if (context?.medium === medium && context.beam === beam && context.depth === depth && context.seed === seed) return;
      context = { medium, beam, depth, seed };
      refresh();
    },
  };
}
