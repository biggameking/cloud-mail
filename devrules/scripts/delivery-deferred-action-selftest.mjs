import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { compileDeliveryValidationLanesFromManifest as compile, evaluateDeferredValidationAction as check } from './devrules-lib/delivery/validation-lanes.mjs';
import { runDeliveryValidationLanesCli } from './delivery-validation-lanes.mjs';
const source = { baseRef: 'main', baseCommit: 'a'.repeat(40), headRef: 'codex/example', headCommit: 'b'.repeat(40) };
const deferred = (id, requiredBefore, target) => ({id, requiredBefore, ...(target ? {target} : {}), blocking: requiredBefore === 'local-merge', blockingDevelopment: false, reason: 'Target environment unavailable in this checkout.', localCommand: 'node platform-test.mjs', expected: 'Actual target runtime passes.', owner: 'delivery-owner'});
const manifest = {changeId: 'deferred-actions', source, validation: {executed: [], deferred: [deferred('VAL-WINDOWS', 'target-release', 'windows')]}};
assert.equal(check(manifest, {before:'local-merge'}).status, 'eligible');
assert.equal(check(manifest, {before:'target-release', target:'macos'}).status, 'eligible');
assert.equal(check(manifest, {before:'target-release', target:'windows'}).status, 'blocked');
assert.equal(check(manifest, {before:'production-release'}).status, 'blocked');
assert.equal(check(manifest, {before:'local-merge'}).remainingObligations.length, 1);
assert.equal(check(manifest, {before:'local-merge'}).executionAuthorized, false);
for (const before of ['none','local-merge','stage-boundary','production-release']) {
 const m=structuredClone(manifest);m.validation.deferred=[deferred('VAL-CHECK',before)];
 assert.equal(compile(m).lanes[0].status,'deferred');
 assert.equal(check(m,{before:'local-merge'}).status,before==='local-merge'?'blocked':'eligible');
 assert.equal(check(m,{before:'stage-boundary'}).status,['local-merge','stage-boundary'].includes(before)?'blocked':'eligible');
}
for (const mutate of [m=>{m.validation.deferred[0].blocking=true;}, m=>{delete m.validation.deferred[0].target;},m=>{m.validation.deferred[0].requiredBefore='imagined';},m=>{m.validation.deferred[0].blockingDevelopment=true;},m=>{m.validation.deferred.push(m.validation.deferred[0]);}]) {
 const m=structuredClone(manifest);mutate(m);assert.throws(()=>check(m,{before:'local-merge'}));
}
const legacy=structuredClone(manifest);delete legacy.validation.deferred[0].requiredBefore;delete legacy.validation.deferred[0].target;
assert.equal(compile(legacy).lanes[0].requiredBefore,'none');
assert.equal(compile(legacy).lanes[0].status,'deferred');
legacy.validation.executed.push({id:'VAL-SOURCE',command:'node source-test.mjs',environment:'cloud',result:'fail',evidenceRefs:['test:failure'],notes:'Observed shared source contract failure.'});
assert.equal(check(legacy,{before:'local-merge'}).status,'blocked');
const cloudDeferred=structuredClone(manifest);
cloudDeferred.validation.deferred=[{...deferred('VAL-CLOUD-DEFER','local-merge'),reason:'Cloud API unavailable for later acceptance.'}];
assert.equal(compile(cloudDeferred).lanes[0].protects.includes('cloud-development'),false);
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'delivery-action-'));
try {
 const file=path.join(dir,'manifest.json');await fs.writeFile(file,JSON.stringify(manifest));
 let output='';const io={stdout:s=>{output+=s;},stderr:s=>{throw new Error(s);}};
 assert.equal((await runDeliveryValidationLanesCli(['check-action','--manifest',file,'--before','target-release','--target','windows','--json'],io)).exitCode,1);
 assert.equal(JSON.parse(output).blockers[0].id,'VAL-WINDOWS');
} finally {await fs.rm(dir,{recursive:true,force:true});}
console.log('Deferred validation action boundaries: PASS');
