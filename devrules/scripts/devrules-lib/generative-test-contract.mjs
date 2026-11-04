import crypto from 'node:crypto';

function hash32(value) {
  const digest = crypto.createHash('sha256').update(String(value)).digest();
  return digest.readUInt32BE(0) || 1;
}

export function normalizeGenerativeSeed(seed) {
  const value = String(seed || `${new Date().toISOString()}-${process.pid}`);
  return { value, numeric: hash32(value) };
}

export function createSeededRandom(seed) {
  let state = normalizeGenerativeSeed(seed).numeric;
  return () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle(values, seed) {
  const result = [...values];
  const random = createSeededRandom(seed);
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

const TEXT_WRAPPERS = [
  (text) => `请帮我${text}`,
  (text) => `麻烦看下，${text}`,
  (text) => `${text}，应该怎么处理？`,
  (text) => `Could you help: ${text}`,
  (text) => text.replace(/\s+/g, ' ').trim(),
  (text) => text.replace(/[，。！？,.!?]+$/u, ''),
  (text) => text.replace(/\bplease\b/giu, '').replace(/\s+/g, ' ').trim(),
];

export function generateTextVariants(text, options = {}) {
  const source = String(text).trim();
  const count = Math.max(1, Number(options.count || 4));
  const transforms = seededShuffle(TEXT_WRAPPERS, options.seed || source);
  return [...new Set(transforms.map((transform) => transform(source)).filter(Boolean))].slice(0, count);
}

export function generateScalarBoundaryVariants(value) {
  if (typeof value === 'number') {
    return [...new Set([value, 0, 1, -1, value - 1, value + 1, Number.MAX_SAFE_INTEGER])];
  }
  if (typeof value === 'boolean') return [value, !value];
  if (value == null) return [value, '', 0, false];
  return [value];
}

export function generatePathVariants(value) {
  const source = String(value);
  return [...new Set([
    source,
    source.replaceAll('/', '//'),
    source.includes(' ') ? source : source.replace(/\/([^/]+)$/u, '/space dir/$1'),
    source.normalize('NFD'),
    source.normalize('NFC'),
    source.replace(/\/([^/]+)$/u, '/中文-$1'),
  ])];
}

export function generateSequenceVariants(steps, options = {}) {
  const source = [...steps];
  const variants = [source, [], source.slice(0, -1), [...source, source.at(-1)].filter(Boolean)];
  if (source.length > 1) {
    const shuffled = seededShuffle(source, options.seed || source.join(':'));
    variants.push(shuffled, [source[1], source[0], ...source.slice(2)]);
  }
  return variants;
}

export function validateAiGeneratedCasePacket(packet, invariantIds = []) {
  if (!packet || packet.schemaVersion !== 1 || packet.recordType !== 'devrules-ai-generated-test-cases') {
    throw new Error('invalid AI-generated test case packet identity');
  }
  if (packet.generator?.mode !== 'ai') throw new Error('AI-generated test case packet requires generator.mode=ai');
  if (!Array.isArray(packet.cases) || packet.cases.length === 0) throw new Error('AI-generated test case packet requires cases');
  const allowed = new Set(invariantIds);
  return {
    ...packet,
    cases: packet.cases.map((testCase, index) => {
      if (!testCase?.id || !Object.hasOwn(testCase, 'input') || !testCase.invariantId) {
        throw new Error(`AI-generated test case ${index} requires id, input, and invariantId`);
      }
      if (allowed.size > 0 && !allowed.has(testCase.invariantId)) {
        throw new Error(`AI-generated test case ${testCase.id} references unknown invariant ${testCase.invariantId}`);
      }
      if (Object.hasOwn(testCase, 'expected') || Object.hasOwn(testCase, 'actual')) {
        throw new Error(`AI-generated test case ${testCase.id} must not define its own oracle`);
      }
      return { ...testCase, origin: 'ai-generated' };
    }),
  };
}

function genericShrinkCandidates(input) {
  if (typeof input === 'string') {
    const words = input.split(/\s+/u).filter(Boolean);
    const candidates = [input.slice(0, Math.ceil(input.length / 2)), input.trim()];
    if (words.length > 1) candidates.push(words.slice(0, Math.ceil(words.length / 2)).join(' '));
    return [...new Set(candidates.filter((value) => value && value !== input))];
  }
  if (Array.isArray(input)) {
    return [input.slice(0, Math.ceil(input.length / 2)), ...input.map((_, index) => input.filter((__, itemIndex) => itemIndex !== index))]
      .filter((value) => value.length < input.length);
  }
  return [];
}

async function evaluateCase(testCase, evaluate, invariant) {
  try {
    const actual = await evaluate(testCase.input, testCase);
    const verdict = await invariant(actual, testCase.input, testCase);
    const passed = typeof verdict === 'boolean' ? verdict : verdict?.pass === true;
    return { passed, actual, verdict };
  } catch (error) {
    return { passed: false, actual: null, verdict: { pass: false, error: error?.message || String(error) } };
  }
}

async function shrinkFailure(testCase, evaluate, invariant, customShrink) {
  let minimalInput = testCase.input;
  const trace = [];
  for (let round = 0; round < 12; round += 1) {
    const candidates = await (customShrink
      ? customShrink(minimalInput, testCase)
      : genericShrinkCandidates(minimalInput));
    let reduced = false;
    for (const candidateInput of candidates || []) {
      const candidateCase = { ...testCase, input: candidateInput };
      const result = await evaluateCase(candidateCase, evaluate, invariant);
      trace.push({ input: candidateInput, stillFails: !result.passed });
      if (!result.passed) {
        minimalInput = candidateInput;
        reduced = true;
        break;
      }
    }
    if (!reduced) break;
  }
  return { minimalInput, trace };
}

export async function runGenerativeCases(options = {}) {
  const seed = normalizeGenerativeSeed(options.seed);
  const invariants = options.invariants || {};
  if (!options.suiteId || typeof options.evaluate !== 'function') {
    throw new Error('generative test run requires suiteId and evaluate');
  }
  const orderedCases = seededShuffle(options.cases || [], seed.value);
  const results = [];
  for (const testCase of orderedCases) {
    const invariant = invariants[testCase.invariantId];
    if (typeof invariant !== 'function') throw new Error(`unknown invariant: ${testCase.invariantId}`);
    const result = await evaluateCase(testCase, options.evaluate, invariant);
    const failure = result.passed
      ? null
      : await shrinkFailure(testCase, options.evaluate, invariant, options.shrink);
    results.push({
      caseId: testCase.id,
      origin: testCase.origin || 'generated-local',
      invariantId: testCase.invariantId,
      input: testCase.input,
      passed: result.passed,
      actual: result.actual,
      verdict: result.verdict,
      ...(failure ? { failure } : {}),
    });
  }
  return {
    schemaVersion: 1,
    recordType: 'devrules-generative-test-receipt',
    suiteId: options.suiteId,
    seed,
    generatedAt: options.generatedAt || new Date().toISOString(),
    status: results.every((result) => result.passed) ? 'pass' : 'fail',
    summary: {
      total: results.length,
      passed: results.filter((result) => result.passed).length,
      failed: results.filter((result) => !result.passed).length,
    },
    results,
  };
}
