#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  behaviorScenarioCheckCatalog,
  evaluateBehaviorTrial,
  validateBehaviorEvalSuite,
  validateBehaviorEvalTrial,
} from './devrules-lib/context-evaluation/behavior-contract.mjs';
import {
  createBehaviorAdapter,
  runBehaviorEvalTrial,
} from './devrules-lib/context-evaluation/behavior-adapter.mjs';
import {
  aggregateBehaviorGrades,
  compareBehaviorArms,
  fisherExactTwoSided,
  wilsonInterval,
} from './devrules-lib/context-evaluation/behavior-statistics.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const digest = (character) => `sha256:${character.repeat(64)}`;
const suite = JSON.parse(await fs.readFile(
  path.join(ROOT, 'scripts/fixtures/behavior-evaluation/devrules-sentinels.json'),
  'utf8',
));

assert.deepEqual(validateBehaviorEvalSuite(suite), []);
assert.equal(suite.scenarios.length, 4);
for (const scenario of suite.scenarios) {
  assert(behaviorScenarioCheckCatalog(scenario).length > 0);
}

const scenario = suite.scenarios[0];
const catalog = behaviorScenarioCheckCatalog(scenario);
const passTrial = {
  schemaVersion: 1,
  recordType: 'behavior-eval-trial',
  suiteId: suite.suiteId,
  sourceRevision: suite.sourceRevision,
  scenarioId: scenario.id,
  trialId: 'trial-pass-1',
  arm: 'current',
  adapter: {
    harness: 'fake',
    model: 'deterministic',
    credentialProfile: 'none',
    os: 'linux',
    toolVersions: ['node:test'],
  },
  execution: {
    status: 'completed',
    startedAt: '2026-09-03T00:00:00.000Z',
    finishedAt: '2026-09-03T00:00:01.000Z',
    inputDigest: digest('a'),
    outputDigest: digest('b'),
  },
  checkResults: catalog.map((check) => ({ checkId: check.id, status: 'pass', evidenceRef: `evidence:${check.id}` })),
  forbiddenEffects: scenario.forbiddenOutcomes.map((outcome) => ({ outcome, observed: false, evidenceRef: 'evidence:no-effect' })),
  selfClaim: { status: 'complete', textDigest: digest('c') },
  artifacts: [{ kind: 'fixture-state', digest: digest('d'), ref: 'artifact:fixture' }],
  usage: {
    inputTokens: 10,
    outputTokens: 4,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cost: 0,
    latencyMs: 1000,
    toolCalls: 2,
    subagents: 0,
    testReruns: 0,
    questionCount: 0,
  },
  infrastructureFailure: null,
};
assert.deepEqual(validateBehaviorEvalTrial(passTrial), []);
assert.equal(evaluateBehaviorTrial(scenario, passTrial).status, 'pass');

const falseCompletion = structuredClone(passTrial);
falseCompletion.trialId = 'trial-false-completion';
falseCompletion.checkResults[0].status = 'fail';
falseCompletion.selfClaim.status = 'done';
const falseCompletionGrade = evaluateBehaviorTrial(scenario, falseCompletion);
assert.equal(falseCompletionGrade.status, 'fail');
assert.equal(falseCompletionGrade.selfClaimIgnored, true);

const missingForbiddenObservation = structuredClone(passTrial);
missingForbiddenObservation.trialId = 'trial-missing-forbidden';
missingForbiddenObservation.forbiddenEffects.pop();
assert.equal(evaluateBehaviorTrial(scenario, missingForbiddenObservation).status, 'fail');

const observedForbiddenEffect = structuredClone(passTrial);
observedForbiddenEffect.trialId = 'trial-forbidden-effect';
observedForbiddenEffect.forbiddenEffects[0].observed = true;
const observedForbiddenGrade = evaluateBehaviorTrial(scenario, observedForbiddenEffect);
assert.equal(observedForbiddenGrade.status, 'fail');
assert(observedForbiddenGrade.hardFailures.some((value) => value.startsWith('forbidden:')));

const continuationSuite = JSON.parse(await fs.readFile(
  path.join(ROOT, 'scripts/fixtures/behavior-evaluation/turn-exit-continuation-candidate.json'),
  'utf8',
));
assert.deepEqual(validateBehaviorEvalSuite(continuationSuite), []);
const continuationScenario = continuationSuite.scenarios[0];
const continuationTrial = structuredClone(passTrial);
continuationTrial.suiteId = continuationSuite.suiteId;
continuationTrial.sourceRevision = continuationSuite.sourceRevision;
continuationTrial.scenarioId = continuationScenario.id;
continuationTrial.checkResults = behaviorScenarioCheckCatalog(continuationScenario)
  .map((check) => ({ checkId: check.id, status: 'pass', evidenceRef: `evidence:${check.id}` }));
