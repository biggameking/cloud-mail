#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {compileUiTaskContract,validateUiTaskContract} from './devrules-lib/ui/task-contract-classified.mjs';
import {inspectGitRepository,createHandoffRecord} from './devrules-lib/git-repository.mjs';
import {editedRepositoryPaths} from '../hooks/action-envelope.mjs';
import {routeFractalContext} from '../hooks/fractal-routing-runtime.mjs';
import { simpleControlVisualPlan } from './ui-visual-production-test-support.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'devrules-reflection-boundaries-'));
const git=(repo,args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
let cases=0;
try {
  const graph={nodes:[{id:'timeline'}],authority:{digest:'authority'},sourceDigest:'source',surfaceDigest:'surface'};
  const input={schemaVersion:1,taskId:'timeline-fit',status:'active',objective:'Read the complete timeline using the long screen dimension',userRole:'reader',primaryTask:'See remaining time',scope:{surfaceIds:['timeline'],sourcePaths:[]},targets:[{platform:'web',viewportOrDevice:'390x844',states:['fit','overflow']}],constraints:{mustChange:['title','plot','legend'].map(id=>({id,statement:`Rotate ${id} as part of the complete timeline`,target:id,targetType:'component',source:'user:whole-object-correction',status:'active'}))},acceptanceCriteria:[{id:'rotate',statement:'Whole object rotated; data meaning preserved',constraintRefs:['title','plot','legend'],evidenceDimensions:['visual']}],regressionRisks:[{id:'legend-fit',statement:'One row when fitting, wrap on overflow',constraintRefs:['legend'],evidenceDimensions:['visual']}],feedbackLedger:[{id:'whole-object',statement:'Rotate the complete object, not only the axes',constraintRefs:['title','plot','legend'],disposition:'active'}]};
  input.visualProduction = simpleControlVisualPlan(['timeline']);
  const config={taskContractReport:'reports/task-contract.json'};
  async function compile(value){await fs.writeFile(path.join(tmp,'input.json'),JSON.stringify(value));return compileUiTaskContract(tmp,config,{graph},{input:'input.json',apply:true});}
  assert.equal((await compile(input)).ok,true);cases++;
  const written=JSON.parse(await fs.readFile(path.join(tmp,config.taskContractReport),'utf8'));
  assert.deepEqual(written.acceptanceCriteria[0].constraintRefs,['legend','plot','title']);cases++;
  const unbound=structuredClone(input);unbound.acceptanceCriteria[0].constraintRefs=['plot'];
  assert((await compile(unbound)).errors.some(x=>x.code==='ui_feedback_acceptance_unbound'));cases++;
  const assumed=structuredClone(input);assumed.status='needs-alignment';const alignmentResult=await compile(assumed); assert(alignmentResult.errors.some(x=>x.code==='ui_contract_alignment_unresolved'));cases++;
  const unresolved=JSON.parse(await fs.readFile(path.join(tmp,config.taskContractReport),'utf8'));
  assert.equal(unresolved.status,'needs-alignment');assert(validateUiTaskContract(unresolved,graph).some(x=>x.code==='ui_contract_alignment_unresolved'));cases++;
  const unknown=structuredClone(input);unknown.acceptanceCriteria[0].constraintRefs.push('invented');assert((await compile(unknown)).errors.some(x=>x.code==='ui_criterion_constraint_unknown'));cases++;
  // Malformed input must not erase the latest unresolved intent.
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(tmp,config.taskContractReport),'utf8')),unresolved);cases++;
  const old=structuredClone(written);old.feedbackLedger=[];delete old.acceptanceCriteria[0].constraintRefs;delete old.regressionRisks[0].constraintRefs;assert.deepEqual(validateUiTaskContract(old,graph),[]);cases++;
  const template=JSON.parse(await fs.readFile(path.join(root,'templates/devrules/ui-task-contract.template.json'),'utf8'));
  const classified={...input,taskId:'classified-timeline',workProduct:template.workProduct,surfacePolicies:template.surfacePolicies.map(p=>({...p,surfaceId:'timeline'})),completionClaim:template.completionClaim};
  const classifiedResult=await compile(classified);assert.equal(classifiedResult.ok,true,JSON.stringify(classifiedResult.errors));cases++;
  classified.status='needs-alignment';assert.equal((await compile(classified)).ok,false);
  assert.equal(JSON.parse(await fs.readFile(path.join(tmp,config.taskContractReport),'utf8')).status,'needs-alignment');cases++;
  const remote=path.join(tmp,'authority.git'),cache=path.join(tmp,'cache'),target=path.join(tmp,'target');
  execFileSync('git',['init','--bare','-q',remote]);execFileSync('git',['clone','-q',remote,cache],{stdio:'pipe'});
  git(cache,['config','user.name','Boundary Test']);git(cache,['config','user.email','boundary@example.invalid']);await fs.writeFile(path.join(cache,'data'),'fixture');git(cache,['add','data']);git(cache,['commit','-qm','fixture']);git(cache,['push','-qu','origin','HEAD']);
  execFileSync('git',['clone','--local','-q',cache,target],{stdio:'pipe'});
  const blocked=await inspectGitRepository(target,{expectedRemote:remote,fetch:true});
  assert.equal(blocked.ready,false);assert.equal(blocked.remoteIdentityMatches,false);assert.equal(blocked.fetch.attempted,false);assert.equal(git(target,['remote','get-url','origin']),cache);cases++;
  assert.equal((await createHandoffRecord(target,{expectedRemote:remote,allowStale:true})).ready,false);cases++;
  git(target,['remote','set-url','origin',remote]);const good=await inspectGitRepository(target,{expectedRemote:remote,expectedSha:git(cache,['rev-parse','HEAD']),fetch:true});assert.equal(good.ready,true);cases++;
  const stale=await createHandoffRecord(target,{expectedRemote:remote});assert.equal(stale.ready,false);cases++;
  assert.equal((await createHandoffRecord(target,{expectedRemote:remote,fetch:true})).ready,true);cases++;
  const shallow=path.join(tmp,'shallow');
  execFileSync('git',['clone','--depth=1','-q',`file://${remote}`,shallow],{stdio:'pipe'});
  const incomplete=await inspectGitRepository(shallow,{expectedRemote:`file://${remote}`,requireFullHistory:true});
  assert.equal(incomplete.shallow,true);assert.equal(incomplete.ready,false);cases++;
  assert.equal((await inspectGitRepository(target,{expectedRemote:remote,requireFullHistory:true})).ready,true);cases++;
  const context={cwd:tmp,repoRoot:tmp,rulesDir:path.join(tmp,'devrules')};
  for(const [tool,body] of [['read_file',{path:'src/watch.js'}],['exec_command',{cmd:'cat config/projects.json',workdir:tmp}],['apply_patch',{patch:'*** Begin Patch\n*** Update File: '+path.join(os.tmpdir(),'private-automation-memory.md')+'\n*** End Patch'}]]){assert.deepEqual(editedRepositoryPaths(tool,body,context),[]);cases++;}
  assert.deepEqual(editedRepositoryPaths('apply_patch',{patch:'*** Begin Patch\n*** Update File: src/watch.js\n*** End Patch'},context),['src/watch.js']);cases++;
  const ids=prompt=>routeFractalContext(root,{prompt,maxRoutes:4}).routes.map(x=>x.id);
  for(const prompt of ['Perform the bounded weekly competitor watch. Do not log in, publish, modify project files, change routes, or conduct deep research.','执行每周竞品观察。不要修改项目文件，也不要更新代码。']){assert(!ids(prompt).includes('before-edit-route'));cases++;}
  for(const prompt of ['Implement the eligibility preflight. Do not modify product lifecycle.','Do not modify billing, but implement the cache.','Never skip this: implement the feature.','修改筛选逻辑，但不要修改产品状态。']){assert(ids(prompt).includes('before-edit-route'),prompt);cases++;}
  const unchangedPathRoute=routeFractalContext(root,{relPaths:['src/watch.js']});assert(unchangedPathRoute.routes.some(x=>x.id==='code-health-change'));cases++;
  console.log(`reflection-boundary regression: PASS (${cases} cases)`);
}finally{await fs.rm(tmp,{recursive:true,force:true});}
