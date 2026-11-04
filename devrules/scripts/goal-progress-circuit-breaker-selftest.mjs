#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  GOAL_NO_PROGRESS_TURN_LIMIT,
  emptyGoalProgressGuard,
  normalizeGoalProgressGuard,
  reconcileGoalProgressGuard,
} from './devrules-lib/goal/index.mjs';
import * as projected from '../integrations/deepseek-harness/package/lib/goal/progress-guard.mjs';

assert.equal(GOAL_NO_PROGRESS_TURN_LIMIT, 3, 'the no-progress diagnosis threshold is three turns');
assert.equal(projected.GOAL_NO_PROGRESS_TURN_LIMIT, GOAL_NO_PROGRESS_TURN_LIMIT);

const baseObservation = {
  checkpointCount: 0,
  acceptanceEvidenceCount: 0,
  acceptanceEvidenceIds: [],
  attemptedTool: false,
  attemptKey: 'app-store-connect:login-unavailable:hypothesis-session-expired',
  blockerKey: 'app-store-connect-login',
};

let guard = emptyGoalProgressGuard();
let evaluatedTurns = 0;
for (let attemptedTurn = 1; attemptedTurn <= 200; attemptedTurn += 1) {
  const result = reconcileGoalProgressGuard(guard, {
    ...baseObservation,
    visibleOutput: `Rephrased status ${attemptedTurn}; login state is still unchanged.`,
    attemptedTool: attemptedTurn === 2,
    checkpointCount: attemptedTurn === 3 ? 1 : 0,
  }, { threshold: 200 });
  guard = result.state;
  evaluatedTurns += 1;
  if (result.requiresAdaptation) break;
}
assert.equal(evaluatedTurns, 3, 'a requested larger threshold cannot defer diagnosis past the third unchanged turn');
assert.equal(guard.noProgressTurnCount, 3);

guard = emptyGoalProgressGuard();
let result = reconcileGoalProgressGuard(guard, { ...baseObservation, visibleOutput: 'Try the expired-session hypothesis.' });
guard = result.state;
result = reconcileGoalProgressGuard(guard, { ...baseObservation, visibleOutput: 'Same cause, different prose.' });
guard = result.state;
assert.equal(guard.noProgressTurnCount, 2);
result = reconcileGoalProgressGuard(guard, {
  ...baseObservation,
  attemptKey: 'app-store-connect:login-unavailable:hypothesis-cookie-partition',
  visibleOutput: 'Try a materially different cookie-partition hypothesis.',
});
guard = result.state;
assert.equal(result.reason, 'causal-attempt-changed-without-acceptance-progress');
assert.equal(guard.noProgressTurnCount, 1, 'a distinct causal attempt opens one bounded fresh window');
for (const visibleOutput of ['Cookie attempt still blocked.', 'Cookie attempt remains blocked with different wording.']) {
  result = reconcileGoalProgressGuard(guard, {
    ...baseObservation,
    attemptKey: 'app-store-connect:login-unavailable:hypothesis-cookie-partition',
    visibleOutput,
  });
  guard = result.state;
}
assert.equal(result.pause, false);
assert.equal(result.requiresAdaptation, true);
assert.equal(guard.noProgressTurnCount, 3, 'the replacement hypothesis owns its own three-turn fuse');

result = reconcileGoalProgressGuard(guard, {
  ...baseObservation,
  attemptKey: 'app-store-connect:login-unavailable:hypothesis-cookie-partition',
  acceptanceEvidenceCount: 1,
  acceptanceEvidenceIds: ['criterion:login:receipt:authenticated'],
  visibleOutput: 'Authentication evidence is now current.',
});
guard = result.state;
assert.equal(result.pause, false);
assert.equal(result.reason, 'acceptance-evidence-advanced');
assert.equal(guard.noProgressTurnCount, 0);

result = reconcileGoalProgressGuard(guard, {
  ...baseObservation,
  attemptKey: 'app-store-connect:login-unavailable:hypothesis-cookie-partition',
  acceptanceEvidenceCount: 1,
  acceptanceEvidenceIds: ['criterion:login:receipt:authenticated'],
  authoritativeStateDigest: 'auth-state:not-signed-in',
  visibleOutput: 'Establish the authoritative state baseline.',
});
guard = result.state;
assert.equal(guard.noProgressTurnCount, 1, 'the first state digest is a baseline, not invented progress');
result = reconcileGoalProgressGuard(guard, {
  ...baseObservation,
  attemptKey: 'app-store-connect:login-unavailable:hypothesis-cookie-partition',
  acceptanceEvidenceCount: 1,
  acceptanceEvidenceIds: ['criterion:login:receipt:authenticated'],
  authoritativeStateDigest: 'auth-state:signed-in',
  visibleOutput: 'The authoritative login state changed.',
});
assert.equal(result.reason, 'authoritative-state-advanced');
assert.equal(result.state.noProgressTurnCount, 0);

