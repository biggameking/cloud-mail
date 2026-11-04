#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  abandonGrowthCycle,
  assessDevRulesFeature,
  auditGrowthState,
  evaluateFeatureActivation,
  intelligenceDigest,
  growthStatus,
  importLegacyGrowthSignals,
  openGrowthCycle,
  recordGrowthSignal,
  resolveGrowthStatePaths,
  runIntelligenceKernelCli,
} from './devrules-lib/intelligence-kernel/index.mjs';
import { FIXED_TIME, createIntelligenceFixture, removeIntelligenceFixture } from './intelligence-kernel-test-support.mjs';

const root = await createIntelligenceFixture({ git: true });
try {
  const evidence = [{ id: 'ev-growth-problem', kind: 'runtime-observation', ref: 'test:growth-problem', claim: 'A recurring owner-local gap requires an observed extension.', freshness: 'fresh', observedAt: FIXED_TIME }];
  const action = { risk:'low', reversible:true, normativeMutation:false, createsOwner:false, globalMutation:false, irreversible:false, localOnly:false, fallbackOwner:'scripts/routing-owner.mjs', scopeRefs:['test:growth-problem'], specialistOwners:[] };
  const assessment = await assessDevRulesFeature({
    root,
    activationLevel: 'L2',
    now: FIXED_TIME,
    proposal: {
      request: 'Extend bounded prompt context discovery and observe the result.',
      problem: 'The existing route owner lacks one recurring bounded discovery behavior.',
      expectedOutcomes: ['The existing owner exposes the bounded discovery behavior.'],
      metadata: { frequency:'recurring', impact:'medium', observationWindow:'two representative feature runs', activationActionDigest:intelligenceDigest(action) },
      rollback: 'Revert the owner-local extension.',
      evidence,
    },
  });
  const snapshot = assessment.decisionPacket.systemSnapshot;
  const activationRequest = { proposal: assessment.decisionPacket.proposal, decisionPacket: assessment.decisionPacket, action, activationLevel:'L2', now:FIXED_TIME,
    currentAuthority:{repository:snapshot.repository,commitSha:snapshot.commitSha,authorityDigest:snapshot.authorityDigest,commitVerified:true,authorityWorktreeStatus:'clean',workingTreeDigest:snapshot.workingTreeDigest} };
  const activationReceipt = evaluateFeatureActivation(activationRequest);
  assert.equal(activationReceipt.status, 'pass');

  const signalInput = { kind: 'recurrence', problem: 'Bounded context discovery repeatedly misses the required owner-local behavior.', scope: 'routing.context-injection', sourceOwner: 'routing-runtime', sourceRef: 'test:growth-problem', contextKey: 'context-routing-a', evidence };
  const dry = await recordGrowthSignal(root, signalInput, { now: FIXED_TIME });
  assert.equal(dry.applied, false);
  assert.equal(await fs.lstat(path.join(root, '.devrules')).catch(() => null), null);

  await fs.mkdir(path.join(root,'tmp'));
  const inputPath=path.join(root,'tmp/signal.json');await fs.writeFile(inputPath,JSON.stringify(signalInput));
  let stdout='';const cli=await runIntelligenceKernelCli(['growth-signal','--repo',root,'--input',inputPath,'--json'],{stdout:(value)=>{stdout+=value}});
  assert.equal(cli.exitCode,0);assert.equal(JSON.parse(stdout).applied,false);
  assert.equal(await fs.lstat(path.join(root,'.devrules')).catch(()=>null),null);
  const recorded = await recordGrowthSignal(root, signalInput, { apply: true, now: FIXED_TIME });
  assert.equal(recorded.result.status, 'recorded');
  const duplicate = await recordGrowthSignal(root, signalInput, { apply: true, now: FIXED_TIME });
  assert.equal(duplicate.changed, false);

  const opened = await openGrowthCycle(root, {
    signalIds: [recorded.result.signal.signalId],
    decisionPacket: assessment.decisionPacket,
    activationReceipt, activationRequest,
    actionPlan: [{ id: 'implement-owner-extension', summary: 'Implement under the routing owner.', owner: 'routing-runtime' }],
  }, { apply: true, now: FIXED_TIME });
  assert.equal(opened.result.status, 'opened');
  assert.deepEqual(opened.result.cycle.successIndicators, assessment.decisionPacket.validationContract.successIndicators);
  assert.equal(opened.result.cycle.observationWindow, 'two representative feature runs');
  const existing = await openGrowthCycle(root, { signalIds: [recorded.result.signal.signalId], decisionPacket: assessment.decisionPacket, activationReceipt, activationRequest }, { apply: true, now: FIXED_TIME });
  assert.equal(existing.changed, false);

  const tampered = structuredClone(activationReceipt);
  tampered.reason = 'tampered';
  await assert.rejects(() => openGrowthCycle(root, { signalIds: [recorded.result.signal.signalId], decisionPacket: assessment.decisionPacket, activationReceipt: tampered, activationRequest }, { apply: true, now: FIXED_TIME }), /digest/);

  await fs.mkdir(path.join(root, 'memory'), { recursive: true });
  await fs.writeFile(path.join(root, 'memory/evolution-suggestions.md'), '# Evolution Suggestions\n\n## Problem repeated-route-gap\n\n- Repeated route gap should become a candidate signal, not canonical policy.\n');
  const imported = await importLegacyGrowthSignals(root, {}, { apply: true, now: '2026-08-29T12:05:00.000Z' });
  assert.ok(['applied', 'no-op'].includes(imported.result.status));
  assert.match(await fs.readFile(path.join(root, 'memory/evolution-suggestions.md'), 'utf8'), /candidate signal/);

  const abandoned = await abandonGrowthCycle(root, { cycleId: opened.result.cycle.cycleId, reason: 'Superseded before outcome observation.', evidence }, { apply: true, now: '2026-08-29T12:10:00.000Z' });
  assert.equal(abandoned.result.cycle.state, 'abandoned');
  assert.equal((await auditGrowthState(root)).status, 'pass');
  assert.ok((await growthStatus(root)).counts.signals >= 1);

  const paths = await resolveGrowthStatePaths(root);
  await fs.writeFile(paths.lockPath, 'held\n', { flag: 'wx' });
  await assert.rejects(() => recordGrowthSignal(root, { ...signalInput, sourceRef: 'test:locked', contextKey: 'context-routing-b' }, { apply: true, now: FIXED_TIME }), (error) => error.code === 'intelligence-growth-state-locked');
  await fs.rm(paths.lockPath, { force: true });

  process.stdout.write('intelligence-kernel growth Phase 4 selftest: PASS\n');
} finally {
  await removeIntelligenceFixture(root);
}
