import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {designHubDigest} from './devrules-lib/design-hub/contract.mjs';
import {resolvePreferences,planPreferencePromotion} from './devrules-lib/design-hub/preference-resolution.mjs';
import {preferenceFixture} from './design-hub-preference-fixtures.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const f=await preferenceFixture();try{
 const {record}=await planPreferencePromotion({templateRoot:root,request:f.promotionRequest,observations:[f.firstObservation,f.secondObservation],confirmations:[f.firstAttribution]});
 const request={schemaVersion:1,requestId:'resolve-test',userRef:f.context.userRef,context:f.context,recordDigests:[designHubDigest(record)],explicitInstructionDigest:'',projectAuthorityDirectiveDigest:'',asOf:'2026-08-31',status:'requested'};
 const args={templateRoot:root,request,records:[record]};
 assert.equal((await resolvePreferences(args)).recommendations.length,1);
 for(const property of ['explicitInstructionDigest','projectAuthorityDirectiveDigest']){const next=structuredClone(args);next.request[property]='sha256:'+'a'.repeat(64);const r=await resolvePreferences(next);assert.equal(r.status,'overridden');assert.equal(r.recommendations.length,0);}
 for(const [key,value]of [['projectRef','project-2222222222222222'],['surfaceIds',['other-surface']],['platform','desktop']]){const next=structuredClone(args);next.request.context[key]=value;assert.equal((await resolvePreferences(next)).recommendations.length,0);}
 const early=structuredClone(args);early.request.asOf='2026-08-20';assert.equal((await resolvePreferences(early)).recommendations.length,0);
 const duplicates=structuredClone(args);duplicates.records.push({...record,confidence:0.7});duplicates.request.recordDigests=duplicates.records.map(designHubDigest);await assert.rejects(()=>resolvePreferences(duplicates),/record-id-duplicate/);
 const future=structuredClone(args);future.request.asOf='2030-08-31';assert.equal((await resolvePreferences(future)).recommendations.length,0);
 const wrongUser=structuredClone(args);wrongUser.records[0].userRef='user-2222222222222222';wrongUser.request.recordDigests=wrongUser.records.map(designHubDigest);await assert.rejects(()=>resolvePreferences(wrongUser),/user-binding/);
 const conflict=structuredClone(args);const opposite={...record,recordId:'preference-'+'c'.repeat(32),polarity:'avoid'};conflict.records.push(opposite);conflict.request.recordDigests=conflict.records.map(designHubDigest);const r=await resolvePreferences(conflict);assert.equal(r.status,'conflict');assert.equal(r.recommendations.length,0);assert.equal(r.conflicts.length,1);
 const broad=structuredClone(args);Object.assign(broad.records[0],{scope:'global-hypothesis',scopeRef:'global',status:'hypothesis',applyMode:'never-auto'});broad.request.recordDigests=broad.records.map(designHubDigest);assert.equal((await resolvePreferences(broad)).recommendations.length,0);
}finally{await f.cleanup()}
console.log('design-hub preference resolution selftest: PASS');
