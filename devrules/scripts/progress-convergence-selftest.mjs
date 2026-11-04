#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  evaluateProgressContinuation,
} from './devrules-lib/progress-convergence.mjs';
import { seededShuffle } from './devrules-lib/generative-test-contract.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const seed = process.env.DEVRULES_TEST_SEED || new Date().toISOString();

function expectWaiting(result, state) {
  assert.equal(result.state, state);
  assert.equal(result.executeBlockedAction, false);
  assert.equal(result.suspendGoal, true);
}

// Bounded, non-sensitive regressions derived from the latest real ProjectAlpha and
// project-beta task histories. They preserve only the state transitions needed to
// prevent unchanged retries; no transcript content is retained.
function testObservedProjectRegressions() {
  const projectAlphaResourceCollision = evaluateProgressContinuation({
    previousAttemptKey: 'project-alpha:dynamic-type:source-a:project-beta-active',
    attemptKey: 'project-alpha:dynamic-type:source-a:project-beta-active',
    blocker: 'resource',
    runnableIndependentWork: false,
  });
  expectWaiting(projectAlphaResourceCollision, 'queued-resource');

  const projectBetaUnchangedCloudKit = evaluateProgressContinuation({
    previousAttemptKey: 'project-beta:cloudkit-smoke:source-a:unauthenticated',
    attemptKey: 'project-beta:cloudkit-smoke:source-a:unauthenticated',
    blocker: 'external-state',
    runnableIndependentWork: false,
  });
  expectWaiting(projectBetaUnchangedCloudKit, 'awaiting-external-change');

  const projectBetaLockedScreen = evaluateProgressContinuation({
    previousAttemptKey: 'project-beta:foreground-auth:source-a:locked',
    attemptKey: 'project-beta:foreground-auth:source-a:locked',
    blocker: 'user-presence',
    runnableIndependentWork: false,
  });
  expectWaiting(projectBetaLockedScreen, 'awaiting-user-presence');

  const authenticatedStateChanged = evaluateProgressContinuation({
    previousAttemptKey: 'project-beta:cloudkit-smoke:source-a:unauthenticated',
    attemptKey: 'project-beta:cloudkit-smoke:source-a:authenticated',
    blocker: 'none',
    runnableIndependentWork: false,
  });
  assert.equal(authenticatedStateChanged.state, 'active');
  assert.equal(authenticatedStateChanged.executeBlockedAction, true);
  assert.equal(authenticatedStateChanged.suspendGoal, false);

  const changedCloneRaceHypothesis = evaluateProgressContinuation({
    previousAttemptKey: 'project-beta:g5-smoke:source-a:clone-not-ready',
    attemptKey: 'project-beta:g5-smoke:source-b:clone-readiness-fixed',
    blocker: 'none',
    runnableIndependentWork: false,
  });
  assert.equal(changedCloneRaceHypothesis.state, 'active');
  assert.equal(changedCloneRaceHypothesis.executeBlockedAction, true);
}

function testIndependentWorkBoundary() {
  const result = evaluateProgressContinuation({
    previousAttemptKey: 'project-alpha:dynamic-type:source-a:project-beta-active',
    attemptKey: 'project-alpha:dynamic-type:source-a:project-beta-active',
    blocker: 'resource',
    runnableIndependentWork: true,
  });
  assert.equal(result.state, 'queued-resource');
  assert.equal(result.executeBlockedAction, false);
  assert.equal(result.suspendGoal, false);
  assert.equal(result.continueIndependentWork, true);
}

function testSingleMachineIssuedResourceResume() {
  const resumed = evaluateProgressContinuation({
    previousAttemptKey: 'project-beta:dynamic-type:source-a',
    attemptKey: 'project-beta:dynamic-type:source-a',
    blocker: 'none',
    resumeEvent: 'resource-ready',
  });
  assert.equal(resumed.state, 'active');
  assert.equal(resumed.attemptChanged, false);
  assert.equal(resumed.consumedResumeEvent, 'resource-ready');
  assert.equal(resumed.executeBlockedAction, true);
  assert.equal(resumed.suspendGoal, false);

  const noSecondEvent = evaluateProgressContinuation({
    previousAttemptKey: 'project-beta:dynamic-type:source-a',
    attemptKey: 'project-beta:dynamic-type:source-a',
    blocker: 'none',
  });
  expectWaiting(noSecondEvent, 'blocked');
  assert.equal(noSecondEvent.consumedResumeEvent, '');
}

