#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {recordOutcomeObservation,readGrowthState,compileLearningCandidate,loadExperienceFeedback,intelligenceDigest,runIntelligenceKernelCli,assessDevRulesFeature,replayDecisionPacket} from './devrules-lib/intelligence-kernel/index.mjs';
import {outcomeClaim,cycleObservationBinding,OUTCOME_ADAPTER_KINDS} from './devrules-lib/intelligence-kernel/outcome-contract.mjs';
import {readOutcomeArtifact} from './devrules-lib/intelligence-kernel/outcome-verification.mjs';
import {outcomeFixture,outcomeInput,removeIntelligenceFixture} from './intelligence-kernel-outcome-test-support.mjs';
const {root,packet,open}=await outcomeFixture(),now='2026-08-29T12:10:00.000Z';let count=0;
try {
 const cycle=await open('verify-a');let pair=await outcomeInput(root,cycle,'verify-a');
 const original=structuredClone(pair.receipt),stateFile=path.join(root,'.devrules/intelligence-kernel/growth/state.json'),before=await fs.readFile(stateFile);
 const cases=[
  ['owner mismatch',r=>r.owner='foreign-owner'],['cycle mismatch',r=>r.cycleDigest=`sha256:${'0'.repeat(64)}`],['claim mismatch',r=>r.claimDigest=`sha256:${'0'.repeat(64)}`],
  ['incomplete window',r=>r.window.complete=false],['wrong window',r=>r.window.description='instant acceptance'],['pre-cycle window',r=>r.window.startedAt='2025-01-01T00:00:00.000Z'],
  ['future review',r=>r.reviewedAt='2027-01-01T00:00:00.000Z'],['uncovered outcome',r=>r.checks.pop()],['duplicate criterion',r=>r.checks[1]=structuredClone(r.checks[0])],
  ['unbound check evidence',r=>r.checks[0].evidenceRefs=['missing']],['failed success indicator',r=>r.checks[0].result='not-met'],['triggered failure threshold',r=>r.checks.at(-1).result='met'],
  ['fixture receipt',r=>r.testFixture=true],['synthetic receipt',r=>r.synthetic=true],['nonreal receipt',r=>r.realObserved=false],['changed source digest',r=>r.sourceFiles[0].digest=`sha256:${'0'.repeat(64)}`],
  ['unknown receipt field',r=>r.permissionGranted=true],['self-attestation artifact',r=>{r.sourceFiles[0].ref=pair.input.verificationRef;}],
 ];
 for(const [name,change] of cases){pair.receipt=structuredClone(original);change(pair.receipt);await fs.writeFile(path.join(root,pair.input.verificationRef.slice(5)),JSON.stringify(pair.receipt));await assert.rejects(()=>recordOutcomeObservation(root,pair.input,{apply:true,now}),undefined,name);assert.deepEqual(await fs.readFile(stateFile),before);count++;}
 await fs.writeFile(path.join(root,pair.input.verificationRef.slice(5)),JSON.stringify(original));
 for(const change of [i=>i.evidence[0].freshness='stale',i=>delete i.evidence[0].observedAt,i=>i.evidence[0].observedAt='2027-01-01T00:00:00.000Z',i=>i.sourceRef='git:merged',i=>i.evidence[0].ref='git:merged']) {
   const i=structuredClone(pair.input);change(i);const r={...original,claimDigest:intelligenceDigest(outcomeClaim(i))};await fs.writeFile(path.join(root,i.verificationRef.slice(5)),JSON.stringify(r));await assert.rejects(()=>recordOutcomeObservation(root,i,{apply:true,now}));count++;
 }
 await fs.writeFile(path.join(root,pair.input.verificationRef.slice(5)),JSON.stringify(original));
 for(const ref of ['file:../outside','file:/absolute','file:.git/config','file:.devrules/intelligence-kernel/growth/state.json']){await assert.rejects(()=>readOutcomeArtifact(root,ref));count++;}
 await fs.symlink('outcomes',path.join(root,'tmp/outcome-link'));await assert.rejects(()=>readOutcomeArtifact(root,'file:tmp/outcome-link/source-verify-a.json'),/symlink/);count++;
 const sourcePath=path.join(root,pair.input.sourceRef.slice(5)),bytes=await fs.readFile(sourcePath);await fs.writeFile(sourcePath,'tampered');await assert.rejects(()=>recordOutcomeObservation(root,pair.input,{apply:true,now}),/digest/);await fs.writeFile(sourcePath,bytes);count++;
 // Exercise actual CLI dry run without creating a new state revision.
 const inputPath=path.join(root,'tmp/outcome-input.json');await fs.writeFile(inputPath,JSON.stringify(pair.input));let out='';const cli=await runIntelligenceKernelCli(['growth-observe','--repo',root,'--input',inputPath,'--at',now,'--json'],{stdout:s=>{out+=s;}});assert.equal(cli.exitCode,0);assert.equal(JSON.parse(out).applied,false);assert.deepEqual(await fs.readFile(stateFile),before);count++;
 const first=await recordOutcomeObservation(root,pair.input,{apply:true,now});
 await fs.writeFile(sourcePath,'changed after observation');await assert.rejects(()=>loadExperienceFeedback(root,packet.proposal),/digest/);await fs.writeFile(sourcePath,bytes);count++;
 const secondCycle=await open('verify-b','2026-08-29T12:02:00.000Z'),second=await outcomeInput(root,secondCycle,'verify-b');await recordOutcomeObservation(root,second.input,{apply:true,now});
 const state=(await readGrowthState(root)).state,lessonKey=first.result.observation.lessonKey;
 assert.equal(compileLearningCandidate(state,{lessonKey,targetOwner:'memory-governance'}).status,'candidate');
 const later=await assessDevRulesFeature({root,proposal:packet.proposal,activationLevel:'L2',now});
 assert.equal(later.decisionPacket.systemSnapshot.validatedExperience.length,2);
 const receiptPath=path.join(root,pair.input.verificationRef.slice(5)),receiptBytes=await fs.readFile(receiptPath);await fs.writeFile(receiptPath,'{}');
 assert.equal(replayDecisionPacket(later.decisionPacket).identical,true);
 const unavailable=await assessDevRulesFeature({root,proposal:packet.proposal,activationLevel:'L2',now});
 assert.equal(unavailable.decisionPacket.systemSnapshot.unknowns.find(u=>u.id==='validated-experience-unavailable').blocking,true);
 await fs.writeFile(receiptPath,receiptBytes);count++;
 for(const changes of [{reusableLesson:'token=secret-credential-value'},{actualOutcomes:['Private /Users/example/secrets.txt']},{counterexamples:[42]}]) {
   const input={...pair.input,...changes};await assert.rejects(()=>recordOutcomeObservation(root,input,{apply:true,now}));count++;
 }

 for(const alter of [s=>{const v=s.observations[1].verification;v.receipt.contextRef=s.observations[0].verification.receipt.contextRef;v.receiptDigest=intelligenceDigest(v.receipt);},s=>{const v=s.observations[1].verification;v.receipt.sourceFiles[0].digest=s.observations[0].verification.receipt.sourceFiles[0].digest;v.receiptDigest=intelligenceDigest(v.receipt);}]){const s=structuredClone(state);alter(s);assert.equal(compileLearningCandidate(s,{lessonKey,targetOwner:'memory-governance'}).status,'blocked');count++;}
 // Every adapter has an explicitly described payload and source-bound receipt.
 for(const [index,adapter]of OUTCOME_ADAPTER_KINDS.entries()){
   const c={...cycle,cycleId:`adapter-${index}`,contextKey:`adapter-context-${index}`};
   const overrides={adapter,classification:adapter==='validated-success'?'success':adapter==='rollback'?'rollback':'partial',userCorrection:adapter==='user-correction'?'Observed correction.':'',regressionOrRework:['regression','rework'].includes(adapter)?'Observed failing route.':'',costImpact:adapter==='cost'?'Duration rose from 1s to 2s.':'',qualityImpact:adapter==='quality'?'Defects rose from 0 to 1.':'',unexpectedEffects:adapter==='unexpected-outcome'?['Unexpected latency.']:[]};
   const p=await outcomeInput(root,c,`adapter-${index}`,overrides);if(adapter==='rollback')p.receipt.checks[0].result='not-met';await p.save();
   const {loadOutcomeVerification}=await import('./devrules-lib/intelligence-kernel/outcome-verification.mjs');const {adaptOutcomeEvent}=await import('./devrules-lib/intelligence-kernel/outcome-adapters.mjs');
   const v=await loadOutcomeVerification(root,p.input.verificationRef,outcomeClaim(p.input),c,now);assert.equal(adaptOutcomeEvent(p.input,c,{verification:v,now}).adapter,adapter);count++;
 }
 console.log(`outcome verification: ${count} binding, filesystem, CLI, feedback, independence and adapter checks PASS (fixtures only)`);
}finally{await removeIntelligenceFixture(root);}
