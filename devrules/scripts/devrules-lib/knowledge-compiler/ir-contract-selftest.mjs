#!/usr/bin/env node
import assert from 'node:assert/strict';
import { assertKnowledgeIr, validateKnowledgeIr } from './index.mjs';

const digest = `sha256:${'a'.repeat(64)}`;
const ir = {
  schemaVersion: 1, irId: digest, runId: digest, compilerDigest: digest, policyDigest: digest,
  sourceIds: ['source:one'],
  units: [{ unitId: 'unit:one', sourceId: 'source:one', kind: 'chapter', ordinal: 0, contentDigest: digest }],
  claims: [{
    claimId: 'claim:one', claimType: 'source-fact', statement: 'Supported statement.',
    supportingUnitIds: ['unit:one'], evidenceState: 'supported', operationalUse: 'core',
  }],
  operationalization: { targetTasks: [], triggers: [], inputs: [], outputs: [], validations: [], stopConditions: [] },
  governance: {
    sourceBound: true, generatedExecutablePresent: false, securityFindings: [],
    rightsFindings: [], allowedPromotionTargets: ['none'],
  },
  coverage: [{ unitId: 'unit:one', disposition: 'used-core' }],
};
assert.deepEqual(validateKnowledgeIr(ir), { ok: true, errors: [] });
assert.equal(assertKnowledgeIr(ir), ir);

const metadata = [
  ['units', 'kind'], ['units', 'parentUnitId'], ['units', 'title'],
  ['claims', 'timeScope'],
];
const corruptions = [];
for (const [owner, field] of metadata) {
  for (const invalid of [null, 42, false, [], {}]) {
    corruptions.push({
      path: `$.${owner}[0].${field}`,
      change: (value) => { value[owner][0][field] = invalid; },
    });
  }
}
corruptions.push({ path: '$.units[0].kind', change: (value) => { value.units[0].kind = ''; } });
for (const invalid of [null, 42, false, [], {}, { toString: null }]) {
  corruptions.push({ path: '$.units[0].unitId', change: (value) => { value.units[0].unitId = invalid; } });
}
for (const invalid of [null, 42, true, {}, 'unit:one', [null], [{ toString: null }]]) {
  corruptions.push({
    path: '$.claims[0].supportingUnitIds',
    change: (value) => { value.claims[0].supportingUnitIds = invalid; },
  });
}

const failures = [];
for (const { path, change } of corruptions) {
  const input = structuredClone(ir);
  change(input);
  const before = structuredClone(input);
  try {
    const result = validateKnowledgeIr(input);
    assert.equal(result.ok, false);
    assert(result.errors.some((message) => message.startsWith(path)), path);
    assert.deepEqual(validateKnowledgeIr(input), result, 'diagnostics must be deterministic');
    assert.throws(() => assertKnowledgeIr(input), (error) => (
      error.name === 'Error' && error.message.startsWith('knowledge compiler IR validation failed:')
    ));
    assert.deepEqual(input, before, 'validation must not mutate input');
  } catch (error) {
    failures.push({ path, errorType: error.name });
  }
}
console.log(JSON.stringify({ malformedCases: corruptions.length, failures }));
assert.deepEqual(failures, [], 'malformed IR must return a structured rejection');

// The schema permits empty optional text, arbitrary nonempty kinds and long text.
// This repair must not invent an enum, length limit or parent-reference policy.
for (const [owner, field] of metadata) {
  for (const valid of field === 'kind' ? ['custom-unit-kind', 'x'.repeat(2100)] : ['', 'x'.repeat(2100)]) {
    const input = structuredClone(ir);
    input[owner][0][field] = valid;
    assert.deepEqual(validateKnowledgeIr(input), { ok: true, errors: [] });
  }
}
const unknownUnit = structuredClone(ir);
unknownUnit.claims[0].supportingUnitIds = ['unit:missing'];
assert(validateKnowledgeIr(unknownUnit).errors.some((message) => message.includes('references unknown unit unit:missing')));
console.log('knowledge compiler IR contract selftest: PASS');
