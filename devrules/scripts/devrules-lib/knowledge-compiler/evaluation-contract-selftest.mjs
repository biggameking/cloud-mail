#!/usr/bin/env node
import assert from 'node:assert/strict';
import { assertEvaluation, validateEvaluation } from './index.mjs';

const digest = `sha256:${'a'.repeat(64)}`;
const run = {
  taskFixtureIds: ['fixture:one'],
  modelId: 'model:test',
  toolProfileDigest: digest,
  sourceSetDigest: digest,
  observations: [{ metric: 'correctness', state: 'pass', evidenceRefs: ['evidence:test'] }],
};
const evaluation = {
  schemaVersion: 1,
  evaluationId: digest,
  candidateId: digest,
  baseline: run,
  candidate: structuredClone(run),
  comparison: [{ metric: 'correctness', state: 'improved', evidenceRefs: ['evidence:test'] }],
  overallState: 'pass',
};
assert.deepEqual(validateEvaluation(evaluation), { ok: true, errors: [] });
assert.equal(assertEvaluation(evaluation), evaluation);

// These corruptions model decoded records at the public validation boundary.
// No invalid container or row may escape as a runtime TypeError.
const corruptions = [];
for (const owner of ['baseline', 'candidate']) {
  corruptions.push(
    { path: `$.${owner}`, change: (value) => { value[owner] = []; } },
    { path: `$.${owner}.taskFixtureIds`, change: (value) => { value[owner].taskFixtureIds = {}; } },
    { path: `$.${owner}.observations`, change: (value) => { value[owner].observations = {}; } },
    { path: `$.${owner}.observations[0]`, change: (value) => { value[owner].observations = [null]; } },
    { path: `$.${owner}.observations[0].metric`, change: (value) => { value[owner].observations[0].metric = {}; } },
  );
}
corruptions.push(
  { path: '$.comparison', change: (value) => { value.comparison = {}; } },
  { path: '$.comparison[0]', change: (value) => { value.comparison = [null]; } },
);
const failures = [];
let checked = 0;
for (const overallState of ['pass', 'fail']) {
  for (const { path, change } of corruptions) {
    const input = structuredClone(evaluation);
    input.overallState = overallState;
    change(input);
    const before = structuredClone(input);
    checked++;
    try {
      const result = validateEvaluation(input);
      assert.equal(result.ok, false);
      assert(result.errors.some((message) => message.startsWith(`${path}:`)), path);
      assert.deepEqual(validateEvaluation(input), result, 'diagnostics must be deterministic');
      assert.throws(() => assertEvaluation(input), (error) => (
        error.name === 'Error'
        && error.message.startsWith('knowledge compiler evaluation validation failed:')
      ));
      assert.deepEqual(input, before, 'validation must not mutate the record');
    } catch (error) {
      failures.push({ path, overallState, errorType: error.name });
    }
  }
}
console.log(JSON.stringify({ malformedCases: checked, failures }));
assert.deepEqual(failures, [], 'malformed evaluations must return structured rejection');

for (const [field, state] of [['comparison', 'unknown'], ['comparison', 'regressed'], ['baseline', 'fail'], ['candidate', 'unknown']]) {
  const input = structuredClone(evaluation);
  const entry = field === 'comparison' ? input.comparison[0] : input[field].observations[0];
  entry.state = state;
  const result = validateEvaluation(input);
  assert.equal(result.ok, false);
  assert(result.errors.some((message) => message.startsWith('$.overallState: pass cannot hide')));
}
console.log('knowledge compiler evaluation contract selftest: PASS');
