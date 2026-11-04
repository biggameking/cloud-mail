import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {reviewFixture,pairwiseRequest} from './design-hub-review-fixtures.mjs';
import {compileEvidenceBoundCritique} from './devrules-lib/design-hub/critique.mjs';
import {createBlindPairwiseBoard} from './devrules-lib/design-hub/pairwise.mjs';
import {planDesignReviewWorkspace,applyDesignReviewWorkspace} from './devrules-lib/design-hub/review-workspace.mjs';
let failed=0,passed=0;
async function test(name,fault,verify){const b=await reviewFixture();const originalOpen=fs.open;let held=[];
 try{
  const c=compileEvidenceBoundCritique(b).critiqueBundle;const request=pairwiseRequest(b.candidateSet,c);const board=createBlindPairwiseBoard({candidateSet:b.candidateSet,critiqueBundle:c,request}).board;
  const args={workspaceRoot:path.join(b.privateRoot,'design-hub','reviews'),workspaceId:'intake-review',candidateSet:b.candidateSet,evidenceBundle:b.evidenceBundle,evidenceVerification:b.evidenceVerification,critiqueBundle:c,board,createdAt:'2026-08-28T12:30:00Z'};
  const plan=await planDesignReviewWorkspace(args),workspace=path.join(args.workspaceRoot,args.workspaceId),lock=path.join(args.workspaceRoot,'.review-workspace.lock');
  fs.open=async(...a)=>{const h=await originalOpen(...a);held.push(h);await fault({args,workspace,lock,target:String(a[0]),handle:h});return h;};
  let error;try{await applyDesignReviewWorkspace({...args,expectedPlanDigest:plan.planDigest});}catch(e){error=e;}
  fs.open=originalOpen;await verify({error,workspace,lock,held});passed++;console.log('PASS',name);
 }catch(e){failed++;console.error('FAIL',name,e.message);}finally{fs.open=originalOpen;for(const h of held)if(h.fd>=0)await h.close();await b.cleanup();}
}
await test('failed lock write closes handle and removes owned lock',async({target,lock,handle})=>{if(target===lock)handle.writeFile=async()=>{throw Object.assign(new Error('fixture disk full'),{code:'ENOSPC'});};},async({error,lock,held})=>{assert.equal(error?.code,'ENOSPC');assert.ok(held.every(h=>h.fd===-1));await assert.rejects(()=>fs.lstat(lock),e=>e.code==='ENOENT');});
await test('foreign replacement lock is preserved',async({target,lock,handle})=>{if(target.endsWith('candidate-set.json')){const write=handle.writeFile.bind(handle);handle.writeFile=async(...a)=>{await write(...a);await fs.unlink(lock);await fs.writeFile(lock,'foreign-lock');};}},async({error,lock})=>{assert.ok(error);assert.equal(await fs.readFile(lock,'utf8'),'foreign-lock');});
await test('partial owned file is cleaned after failed write',async({target,handle})=>{if(target.endsWith('candidate-set.json')){const write=handle.writeFile.bind(handle);handle.writeFile=async()=>{await write('partial');throw Object.assign(new Error('fixture disk full'),{code:'ENOSPC'});};}},async({error,workspace})=>{assert.equal(error?.code,'ENOSPC');await assert.rejects(()=>fs.lstat(workspace),e=>e.code==='ENOENT');});
await test('preexisting race directory is not deleted',async({target,lock,workspace})=>{if(target===lock)await fs.mkdir(workspace);},async({error,workspace})=>{assert.ok(error);assert.equal((await fs.lstat(workspace)).isDirectory(),true);});
console.log(`review filesystem: ${passed} pass, ${failed} fail`);if(failed)process.exitCode=1;
