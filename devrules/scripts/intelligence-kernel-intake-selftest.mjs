#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { normalizeFeatureProposal, assessDevRulesFeature, inspectDevRulesRepository, replayDevRulesDecision } from './devrules-lib/intelligence-kernel/index.mjs';
import { createIntelligenceFixture, removeIntelligenceFixture, FIXED_TIME } from './intelligence-kernel-test-support.mjs';
const gaps=[];const roots=[];
async function check(label,fn){try{await fn();}catch(error){gaps.push(`${label}: ${error.message}`);}}
for (const [field,value] of [['constraints',{}],['nonGoals',{}],['expectedOutcomes','ignored'],['evidence',{}],['metadata','ignored'],['request',42],['schemaVersion',2],['unexpected','discarded']]) {
 await check(`malformed ${field} cannot be discarded`,()=>assert.throws(()=>normalizeFeatureProposal({request:'Preserve exact criteria',[field]:value},{now:FIXED_TIME})));
}
const proposal={request:'Reuse routing.context-injection@1.',expectedOutcomes:['Reuse the current owner'],rollback:'No mutation; discard the recommendation',evidence:[{id:'ev-intake',kind:'runtime-observation',ref:'fixture:intake',claim:'The routing capability is required',freshness:'fresh',observedAt:FIXED_TIME}]};
try {
 const root=await createIntelligenceFixture();roots.push(root);
 const original=await assessDevRulesFeature({root,proposal,commitSha:'a'.repeat(40),activationLevel:'L2',now:FIXED_TIME});
 await check('declared SHA without Git is not verified provenance',()=>assert.equal(original.decisionPacket.decision.type,'DEFER_MISSING_EVIDENCE'));
 const systemic=normalizeFeatureProposal({...proposal,request:'Expand bounded autonomy',metadata:{systemic:true}},{now:FIXED_TIME});
 await check('replay cannot downgrade applicable activation',()=>assert.equal(replayDevRulesDecision({proposal:systemic,snapshot:original.decisionPacket.systemSnapshot,activationLevel:'L0',now:FIXED_TIME}).activation.level,'L3'));
 const git=(...args)=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false',...args],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_AUTHOR_NAME:'Intake Fixture',GIT_AUTHOR_EMAIL:'intake@example.invalid',GIT_COMMITTER_NAME:'Intake Fixture',GIT_COMMITTER_EMAIL:'intake@example.invalid'}}).trim();
 git('init','-q');git('add','.');git('commit','-qm','fixture');const commit=git('rev-parse','HEAD');
 await check('wrong explicit commit rejected',()=>assert.rejects(()=>inspectDevRulesRepository(root,{commitSha:'b'.repeat(40)})));
 const good=await assessDevRulesFeature({root,proposal,commitSha:commit,activationLevel:'L2',now:FIXED_TIME});assert.equal(good.decisionPacket.decision.type,'REUSE_EXISTING');
 await fs.appendFile(path.join(root,'rules/architecture-governance.md'),'Changed authority\n');
 const dirty=await assessDevRulesFeature({root,proposal,commitSha:commit,activationLevel:'L2',now:FIXED_TIME});
 await check('dirty authority is reviewed through exact content instead of requiring another authorization',()=>{assert.equal(dirty.decisionPacket.decision.type,'REUSE_EXISTING');assert.notEqual(dirty.decisionPacket.systemSnapshot.workingTreeDigest,good.decisionPacket.systemSnapshot.workingTreeDigest);});
 await fs.rm(path.join(root,'scripts/routing-owner.mjs'));
 const missing=await assessDevRulesFeature({root,proposal,activationLevel:'L1',now:FIXED_TIME});
 await check('missing current owner is not reusable',()=>assert.equal(missing.decisionPacket.decision.type,'DEFER_MISSING_EVIDENCE'));
} finally { for(const root of roots)await removeIntelligenceFixture(root); }
console.log('Intelligence foundation gaps:',JSON.stringify(gaps,null,2));assert.deepEqual(gaps,[]);console.log('intelligence-kernel intake selftest: PASS');
