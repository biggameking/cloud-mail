#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildWorkflowActivationPlan } from '../hooks/workflow-activation-core.mjs';
import { workflowHostProfile } from '../hooks/workflow-host-adapters.mjs';
import { buildSessionSnapshot } from './devrules-lib/session-snapshot-command.mjs';
import {
  activeWorkflowSessionContext,
  bindWorkflowAuthorization,
  completeWorkflowSession,
  extendWorkflowSession,
  gateWorkflowSession,
  initializeWorkflowSession,
  observeWorkflowSession,
  updateWorkflowAttempt,
  workflowSessionStatus,
} from '../hooks/workflow-session-core.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-workflow-session-'));
const repo = path.join(root, 'repo');
const dataRoot = path.join(root, 'private');
const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devrules.mjs');
const now = Date.parse('2026-08-18T04:00:00.000Z');
const plan = buildWorkflowActivationPlan([{
  id: 'continuity-fixture',
  domain: 'core-engineering',
  target: 'workflows/code-change.md',
  requiredReads: [],
  conditionalRoutes: [],
  skipPolicy: { allowedReasons: [] },
  governance: {
    enforcement: 'gate', governs: 'release', sideEffects: 'external',
    completionGateMode: 'enforced', completionEvidence: 'machine-observable',
  },
  activationContract: {
    schemaVersion: 1,
    requiredActions: [{ id: 'scope-set', requiredAt: 'activation' }],
    requiredEvidence: [{ id: 'verified', requiredAt: 'before_completion' }],
  },
}], {
  routingReceipt: { assessment: { status: 'direct', reason: 'fixture', advisory: true } },
  hostProfile: workflowHostProfile('codex'),
});
const pathDiscoveredPlan = buildWorkflowActivationPlan([{
  id: 'path-discovered-ui',
  domain: 'product-design',
  target: 'workflows/ui-execution-contract.md',
  requiredReads: [],
  conditionalRoutes: [],
  skipPolicy: { allowedReasons: [] },
  activationContract: {
    schemaVersion: 1,
    requiredActions: [{ id: 'reuse-owner', requiredAt: 'before_completion' }],
    requiredArtifacts: [{
      id: 'ui-standard', target: 'project-native UI standard', requiredAt: 'before_completion',
    }],
    requiredEvidence: [{ id: 'rendered', requiredAt: 'before_completion' }],
  },
}], {
  routingReceipt: { assessment: { status: 'direct', reason: 'path-fixture', advisory: true } },
  hostProfile: workflowHostProfile('codex'),
});

