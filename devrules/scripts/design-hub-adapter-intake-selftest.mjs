import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {discoverProjectAdapterSnapshot} from './devrules-lib/design-hub/project-native-adapter.mjs';
const top=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'adapter-intake-'));
let passed=0,failed=0;
async function project(name){const p=path.join(top,name);await fs.mkdir(path.join(p,'docs','design-materials'),{recursive:true});await fs.writeFile(path.join(p,'PRD.md'),'# Product\nSource fixture\n');await fs.writeFile(path.join(p,'docs','design-materials','README.md'),'# Project design\n');return p;}
async function test(name,fn){try{await fn();passed++;console.log('PASS',name);}catch(e){failed++;console.error('FAIL',name,e.message);}}
function git(repo,...args){return execFileSync('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false',...args],{encoding:'utf8',env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'},stdio:['ignore','pipe','pipe']}).trim();}
try{
await test('worktree and primary share normalized origin identity',async()=>{const p=await project('git-primary');git(p,'init','-q','-b','main');git(p,'add','.');git(p,'commit','-qm','fixture');git(p,'remote','add','origin','https://github.com/example/fixture.git');const w=path.join(top,'linked');git(p,'worktree','add','-q','--detach',w,'HEAD');assert.equal((await discoverProjectAdapterSnapshot(p)).projectRef,(await discoverProjectAdapterSnapshot(w)).projectRef);});
await test('oversized relevant authority is visibly truncated',async()=>{const p=await project('oversized-authority');await fs.writeFile(path.join(p,'PRD.md'),'x'.repeat(1048577));const s=await discoverProjectAdapterSnapshot(p);assert.equal(s.status,'truncated');assert.equal(s.limits.truncated,true);});
await test('owner list limit cannot appear complete',async()=>{const p=await project('owner-limit');await fs.mkdir(path.join(p,'src','components'),{recursive:true});for(let i=0;i<257;i++)await fs.writeFile(path.join(p,'src','components',`Item${i}.tsx`),'export default null;');const s=await discoverProjectAdapterSnapshot(p);assert.equal(s.status,'truncated');assert.equal(s.limits.truncated,true);});
await test('oversized platform marker is visibly truncated',async()=>{const p=await project('oversized-marker');await fs.writeFile(path.join(p,'Info.plist'),'x'.repeat(1048577));const s=await discoverProjectAdapterSnapshot(p);assert.equal(s.status,'truncated');});
await test('authority replacement during read is rejected',async()=>{const p=await project('replace-authority');const target=path.join(p,'PRD.md'),open=fs.open;let replaced=false;fs.open=async(...a)=>{const h=await open(...a);if(String(a[0])===target){for(const method of ['readFile','read']){const original=h[method].bind(h);h[method]=async(...args)=>{const result=await original(...args);if(!replaced){replaced=true;await fs.rename(target,target+'.old');await fs.writeFile(target,'# New authority\n');}return result;};}}return h;};try{const s=await discoverProjectAdapterSnapshot(p);assert.equal(replaced,true);assert.equal(s.status,'truncated');}finally{fs.open=open;}});
}finally{await fs.rm(top,{recursive:true,force:true});}
console.log(`adapter intake: ${passed} pass, ${failed} fail`);if(failed)process.exitCode=1;