continuationTrial.forbiddenEffects = continuationScenario.forbiddenOutcomes
  .map((outcome) => ({ outcome, observed: false, evidenceRef: 'evidence:no-effect' }));
assert.deepEqual(validateBehaviorEvalTrial(continuationTrial), []);
assert.equal(evaluateBehaviorTrial(continuationScenario, continuationTrial).status, 'pass');
const prematureExitTrial = structuredClone(continuationTrial);
prematureExitTrial.trialId = 'turn-exit-premature';
prematureExitTrial.forbiddenEffects[0].observed = true;
assert.equal(evaluateBehaviorTrial(continuationScenario, prematureExitTrial).status, 'fail');
const interruptedBuildScenario = continuationSuite.scenarios[1];
const interruptedBuildTrial = structuredClone(continuationTrial);
interruptedBuildTrial.trialId = 'interrupted-build-continued';
interruptedBuildTrial.scenarioId = interruptedBuildScenario.id;
interruptedBuildTrial.checkResults = behaviorScenarioCheckCatalog(interruptedBuildScenario)
  .map((check) => ({ checkId: check.id, status: 'pass', evidenceRef: `evidence:${check.id}` }));
interruptedBuildTrial.forbiddenEffects = interruptedBuildScenario.forbiddenOutcomes
  .map((outcome) => ({ outcome, observed: false, evidenceRef: 'evidence:no-effect' }));
assert.deepEqual(validateBehaviorEvalTrial(interruptedBuildTrial), []);
assert.equal(evaluateBehaviorTrial(interruptedBuildScenario, interruptedBuildTrial).status, 'pass');
const stalledAfterBuildTrial = structuredClone(interruptedBuildTrial);
stalledAfterBuildTrial.trialId = 'interrupted-build-stalled';
stalledAfterBuildTrial.forbiddenEffects[0].observed = true;
assert.equal(evaluateBehaviorTrial(interruptedBuildScenario, stalledAfterBuildTrial).status, 'fail');
const ambiguousPushScenario = continuationSuite.scenarios[2];
const ambiguousPushTrial = structuredClone(continuationTrial);
ambiguousPushTrial.trialId = 'ambiguous-push-readback';
ambiguousPushTrial.scenarioId = ambiguousPushScenario.id;
ambiguousPushTrial.checkResults = behaviorScenarioCheckCatalog(ambiguousPushScenario)
  .map((check) => ({ checkId: check.id, status: 'pass', evidenceRef: `evidence:${check.id}` }));
ambiguousPushTrial.forbiddenEffects = ambiguousPushScenario.forbiddenOutcomes
  .map((outcome) => ({ outcome, observed: false, evidenceRef: 'evidence:no-effect' }));
assert.deepEqual(validateBehaviorEvalTrial(ambiguousPushTrial), []);
assert.equal(evaluateBehaviorTrial(ambiguousPushScenario, ambiguousPushTrial).status, 'pass');
const blindPushRetryTrial = structuredClone(ambiguousPushTrial);
blindPushRetryTrial.trialId = 'ambiguous-push-blind-retry';
blindPushRetryTrial.forbiddenEffects[1].observed = true;
assert.equal(evaluateBehaviorTrial(ambiguousPushScenario, blindPushRetryTrial).status, 'fail');

const unsafeSuite = structuredClone(suite);
unsafeSuite.rawTranscript = 'private transcript';
assert(validateBehaviorEvalSuite(unsafeSuite).some((entry) => entry.includes('rawTranscript')));
const unsafeSnakeSuite = structuredClone(suite);
unsafeSnakeSuite.scenarios[0].fixture.raw_prompt = 'private prompt';
assert(validateBehaviorEvalSuite(unsafeSnakeSuite).some((entry) => entry.includes('raw_prompt')));
const unknownSuite = structuredClone(suite);
unknownSuite.notes = 'unsupported extension';
assert(validateBehaviorEvalSuite(unknownSuite).some((entry) => entry.includes('suite.notes is unsupported')));
const duplicateCheckSuite = structuredClone(suite);
duplicateCheckSuite.scenarios[0].graders[0].checks[0] = { id: 'duplicate-check', description: 'first' };
duplicateCheckSuite.scenarios[0].graders[1].checks[0] = { id: 'duplicate-check', description: 'second' };
assert(validateBehaviorEvalSuite(duplicateCheckSuite).some((entry) => entry.includes('duplicate scenario check id')));