try {
  await fs.mkdir(repo);
  const initialized = await initializeWorkflowSession(plan, {
    repo, dataRoot, sessionRef: 'thread-fixture', now, apply: true,
  });
  assert.equal(initialized.status, 'initialized');
  const id = initialized.session.sessionId;
  const stored = path.join(dataRoot, initialized.session.repoRef, `${id}.json`);
  if (process.platform !== 'win32') assert.equal((await fs.stat(stored)).mode & 0o777, 0o600);

  const initialGate = await gateWorkflowSession({ repo, dataRoot, sessionId: id, now, apply: true });
  assert.equal(initialGate.status, 'blocked');
  assert.equal(initialGate.coverage, 'enforced');
  const scopedCli = spawnSync(process.execPath, [
    cli, 'workflow', 'session', 'gate', '--repo', repo, '--session', id,
    '--data-root', dataRoot, '--completion-scope', 'risk-scoped', '--json',
  ], { encoding: 'utf8' });
  const scopedGate = JSON.parse(scopedCli.stdout);
  assert.equal(scopedGate.blocked, true, 'explicit risk-scoped checks retain required evidence validation');
  assert(initialGate.gate.verification.missing.length > scopedGate.gate.verification.missing.length,
    'the default full audit still reports advisory/activation obligations');
  const invalidScope = spawnSync(process.execPath, [cli, 'workflow', 'session', 'gate', '--completion-scope', 'none'], { encoding: 'utf8' });
  assert.notEqual(invalidScope.status, 0);

  await assert.rejects(
    () => completeWorkflowSession({ repo, dataRoot, sessionId: id, now, apply: true }),
    /passing gate/,
  );

  const preservedObligation = plan.obligations[0];
  await observeWorkflowSession({
    obligationId: preservedObligation.obligationId,
    status: 'satisfied',
    proofKind: preservedObligation.proofKinds[0],
    reference: `receipt:${preservedObligation.routeId}.${preservedObligation.id}`,
  }, { repo, dataRoot, sessionId: id, now, apply: true });
  const extended = await extendWorkflowSession(pathDiscoveredPlan, {
    repo, dataRoot, sessionRef: 'thread-fixture', now, apply: true,
  });
  assert.equal(extended.status, 'extended');
  assert(extended.session.plan.routing.selectedRoutes.includes('continuity-fixture'));
  assert(extended.session.plan.routing.selectedRoutes.includes('path-discovered-ui'));
  assert.equal(extended.session.evidence.observations.length, 1);
  assert.equal(extended.session.evidence.observations[0].obligationId, preservedObligation.obligationId);
  assert.equal(extended.session.lastGate.reason, 'workflow-plan-extended');
  const extendedGate = await gateWorkflowSession({ repo, dataRoot, sessionId: id, now, apply: true });
  assert.equal(extendedGate.status, 'blocked');
  assert(extendedGate.gate.verification.missing.some(({ obligationId }) => (
    obligationId === 'path-discovered-ui:ui-standard'
  )));
  const extendedAgain = await extendWorkflowSession(pathDiscoveredPlan, {
    repo, dataRoot, sessionRef: 'thread-fixture', now, apply: true,
  });
  assert.equal(extendedAgain.status, 'current');

  for (const obligation of extended.session.plan.obligations) {
    if (obligation.obligationId === preservedObligation.obligationId) continue;
    await observeWorkflowSession({
      obligationId: obligation.obligationId,
      status: 'satisfied',
      proofKind: obligation.id === 'verified' ? 'test-receipt' : obligation.proofKinds[0],
      reference: `receipt:${obligation.routeId}.${obligation.id}`,
    }, { repo, dataRoot, sessionId: id, now, apply: true });
  }
  const receiptId = `authorization-${'a'.repeat(24)}`;
  await bindWorkflowAuthorization(receiptId, { repo, dataRoot, sessionId: id, now, apply: true });
  await updateWorkflowAttempt({
    key: 'browser-download', state: 'awaiting-user-presence', evidenceRef: 'receipt:attempt.initial',
  }, { repo, dataRoot, sessionId: id, now, apply: true });
  const unchanged = await updateWorkflowAttempt({
    key: 'browser-download', state: 'running', evidenceRef: 'receipt:attempt.initial',
  }, { repo, dataRoot, sessionId: id, now, apply: true });
  assert.equal(unchanged.status, 'unchanged-retry-blocked');
  const resumed = await updateWorkflowAttempt({
    key: 'browser-download', state: 'running', evidenceRef: 'receipt:attempt.user-present',
  }, { repo, dataRoot, sessionId: id, now, apply: true });
  assert.equal(resumed.status, 'updated');

  const context = await activeWorkflowSessionContext({ repo, dataRoot, sessionId: id });
  assert.equal(context.status, 'active');
  assert.match(context.context, new RegExp(id));
  assert.match(context.context, new RegExp(receiptId));
  assert.match(context.context, /missing=-/);
  assert.match(context.context, new RegExp(`workflow session observe --repo \\. --session ${id}`));
  assert.doesNotMatch(context.context, new RegExp(repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  const reloaded = await workflowSessionStatus({ repo, dataRoot, sessionId: id });
  assert.equal(reloaded.session.authorizationReceiptIds[0], receiptId);
  assert.equal(reloaded.session.attempt.evidenceRef, 'receipt:attempt.user-present');
  const snapshot = await buildSessionSnapshot({
    repo,
    workflowDataRoot: dataRoot,
    authorizationDataRoot: path.join(root, 'authorization-private'),
  });
  assert.equal(snapshot.continuity.status, 'degraded');
  assert.equal(snapshot.continuity.deployment.status, 'absent');
  assert.equal(snapshot.continuity.workflowSessions, 0);
  assert.doesNotMatch(snapshot.continuity.context, new RegExp(id), 'repository inventory cannot create current-task obligations');

  const cliStatus = JSON.parse(execFileSync(process.execPath, [
    cli, 'workflow', 'session', 'status', '--repo', repo, '--session', id,
    '--data-root', dataRoot, '--json',
  ], { encoding: 'utf8' }));
  assert.equal(cliStatus.session.plan.planId, extended.session.plan.planId);

  const passingGate = await gateWorkflowSession({ repo, dataRoot, sessionId: id, now, apply: true });
  assert.equal(passingGate.status, 'pass');
  assert.equal(passingGate.coverage, 'obligation-records');
  assert.equal(passingGate.session.plan.host.guarantees.completionGate, true);
  assert.equal(passingGate.blocked, false);
  const completed = await completeWorkflowSession({ repo, dataRoot, sessionId: id, now, apply: true });
  assert.equal(completed.status, 'completed');
  assert.equal((await activeWorkflowSessionContext({ repo, dataRoot })).status, 'none');

  const parallelOne = await initializeWorkflowSession(plan, {
    repo, dataRoot, sessionRef: 'parallel-one', now, apply: true,
  });
  const parallelTwo = await initializeWorkflowSession(plan, {
    repo, dataRoot, sessionRef: 'parallel-two', now, apply: true,
  });
  const targetedParallelGate = await gateWorkflowSession({ repo, dataRoot, sessionId: parallelOne.session.sessionId, now });
  assert.equal(targetedParallelGate.blocked, true, 'exact explicit checks still validate missing evidence');
  const ambiguousParallelContext = await activeWorkflowSessionContext({ repo, dataRoot });
  assert.equal(ambiguousParallelContext.status, 'none');
  assert.equal(ambiguousParallelContext.sessionCount, 0);
  assert.equal(ambiguousParallelContext.context, '', 'retained history must not ask the current task to select or complete it');

  const selectedParallelContext = await activeWorkflowSessionContext({
    repo, dataRoot, sessionId: parallelOne.session.sessionId,
  });
  assert.equal(selectedParallelContext.status, 'active');
  assert.equal(selectedParallelContext.sessionId, parallelOne.session.sessionId);
  assert.doesNotMatch(selectedParallelContext.context, new RegExp(parallelTwo.session.sessionId));

  const selectedParallelCli = spawnSync(process.execPath, [
    cli, 'workflow', 'session', 'context', '--repo', repo,
    '--session', parallelOne.session.sessionId, '--data-root', dataRoot, '--json',
  ], { encoding: 'utf8' });
  assert.equal(selectedParallelCli.status, 0, selectedParallelCli.stderr);
  const selectedParallelCliResult = JSON.parse(selectedParallelCli.stdout);
  assert.equal(selectedParallelCliResult.status, 'active');
  assert.equal(selectedParallelCliResult.sessionId, parallelOne.session.sessionId);
  assert.doesNotMatch(selectedParallelCliResult.context, new RegExp(parallelTwo.session.sessionId));

  await assert.rejects(
    () => activeWorkflowSessionContext({ repo, dataRoot, sessionId: 'invalid-session-id' }),
    /exact workflow-session ID/,
  );

  const missingExactContext = await activeWorkflowSessionContext({
    repo, dataRoot, sessionId: `workflow-session-${'f'.repeat(24)}`,
  });
  assert.equal(missingExactContext.status, 'none');
  assert.equal(missingExactContext.reason, 'selected-session-not-found');
  assert.equal(missingExactContext.sessionCount, 0, 'a missing exact ID must not fall through to parallel sessions');

  const completedExactContext = await activeWorkflowSessionContext({ repo, dataRoot, sessionId: id });
  assert.equal(completedExactContext.status, 'none');
  assert.equal(completedExactContext.reason, 'selected-session-not-active');
  assert.equal(completedExactContext.sessionStatus, 'completed');
  assert.equal(completedExactContext.sessionCount, 0, 'a completed exact ID must not fall through to active sessions');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('workflow session selftest: PASS');
