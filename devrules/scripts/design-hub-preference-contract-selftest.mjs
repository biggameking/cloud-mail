import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {DESIGN_PREFERENCE_CONTRACT_KINDS, validateDesignPreferenceContract} from './devrules-lib/design-hub/preference-contract.mjs';
import {validatePreferencePolicy} from './devrules-lib/design-hub/preference-policy.mjs';
import {preferenceTemplate, preferenceFixture} from './design-hub-preference-fixtures.mjs';
const registry=JSON.parse(await fs.readFile(new URL('../design-hub/preference-schema-registry.json',import.meta.url)));
assert.deepEqual(registry.contracts.map(v=>v.kind),DESIGN_PREFERENCE_CONTRACT_KINDS);
for(const kind of DESIGN_PREFERENCE_CONTRACT_KINDS) assert.equal(validateDesignPreferenceContract(kind,await preferenceTemplate(kind)).status,'valid');
const policy=JSON.parse(await fs.readFile(new URL('../design-hub/preference-policy.json',import.meta.url)));
assert(validatePreferencePolicy(policy));
for(const modify of [v=>v.promotion.project.minimumExplicitConfirmations=0,v=>v.promotion['global-hypothesis'].minimumProjects=1,v=>v.privacy.rawPreferenceReasonExport='allowed',v=>v.conflicts.scalarWinner='allowed']){const next=structuredClone(policy);modify(next);assert.throws(()=>validatePreferencePolicy(next));}
const f=await preferenceFixture();try{
 const reject=(value,modify,kind='preference-observation')=>{const next=structuredClone(value);modify(next);assert.throws(()=>validateDesignPreferenceContract(kind,next));};
 reject(f.firstObservation,v=>v.extra=true);
 reject(f.firstObservation,v=>v.context.intentDigest='sha256:'+'f'.repeat(64));
 reject(f.firstObservation,v=>v.signals.push({...v.signals[0],reason:'A second signal for the same mechanism.'}));
 reject(f.firstObservation,v=>v.attribution.actorType='model');
 reject(f.firstObservation,v=>v.decision.observedAt='2026-02-30T09:00:00Z');
 const record=await preferenceTemplate('preference-record');
 const equalTime={...record,createdAt:'2026-08-29T00:00:00Z',updatedAt:'2026-08-29T00:00:00.000Z'};
 assert.equal(validateDesignPreferenceContract('preference-record',equalTime).status,'valid');
 reject(record,v=>{v.createdAt='2026-08-29T00:00:00.001Z';v.updatedAt='2026-08-29T00:00:00Z'},'preference-record');
 reject(record,v=>v.constraints.projectRefs=[],'preference-record');
 reject(record,v=>{v.scope='task';v.scopeRef='some-task';v.applyMode='suggestion-only';v.constraints.projectRefs=[]},'preference-record');
 reject(record,v=>v.conflictObservationDigests=['sha256:'+'c'.repeat(64)],'preference-record');
 reject(record,v=>v.provenance.modelInference=true,'preference-record');
 reject(record,v=>v.updatedAt='2026-08-28T00:00:00Z','preference-record');
 reject(record,v=>v.reviewAfter='2026-02-30','preference-record');
}finally{await f.cleanup()}
console.log('design-hub preference contract selftest: PASS');
