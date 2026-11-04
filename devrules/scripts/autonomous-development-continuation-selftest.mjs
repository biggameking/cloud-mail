#!/usr/bin/env node
import assert from 'node:assert/strict';
import { evaluateGoalBlockerDecision, goalBlockerDecisionDigest } from './devrules-lib/goal/blocker-decision.mjs';
import { resolveGoalRoleObstacle } from './devrules-lib/goal/orchestrator-autonomy.mjs';
import { applyGoalEvent, createGoalCreatedEvent, createGoalCheckpointEvent, emptyGoalRuntimeState } from './devrules-lib/goal/index.mjs';
import { buildLifecyclePlan, createDispatchPacket } from './devrules-lib/project-lifecycle-control/planner.mjs';

const failures = [];
let checks = 0;
function check(name, run) {
  checks += 1;
  try { run(); } catch (error) { failures.push(`${name}: ${error.message}`); }
}
let state = emptyGoalRuntimeState();
state = applyGoalEvent(state, createGoalCreatedEvent(state, {
  id: 'development', objective: 'Deliver a runnable core loop',
  acceptanceCriteria: [{ id: 'core', text: 'The core loop works in the available target runtime' }], at: 1,
}));
const obstacle = {
  id: 'test', blockedAction: 'Exercise the application core loop', reason: 'Manual testing requested',
  classification: 'user-presence-required', criterionId: 'core',
};
const decide = (changes = {}, options = {}) => evaluateGoalBlockerDecision({ goal: state.goal, obstacle: { ...obstacle, ...changes }, ...options });
check('a presence label alone cannot suspend development', () => assert.equal(decide().disposition, 'reject-blocker'));
check('internal QA can be performed by the Agent', () => assert.equal(decide({ authority: { actorKind: 'workflow-role', authorityClass: 'none' } }).disposition, 'delegate'));
check('a human label alone does not prove that runtime testing needs a person', () => assert.equal(decide({ authority: { actorKind: 'human' } }).disposition, 'reject-blocker'));
const login = {
  ...obstacle, blockedAction: 'Complete MFA for the exact development account', reason: 'The provider is showing its MFA challenge',
  owner: 'account-holder', resumeCondition: 'The exact account session becomes authenticated',
  diagnosticEvidenceRefs: ['observation:current-mfa-challenge'],
  alternatives: [{ id: 'existing-session', kind: 'authorized-session', status: 'attempted-failed', evidenceRef: 'observation:no-authenticated-session' }],
  authority: { actorKind: 'human', authorityClass: 'credential' },
};
check('an evidenced credential interaction still waits once', () => assert.equal(decide(login).disposition, 'await-user-presence'));
check('missing presence evidence cannot authorize the protected operation', () => {
  const decision = decide({ ...login, diagnosticEvidenceRefs: [] });
  assert.equal(decision.disposition, 'reject-blocker');
  assert.equal(decision.protectedActionOnly, true);
});
check('independent work proceeds while an exact login waits', () => assert.equal(decide({ ...login, independentWork: [{ id: 'core-tests', status: 'available' }] }).disposition, 'continue-independent'));
function authorizationFor(pending, authorityClass) {
  return { actorKind: 'human', authorityClass, alreadyAuthorized: true, evidenceRef: 'user:exact-current-action', goalId: state.goal.id,
    actionDigest: goalBlockerDecisionDigest({ goalId: state.goal.id, blockedAction: pending.blockedAction, authorityClass }) };
}
check('a presence label cannot reopen an already authorized product decision', () => {
  const pending = { ...login, blockedAction: 'Apply the selected interaction option to the development build' };
  assert.equal(decide({ ...pending, authority: authorizationFor(pending, 'material-product') }).disposition, 'execute-authorized');
});
check('permission to log in does not supply the missing MFA interaction', () => assert.equal(decide({ ...login, authority: authorizationFor(login, 'credential') }).disposition, 'await-user-presence'));
check('the orchestration manager honors a real presence wait', () => assert.equal(resolveGoalRoleObstacle({ state, role: 'manager', roundId: 'one', result: { action: 'wait', obstacle: login } }).nextAction, 'wait'));
check('new decisions use the current policy version', () => assert.equal(decide().schemaVersion, 3));
check('unsupported decision versions are rejected', () => assert.throws(() => decide({}, { schemaVersion: 99 }), /version/));
check('historical presence decisions remain replayable without changing new decisions', () => {
  const oldDecision = decide({}, { schemaVersion: 1 });
  assert.equal(oldDecision.disposition, 'await-user-presence');
  const event = createGoalCheckpointEvent(state, { phase: 'test', summary: 'Historical manual test wait', turnId: 'old-turn', at: 2,
    attempt: { key: 'old-test', outcome: 'blocked', obstacle } });
  event.autonomyDecision = oldDecision;
  event.attempt = { key: 'old-test', outcome: 'blocked', blockerKind: 'user-presence', blockerKey: oldDecision.obstacleId,
    reason: oldDecision.explanation, runnableIndependentWork: false };
  assert.equal(applyGoalEvent(state, event).autonomyDecision.schemaVersion, 1);
  assert.equal(decide().disposition, 'reject-blocker');
});

