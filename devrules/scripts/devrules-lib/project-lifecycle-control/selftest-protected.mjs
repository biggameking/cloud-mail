import fs from 'node:fs/promises';
import path from 'node:path';

import { buildLifecyclePlan } from './planner.mjs';
import { capabilityMap, targetMap } from './registry.mjs';
import { createAdoptionReceipt, reconcileReceipts } from './receipts.mjs';
import { scanRepository } from './scanner.mjs';
import { resolveStatePaths } from './state.mjs';

export async function runProtectedSelftest(harness, context) {
  const {
    project,
    check,
    equal,
    rejects,
    git,
    command,
    commit,
    writeArtifact,
    genericReceipt,
  } = harness;
  const { registry } = context;

  const currentSource = git(['rev-parse', 'HEAD']);
  const lifecycle2 = await writeArtifact('lifecycle-assessment-2', {
    schemaVersion: 1,
    recordType: 'project-lifecycle-assessment-receipt',
    status: 'passed',
    sourceCommit: currentSource,
  });
  await command('record', { apply: true, capability: 'product.lifecycle-assessment', artifact: lifecycle2 });
  const currentSource2 = git(['rev-parse', 'HEAD']);
  const acceptance2 = await writeArtifact('product-acceptance-2', {
    schemaVersion: 1,
    recordType: 'devrules-release-assurance-receipt',
    track: 'product-acceptance',
    status: 'passed',
    candidate: { sourceCommit: currentSource2 },
  });
  await command('record', { apply: true, capability: 'product.acceptance', artifact: acceptance2 });
  const currentSource3 = git(['rev-parse', 'HEAD']);
  const audit2 = await writeArtifact('full-audit-2', {
    schemaVersion: 1,
    recordType: 'devrules-release-assurance-receipt',
    track: 'full-repository-audit',
    status: 'passed',
    candidate: { sourceCommit: currentSource3 },
  });
  await command('record', { apply: true, capability: 'repository.full-audit', artifact: audit2 });
  equal((await command('status')).complete, true, 'fresh evidence restores target completion');

  await fs.appendFile(path.join(project, acceptance2), '\n');
  const tamperStatus = await command('status');
  equal(tamperStatus.complete, false, 'tampered artifact is rejected as stale');
  check(tamperStatus.receiptIntegrityChanges >= 1, 'artifact integrity change reported');
  await fs.writeFile(path.join(project, acceptance2), `${JSON.stringify({
    schemaVersion: 1,
    recordType: 'devrules-release-assurance-receipt',
    track: 'product-acceptance',
    status: 'passed',
    candidate: { sourceCommit: currentSource2 },
  }, null, 2)}\n`);
  await command('reconcile', { apply: true });

  const failedSource = git(['rev-parse', 'HEAD']);
  const failedAcceptance = await writeArtifact('product-acceptance-failed', {
    schemaVersion: 1,
    recordType: 'devrules-release-assurance-receipt',
    track: 'product-acceptance',
    status: 'blocked',
    candidate: { sourceCommit: failedSource },
  });
  await command('record', { apply: true, capability: 'product.acceptance', artifact: failedAcceptance });
  const blockedStatus = await command('status');
  check(blockedStatus.blockingTaskIds.includes('lifecycle:product.acceptance'), 'current failed evidence blocks optimistic retry');
  equal(blockedStatus.lifecycleStatus, 'actionable', 'blocked local evidence permits a bounded diagnostic step');
  equal((await command('advance', { apply: true, limit: 1 })).status, 'dispatched', 'unclassified local evidence receives one diagnostic dispatch');
  const diagnosticStatePaths = await resolveStatePaths(project);
  const diagnosticPacket = JSON.parse(await fs.readFile(path.join(diagnosticStatePaths.root, 'dispatch/product.acceptance.json'), 'utf8'));
  equal(diagnosticPacket.executionIntent, 'diagnose', 'a blocked receipt dispatches read-only diagnosis rather than retry');

  const repairSource = git(['rev-parse', 'HEAD']);
  const repairArtifact = await writeArtifact('product-acceptance-repair', {
    schemaVersion: 1, recordType: 'devrules-release-assurance-receipt', track: 'product-acceptance',
    status: 'failed', candidate: { sourceCommit: repairSource },
  });
  await command('record', { apply: true, capability: 'product.acceptance', artifact: repairArtifact });
  const repairStatus = await command('status');
  equal(repairStatus.lifecycleStatus, 'actionable', 'a current local failure remains actionable for repair');
  check(repairStatus.nextTaskIds.includes('lifecycle:product.acceptance'), 'failed local owner is scheduled for repair');
  equal(repairStatus.complete, false, 'a repair dispatch never satisfies acceptance');
  const repairDispatch = await command('advance', { apply: true, limit: 1 });
  equal(repairDispatch.status, 'dispatched', 'CLI emits a bounded local repair dispatch');
  const repairStatePaths = await resolveStatePaths(project);
  const repairPacket = JSON.parse(await fs.readFile(path.join(repairStatePaths.root, 'dispatch/product.acceptance.json'), 'utf8'));
  equal(repairPacket.executionIntent, 'repair', 'repair intent survives packet persistence');
  check(repairPacket.instruction.some((line) => line.includes(repairArtifact)), 'repair packet binds current failing evidence');
  await command('handoff', { apply: true });
  const handoffText = await fs.readFile(path.join(repairStatePaths.root, 'HANDOFF.md'), 'utf8');
  check(handoffText.includes(`Diagnose the current failure at \`${repairArtifact}\``), 'handoff retains the actionable repair and evidence');
  equal((await command('advance', { apply: true, limit: 1 })).status, 'no-progress-blocked', 'unchanged repair cannot create a retry loop');
  const rewrittenFailure = await writeArtifact('product-acceptance-rewritten-failure', {
    schemaVersion: 1, recordType: 'devrules-release-assurance-receipt', track: 'product-acceptance',
    status: 'failed', candidate: { sourceCommit: repairSource }, observedAt: '2026-09-08T01:00:00.000Z',
  });
  await command('record', { apply: true, capability: 'product.acceptance', artifact: rewrittenFailure });
  equal((await command('advance', { apply: true, limit: 1 })).status, 'no-progress-blocked', 'a new report path and timestamp cannot reset the repair fuse');
  const beforeSourceChange = JSON.parse(await fs.readFile(repairStatePaths.snapshot, 'utf8'));
  await fs.appendFile(path.join(project, 'src/app.js'), '// actual implementation revision\n');
  await commit('fix: change the failed implementation input');
  const changedInput = await command('reconcile', { apply: true });
  const afterSourceChange = JSON.parse(await fs.readFile(repairStatePaths.snapshot, 'utf8'));
  check(beforeSourceChange.source.executionFingerprint !== afterSourceChange.source.executionFingerprint, 'actual implementation changes open a new execution input');
  check(changedInput.nextTaskIds.includes('lifecycle:product.lifecycle-assessment'), 'changed input resumes through its current prerequisite owner');

  await rejects(command('plan', { target: 'ios.app-store.production' }), /incompatible/);
  await rejects(resolveStatePaths(project, '../escape'));

  await fs.mkdir(path.join(project, 'Fixture.xcodeproj'), { recursive: true });
  await fs.writeFile(path.join(project, 'Fixture.xcodeproj/project.pbxproj'), '// fixture\n');
  await commit('feat: add Apple project identity');
  const appleSnapshot = await scanRepository(project);
  check(appleSnapshot.product.apple, 'Apple project detected');
  const capabilities = capabilityMap(registry);
  const productionTarget = targetMap(registry).get('ios.app-store.production');
  const adoption = createAdoptionReceipt(appleSnapshot, registry.fingerprint);
  const syntheticReceipts = [adoption];
  for (const capability of registry.capabilities) {
    if (capability.id === 'project.adoption' || capability.id === 'apple.store-release') continue;
    syntheticReceipts.push(genericReceipt(capability.id, appleSnapshot.source.sourceFingerprint, {
      receiptType: capability.receiptType,
      producer: { owner: capability.owner, workflow: capability.workflow },
      recordedAt: `2026-09-04T00:00:${String(syntheticReceipts.length).padStart(2, '0')}.000Z`,
    }));
  }
  const syntheticIndex = { schemaVersion: 1, recordType: 'project-lifecycle-receipt-index', receipts: syntheticReceipts };
  const noDecisions = { schemaVersion: 1, recordType: 'project-lifecycle-decisions', decisions: [] };
  const protectedPlan = buildLifecyclePlan({ registry, target: productionTarget, snapshot: appleSnapshot, receiptIndex: syntheticIndex, decisions: noDecisions });
  equal(protectedPlan.status, 'awaiting_user_decision', 'production target waits for user');
  const productionTask = protectedPlan.tasks.find((item) => item.capabilityId === 'apple.store-release');
  equal(productionTask.state, 'awaiting_user_decision', 'A4 task cannot self-start');
  const approvedDecision = {
    id: 'fixture-user-decision',
    status: 'approved',
    confirmedBy: 'user',
    targetId: productionTarget.id,
    capabilityId: 'apple.store-release',
    bindingFingerprint: productionTask.decisionBindingFingerprint,
  };
  const approvedPlan = buildLifecyclePlan({
    registry,
    target: productionTarget,
    snapshot: appleSnapshot,
    receiptIndex: syntheticIndex,
    decisions: { schemaVersion: 1, recordType: 'project-lifecycle-decisions', decisions: [approvedDecision] },
  });
  equal(approvedPlan.tasks.find((item) => item.capabilityId === 'apple.store-release').state, 'runnable', 'exact user decision unlocks dispatch only');
  equal(approvedPlan.complete, false, 'approval is not a production release receipt');

  const reviewReceipt = syntheticReceipts.find((item) => item.capabilityId === 'apple.review-risk');
  const selective = reconcileReceipts(
    syntheticIndex,
    capabilities,
    { ...appleSnapshot, source: { ...appleSnapshot.source, sourceFingerprint: 'f'.repeat(64) } },
    [{ type: 'apple_policy_changed' }],
  );
  check(selective.index.receipts.find((item) => item.id === reviewReceipt.id).stale, 'Apple policy change invalidates review risk');
  check(!selective.index.receipts.find((item) => item.capabilityId === 'repository.full-audit').stale, 'Apple policy change does not invalidate full repository audit');

  const auditState = await command('audit-state');
  check(['pass', 'fail'].includes(auditState.status), 'state audit produces an explicit verdict');
}
