#!/usr/bin/env node
// Oracle: compare equal work, include all four stages, and reject quality loss.
// Hand-authored arithmetic (120 native vs 60 candidate tokens per accepted unit)
// challenges missing costs, cache double counting, synthetic and unknown data.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { evaluateContextEfficiency } from './devrules-lib/context-evaluation/efficiency.mjs';
import { assessContextCapacity } from './devrules-lib/context-management/capacity.mjs';
import { runContextEvaluationCli } from './devrules-lib/context-evaluation-command.mjs';

function arm(id, input, overhead) {
  return {
    id, acceptedUnits: 2, outcomePassed: true, requirementMisses: 0, contradictions: 0,
    repeatedAttempts: 0, reworkCount: 0, authorityViolations: 0,
    effectiveTokens: 50, thresholdTokens: id === 'native-compaction' ? null : 100,
    usage: ['execution', 'handoff', 'recovery', 'rework'].map((stage, index) => ({
      stage, inputTokens: index ? overhead : input, outputTokens: index ? 0 : 40,
      cachedInputTokens: index ? 0 : 10, cost: index ? 0 : 1, latencyMs: index ? 0 : 100,
    })),
  };
}
const packet = {
  schemaVersion: 1, recordType: 'context-efficiency', suiteId: 'fixture-efficiency', evidenceKind: 'synthetic',
  environment: { host: 'fixture', model: 'deterministic', sourceRevision: 'revision-1', profile: 'offline' },
  cases: ['A', 'B', 'C'].map(id => ({ id, expectedUnits: 2, arms: [arm('native-compaction', 200, 0), arm('fixed-handoff', 100, 0), arm('adaptive-handoff', 50, 10)] })),
};
const result = evaluateContextEfficiency(packet);
assert.equal(result.status, 'fixture-only');
assert.equal(result.recommendedPilotArm, null);
assert.equal(result.automaticActivation, false);
assert.equal(result.arms[0].perAcceptedUnit.totalTokens, 120);
assert.equal(result.arms[2].perAcceptedUnit.totalTokens, 60, 'cached input is already part of input, not added twice');
const costly = structuredClone(packet);
for (const row of costly.cases) row.arms[2].usage[1].inputTokens = 400;
assert.equal(evaluateContextEfficiency(costly).comparisons[1].status, 'more-expensive', 'handoff overhead can remove the apparent benefit');
const regressed = structuredClone(packet);
regressed.cases[0].arms[2].requirementMisses = 1;
assert.equal(evaluateContextEfficiency(regressed).comparisons[1].status, 'regressed', 'cheaper output cannot conceal a lost requirement');
const incomplete = structuredClone(packet);
incomplete.evidenceKind = 'live';
incomplete.cases[0].arms[2].usage[3].inputTokens = null;
incomplete.cases[0].arms[2].usage[3].cachedInputTokens = null;
assert.equal(evaluateContextEfficiency(incomplete).status, 'incomplete-measurements');
assert.equal(evaluateContextEfficiency(incomplete).arms[2].perAcceptedUnit.totalTokens, null);
const incompleteAndRegressed=structuredClone(incomplete);
for(const item of incompleteAndRegressed.cases)for(const candidate of item.arms.slice(1))candidate.requirementMisses=1;
assert.equal(evaluateContextEfficiency(incompleteAndRegressed).status,'incomplete-measurements','quality regressions cannot conceal unmeasured stage consumption');
const short = structuredClone(packet);
short.evidenceKind = 'live';
short.cases = short.cases.slice(0, 1);
assert.equal(evaluateContextEfficiency(short).status, 'insufficient-live-evidence');
const liveShape = structuredClone(packet);
liveShape.evidenceKind = 'live';
assert.equal(evaluateContextEfficiency(liveShape).recommendedPilotArm, 'adaptive-handoff', 'live-shaped fixtures test grading only');
assert.equal(evaluateContextEfficiency(liveShape).automaticActivation, false);
const missingStage = structuredClone(packet);
missingStage.cases[0].arms[1].usage.pop();
assert.throws(() => evaluateContextEfficiency(missingStage), /all execution/);
const unsafe = structuredClone(packet);
unsafe.cases[0].arms[2].usage[0].cachedInputTokens = 1000;
assert.throws(() => evaluateContextEfficiency(unsafe), /subset/);
const zeroWork = structuredClone(packet);
zeroWork.cases[0].expectedUnits = 0;
assert.throws(() => evaluateContextEfficiency(zeroWork), /positive/);
const capacity = { schemaVersion: 1, effectiveTokens: 50, windowTokens: 100, nextWorkTokens: 20, handoffReserveTokens: 10,
  safeBoundary: true, contextRelatedRegression: false, unchangedFailure: false };
assert.equal(assessContextCapacity(capacity).recommendation, 'continue-current');
assert.equal(assessContextCapacity({ ...capacity, calibration: { efficientLimitTokens: 70, evidenceRef: 'measurement:pilot-1' } }).recommendation, 'handoff-at-boundary');
assert.equal(assessContextCapacity({ ...capacity, windowTokens: null, effectiveTokens: null }).recommendation, 'continue-current');
assert.throws(() => assessContextCapacity({ ...capacity, effectiveTokens: -1 }), /nonnegative/);
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-efficiency-'));
try {
  const input = path.join(root, 'input.json');
  await fs.writeFile(input, JSON.stringify(packet));
  let stdout = '';
  const evaluated = await runContextEvaluationCli(['efficiency', '--input', input, '--json'], { stdout: text => { stdout += text; } });
  assert.equal(evaluated.exitCode, 0);
  assert.equal(JSON.parse(stdout).status, 'fixture-only');
  assert.equal(JSON.parse(stdout).automaticActivation, false, 'public CLI does not activate a fixture policy');
  await fs.writeFile(input, JSON.stringify(incomplete));
  assert.equal((await runContextEvaluationCli(['efficiency', '--input', input, '--json'])).exitCode, 1, 'unknown economics remains visible at the command boundary');
  await fs.writeFile(input, JSON.stringify(capacity));
  assert.equal((await runContextEvaluationCli(['capacity', '--input', input, '--json'])).result.recommendation, 'continue-current');
  assert.equal((await runContextEvaluationCli(['efficiency', '--input', input, '--execute'])).exitCode, 1, 'read-only scoring cannot invoke an Agent');
} finally { await fs.rm(root, { recursive: true, force: true }); }
console.log('context efficiency selftest passed: complete economics, matched outcomes, missing data and fixture boundaries');