function testValidation() {
  assert.throws(
    () => evaluateProgressContinuation({ attemptKey: '', blocker: 'none' }),
    /attemptKey is required/,
  );
  assert.throws(
    () => evaluateProgressContinuation({ attemptKey: 'case', blocker: 'timer' }),
    /unsupported blocker/,
  );
  assert.throws(
    () => evaluateProgressContinuation({
      previousAttemptKey: 'case',
      attemptKey: 'case',
      blocker: 'external-state',
      resumeEvent: 'resource-ready',
    }),
    /resource-ready requires/,
  );
  assert.throws(
    () => evaluateProgressContinuation({ attemptKey: 'case', resumeEvent: 'timer' }),
    /unsupported resume event/,
  );
}

function testGeneratedStateProperties() {
  const blockerStates = {
    resource: 'queued-resource',
    'user-presence': 'awaiting-user-presence',
    'external-state': 'awaiting-external-change',
    authority: 'awaiting-authority',
    safety: 'blocked',
    unresolved: 'blocked',
  };
  const cases = [];
  for (const blocker of ['none', ...Object.keys(blockerStates)]) {
    for (const unchanged of [true, false]) {
      for (const runnableIndependentWork of [true, false]) {
        cases.push({ blocker, unchanged, runnableIndependentWork, resumeEvent: '' });
        cases.push({ blocker, unchanged, runnableIndependentWork, resumeEvent: 'resource-ready' });
      }
    }
  }
  for (const fixture of seededShuffle(cases, seed)) {
    const input = {
      previousAttemptKey: fixture.unchanged ? 'same-attempt' : 'previous-attempt',
      attemptKey: 'same-attempt',
      blocker: fixture.blocker,
      runnableIndependentWork: fixture.runnableIndependentWork,
      resumeEvent: fixture.resumeEvent,
    };
    const validResume = fixture.resumeEvent === ''
      || (fixture.blocker === 'none' && fixture.unchanged);
    if (!validResume) {
      assert.throws(
        () => evaluateProgressContinuation(input),
        /resource-ready requires/,
        `invalid generated resume must fail closed (seed=${seed}): ${JSON.stringify(input)}`,
      );
      continue;
    }
    const result = evaluateProgressContinuation(input);
    const shouldExecute = fixture.blocker === 'none'
      && (!fixture.unchanged || fixture.resumeEvent === 'resource-ready');
    assert.equal(result.executeBlockedAction, shouldExecute, `execution invariant failed (seed=${seed}): ${JSON.stringify(input)}`);
    assert.equal(result.state, shouldExecute ? 'active' : (fixture.blocker === 'none' ? 'blocked' : blockerStates[fixture.blocker]));
    assert.equal(result.continueIndependentWork, !shouldExecute && fixture.runnableIndependentWork);
    assert.equal(result.suspendGoal, !shouldExecute && !fixture.runnableIndependentWork);
  }
}

async function testRuleIntegration() {
  const [alwaysReadme, firstPrinciples, recovery, lifecycle] = await Promise.all([
    fs.readFile(path.join(TEMPLATE_ROOT, 'always-readme.md'), 'utf8'),
    fs.readFile(path.join(TEMPLATE_ROOT, 'rules', 'first-principles-development.md'), 'utf8'),
    fs.readFile(path.join(TEMPLATE_ROOT, 'workflows', 'product-direction-recovery.md'), 'utf8'),
    fs.readFile(path.join(TEMPLATE_ROOT, 'workflows', 'product-development-lifecycle.md'), 'utf8'),
  ]);
  assert.match(alwaysReadme, /rules\/goal-first-autonomous-continuation\.md/);
  assert.match(firstPrinciples, /An unchanged attempt key must\s+transition to the narrowest truthful non-running state/i);
  assert.match(firstPrinciples, /queued-resource[\s\S]*awaiting-user-presence[\s\S]*awaiting-external-change[\s\S]*awaiting-authority[\s\S]*blocked/i);
  assert.match(firstPrinciples, /only `active` may execute/i);
  assert.match(firstPrinciples, /one-shot `resource-ready`/i);
  assert.match(recovery, /same\s+attempt key/i);
  assert.match(lifecycle, /supported host\s+non-running state/i);
}

testObservedProjectRegressions();
testIndependentWorkBoundary();
testSingleMachineIssuedResourceResume();
testValidation();
testGeneratedStateProperties();
await testRuleIntegration();
process.stdout.write(`progress convergence selftest: PASS (seed=${seed})\n`);
