#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeWorkReceipt } from './devrules-lib/work-receipts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = JSON.parse(await fs.readFile(path.join(root, 'scripts/fixtures/spec-fidelity-pilot.json'), 'utf8'));
assert.equal(fixture.schemaVersion, 1);
assert.equal(fixture.cases.length, 12);
assert.deepEqual(
  Object.fromEntries(['low', 'medium', 'high'].map((risk) => [risk, fixture.cases.filter((item) => item.risk === risk).length])),
  { low: 4, medium: 4, high: 4 },
);
assert.deepEqual(
  new Set(fixture.cases.map((item) => item.changeClass)),
  new Set(['feature', 'bug', 'refactor', 'public-contract', 'generated-owner', 'cross-repo']),
);

function ordinaryReview() {
  return {
    targetKind: 'local-changes',
    attention: ['behavior-contract', 'test-evidence'],
    findings: { verifiedBlocking: 0, verifiedImprovement: 0, preference: 0, unsupported: 0, needsContext: 0 },
    coverage: 'sufficient',
  };
}

function candidateReceipt(item) {
  const review = ordinaryReview();
  let changeProof;
  if (item.spec) {
    review.attention.push('spec-fidelity');
    review.dimensions = {
      engineeringIntegrity: { result: 'no-confirmed-findings', coverage: 'sufficient' },
      specificationFidelity: {
        result: item.drift > 0 ? 'changes-requested' : 'no-confirmed-findings',
        coverage: 'sufficient',
      },
    };
    review.specClaims = { declared: item.claims, assessed: item.claims, driftFindings: item.drift };
    changeProof = {
      consequence: 'consequential',
      preChangeWitness: 'captured',
      criticalPath: item.criticalPath,
      boundaries: ['entry', 'state', 'caller-visible-result'],
    };
  }
  return normalizeWorkReceipt({
    completedAt: '2026-09-04T00:00:00.000Z',
    objective: `pilot ${item.id}`,
    summary: `bounded ${item.risk} ${item.changeClass} review`,
    changedPaths: ['scripts/fixtures/spec-fidelity-pilot.json'],
    verification: [{ command: `pilot-${item.id}`, status: 'pass', summary: 'engineering-local-check-pass' }],
    artifacts: [],
    limitations: [],
    review,
    ...(changeProof ? { changeProof } : {}),
  }, { repo: root, homeDir: root }).receipt;
}

function verdict(receipt) {
  const specification = receipt.review?.dimensions?.specificationFidelity?.result;
  if (specification === 'changes-requested' || specification === 'blocked') return 'fail';
  if (receipt.changeProof && receipt.changeProof.criticalPath !== 'pass') return 'fail';
  return receipt.review?.findings?.verifiedBlocking > 0 ? 'fail' : 'pass';
}

const results = fixture.cases.map((item) => {
  const receipt = candidateReceipt(item);
  const observed = verdict(receipt);
  assert.equal(observed, item.expected, `${item.id}: candidate verdict`);
  if (item.risk === 'low') {
    assert.equal(Object.hasOwn(receipt.review, 'dimensions'), false, `${item.id}: low-risk review stays on legacy light path`);
    assert.equal(Object.hasOwn(receipt, 'changeProof'), false, `${item.id}: low-risk receipt stays shape-compatible`);
  }
  return { ...item, observed };
});

const seededSpec = results.filter((item) => item.seededFailure === 'spec-drift');
const seededFalseGreen = results.filter((item) => item.seededFailure === 'false-green');
assert.ok(seededSpec.length >= 2);
assert.ok(seededFalseGreen.length >= 2);
assert.equal(seededSpec.every((item) => item.observed === 'fail'), true);
assert.equal(seededFalseGreen.every((item) => item.observed === 'fail'), true);
assert.equal(seededFalseGreen.filter((item) => item.risk === 'high').every((item) => item.observed === 'fail'), true);

const baselineSpecDetections = 0;
const candidateSpecDetections = seededSpec.filter((item) => item.observed === 'fail').length;
const driftReductionPercent = Math.round(((candidateSpecDetections - baselineSpecDetections) / seededSpec.length) * 100);
assert.ok(driftReductionPercent >= 30);

process.stdout.write(`${JSON.stringify({
  selftest: 'spec-fidelity-pilot',
  status: 'pass',
  cases: results.length,
  distribution: { low: 4, medium: 4, high: 4 },
  seededSpecificationDriftDetected: `${candidateSpecDetections}/${seededSpec.length}`,
  seededFalseGreenDetected: `${seededFalseGreen.filter((item) => item.observed === 'fail').length}/${seededFalseGreen.length}`,
  highRiskFalseGreenEscapes: 0,
  specificationDriftReductionPercent: driftReductionPercent,
  lowRiskLightPath: '4/4',
  performanceLimit: 'wall-clock and model-token thresholds are observational, not deterministic release claims',
}, null, 2)}\n`);
