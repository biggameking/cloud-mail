import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {designHubDigest} from './devrules-lib/design-hub/contract.mjs';
import {compilePreferenceObservation} from './devrules-lib/design-hub/preference-observation.mjs';
import {planPreferencePromotion} from './devrules-lib/design-hub/preference-resolution.mjs';
import {preferenceFixture} from './design-hub-preference-fixtures.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const f=await preferenceFixture();try{
 const args={templateRoot:root,request:f.promotionRequest,observations:[f.firstObservation,f.secondObservation],confirmations:[f.firstAttribution]};
 const result=await planPreferencePromotion(args);assert.equal(result.status,'eligible');assert.equal(result.writeCount,0);assert.equal(result.observed.independentDecisionCount,2);assert.deepEqual(await planPreferencePromotion(args),result);
 const reject=async(modify)=>{const next=structuredClone(args);modify(next);await assert.rejects(()=>planPreferencePromotion(next));};
 await reject(v=>v.observations={});
 await reject(v=>v.request.observationDigests.pop());
 await reject(v=>v.request.userRef='user-2222222222222222');
 await reject(v=>{v.confirmations[0].decisionReceiptDigest='sha256:'+'f'.repeat(64);v.request.explicitConfirmationDigests=v.confirmations.map(designHubDigest)});
 await reject(v=>{v.request.targetScope='global-hypothesis';v.request.scopeRef='global'});
 // Rephrasing a confirmation or repeating the same decision is not new evidence.
 const duplicate=structuredClone(args);const another={...f.firstAttribution,attributionId:'same-decision-another-attribution'};
 duplicate.observations=[f.firstObservation,compilePreferenceObservation({...f.proof,context:f.context,attribution:another}).observation];duplicate.request.observationDigests=duplicate.observations.map(designHubDigest).sort();
 assert.equal((await planPreferencePromotion(duplicate)).status,'insufficient-evidence');
 const repeated=structuredClone(args);repeated.confirmations.push(another);repeated.request.explicitConfirmationDigests=repeated.confirmations.map(designHubDigest).sort();
 assert.equal((await planPreferencePromotion(repeated)).observed.explicitConfirmationCount,1);
 const conflict=structuredClone(args);conflict.observations.push(f.conflictObservation);conflict.request.observationDigests=conflict.observations.map(designHubDigest).sort();conflict.request.conflictObservationDigests=[designHubDigest(f.conflictObservation)];
 const contested=await planPreferencePromotion(conflict);assert.equal(contested.status,'contested');assert.equal(contested.record.applyMode,'never-auto');assert.equal(contested.record.conflictObservationDigests.length,1);
 const custom=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'preference-policy-')));
 try{await fs.mkdir(path.join(custom,'design-hub'));const policy=JSON.parse(await fs.readFile(path.join(root,'design-hub/preference-policy.json')));policy.promotion.project.maximumApplyMode='never-auto';await fs.writeFile(path.join(custom,'design-hub/preference-policy.json'),JSON.stringify(policy));assert.equal((await planPreferencePromotion({...args,templateRoot:custom})).record.applyMode,'never-auto')}finally{await fs.rm(custom,{recursive:true,force:true})}
 const expired=structuredClone(args);expired.request.asOf='2036-08-30';assert((await planPreferencePromotion(expired)).record.confidence<result.record.confidence);
}finally{await f.cleanup()}
console.log('design-hub preference promotion selftest: PASS');
