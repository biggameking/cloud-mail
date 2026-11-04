#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { assessDevRulesFeature, evaluateFeatureActivation, intelligenceDigest, recordGrowthSignal, openGrowthCycle } from './devrules-lib/intelligence-kernel/index.mjs';
import { FIXED_TIME, createIntelligenceFixture, removeIntelligenceFixture } from './intelligence-kernel-test-support.mjs';
const root = await createIntelligenceFixture({ git: true });
const failures = []; let checked = 0;
async function check(name, run) { checked += 1; try { await run(); } catch (error) { failures.push(`${name}: ${error.message}`); } }
function seal(receipt) { delete receipt.receiptDigest; receipt.receiptDigest = intelligenceDigest(receipt); return receipt; }
try {
  const action = { risk:'low', reversible:true, normativeMutation:false, createsOwner:false, globalMutation:false, irreversible:false, localOnly:false, fallbackOwner:'scripts/routing-owner.mjs', scopeRefs:['test:bounded-change'], specialistOwners:[] };
  const { decisionPacket } = await assessDevRulesFeature({ root, now:FIXED_TIME, activationLevel:'L2', proposal:{
    request:'Improve bounded prompt context discovery while preserving route ownership.', problem:'A bounded routing behavior is missing.',
    expectedOutcomes:['Expose bounded discovery.'], rollback:'Revert the bounded change.', metadata:{ activationActionDigest:intelligenceDigest(action) },
    evidence:[{ id:'ev-growth-boundary', kind:'runtime-observation', ref:'test:bounded-change', claim:'One bounded behavior is missing.', freshness:'fresh', observedAt:FIXED_TIME }],
  } });
  const activationRequest = { proposal:decisionPacket.proposal, decisionPacket, action, activationLevel:'L2', now:FIXED_TIME, currentAuthority:{repository:decisionPacket.systemSnapshot.repository,commitSha:decisionPacket.systemSnapshot.commitSha,authorityDigest:decisionPacket.systemSnapshot.authorityDigest,commitVerified:true,authorityWorktreeStatus:'clean',workingTreeDigest:decisionPacket.systemSnapshot.workingTreeDigest} };
  const activationReceipt = evaluateFeatureActivation(activationRequest); assert.equal(activationReceipt.status,'pass');
  const recorded=await recordGrowthSignal(root,{ problem:'A bounded routing behavior is missing.', sourceRef:'test:bounded-change' },{ now:FIXED_TIME,apply:true });
  const input={ decisionPacket,activationReceipt,activationRequest,signalIds:[recorded.result.signal.signalId] };
  await check('positive bound cycle remains eligible',async()=>assert.equal((await openGrowthCycle(root,input,{now:FIXED_TIME})).result.status,'opened'));
  for (const changed of [{actionDigest:'sha256:'+'a'.repeat(64)},{authorityScope:'execute'},{blockers:['failed']},{activationLevel:'L0'},{extra:'unreviewed'}]) {
    await check('altered resealed activation receipt fails closed',async()=>assert.rejects(()=>openGrowthCycle(root,{...input,activationReceipt:seal({...activationReceipt,...changed})},{now:FIXED_TIME})));
  }
  await check('changed activation request cannot reuse receipt',async()=>assert.rejects(()=>openGrowthCycle(root,{...input,activationRequest:{...activationRequest,action:{...action,scopeRefs:['test:other-target']}}},{now:FIXED_TIME})));
  await check('missing activation source cannot be treated as passing review',async()=>assert.rejects(()=>openGrowthCycle(root,{...input,activationRequest:undefined},{now:FIXED_TIME})));
  await check('fresh root authority is checked when cycle opens',async()=>{
    const file=path.join(root,'rules/architecture-governance.md');const bytes=await fs.readFile(file);
    await fs.appendFile(file,'\nUncommitted authority change.\n');
    try { await assert.rejects(()=>openGrowthCycle(root,input,{now:FIXED_TIME})); } finally { await fs.writeFile(file,bytes); }
  });
  await check('malformed action plan is not coerced',async()=>assert.rejects(()=>openGrowthCycle(root,{...input,actionPlan:[{summary:{unreviewed:true}}]},{now:FIXED_TIME})));
  await check('unknown cycle request fields are not discarded',async()=>assert.rejects(()=>openGrowthCycle(root,{...input,nonGoals:['Preserve this restriction.']},{now:FIXED_TIME})));
  assert.deepEqual(failures,[],`${failures.length}/${checked} failed\n${failures.join('\n')}`);
  process.stdout.write(`intelligence-kernel growth binding selftest: PASS (${checked} cases)\n`);
} finally { await removeIntelligenceFixture(root); }
