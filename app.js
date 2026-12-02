import { LIMITS, integer, generateNetwork, evaluateNode, maxFunction, parseFunction, simulate, stepNetwork, findAttractor, validateNetwork, toCSV } from './network.js';

const $ = id => document.getElementById(id);
let network;
let history;
let selected = 0;
let frame = 0;
let attractor;
let runLength = 96;
const svgNS = 'http://www.w3.org/2000/svg';

function notice(message = '', error = false) {
  $('notice').hidden = !message;
  $('notice').textContent = message;
  $('notice').classList.toggle('error', error);
}

function attempt(action) {
  try { action(); } catch (error) { notice(error.message, true); }
}

function settings() {
  const n = integer($('node-count').value, 1, LIMITS.nodes, 'Number of nodes');
  return {
    n,
    k: integer($('input-count').value, 0, Math.min(n, LIMITS.inputs), 'Inputs per node'),
    seed: integer($('seed').value, 0, 4294967295, 'Seed'),
    iterations: integer($('iterations').value, 1, LIMITS.iterations, 'Iterations')
  };
}

function generate() {
  const config = settings();
  network = generateNetwork(config);
  selected = 0;
  run(config.iterations);
  populateNodes();
  renderEditor();
  notice();
}

function run(iterations = integer($('iterations').value, 1, LIMITS.iterations, 'Iterations')) {
  runLength = iterations;
  history = simulate(network, iterations);
  frame = history.length - 1;
  attractor = findAttractor(history);
  render();
}

function populateNodes() {
  $('selected-node').replaceChildren(...network.nodes.map(node => new Option(`Node ${node.id}`, String(node.id))));
  $('selected-node').value = String(selected);
}

function render() {
  const state = history[frame];
  const active = state.reduce((sum, bit) => sum + bit, 0);
  $('stat-n').replaceChildren(document.createTextNode(`${network.nodes.length} `));
  const unit = document.createElement('small');
  unit.textContent = 'nodes';
  $('stat-n').append(unit);
  $('stat-active').textContent = `${active} / ${network.nodes.length}`;
  $('stat-step').textContent = frame;
  $('stat-attractor').textContent = attractor ? (attractor.period === 1 ? 'Fixed point' : `Cycle · ${attractor.period}`) : 'Not reached';
  $('stat-attractor').title = attractor ? `First repeated state at step ${attractor.detectedAt}; cycle starts at step ${attractor.start}. Analysis uses all computed steps.` : 'No complete network state has repeated in the computed history.';
  $('experiment-label').textContent = `SEED ${network.seed}`;
  $('time-step').max = history.length - 1;
  $('time-step').value = frame;
  $('time-label').textContent = frame;
  $('time-end').textContent = history.length - 1;
  $('step').disabled = history.length - 1 >= LIMITS.iterations;
  $('plot-caption').textContent = `${network.nodes.length} nodes · ${history.length} states · selected t = ${frame}`;
  $('dynamics').setAttribute('aria-label', `Network state history: ${network.nodes.length} nodes, ${history.length} states. Selected step ${frame}, ${active} active nodes. Selected node ${selected} has state ${state[selected]}.`);
  $('current-state').textContent = `State ${state[selected]}`;
  $('current-state').classList.toggle('on', state[selected] === 1);
  drawDynamics();
  drawTopology();
}

