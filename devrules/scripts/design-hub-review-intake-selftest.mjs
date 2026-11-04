import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {commandReceipt} from './design-hub-phase4-acceptance.mjs';
import {designHubDigest} from './devrules-lib/design-hub/contract.mjs';
import {compileEvidenceBoundCritique} from './devrules-lib/design-hub/critique.mjs';
import {verifyCandidateEvidenceArtifacts} from './devrules-lib/design-hub/review-evidence.mjs';
import {reviewFixture,pairwiseRequest} from './design-hub-review-fixtures.mjs';
import {createBlindPairwiseBoard} from './devrules-lib/design-hub/pairwise.mjs';
import {renderBlindPairwiseReviewBoard} from './devrules-lib/design-hub/blind-review-board.mjs';
let failed=0,passed=0;
async function test(name,fn){try{await fn();passed++;console.log('PASS',name);}catch(e){failed++;console.error('FAIL',name,e.message);}}
for(const [id,payload]of [['module-compile-dry-run',{status:'stale'}],['module-audit',{status:'fail',summary:{failed:1}}],['strict-audit',{issues:[{severity:'error'}]}],['private-project-pilots',{status:'fail'}],['module-audit',{}]])await test(`nonpassing JSON ${id}`,()=>{
 const r=commandReceipt({id,category:'test',program:'node',args:[]},{ok:true,exitCode:0,stdout:Buffer.from(JSON.stringify(payload)),stderr:Buffer.alloc(0)});assert.equal(r.status,'fail');
});
for (const [id,payload] of [
 ['module-audit',{status:'pass',summary:{failed:0}}],
 ['module-compile-dry-run',{status:'current',actions:[]}],
 ['strict-audit',{issues:[]}],['private-project-pilots',{status:'pass'}],
]) await test(`passing semantic receipt ${id}`,()=>{
 const r=commandReceipt({id,category:'test',program:'node',args:[]},{ok:true,exitCode:0,stdout:Buffer.from(JSON.stringify(payload)),stderr:Buffer.alloc(0)});assert.equal(r.status,'pass');assert.equal(r.semanticStatus,'pass');
});
await test('invalid JSON semantic result',()=>{const r=commandReceipt({id:'module-audit',category:'test',program:'node',args:[]},{ok:true,exitCode:0,stdout:Buffer.from('not-json'),stderr:Buffer.alloc(0)});assert.equal(r.status,'fail');});
const base=await reviewFixture();
try {
 const source={candidateSet:base.candidateSet,evidenceBundle:base.evidenceBundle,evidenceVerification:base.evidenceVerification,criticRegistry:base.criticRegistry,request:base.request,observationSet:base.observationSet};
 const critique=compileEvidenceBoundCritique(source).critiqueBundle;
 const request=pairwiseRequest(base.candidateSet,critique),board=createBlindPairwiseBoard({candidateSet:base.candidateSet,critiqueBundle:critique,request}).board;
 await test('render rejects resealed caller order',()=>{const b=structuredClone(board);const [a,c]=b.presentationOrder.map(x=>x.candidateId);b.presentationOrder[0].candidateId=c;b.presentationOrder[1].candidateId=a;b.orderDigest=designHubDigest(b.presentationOrder);assert.throws(()=>renderBlindPairwiseReviewBoard({candidateSet:base.candidateSet,critiqueBundle:critique,board:b}),/blind-order/);});
 await test('render rejects hidden critical finding',()=>{const c=structuredClone(critique);const o=c.candidateCritiques.find(x=>x.role==='accessibility');o.verdict='fail';o.largestResidualFamily='accessibility';Object.assign(o.findings[0],{polarity:'concern',severity:'critical',vetoClass:'accessibility-blocker',finding:'A required action is unreachable.',repairHypothesis:'Restore reachability.'});const b={...board,critiqueBundleDigest:designHubDigest(c)};assert.throws(()=>renderBlindPairwiseReviewBoard({candidateSet:base.candidateSet,critiqueBundle:c,board:b}),/veto|blind-order/);});
 const rebind=async x=>{
  x.candidateSet.contentLockDigest=designHubDigest(x.candidateSet.contentLock);
  x.evidenceBundle.candidateSetDigest=designHubDigest(x.candidateSet);x.evidenceBundle.contextLock.contentLockDigest=x.candidateSet.contentLockDigest;
  x.evidenceVerification=(await verifyCandidateEvidenceArtifacts({evidenceRoot:base.evidenceRoot,evidenceBundle:x.evidenceBundle})).verification;
  x.request.candidateSetDigest=designHubDigest(x.candidateSet);x.request.evidenceBundleDigest=designHubDigest(x.evidenceBundle);x.request.evidenceVerificationDigest=designHubDigest(x.evidenceVerification);
  x.observationSet.candidateSetDigest=designHubDigest(x.candidateSet);x.observationSet.evidenceBundleDigest=designHubDigest(x.evidenceBundle);x.observationSet.requestDigest=designHubDigest(x.request);
 };
 await test('missing locked state coverage',async()=>{const x=structuredClone(source);x.candidateSet.contentLock.states.push('unobserved-new-state');x.evidenceBundle.contextLock.states.push('unobserved-new-state');await rebind(x);assert.throws(()=>compileEvidenceBoundCritique(x),/evidence.*coverage|state.*coverage/);});
 await test('declared partial evidence presented complete',async()=>{const x=structuredClone(source);x.evidenceBundle.status='partial';await rebind(x);assert.throws(()=>compileEvidenceBoundCritique(x),/partial|incomplete/);});
 await test('candidate with generator-only evaluation',async()=>{const x=structuredClone(source);x.request.evaluatorSeparation.criticActorIds.push(x.request.evaluatorSeparation.generatorActorId);for(const o of x.observationSet.observations)if(o.candidateId===x.candidateSet.candidates[0].id)o.evaluatorActorId=x.request.evaluatorSeparation.generatorActorId;await rebind(x);assert.throws(()=>compileEvidenceBoundCritique(x),/independent/);});
 await test('independent actor has no observation',async()=>{const x=structuredClone(source);x.request.evaluatorSeparation.criticActorIds.push(x.request.evaluatorSeparation.generatorActorId);for(const o of x.observationSet.observations)o.evaluatorActorId=x.request.evaluatorSeparation.generatorActorId;const o=x.observationSet.observations[0];o.evaluatorActorId='independent-critic';o.verdict='not-observed';o.findings=[];o.limitations=['No actual observation.'];await rebind(x);assert.throws(()=>compileEvidenceBoundCritique(x),/independent/);});
 const byteDigest=b=>`sha256:${crypto.createHash('sha256').update(b).digest('hex')}`;
 async function verifyBytes(payload,extension,kind){const bundle=structuredClone(base.evidenceBundle),record=bundle.records[0];record.path=`malformed.${extension}`;record.kind=kind;record.digest=byteDigest(payload);await fs.writeFile(path.join(base.evidenceRoot,record.path),payload);return verifyCandidateEvidenceArtifacts({evidenceRoot:base.evidenceRoot,evidenceBundle:bundle});}
 await test('invalid UTF-8 JSON',async()=>{await assert.rejects(()=>verifyBytes(Buffer.from([123,34,120,34,58,34,255,34,125]),'json','content-state'),/utf|json-invalid/);});
 function chunk(type,data){const name=Buffer.from(type);let crc=0xffffffff;for(const b of Buffer.concat([name,data])){crc^=b;for(let i=0;i<8;i++)crc=(crc&1)?0xedb88320^(crc>>>1):crc>>>1;}const n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(data.length);c.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([n,name,data,c]);}
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(1,0);ihdr.writeUInt32BE(1,4);ihdr[8]=8;ihdr[9]=3;
 const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(Buffer.from([0,0]))),chunk('IEND',Buffer.alloc(0))]);
 await test('indexed PNG missing palette',async()=>{await assert.rejects(()=>verifyBytes(png,'png','screenshot'),/palette|plte/);});
}finally{await base.cleanup();}
console.log(`review intake: ${passed} pass, ${failed} fail`);if(failed)process.exitCode=1;
