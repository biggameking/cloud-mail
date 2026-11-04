import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {designHubDigest} from './devrules-lib/design-hub/contract.mjs';
import {planPreferenceStoreEvent,applyPreferenceStoreEvent,listPreferenceRecords,inspectPreferenceRecord} from './devrules-lib/design-hub/preference-store.mjs';
import {preferenceTemplate} from './design-hub-preference-fixtures.mjs';
const templateRoot=fileURLToPath(new URL('..',import.meta.url));
const base=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'preference-store-test-')));
let index=0;
async function fixture(){const preferenceRoot=path.join(base,String(++index),'design-hub','preferences');await fs.mkdir(path.dirname(preferenceRoot),{recursive:true});return {templateRoot,preferenceRoot};}
const event=await preferenceTemplate('preference-store-event');const record=await preferenceTemplate('preference-record');
function promote(id='promote'){return {...event,eventId:id,action:'record-promote',recordId:record.recordId,observationDigest:'',record,nextRecordDigest:designHubDigest(record)}}
const stamp=n=>`2026-08-31T${String(n).padStart(2,'0')}:00:00Z`;
function removal(action,n=1){return {...event,eventId:action,action,recordId:record.recordId,observationDigest:'',previousRecordDigest:designHubDigest(record),createdAt:stamp(n),reason:action==='record-purge'?'user-requested-physical-purge':event.reason}}
async function apply(args,value){const plan=await planPreferenceStoreEvent({...args,event:value});return applyPreferenceStoreEvent({...args,event:value,expectedPlanDigest:plan.planDigest});}
async function contents(args){const p=path.join(args.preferenceRoot,'events');return Object.fromEntries(await Promise.all((await fs.readdir(p)).sort().map(async n=>[n,(await fs.readFile(path.join(p,n))).toString('base64')])));}
try{
 const args=await fixture();const planned=await planPreferenceStoreEvent({...args,event});await assert.rejects(()=>fs.access(args.preferenceRoot),{code:'ENOENT'});
 assert.equal((await apply(args,event)).status,'applied');const before=await contents(args);assert.equal((await apply(args,event)).status,'current');assert.deepEqual(await contents(args),before);
 assert.equal(planned.receipt.writeMode,'dry-run');
 await apply(args,{...promote(),createdAt:stamp(1)});assert.equal((await listPreferenceRecords({...args,userRef:record.userRef})).activeRecordCount,1);
 const next={...record,userRef:'user-2222222222222222',supersedesRecordDigest:designHubDigest(record)};
 await assert.rejects(()=>planPreferenceStoreEvent({...args,event:{...promote('correct-other-user'),userRef:next.userRef,action:'record-correct',record:next,previousRecordDigest:designHubDigest(record),nextRecordDigest:designHubDigest(next),createdAt:stamp(2)}}),/record-correct-state/);
 await apply(args,removal('record-delete',2));assert.equal((await listPreferenceRecords({...args,userRef:record.userRef})).activeRecordCount,0);
 await apply(args,removal('record-purge',3));const state=await inspectPreferenceRecord({...args,userRef:record.userRef,recordId:record.recordId});assert.equal(state.record,null);assert.equal(state.tombstoned,true);assert.equal(state.history.length,1);assert.deepEqual(Object.keys(await contents(args)),['record-purge.json']);
 await assert.rejects(()=>planPreferenceStoreEvent({...args,event:{...promote('reuse'),createdAt:stamp(4)}}),/record-promote-state/);
 const shared=await fixture();await apply(shared,event);await apply(shared,{...event,eventId:'other-user-observation',userRef:'user-2222222222222222',createdAt:stamp(1)});await apply(shared,{...promote(),createdAt:stamp(2)});await apply(shared,removal('record-purge',3));assert((await contents(shared))['other-user-observation.json']);
 const correction=await fixture();await apply(correction,promote());const corrected={...record,mechanism:'A corrected owner-approved mechanism.',updatedAt:stamp(1),supersedesRecordDigest:designHubDigest(record)};
 await apply(correction,{...promote('correct'),action:'record-correct',record:corrected,previousRecordDigest:designHubDigest(record),nextRecordDigest:designHubDigest(corrected),createdAt:stamp(1)});assert.equal((await inspectPreferenceRecord({...correction,userRef:record.userRef,recordId:record.recordId})).record.mechanism,corrected.mechanism);
 await assert.rejects(()=>apply(correction,{...event,eventId:'older-event'}),/preference-event-order/);
 const lockArgs=await fixture();await apply(lockArgs,event);await fs.writeFile(path.join(lockArgs.preferenceRoot,'.preference-store.lock'),'foreign-lock');await assert.rejects(()=>listPreferenceRecords({...lockArgs,userRef:record.userRef}),/lock-busy/);await assert.rejects(()=>apply(lockArgs,event),/lock-busy/);assert.equal(await fs.readFile(path.join(lockArgs.preferenceRoot,'.preference-store.lock'),'utf8'),'foreign-lock');
 const wrongRoot=await fixture();await fs.mkdir(path.join(path.dirname(path.dirname(wrongRoot.preferenceRoot)),'.git'));await assert.rejects(()=>apply(wrongRoot,event),/inside-git/);
 const bad=await fixture();await apply(bad,event);const target=path.join(bad.preferenceRoot,'events',event.eventId+'.json');let bytes=Buffer.from(JSON.stringify({...event,status:'applied',reason:'utf8-bad-marker'}));bytes[bytes.indexOf('utf8-bad-marker')]=0xff;await fs.writeFile(target,bytes);await assert.rejects(()=>listPreferenceRecords({...bad,userRef:record.userRef}),/event-json-invalid/);
 const large=await fixture();await fs.mkdir(path.join(large.preferenceRoot,'events'),{recursive:true});for(let n=0;n<17;n++){const file=await fs.open(path.join(large.preferenceRoot,'events',n+'.json'),'w');await file.truncate(4*1024*1024);await file.close()}await assert.rejects(()=>listPreferenceRecords({...large,userRef:record.userRef}),/store-byte-limit/);
 // Inject exact filesystem failures only inside the disposable fixture.
 for(const kind of ['lock-write','event-write','foreign-event']){
  const fault=await fixture();const p=await planPreferenceStoreEvent({...fault,event});const original=fs.open;let triggered=false;const foreignPath=path.join(fault.preferenceRoot,'events',event.eventId+'.json');
  fs.open=async(target,flags,...rest)=>{
   const writing=typeof flags==='number'&&(flags&1)!==0;
   if(!triggered&&writing&&String(target).startsWith(fault.preferenceRoot)&&((kind==='lock-write'&&String(target).endsWith('.lock'))||(kind!=='lock-write'&&String(target)===foreignPath))){triggered=true;
    if(kind==='foreign-event'){await fs.writeFile(foreignPath,'foreign owner bytes');const e=new Error('racing external writer');e.code='EEXIST';throw e}
    const handle=await original(target,flags,...rest);handle.writeFile=async()=>{throw new Error('injected owned write failure')};return handle;
   }
   return original(target,flags,...rest);
  };
  try{await assert.rejects(()=>applyPreferenceStoreEvent({...fault,event,expectedPlanDigest:p.planDigest}));assert.equal(triggered,true)}finally{fs.open=original}
  await assert.rejects(()=>fs.access(path.join(fault.preferenceRoot,'.preference-store.lock')),{code:'ENOENT'});
  if(kind==='foreign-event')assert.equal(await fs.readFile(foreignPath,'utf8'),'foreign owner bytes');else await assert.rejects(()=>fs.access(foreignPath),{code:'ENOENT'});
 }
 const rollback=await fixture();await apply(rollback,event);await apply(rollback,{...promote(),createdAt:stamp(1)});const originalBytes=await contents(rollback);const purge=removal('record-purge',2);const p=await planPreferenceStoreEvent({...rollback,event:purge});const unlink=fs.unlink;let calls=0;
 fs.unlink=async target=>{if(String(target).startsWith(path.join(rollback.preferenceRoot,'events'))&&++calls===2)throw new Error('injected second purge deletion failure');return unlink(target)};
 try{await assert.rejects(()=>applyPreferenceStoreEvent({...rollback,event:purge,expectedPlanDigest:p.planDigest}),/injected/)}finally{fs.unlink=unlink}
 assert.deepEqual(await contents(rollback),originalBytes);
 const uncertain=await fixture();await apply(uncertain,event);await apply(uncertain,{...promote(),createdAt:stamp(1)});const uncertainPlan=await planPreferenceStoreEvent({...uncertain,event:purge});const open=fs.open;calls=0;let deleted=false;
 fs.unlink=async target=>{if(String(target).startsWith(path.join(uncertain.preferenceRoot,'events'))){if(++calls===2)throw new Error('injected purge failure');deleted=true;}return unlink(target)};
 fs.open=async(target,flags,...rest)=>{if(deleted&&typeof flags==='number'&&(flags&1)!==0&&String(target).startsWith(path.join(uncertain.preferenceRoot,'events')))throw new Error('injected rollback failure');return open(target,flags,...rest)};
 try{await assert.rejects(()=>applyPreferenceStoreEvent({...uncertain,event:purge,expectedPlanDigest:uncertainPlan.planDigest}),AggregateError)}finally{fs.unlink=unlink;fs.open=open}
 await fs.access(path.join(uncertain.preferenceRoot,'.preference-store.lock'));await assert.rejects(()=>listPreferenceRecords({...uncertain,userRef:record.userRef}),/lock-busy/);
}finally{await fs.rm(base,{recursive:true,force:true})}
console.log('design-hub preference store selftest: PASS (roundtrip, purge, ownership, bounded reads, injected failures)');