function drawDynamics() {
  const canvas = $('dynamics');
  const n = network.nodes.length;
  // One source pixel per cell, scaled with nearest-neighbor sampling. The
  // offscreen buffer avoids a million individual fillRect calls at the limits.
  const buffer = document.createElement('canvas');
  buffer.width = n;
  buffer.height = history.length;
  const context = buffer.getContext('2d');
  const pixels = context.createImageData(n, history.length);
  history.forEach((state, time) => state.forEach((bit, id) => {
    const offset = (time * n + id) * 4;
    const rgb = bit ? [138, 224, 198] : [30, 56, 68];
    pixels.data.set([...rgb, 255], offset);
  }));
  context.putImageData(pixels, 0, 0);
  canvas.width = Math.max(n * 9, 960);
  canvas.height = Math.max(340, history.length * 3);
  // Long histories scroll rather than squeezing 2,001 rows into 340 pixels.
  canvas.style.height = `${Math.min(6003, Math.max(340, history.length * 3))}px`;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(buffer, 0, 0, canvas.width, canvas.height);
  const cellWidth = canvas.width / n;
  const cellHeight = canvas.height / history.length;
  if (n <= 96 && history.length <= 160) {
    ctx.strokeStyle = '#16313b';
    ctx.lineWidth = .6;
    ctx.beginPath();
    for (let i = 1; i < n; i++) { ctx.moveTo(i * cellWidth, 0); ctx.lineTo(i * cellWidth, canvas.height); }
    for (let i = 1; i < history.length; i++) { ctx.moveTo(0, i * cellHeight); ctx.lineTo(canvas.width, i * cellHeight); }
    ctx.stroke();
  }
  ctx.fillStyle = '#edbd6640';
  ctx.fillRect(selected * cellWidth, 0, cellWidth, canvas.height);
  ctx.strokeStyle = '#edbd66';
  ctx.lineWidth = Math.max(1, canvas.width / 960);
  ctx.strokeRect(.5, frame * cellHeight + .5, canvas.width - 1, Math.max(1, cellHeight - 1));
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(svgNS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

function drawTopology() {
  const n = network.nodes.length;
  const state = history[frame];
  // Above 64 nodes show the selected node's complete input neighborhood.
  // This keeps the diagram useful and keyboard navigation bounded.
  const ids = n <= 64 ? network.nodes.map(node => node.id) : [...new Set([selected, ...network.nodes[selected].inputs])];
  const visible = new Set(ids);
  const svg = svgElement('svg', { viewBox: '0 0 450 320', role: 'group', 'aria-label': 'Select a node to edit. Highlighted lines point from inputs to the selected node.' });
  const defs = svgElement('defs');
  const marker = svgElement('marker', { id: 'input-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 5, markerHeight: 5, orient: 'auto-start-reverse' });
  marker.append(svgElement('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: '#c69334' }));
  defs.append(marker); svg.append(defs);
  const points = new Map(ids.map((id, index) => {
    const angle = index * Math.PI * 2 / ids.length - Math.PI / 2;
    const radius = ids.length === 1 ? 0 : (ids.length > 32 ? 136 : 123);
    return [id, { x: 225 + Math.cos(angle) * radius * 1.28, y: 160 + Math.sin(angle) * radius }];
  }));
  const normalLinks = svgElement('g');
  const inputLinks = svgElement('g');
  for (const target of ids) {
    for (const source of network.nodes[target].inputs) {
      if (!visible.has(source)) continue;
      const from = points.get(source), to = points.get(target);
      const highlighted = target === selected;
      const cls = highlighted ? 'link input-link' : 'link';
      let element;
      if (source === target) {
        element = svgElement('path', { d: `M ${to.x - 5} ${to.y - 6} C ${to.x - 32} ${to.y - 40}, ${to.x + 32} ${to.y - 40}, ${to.x + 5} ${to.y - 6}`, class: cls });
      } else {
        const angle = Math.atan2(to.y - from.y, to.x - from.x);
        const r = ids.length > 32 ? 6 : 13;
        element = svgElement('line', { x1: from.x, y1: from.y, x2: to.x - Math.cos(angle) * r, y2: to.y - Math.sin(angle) * r, class: cls });
      }
      if (highlighted) element.setAttribute('marker-end', 'url(#input-arrow)');
      (highlighted ? inputLinks : normalLinks).append(element);
    }
  }
  svg.append(normalLinks, inputLinks);
  for (const id of ids) {
    const point = points.get(id);
    const node = svgElement('g', { class: `node${state[id] ? ' on' : ''}${id === selected ? ' selected' : ''}`, role: 'button', tabindex: 0, 'aria-label': `Node ${id}, state ${state[id]}`, 'aria-pressed': id === selected });
    const title = svgElement('title'); title.textContent = `Node ${id}: ${state[id] ? 'on' : 'off'}`;
    node.append(title, svgElement('circle', { cx: point.x, cy: point.y, r: ids.length > 32 ? 5.5 : 13 }));
    if (ids.length <= 32) { const label = svgElement('text', { x: point.x, y: point.y + 3.5, 'text-anchor': 'middle' }); label.textContent = id; node.append(label); }
    const choose = () => { selectNode(id); $('selected-node').focus({ preventScroll: true }); };
    node.addEventListener('click', choose);
    node.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(); } });
    svg.append(node);
  }
  $('topology').replaceChildren(svg);
  $('connections-label').textContent = `${network.nodes.reduce((sum, node) => sum + node.inputs.length, 0)} links`;
  $('topology-note').textContent = n <= 64 ? 'Showing all nodes' : 'Selected node & its inputs';
}

function selectNode(id) {
  selected = id;
  renderEditor();
  render();
}

function renderEditor() {
  const node = network.nodes[selected];
  $('selected-node').value = selected;
  $('initial-state').value = node.initialState;
  $('input-nodes').value = node.inputs.join(', ');
  $('function-number').value = node.functionNumber;
  $('function-note').textContent = `0–${maxFunction(node.inputs.length)} for ${node.inputs.length} inputs. Outputs listed in binary input order.`;
  const rows = [];
  for (let input = 0; input < 2 ** node.inputs.length; input++) {
    const state = Array(network.nodes.length).fill(0);
    node.inputs.forEach((id, index) => { state[id] = (input >> (node.inputs.length - index - 1)) & 1; });
    const row = document.createElement('tr');
    const values = node.inputs.length ? input.toString(2).padStart(node.inputs.length, '0') : 'No inputs';
    for (const value of [values, evaluateNode(node, state)]) { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); }
    rows.push(row);
  }
  $('truth-table').replaceChildren(...rows);
}

function download(blob, filename) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('configuration').addEventListener('submit', event => { event.preventDefault(); attempt(generate); });
$('new-seed').addEventListener('click', () => { $('seed').value = crypto.getRandomValues(new Uint32Array(1))[0]; });
document.querySelectorAll('[data-k]').forEach(button => button.addEventListener('click', () => attempt(() => {
  $('input-count').value = button.dataset.k;
  $('node-count').value = Math.max(Number($('node-count').value), Number(button.dataset.k));
  generate();
})));
$('run').addEventListener('click', () => attempt(() => { run(); notice('Simulation rerun from the initial state.'); }));
$('step').addEventListener('click', () => attempt(() => {
  if (history.length - 1 >= LIMITS.iterations) throw new Error('Reached 2,000 iterations. Reset or generate a new network to continue.');
  history.push(stepNetwork(network, history.at(-1)));
  runLength = history.length - 1;
  frame = history.length - 1;
  attractor = findAttractor(history);
  render(); notice();
}));
$('reset').addEventListener('click', () => { history = simulate(network, 0); frame = 0; attractor = null; render(); notice('Reset to the initial state. Use Step or Run simulation to evolve the network.'); });
$('time-step').addEventListener('input', () => { frame = Number($('time-step').value); render(); });
$('dynamics').addEventListener('click', event => {
  const bounds = $('dynamics').getBoundingClientRect();
  frame = Math.min(history.length - 1, Math.max(0, Math.floor((event.clientY - bounds.top) / bounds.height * history.length)));
  selected = Math.min(network.nodes.length - 1, Math.max(0, Math.floor((event.clientX - bounds.left) / bounds.width * network.nodes.length)));
  renderEditor(); render();
});
$('selected-node').addEventListener('change', () => selectNode(Number($('selected-node').value)));
$('node-editor').addEventListener('submit', event => {
  event.preventDefault();
  attempt(() => {
    const raw = $('input-nodes').value.trim();
    const inputs = raw === '' ? [] : raw.split(',').map(text => integer(text, 0, network.nodes.length - 1, 'Input node ID'));
    integer(inputs.length, 0, Math.min(network.nodes.length, LIMITS.inputs), 'Input count');
    if (new Set(inputs).size !== inputs.length) throw new Error('Each input node ID must be unique.');
    const functionNumber = parseFunction($('function-number').value, inputs.length);
    const iterations = integer($('iterations').value, 1, LIMITS.iterations, 'Iterations');
    network.nodes[selected] = { id: selected, initialState: Number($('initial-state').value), inputs, functionNumber };
    run(iterations); renderEditor();
    notice(`Node ${selected} updated. Simulation rerun from the initial state.`);
  });
});
$('export-json').addEventListener('click', () => {
  const data = { ...network, iterations: runLength };
  download(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }), `boolean-network-${network.seed}.json`);
  notice('Experiment saved as JSON. It includes the network rules and initial states.');
});
$('export-csv').addEventListener('click', () => download(new Blob([toCSV(history)], { type: 'text/csv;charset=utf-8' }), `boolean-network-${network.seed}.csv`));
$('export-png').addEventListener('click', () => $('dynamics').toBlob(blob => { if (blob) download(blob, `boolean-network-${network.seed}.png`); else notice('Image export failed. Please try again.', true); }));
$('import-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 1024 * 1024) throw new Error('Choose an experiment JSON file smaller than 1 MB.');
    const value = JSON.parse(await file.text());
    const imported = validateNetwork(value);
    const iterations = integer(value.iterations ?? 96, 1, LIMITS.iterations, 'Iterations');
    network = imported; selected = 0;
    $('node-count').value = network.nodes.length;
    $('input-count').value = network.nodes[0].inputs.length;
    $('seed').value = network.seed;
    $('iterations').value = iterations;
    run(iterations); populateNodes(); renderEditor();
    notice('Experiment opened. Rules and initial states restored; simulation rerun.');
  } catch (error) { notice(`Could not open experiment: ${error.message}`, true); }
  event.target.value = '';
});
$('help').addEventListener('click', () => $('guide').showModal());
$('close-help').addEventListener('click', () => $('guide').close());
$('guide').addEventListener('click', event => { if (event.target === $('guide')) { const bounds = $('guide').getBoundingClientRect(); if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) $('guide').close(); } });

attempt(generate);
