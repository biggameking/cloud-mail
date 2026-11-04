#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createSelftestHarness } from './devrules-lib/project-lifecycle-control/selftest-harness.mjs';
import { evaluateLifecyclePhaseExit } from './devrules-lib/project-lifecycle-control/phase-exit.mjs';
import { baseContext } from './devrules-lib/project-lifecycle-control/command-context.mjs';

const h = await createSelftestHarness();
try {
  const initial = await h.setup();
  await h.command('adopt', { apply: true });
  await h.command('plan', { apply: true, target: 'software.release-candidate' });
  const input = path.join(h.project, '.devrules/phase-card.json');
  let plan = (await h.command('plan')).plan;
  const card = { schemaVersion: 1, initiativeId: 'fixture-product', terminalTargetId: plan.target.id,
    planFingerprint: plan.planFingerprint, phaseId: 'adoption', capabilityIds: ['project.adoption'],
    continuationIntent: 'cross_phase', goalScope: 'phase' };
  async function exit(overrides = {}) {
    await fs.writeFile(input, JSON.stringify({ ...card, ...overrides }));
    return h.command('phase-exit', { input });
  }
  const before = h.git(['status', '--porcelain']);
  const first = await exit();
  assert.equal(first.status, 'continue');
  assert.equal(first.phaseAccepted, true);
  assert.equal(first.nativeGoalCompletionEligible, true);
  assert.equal(first.initiativeCompleteEligible, false);
  assert.deepEqual(first.nextTaskIds, ['lifecycle:product.lifecycle-assessment']);
  assert.equal(first.hostAction, null);
  assert.deepEqual(await exit(), first, 'read-only repeated phase exit schedules nothing');
  assert.equal(h.git(['status', '--porcelain']), before);
  assert.equal((await exit({ goalScope: 'initiative' })).nativeGoalCompletionEligible, false);
  assert.equal((await exit({ continuationIntent: 'current_phase_only' })).status, 'phase-complete');
  for (const overrides of [{ terminalTargetId: 'ios.app-store.production' }, { planFingerprint: 'old-plan' }, { capabilityIds: ['unmapped.phase'] }]) {
    const denied = await exit(overrides);
    assert.equal(denied.status, 'reconciliation-required');
    assert.equal(denied.nativeGoalCompletionEligible, false);
    assert.deepEqual(denied.nextTaskIds, []);
  }
  assert.equal((await exit({ capabilityIds: ['product.lifecycle-assessment'] })).status, 'phase-unverified');
  await assert.rejects(h.command('phase-exit', { input, apply: true }), /read-only/);
  await assert.rejects(exit({ capabilityIds: [] }), /nonempty/);
  const dispatched = await h.command('advance', { apply: true, limit: 1 });
  assert.deepEqual(dispatched.selectedTaskIds, first.nextTaskIds, 'preview and dispatch share one selector');
  const fused = await exit();
  assert.equal(fused.status, 'waiting');
  assert.equal(fused.initiativeCompleteEligible, false);
  assert.match(fused.suppressed[0].reason, /unchanged-attempt/);
  assert.equal((await h.command('advance', { apply: true, limit: 1 })).status, 'no-progress-blocked');

  const artifact = await h.writeArtifact('phase-assessment', { schemaVersion: 1,
    recordType: 'project-lifecycle-assessment-receipt', status: 'passed', sourceCommit: initial,
    observedOutcome: 'Current plan and next bounded outcome reconciled.' });
  await h.command('record', { apply: true, capability: 'product.lifecycle-assessment', artifact,
    producerCommand: 'agent workflow product-development-lifecycle' });
  assert.equal((await exit()).status, 'reconciliation-required', 'changed evidence invalidates the saved decision');
  plan = (await h.command('plan')).plan;
  Object.assign(card, { planFingerprint: plan.planFingerprint, phaseId: 'assessment', capabilityIds: ['product.lifecycle-assessment'] });
  assert.equal((await exit()).status, 'continue');

  const context = await baseContext(h.project, { templateRoot: h.templateRoot });
  const defaultTarget = structuredClone(context);
  defaultTarget.target.selectedBy = 'default';
  assert.equal(evaluateLifecyclePhaseExit(defaultTarget, card).status, 'reconciliation-required');
  for (const state of ['blocked_by_dependency', 'awaiting_user_decision', 'blocked_current_failure']) {
    const altered = structuredClone(context);
    for (const task of altered.plan.tasks) if (task.state !== 'satisfied') task.state = state;
    const result = evaluateLifecyclePhaseExit(altered, card);
    assert.equal(result.status, 'waiting', state);
    assert.equal(result.initiativeCompleteEligible, false);
  }
  const protectedContext = structuredClone(context);
  for (const task of protectedContext.plan.tasks) if (task.state !== 'satisfied') task.authorityClass = 'A4';
  assert.equal(evaluateLifecyclePhaseExit(protectedContext, card).status, 'waiting');
  for (const [capability, track] of [['product.acceptance', 'product-acceptance'], ['repository.full-audit', 'full-repository-audit']]) {
    const receipt = await h.writeArtifact(track, { schemaVersion: 1,
      recordType: 'devrules-release-assurance-receipt', track, status: 'passed',
      candidate: { sourceCommit: h.git(['rev-parse', 'HEAD']) } });
    await h.command('record', { apply: true, capability, artifact: receipt });
  }
  card.planFingerprint = (await h.command('plan')).plan.planFingerprint;
  const terminal = await exit({ goalScope: 'initiative' });
  assert.equal(terminal.status, 'initiative-complete-eligible');
  assert.equal(terminal.initiativeCompleteEligible, true);
  assert.equal(terminal.nativeGoalCompletionEligible, true);
  assert.deepEqual(terminal.nextTaskIds, []);
  assert.equal(terminal.hostAction, null);
  assert.deepEqual(await exit({ goalScope: 'initiative' }), terminal, 'terminal never creates another Goal');
  await fs.writeFile(path.join(h.project, 'src/app.js'), 'export const changed = true;\n');
  await h.commit('test: changed source');
  assert.equal((await exit()).status, 'reconciliation-required');
  card.planFingerprint = (await h.command('plan')).plan.planFingerprint;
  assert.equal((await exit()).status, 'phase-unverified', 'resume revalidates source instead of replaying acceptance');
  console.log('Lifecycle phase exit selftest: PASS (real receipt/dispatch/recovery path and protected negative cases)');
} finally {
  await h.cleanup();
}
