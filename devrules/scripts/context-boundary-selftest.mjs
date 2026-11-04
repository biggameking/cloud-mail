#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  CONTEXT_BOUNDARY_OUTCOMES,
  finalizeContextBoundary,
  projectBoundaryHostSupport,
  selectContextBoundary,
  validContextBoundary,
} from './devrules-lib/context-boundary-core.mjs';
import { projectWorkflowSessionContext } from './devrules-lib/session-context-projection.mjs';

function session(state = 'ready') {
  return {
    status: 'active',
    sessionId: 'workflow-session-fixture',
    routes: ['code-health-change'],
    missingObligationIds: [],
    authorizationReceiptIds: [],
    attempt: { key: 'implementation', state },
    lastGate: { status: 'not-run', reason: '' },
  };
}

const parsed = projectWorkflowSessionContext({
  status: 'active',
  sessionCount: 1,
  sessionId: 'workflow-session-fixture',
  context: '<devrules-workflow-session> routes=code-health-change,debug-root-cause missing=code-health-change:proof authorizations=authority-1 attempt=build:awaiting-external-change gate=blocked:proof-incomplete </devrules-workflow-session>',
});
assert.deepEqual(parsed.routes, ['code-health-change', 'debug-root-cause']);
assert.deepEqual(parsed.missingObligationIds, ['code-health-change:proof']);
assert.deepEqual(parsed.authorizationReceiptIds, ['authority-1']);
assert.deepEqual(parsed.attempt, { key: 'build', state: 'awaiting-external-change' });
assert.deepEqual(parsed.lastGate, { status: 'blocked', reason: 'proof-incomplete' });

assert.equal(CONTEXT_BOUNDARY_OUTCOMES.length, 9);
assert.equal(new Set(CONTEXT_BOUNDARY_OUTCOMES).size, 9);

const cases = [
  [{ session: session(), currentOwner: { id: 'code-health-change', target: 'workflows/code-change.md' } }, 'continue-current'],
  [{ session: session(), contextPressure: true, compact: 'available' }, 'compact-current'],
  [{ session: session(), routeIds: ['side-inquiry'], affectsMain: false }, 'isolate-side-inquiry'],
  [{ session: session(), samePhaseRecovery: true }, 'same-phase-recovery-handoff'],
  [{ session: session(), phaseAccepted: true, nextPhaseAuthorized: true, freshTask: 'available' }, 'lifecycle-phase-handoff'],
  [{ session: session('awaiting-external-change') }, 'await-external-change'],
  [{ session: session('awaiting-user-presence') }, 'authority-handoff'],
  [{ session: session(), independentOutcome: true, distinctOwner: true, freshTask: 'available' }, 'start-bounded-new-task'],
  [{ session: session(), phaseAccepted: true, nextPhaseAuthorized: false }, 'stop-after-current-phase'],
];

for (const [input, expected] of cases) {
  const selected = selectContextBoundary({ host: 'codex', ...input });
  assert.equal(selected.outcome, expected, JSON.stringify(input));
  assert.equal(selected.automatic, false);
  assert.ok(selected.owner.id);
  assert.ok(selected.owner.target);
  assert.ok(selected.limitations.includes('token-count-alone-is-not-transition-authority'));
  const resolution = selected.requiredCapabilityIds.length
    ? {
      status: 'pass',
      sliceDigest: 'sha256:fixture',
      capabilities: selected.requiredCapabilityIds.map((id) => ({
        capability: { identity: id },
        mode: 'native',
        adapter: { id: 'host-native/fixture' },
        limitations: [],
        fallback: { instruction: 'fixture fallback' },
      })),
      unknown: [],
    }
    : null;
  const result = finalizeContextBoundary(selected, projectBoundaryHostSupport(selected, resolution), ['receipt:fixture']);
  assert(validContextBoundary(result));
}

const tokenOnly = selectContextBoundary({ session: session(), tokenCount: 999999 });
assert.equal(tokenOnly.outcome, 'continue-current');
assert.ok(tokenOnly.reasonCodes.includes('token-count-advisory-only'));

const acceptedWithoutFreshTask = selectContextBoundary({
  session: session(),
  phaseAccepted: true,
  nextPhaseAuthorized: true,
  freshTask: 'unavailable',
});
assert.equal(acceptedWithoutFreshTask.outcome, 'stop-after-current-phase');
assert.ok(acceptedWithoutFreshTask.limitations.includes('host-cannot-create-fresh-successor'));

const compactFallback = selectContextBoundary({
  session: session(),
  contextPressure: true,
  compact: 'unavailable',
  freshTask: 'available',
});
assert.equal(compactFallback.outcome, 'same-phase-recovery-handoff');

const noHostEscape = selectContextBoundary({
  session: session(),
  contextPressure: true,
  compact: 'unavailable',
  freshTask: 'unavailable',
});
assert.equal(noHostEscape.outcome, 'continue-current');
assert.ok(noHostEscape.limitations.includes('host-cannot-compact-or-create-recovery-task'));

const first = selectContextBoundary({ session: session(), contextPressure: true, compact: 'available' });
const second = selectContextBoundary({ session: session(), contextPressure: true, compact: 'available' });
assert.equal(first.decisionId, second.decisionId);

const degradedSupport = projectBoundaryHostSupport(
  selectContextBoundary({ session: session(), routeIds: ['side-inquiry'] }),
  { status: 'blocked', capabilities: [], unknown: [{ id: 'conversation.isolated-thread', version: 1 }] },
);
assert.equal(degradedSupport.status, 'degraded');
assert.ok(degradedSupport.limitations.includes('canonical-capability-unavailable'));

for (const status of ['ambiguous', 'unknown']) {
  const ordinary = selectContextBoundary({ session: { status } });
  assert.equal(ordinary.outcome, 'continue-current');
  assert.equal(ordinary.requiredAction.kind, 'execute', 'unbound history never requires bookkeeping before mutation');
  assert.ok(!ordinary.limitations.includes('no-boundary-transition-until-session-owner-is-selected'));
}
console.log('context boundary selftest: PASS');