function capability(id, dependencies = [], authorityClass = 'A2') {
  return { id, title: id, dependencies, authorityClass, appliesTo: ['any'], owner: 'existing-owner',
    workflow: 'workflows/code-change.md', autoDispatch: authorityClass !== 'A4', maxUnchangedAttempts: 1 };
}
const registry = { fingerprint: 'registry', capabilities: [capability('check'), capability('independent'), capability('dependent', ['check']), capability('protected', [], 'A4')] };
const snapshot = { product: { kinds: ['web'] }, repository: { canonicalRoot: '/fixture' }, source: { headCommit: 'source', sourceFingerprint: 'bytes' } };
function plan(status = 'failed', caps = ['check', 'independent', 'dependent']) {
  return buildLifecyclePlan({ registry, snapshot, decisions: {}, target: { id: 'test', title: 'Deliver', allowedKinds: ['any'],
    requirements: caps.map(capabilityId => ({ capabilityId, acceptedStatuses: ['passed'] })) },
  receiptIndex: { receipts: [{ id: 'failed-check', capabilityId: 'check', status, artifact: { path: 'evidence/check.json' }, binding: { lastReconciledSourceFingerprint: 'bytes' } }] } });
}
check('one failed branch cannot hide runnable work', () => assert.equal(plan('blocked').status, 'actionable'));
check('a local failed check has a bounded repair dispatch', () => {
  const result = plan();
  const task = result.tasks.find(item => item.capabilityId === 'check');
  assert.equal(task.state, 'repair_required');
  assert.ok(result.nextTaskIds.includes(task.id));
  assert.ok(result.blockingTaskIds.includes(task.id));
  assert.equal(result.tasks.find(item => item.capabilityId === 'dependent').state, 'blocked_by_dependency');
  assert.equal(result.complete, false);
  const packet = createDispatchPacket(result, task);
  assert.equal(packet.executionIntent, 'repair');
  assert.ok(packet.instruction.some(line => line.includes('evidence/check.json')));
});
check('a local repair remains actionable when no independent branch exists', () => assert.equal(plan('failed', ['check']).status, 'actionable'));
check('an unclassified blocked local check gets read-only diagnosis, not a repair retry', () => {
  const result = plan('blocked', ['check']);
  assert.equal(result.tasks[0].state, 'diagnosis_required');
  assert.equal(createDispatchPacket(result, result.tasks[0]).executionIntent, 'diagnose');
  assert.equal(result.complete, false);
});
check('protected failures are never automatically repaired', () => {
  const original = registry.capabilities[0].authorityClass;
  for (const authority of ['A3', 'A4']) {
    registry.capabilities[0].authorityClass = authority;
    assert.equal(plan('failed', ['check']).tasks[0].state, 'blocked_current_failure');
  }
  registry.capabilities[0].authorityClass = original;
});
check('repair waits for its own changed prerequisites', () => {
  registry.capabilities[0].dependencies = ['independent'];
  assert.equal(plan('failed', ['check']).tasks.find(item => item.capabilityId === 'check').state, 'blocked_by_dependency');
  registry.capabilities[0].dependencies = [];
});
check('a passed dependent receipt cannot override a currently failed prerequisite', () => {
  const result = buildLifecyclePlan({ registry, snapshot, decisions: {}, target: { id: 'test', title: 'Deliver', allowedKinds: ['any'],
    requirements: [{ capabilityId: 'dependent', acceptedStatuses: ['passed'] }] }, receiptIndex: { receipts: [
      { id: 'bad', capabilityId: 'check', status: 'failed', artifact: { path: 'evidence/check.json' }, binding: { lastReconciledSourceFingerprint: 'bytes' } },
      { id: 'old-pass', capabilityId: 'dependent', status: 'passed', binding: { lastReconciledSourceFingerprint: 'bytes' } },
    ] } });
  assert.equal(result.complete, false);
  assert.equal(result.tasks.find(item => item.capabilityId === 'dependent').state, 'blocked_by_dependency');
});
console.log(JSON.stringify({ checks, failures }, null, 2));
assert.deepEqual(failures, []);
console.log('Autonomous development continuation selftest: PASS');
