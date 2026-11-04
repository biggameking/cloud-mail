#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {execFileSync} from 'node:child_process';
import {inspectGitHubHost,inspectGitPublishReadiness} from './devrules-lib/git-publish-readiness.mjs';
import {parseBranchDivergence} from './devrules-lib/git-publish-branches.mjs';
import {runGit} from './devrules-lib/git-repository.mjs';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'devrules-publish-boundary-'));
const beforePath=process.env.PATH;
try {
 for(const stdout of ['', '0', '0 0 extra', 'x 0', '-1 0', '1.5 0', '9007199254740992 0']) {
  assert.equal(parseBranchDivergence({ok:true,stdout}).available,false,stdout);
 }
 assert.equal(parseBranchDivergence({ok:false,stdout:'0 0'}).available,false);
 assert.deepEqual(parseBranchDivergence({ok:true,stdout:'0\t0\n'}),{available:true,ahead:0,behind:0});
 assert.deepEqual(parseBranchDivergence({ok:true,stdout:'2 3'}),{available:true,ahead:2,behind:3});
 const github={owner:'octocat',repository:'widgets',nameWithOwner:'octocat/widgets'};
 const complete={nameWithOwner:'octocat/widgets',visibility:'PRIVATE',defaultBranchRef:{name:'main'}};
 const runner=(record,login='octocat',fallback=record)=>async args=>({ok:true,stdout:args[0]==='api'&&args[1]==='user'?login:JSON.stringify(args[0]==='repo'?record:fallback),stderr:''});
 for(const record of [{nameWithOwner:'octocat/widgets'},{...complete,visibility:''},{...complete,defaultBranchRef:null},[],true,null]) {
   const result=await inspectGitHubHost(github,true,runner(record));
   assert.equal(result.ok,false,JSON.stringify(record));assert.match(result.error,/repository.*(invalid|missing|incomplete)/);
 }
 assert.equal((await inspectGitHubHost(github,true,runner(complete))).ok,true);
 assert.equal((await inspectGitHubHost(github,true,runner(complete,'   '))).ok,false);
 const fallback={full_name:'octocat/widgets',visibility:'private',default_branch:'main'};
 assert.equal((await inspectGitHubHost(github,true,runner(null,'octocat',fallback))).ok,true);
 assert.equal((await inspectGitHubHost(github,false,()=>{throw new Error('disabled host probe executed');})).attempted,false);
 const repo=path.join(root,'repo'),remote=path.join(root,'remote.git'),accountsDir=path.join(root,'accounts');await fs.mkdir(repo);await fs.mkdir(accountsDir);
 await runGit(repo,['init','--initial-branch=main']);await runGit(repo,['config','user.name','Fixture']);await runGit(repo,['config','user.email','fixture@example.invalid']);
 await fs.writeFile(path.join(repo,'README.md'),'fixture\n');await fs.writeFile(path.join(repo,'.gitignore'),'*.log\n');await runGit(repo,['add','.']);await runGit(repo,['commit','-m','fixture']);
 await runGit(root,['init','--bare',remote]);await runGit(repo,['remote','add','origin',remote]);await runGit(repo,['push','-u','origin','main']);
 if(process.platform!=='win32') {
 const realGit=execFileSync('/usr/bin/which',['git'],{encoding:'utf8'}).trim();const bin=path.join(root,'bin');await fs.mkdir(bin);
 await fs.writeFile(path.join(bin,'git'),`#!${process.execPath}\nconst {spawnSync}=require('node:child_process');const args=process.argv.slice(2);if(args.includes('rev-list')){process.stderr.write('fixture count unavailable\\n');process.exit(1);}const r=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'});process.exit(r.status??1);\n`,{mode:0o755});
 process.env.PATH=bin+path.delimiter+beforePath;
 const r=await inspectGitPublishReadiness(repo,{fetch:true,accountsDir,defaultBranch:'main'});
 assert.equal(r.status,'blocked');assert.equal(r.ready,false);assert.equal(r.branches.remoteDivergence.available,false);
 assert.match(r.blockingReasons.join('\n'),/divergence.*(unavailable|unverified)/);
 process.env.PATH=beforePath;
 await runGit(repo,['switch','-c','replica/fixture']);await fs.writeFile(path.join(repo,'replica.txt'),'replica fixture\n');
 await runGit(repo,['add','.']);await runGit(repo,['commit','-m','replica fixture']);await runGit(repo,['push','-u','origin','replica/fixture']);
 const replicaSha=(await runGit(repo,['rev-parse','HEAD'])).stdout;
 const wrapper=await fs.readFile(path.join(bin,'git'),'utf8');
 await fs.writeFile(path.join(bin,'git'),wrapper.replace("args.includes('rev-list')",`args.includes('rev-list')&&args.some(arg=>arg.includes(${JSON.stringify(replicaSha)}))`));
 process.env.PATH=bin+path.delimiter+beforePath;
 const replica=await inspectGitPublishReadiness(repo,{fetch:true,accountsDir,defaultBranch:'main',replicaBranch:'replica/fixture'});
 assert.equal(replica.branches.remoteDivergence.available,true);assert.equal(replica.branches.replicaDivergence.available,false);
 assert.equal(replica.status,'blocked');assert.match(replica.blockingReasons.join('\n'),/replica branch divergence is unavailable/);

 } else console.log('Git command failure injection uses a POSIX wrapper; pure count admission remains cross-platform.');
 process.env.PATH=beforePath;
 await runGit(repo,['remote','set-url','origin','https://github.com/octocat/widgets.git']);
 await fs.mkdir(path.join(repo,'devrules/memory'),{recursive:true});
 await fs.writeFile(path.join(repo,'devrules/memory/developer-services-inventory.json'),JSON.stringify({schemaVersion:1,recordType:'developer-services-project',serviceBindings:{}}));
 for(const [name,serviceBindings] of [['object',{}],['null-row',[null]],['identifier-object',[{provider:'github',status:'active',target:{identifiers:{}}}]],['identifier-null',[{provider:'github',status:'active',target:{identifiers:[null]}}]]]) {
  await fs.writeFile(path.join(repo,'devrules/memory/developer-services-inventory.json'),JSON.stringify({schemaVersion:1,recordType:'developer-services-project',serviceBindings}));
  const r=await inspectGitPublishReadiness(repo,{fetch:false,accountsDir,defaultBranch:'main'});
  assert.equal(r.status,'blocked',name);assert.match(r.blockingReasons.join('\n'),/validation error/);
 }
 for(const record of [null,false,0,'']) {
  await fs.writeFile(path.join(repo,'devrules/memory/developer-services-inventory.json'),JSON.stringify(record));
  const r=await inspectGitPublishReadiness(repo,{fetch:false,accountsDir,defaultBranch:'main'});
  assert.equal(r.hosting.binding.inventoryPresent,true,JSON.stringify(record));
  assert.ok(r.hosting.binding.validationErrors.length>0,'present invalid inventory must receive schema diagnostics');
 }
} finally {process.env.PATH=beforePath;await fs.rm(root,{recursive:true,force:true});}
console.log('Git publish readiness boundary selftest: ok');