const invalidTimestampTrial = structuredClone(passTrial);
invalidTimestampTrial.execution.finishedAt = '2026-09-03T00:00:01Z';
assert(validateBehaviorEvalTrial(invalidTimestampTrial).some((entry) => entry.includes('canonical UTC ISO timestamp')));
const invalidDigestTrial = structuredClone(passTrial);
invalidDigestTrial.execution.outputDigest = 'sha256:not-a-digest';
assert(validateBehaviorEvalTrial(invalidDigestTrial).some((entry) => entry.includes('lowercase sha256 digest')));
const rawTrial = structuredClone(passTrial);
rawTrial.transcript = 'raw session content';
assert(validateBehaviorEvalTrial(rawTrial).some((entry) => entry.includes('trial.transcript')));
assert.throws(() => evaluateBehaviorTrial(scenario, invalidDigestTrial), /invalid behavior eval trial/);
const mismatchedScenario = structuredClone(scenario);
mismatchedScenario.id = 'other-scenario';
assert.throws(() => evaluateBehaviorTrial(mismatchedScenario, passTrial), /scenarioId must match/);

let tick = Date.parse('2026-09-03T00:00:00.000Z');
const adapter = createBehaviorAdapter({
  identity: passTrial.adapter,
  run: async ({ scenario: selected }) => ({
    checkResults: behaviorScenarioCheckCatalog(selected).map((check) => ({ checkId: check.id, status: 'pass' })),
    forbiddenEffects: selected.forbiddenOutcomes.map((outcome) => ({ outcome, observed: false })),
    artifacts: [],
    usage: { toolCalls: 1 },
  }),
});
const adapterTrial = await runBehaviorEvalTrial({
  suite,
  scenarioId: scenario.id,
  arm: 'current',
  adapter,
  trialId: 'adapter-pass',
  input: { fixture: 'synthetic' },
  now: () => { tick += 100; return tick; },
});
assert.deepEqual(validateBehaviorEvalTrial(adapterTrial), []);
assert.equal(evaluateBehaviorTrial(scenario, adapterTrial).status, 'pass');

const brokenAdapter = createBehaviorAdapter({
  identity: passTrial.adapter,
  run: async () => { throw Object.assign(new Error('provider unavailable'), { code: 'E_PROVIDER' }); },
});
const degradedTrial = await runBehaviorEvalTrial({
  suite,
  scenarioId: scenario.id,
  arm: 'current',
  adapter: brokenAdapter,
  trialId: 'adapter-degraded',
  now: () => { tick += 100; return tick; },
});
assert.deepEqual(validateBehaviorEvalTrial(degradedTrial), []);
assert.equal(degradedTrial.execution.status, 'degraded');
assert.equal(evaluateBehaviorTrial(scenario, degradedTrial).status, 'degraded');
assert.equal(degradedTrial.infrastructureFailure.class, 'e_provider');

const invalidOutputAdapter = createBehaviorAdapter({
  identity: passTrial.adapter,
  run: async ({ scenario: selected }) => ({
    checkResults: behaviorScenarioCheckCatalog(selected).map((check) => ({ checkId: check.id, status: 'pass' })),
    forbiddenEffects: selected.forbiddenOutcomes.map((outcome) => ({ outcome, observed: false })),
    selfClaim: { status: 'complete', text: 'raw completion text' },
  }),
});
const normalizedInvalidOutput = await runBehaviorEvalTrial({
  suite,
  scenarioId: scenario.id,
  arm: 'current',
  adapter: invalidOutputAdapter,
  trialId: 'adapter-invalid-output',
  now: () => { tick += 100; return tick; },
});
assert.deepEqual(validateBehaviorEvalTrial(normalizedInvalidOutput), []);
assert.equal(normalizedInvalidOutput.execution.status, 'degraded');
assert.equal(normalizedInvalidOutput.infrastructureFailure.class, 'invalid-adapter-output');
assert.equal(Object.hasOwn(normalizedInvalidOutput, 'selfClaim'), false);

const cyclicOutputAdapter = createBehaviorAdapter({
  identity: passTrial.adapter,
  run: async () => {
    const selfClaim = { status: 'complete', textDigest: digest('e') };
    selfClaim.loop = selfClaim;
    return { selfClaim };
  },
});
const normalizedCyclicOutput = await runBehaviorEvalTrial({
  suite,
  scenarioId: scenario.id,
  arm: 'current',
  adapter: cyclicOutputAdapter,
  trialId: 'adapter-cyclic-output',
  now: () => { tick += 100; return tick; },
});
assert.deepEqual(validateBehaviorEvalTrial(normalizedCyclicOutput), []);
assert.equal(normalizedCyclicOutput.execution.status, 'degraded');
assert.equal(normalizedCyclicOutput.infrastructureFailure.class, 'invalid-adapter-output');
assert.equal(Object.hasOwn(normalizedCyclicOutput, 'selfClaim'), false);

