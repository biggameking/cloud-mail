#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  createSeededRandom,
  generatePathVariants,
  generateScalarBoundaryVariants,
  generateSequenceVariants,
  generateTextVariants,
  runGenerativeCases,
  seededShuffle,
  validateAiGeneratedCasePacket,
} from './devrules-lib/generative-test-contract.mjs';

const seed = process.env.DEVRULES_TEST_SEED || 'contract-fixture-seed';
assert.deepEqual(seededShuffle([1, 2, 3, 4], seed), seededShuffle([1, 2, 3, 4], seed));
assert.equal(createSeededRandom(seed)(), createSeededRandom(seed)());
assert(generateTextVariants('修复支付回调', { seed }).length > 1);
assert(generatePathVariants('/tmp/file.txt').some((value) => value.includes('中文')));
assert(generateScalarBoundaryVariants(42).includes(0));
assert(generateSequenceVariants(['observe', 'act', 'verify'], { seed }).some((value) => value.length === 0));

const aiPacket = validateAiGeneratedCasePacket({
  schemaVersion: 1,
  recordType: 'devrules-ai-generated-test-cases',
  generator: { mode: 'ai', model: 'fixture' },
  cases: [{ id: 'ai-1', input: '自然语言新表达', invariantId: 'contains-target' }],
}, ['contains-target']);
assert.equal(aiPacket.cases[0].origin, 'ai-generated');
assert.throws(
  () => validateAiGeneratedCasePacket({
    schemaVersion: 1,
    recordType: 'devrules-ai-generated-test-cases',
    generator: { mode: 'ai' },
    cases: [{ id: 'bad', input: 'x', invariantId: 'contains-target', expected: true }],
  }, ['contains-target']),
  /must not define its own oracle/,
);
for (const invalidPacket of seededShuffle([
  { schemaVersion: 2, recordType: 'devrules-ai-generated-test-cases', generator: { mode: 'ai' }, cases: [{}] },
  { schemaVersion: 1, recordType: 'wrong', generator: { mode: 'ai' }, cases: [{}] },
  { schemaVersion: 1, recordType: 'devrules-ai-generated-test-cases', generator: { mode: 'local' }, cases: [{}] },
  { schemaVersion: 1, recordType: 'devrules-ai-generated-test-cases', generator: { mode: 'ai' }, cases: [] },
  { schemaVersion: 1, recordType: 'devrules-ai-generated-test-cases', generator: { mode: 'ai' }, cases: [{ id: 'missing-input', invariantId: 'contains-target' }] },
  { schemaVersion: 1, recordType: 'devrules-ai-generated-test-cases', generator: { mode: 'ai' }, cases: [{ id: 'unknown', input: 'x', invariantId: 'unknown' }] },
], seed)) {
  assert.throws(() => validateAiGeneratedCasePacket(invalidPacket, ['contains-target']));
}

const cases = generateTextVariants('target words stay', { seed, count: 4 }).map((input, index) => ({
  id: `generated-${index}`,
  input,
  invariantId: 'contains-target',
}));
const passReceipt = await runGenerativeCases({
  suiteId: 'contract-pass',
  seed,
  generatedAt: '2026-07-31T00:00:00.000Z',
  cases,
  evaluate: (input) => input.toLowerCase(),
  invariants: { 'contains-target': (actual) => ({ pass: actual.includes('target') }) },
});
assert.equal(passReceipt.status, 'pass');
assert.equal(passReceipt.seed.value, seed);

const failReceipt = await runGenerativeCases({
  suiteId: 'contract-failure-shrink',
  seed,
  cases: [{ id: 'failure', input: ['safe', 'boom', 'tail'], invariantId: 'no-boom' }],
  evaluate: (input) => input,
  invariants: { 'no-boom': (actual) => ({ pass: !actual.includes('boom') }) },
});
assert.equal(failReceipt.status, 'fail');
assert(failReceipt.results[0].failure.trace.length > 0);
assert(failReceipt.results[0].failure.minimalInput.includes('boom'));

console.log('generative test contract selftest: PASS');