const humanWait = reconcileGoalProgressGuard(emptyGoalProgressGuard(), {
  ...baseObservation,
  waitState: 'awaiting-user-presence',
  resumeCondition: 'the user completes foreground App Store Connect login',
  visibleOutput: 'Credential entry requires the user.',
});
assert.equal(humanWait.pause, true, 'human presence pauses on the first observation');
assert.equal(humanWait.reason, 'awaiting-user-presence');
assert.equal(humanWait.resumeCondition, 'the user completes foreground App Store Connect login');

assert.deepEqual(normalizeGoalProgressGuard({
  noProgressTurnCount: 2,
  lastVisibleSignature: 'legacy-signature',
  checkpointCount: 1,
  acceptanceEvidenceCount: 0,
  acceptanceEvidenceIds: [],
}), {
  noProgressTurnCount: 2,
  lastVisibleSignature: 'legacy-signature',
  lastCausalFingerprint: '',
  lastAuthoritativeStateFingerprint: '',
  lastProductStateFingerprint: '',
  checkpointCount: 1,
  acceptanceEvidenceCount: 0,
  acceptanceEvidenceIds: [],
}, 'legacy persisted guards normalize without resetting their no-progress count');

const parityObservations = [
  { ...baseObservation, visibleOutput: 'one' },
  { ...baseObservation, visibleOutput: 'two', attemptedTool: true },
  { ...baseObservation, visibleOutput: 'three', checkpointCount: 1 },
];
let canonicalState = emptyGoalProgressGuard();
let projectedState = projected.emptyGoalProgressGuard();
for (const observation of parityObservations) {
  const canonical = reconcileGoalProgressGuard(canonicalState, observation);
  const mirror = projected.reconcileGoalProgressGuard(projectedState, observation);
  assert.deepEqual(mirror, canonical);
  canonicalState = canonical.state;
  projectedState = mirror.state;
}

// Observed StoryLex loop: every turn filed a new receipt id and committed it,
// so evidence ids and the workspace digest advanced while the product did not.
guard = emptyGoalProgressGuard();
result = reconcileGoalProgressGuard(guard, { ...baseObservation, productStateDigest: 'product-a', authoritativeStateDigest: 'tree-0', visibleOutput: 'baseline' });
guard = result.state;
assert.equal(guard.noProgressTurnCount, 1, 'the baseline turn is itself a turn without product progress');
for (let turn = 1; turn <= 2; turn += 1) {
  result = reconcileGoalProgressGuard(guard, {
    ...baseObservation,
    productStateDigest: 'product-a',
    authoritativeStateDigest: `tree-${turn}`,
    acceptanceEvidenceCount: turn,
    acceptanceEvidenceIds: Array.from({ length: turn }, (_, index) => `receipt:w${200 + index}`),
    visibleOutput: `Recorded readback receipt W${200 + turn}.`,
  });
  guard = result.state;
  assert.equal(result.reason, 'paperwork-without-product-change', `turn ${turn}`);
}
assert.equal(result.pause, false, 'receipt-only turns require adaptation, not whole-task pause');
assert.equal(result.requiresAdaptation, true);
assert.equal(guard.noProgressTurnCount, 3);
result = reconcileGoalProgressGuard(guard, { ...baseObservation, productStateDigest: 'product-b', visibleOutput: 'Built the import screen.' });
assert.equal(result.reason, 'product-state-advanced');
assert.equal(result.pause, false);
assert.equal(result.state.noProgressTurnCount, 0, 'a product change resets the window');
result = reconcileGoalProgressGuard(emptyGoalProgressGuard(), {
  ...baseObservation, acceptanceEvidenceCount: 1, acceptanceEvidenceIds: ['criterion:a'], visibleOutput: 'no product observation',
});
assert.equal(result.reason, 'acceptance-evidence-advanced', 'without a product observation the evidence rule still applies');
const productParity = [
  { ...baseObservation, productStateDigest: 'p1', visibleOutput: 'one' },
  { ...baseObservation, productStateDigest: 'p1', acceptanceEvidenceCount: 1, acceptanceEvidenceIds: ['r1'], visibleOutput: 'two' },
  { ...baseObservation, productStateDigest: 'p2', visibleOutput: 'three' },
];
canonicalState = emptyGoalProgressGuard();
projectedState = projected.emptyGoalProgressGuard();
for (const observation of productParity) {
  const canonical = reconcileGoalProgressGuard(canonicalState, observation);
  const mirror = projected.reconcileGoalProgressGuard(projectedState, observation);
  assert.deepEqual(mirror, canonical);
  canonicalState = canonical.state;
  projectedState = mirror.state;
}

process.stdout.write('Goal progress circuit-breaker selftest: PASS\n');