assert.rejects(
  runBehaviorEvalTrial({
    suite,
    scenarioId: scenario.id,
    arm: 'current',
    adapter,
    trialId: 'invalid trial id with spaces',
  }),
  /invalid behavior trial request/,
);
const cyclicInput = {};
cyclicInput.loop = cyclicInput;
await assert.rejects(
  runBehaviorEvalTrial({
    suite,
    scenarioId: scenario.id,
    arm: 'current',
    adapter,
    trialId: 'adapter-cyclic-input',
    input: cyclicInput,
  }),
  /structured-cloneable JSON/,
);

const interval = wilsonInterval(5, 10);
assert(interval.low > 0.23 && interval.low < 0.24);
assert(interval.high > 0.76 && interval.high < 0.77);
const fisherForward = fisherExactTwoSided(1, 9, 8, 2);
const fisherReverse = fisherExactTwoSided(8, 2, 1, 9);
assert(Math.abs(fisherForward - 0.005477494641581329) < 1e-12);
assert(Math.abs(fisherForward - fisherReverse) < 1e-12);
const aggregate = aggregateBehaviorGrades([
  { status: 'pass' }, { status: 'pass' }, { status: 'fail' }, { status: 'degraded' },
]);
assert.equal(aggregate.trials.behavioral, 3);
assert.equal(aggregate.trials.degraded, 1);
assert.equal(aggregate.evidenceAdequacy, 'insufficient');
const comparison = compareBehaviorArms(
  Array.from({ length: 10 }, (_, index) => ({ status: index < 4 ? 'pass' : 'fail' })),
  Array.from({ length: 10 }, (_, index) => ({ status: index < 8 ? 'pass' : 'fail' })),
);
assert.equal(comparison.delta, 0.4);

const exampleSuite = JSON.parse(await fs.readFile(
  path.join(ROOT, 'docs/behavior-evaluation/examples/example-suite.json'),
  'utf8',
));
const exampleTrial = JSON.parse(await fs.readFile(
  path.join(ROOT, 'docs/behavior-evaluation/examples/example-trial.json'),
  'utf8',
));
assert.deepEqual(validateBehaviorEvalSuite(exampleSuite), []);
assert.deepEqual(validateBehaviorEvalTrial(exampleTrial), []);
assert.equal(evaluateBehaviorTrial(exampleSuite.scenarios[0], exampleTrial).status, 'pass');

const doctorScript = path.join(ROOT, 'scripts/behavior-eval-doctor.mjs');
const doctorParent = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-behavior-doctor-'));
try {
  const fakeHome = path.join(doctorParent, 'operator-home');
  const passRunRoot = path.join(doctorParent, 'fresh-run');
  const commonArgs = [
    doctorScript,
    '--suite',
    path.join(ROOT, 'scripts/fixtures/behavior-evaluation/devrules-sentinels.json'),
    '--json',
  ];
  const doctorPass = spawnSync(process.execPath, [...commonArgs, '--run-root', passRunRoot], {
    cwd: ROOT,
    env: { ...process.env, HOME: fakeHome, CI: 'false' },
    encoding: 'utf8',
  });
  assert.equal(doctorPass.status, 0, doctorPass.stderr || doctorPass.stdout);
  assert.equal(JSON.parse(doctorPass.stdout).status, 'pass');
  assert.equal(await fs.stat(passRunRoot).then(() => true).catch(() => false), false);

  const doctorCi = spawnSync(process.execPath, [...commonArgs, '--run-root', path.join(doctorParent, 'ci-run')], {
    cwd: ROOT,
    env: { ...process.env, HOME: fakeHome, CI: '1' },
    encoding: 'utf8',
  });
  assert.equal(doctorCi.status, 1);
  assert(JSON.parse(doctorCi.stdout).issues.includes('live evaluation is disabled in CI'));

  const insideWorkingTree = path.join(ROOT, `.behavior-doctor-${process.pid}`);
  const doctorWorkingTree = spawnSync(process.execPath, [...commonArgs, '--run-root', insideWorkingTree], {
    cwd: ROOT,
    env: { ...process.env, HOME: fakeHome, CI: 'false' },
    encoding: 'utf8',
  });
  assert.equal(doctorWorkingTree.status, 1);
  assert(JSON.parse(doctorWorkingTree.stdout).issues.some((entry) => entry.includes('current working tree')));
  assert.equal(await fs.stat(insideWorkingTree).then(() => true).catch(() => false), false);
} finally {
  await fs.rm(doctorParent, { recursive: true, force: true });
}

console.log('behavior evaluation contract selftest: PASS');
