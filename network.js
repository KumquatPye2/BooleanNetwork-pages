export const LIMITS = Object.freeze({ nodes: 256, inputs: 5, iterations: 2000 });

export function integer(value, min, max, label) {
  const parsed = Number(value);
  if (!['number', 'string'].includes(typeof value) || String(value).trim() === '' || !Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
  }
  return parsed;
}

// Mulberry32: the same seed always produces the same experiment.
export function randomFromSeed(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function maxFunction(k) {
  return (1n << BigInt(2 ** k)) - 1n;
}

export function parseFunction(value, k) {
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) throw new Error('Function number must be a non-negative decimal integer.');
  const number = BigInt(text);
  if (number > maxFunction(k)) throw new Error(`For ${k} inputs, the function number must be between 0 and ${maxFunction(k)}.`);
  return number.toString();
}

export function generateNetwork({ n, k, seed }) {
  n = integer(n, 1, LIMITS.nodes, 'Number of nodes');
  k = integer(k, 0, Math.min(n, LIMITS.inputs), 'Inputs per node');
  seed = integer(seed, 0, 4294967295, 'Seed');
  const random = randomFromSeed(seed);
  const nodes = Array.from({ length: n }, (_, id) => {
    const candidates = Array.from({ length: n }, (_, index) => index);
    const inputs = [];
    for (let index = 0; index < k; index++) {
      const pick = index + Math.floor(random() * (n - index));
      [candidates[index], candidates[pick]] = [candidates[pick], candidates[index]];
      inputs.push(candidates[index]);
    }
    let functionNumber = 0n;
    for (let row = 0; row < 2 ** k; row++) {
      functionNumber = (functionNumber << 1n) | BigInt(random() < 0.5 ? 0 : 1);
    }
    return { id, initialState: random() < 0.5 ? 0 : 1, inputs, functionNumber: functionNumber.toString() };
  });
  return { version: 1, seed, nodes };
}

// Preserve NKC.dll's function convention: first input is the most significant
// input bit; input 00...0 reads the most significant truth-table output bit.
export function evaluateNode(node, state) {
  const input = node.inputs.reduce((value, id) => value * 2 + state[id], 0);
  const shift = (2 ** node.inputs.length) - 1 - input;
  return Number((BigInt(node.functionNumber) >> BigInt(shift)) & 1n);
}

export function stepNetwork(network, state) {
  return network.nodes.map(node => evaluateNode(node, state));
}

export function simulate(network, iterations) {
  iterations = integer(iterations, 0, LIMITS.iterations, 'Iterations');
  const history = [network.nodes.map(node => node.initialState)];
  for (let time = 0; time < iterations; time++) history.push(stepNetwork(network, history.at(-1)));
  return history;
}

export function findAttractor(history) {
  const seen = new Map();
  for (let time = 0; time < history.length; time++) {
    const key = history[time].join('');
    if (seen.has(key)) return { start: seen.get(key), period: time - seen.get(key), detectedAt: time };
    seen.set(key, time);
  }
  return null;
}

export function validateNetwork(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.nodes)) throw new Error('Use a version 1 Boolean Network JSON file exported by this app.');
  const n = integer(value.nodes.length, 1, LIMITS.nodes, 'Number of nodes');
  const seed = integer(value.seed, 0, 4294967295, 'Seed');
  const nodes = value.nodes.map((node, id) => {
    if (!node || node.id !== id || ![0, 1].includes(node.initialState) || !Array.isArray(node.inputs)) {
      throw new Error(`Node ${id} must have a matching ID, an initial state of 0 or 1, and an input list.`);
    }
    integer(node.inputs.length, 0, Math.min(n, LIMITS.inputs), `Input count for node ${id}`);
    const inputs = node.inputs.map(input => integer(input, 0, n - 1, `Input for node ${id}`));
    if (new Set(inputs).size !== inputs.length) throw new Error(`Node ${id} has duplicate inputs.`);
    return { id, initialState: node.initialState, inputs, functionNumber: parseFunction(node.functionNumber, inputs.length) };
  });
  return { version: 1, seed, nodes };
}

export function toCSV(history) {
  return [`step,${history[0].map((_, id) => `node_${id}`).join(',')}`,
    ...history.map((state, time) => `${time},${state.join(',')}`)].join('\n');
}
