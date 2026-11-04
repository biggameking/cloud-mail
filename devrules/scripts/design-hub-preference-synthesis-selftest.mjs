// Current Phase6 synthesis is exact proof-bound observation; no second legacy schema.
import assert from 'node:assert/strict';
import {compilePreferenceObservation,compilePreferenceCatalog} from './devrules-lib/design-hub/preference-observation.mjs';
import {preferenceFixture} from './design-hub-preference-fixtures.mjs';
const f=await preferenceFixture();try{
 assert.deepEqual(compilePreferenceCatalog(f.proof),f.catalog);
 const args={...f.proof,context:f.context,attribution:f.firstAttribution};
 const first=compilePreferenceObservation(args);assert.deepEqual(first,compilePreferenceObservation(args));
 assert.equal(first.projectWrites+first.sharedGitWrites+first.networkRequests,0);
 assert(first.observation.signals.some(v=>v.polarity==='uncertain'));
 assert(first.observation.signals.some(v=>v.polarity==='prefer'));
 const before=JSON.stringify(args);
 const reject=(modify)=>{const next=structuredClone(args);modify(next);assert.throws(()=>compilePreferenceObservation(next));};
 reject(v=>v.context.userRef='user-2222222222222222');
 reject(v=>v.context.projectRef='project-2222222222222222');
 reject(v=>v.context.surfaceIds=['unobserved-surface']);
 reject(v=>v.attribution.likedMechanismKeys=['unobserved-mechanism']);
 reject(v=>v.blindBoard.presentationOrder.reverse());
 reject(v=>v.decisionReceipt.selectedCandidateId=f.alternativeMechanism.candidateId);
 assert.equal(JSON.stringify(args),before);
 const model=structuredClone(args);model.attribution.actorType='model';model.attribution.explicitness='inferred';
 const observation=compilePreferenceObservation(model).observation;
 assert(observation.signals.every(v=>v.sourceKind!=='explicit-user'));
 // Multiple reuses of identical source mechanisms are represented once as shared.
 assert.equal(new Set(f.catalog.mechanisms.map(v=>v.mechanismKey)).size,f.catalog.mechanismCount);
}finally{await f.cleanup()}
console.log('design-hub preference synthesis selftest: PASS');
