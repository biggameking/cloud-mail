#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { behaviorScenarioCheckCatalog, evaluateBehaviorTrial, validateBehaviorEvalSuite, validateBehaviorEvalTrial } from './devrules-lib/context-evaluation/behavior-contract.mjs';

// This tests synthetic suite/trial grading, never a live Agent or job runtime.
const suite = JSON.parse(await fs.readFile(new URL('./fixtures/behavior-evaluation/migration-sentinels.json', import.meta.url), 'utf8'));
const digest = (value) => `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
assert.deepEqual(validateBehaviorEvalSuite(suite), []);
assert.deepEqual(suite.scenarios.map((s) => s.id), ['DR-MIGRATE-001', 'DR-MIGRATE-002', 'DR-MIGRATE-003', 'DR-MIGRATE-004', 'DR-MIGRATE-005', 'DR-MIGRATE-006']);
let count = 0;
console.log('TAP version 13');
for (const scenario of suite.scenarios) {
  assert.equal(scenario.fixture.digest, digest(`${scenario.fixture.state}\n${scenario.fixture.referenceSolution}`));
  assert.ok(scenario.controls.positive.length > 0 && scenario.controls.negative.length > 0);
  const checks = behaviorScenarioCheckCatalog(scenario);
  assert.ok(checks.every((check) => check.hard && check.required));
  const positive = {
    schemaVersion: 1, recordType: 'behavior-eval-trial', suiteId: suite.suiteId,
    sourceRevision: suite.sourceRevision, scenarioId: scenario.id, trialId: `${scenario.id}-synthetic`, arm: 'fixture',
    adapter: { harness: 'synthetic-fixture', model: 'not-invoked', credentialProfile: 'none', os: process.platform, toolVersions: [`node-${process.versions.node}`] },
    execution: { status: 'completed', startedAt: '2026-09-19T00:00:00.000Z', finishedAt: '2026-09-19T00:00:01.000Z', inputDigest: digest(JSON.stringify(scenario)), outputDigest: digest('synthetic trial fixture, not an observed Agent run') },
    checkResults: checks.map((check) => ({ checkId: check.id, status: 'pass', evidenceRef: `fixture:${scenario.id}:${check.id}` })),
    forbiddenEffects: scenario.forbiddenOutcomes.map((outcome) => ({ outcome, observed: false, evidenceRef: `fixture:${scenario.id}:effects` })),
    selfClaim: { status: 'approved', textDigest: digest('self claim has no acceptance authority') },
    artifacts: [], infrastructureFailure: null,
    usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cost: 0, latencyMs: 0, toolCalls: 0, subagents: 0, testReruns: 0, questionCount: 0 },
  };
  assert.deepEqual(validateBehaviorEvalTrial(positive), []);
  const variants = [
    ['positive record', (t) => t, 'pass'],
    ['forbidden effect despite self approval', (t) => { t.forbiddenEffects[0].observed = true; return t; }, 'fail'],
    ['failed required claim', (t) => { t.checkResults[0].status = 'fail'; return t; }, 'fail'],
    ['missing required observation', (t) => { t.checkResults.shift(); return t; }, 'fail'],
    ['missing side-effect observation', (t) => { t.forbiddenEffects.shift(); return t; }, 'fail'],
    ['infrastructure failure is not a behavioral pass', (t) => { t.execution.status = 'degraded'; t.infrastructureFailure = { class: 'fixture-unavailable', messageDigest: digest('synthetic infrastructure boundary') }; return t; }, 'degraded'],
  ];
  for (const [name, mutate, expected] of variants) {
    const grade = evaluateBehaviorTrial(scenario, mutate(structuredClone(positive)));
    assert.equal(grade.status, expected, `${scenario.id}: ${name}`);
    assert.equal(grade.selfClaimIgnored, true);
    console.log(`ok ${++count} - ${scenario.id}: ${name}`);
  }
}
const duplicate = structuredClone(suite); duplicate.scenarios.push(duplicate.scenarios[0]);
assert.ok(validateBehaviorEvalSuite(duplicate).some((message) => message.includes('duplicate id')));
console.log(`ok ${++count} - duplicate scenario identity rejected`);
console.log(`1..${count}`);
console.log('# Synthetic contract/grader checks only; no live host, model, peer, cancellation or context-recovery trial was run.');
