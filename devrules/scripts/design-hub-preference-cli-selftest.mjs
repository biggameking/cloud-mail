import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {runDesignHubPreferenceCli} from './design-hub-preference.mjs';
import {preferenceTemplate} from './design-hub-preference-fixtures.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
async function run(args){let stdout='',stderr='';const r=await runDesignHubPreferenceCli(args,{stdout:v=>stdout+=v,stderr:v=>stderr+=v});return {...r,stdout,stderr};}
const temp=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'preference-cli-')));
try{
 const publicRun=JSON.parse(execFileSync(process.execPath,[path.join(root,'scripts/devrules.mjs'),'design-hub-preference','policy','status','--json'],{encoding:'utf8'}));assert.equal(publicRun.status,'ready');
 const event=await preferenceTemplate('preference-store-event');const input=path.join(temp,'event.json');await fs.writeFile(input,JSON.stringify(event));const preferenceRoot=path.join(temp,'design-hub','preferences');await fs.mkdir(path.dirname(preferenceRoot));
 let r=await run(['store','plan','--preference-root',preferenceRoot,'--input',input,'--json']);assert.equal(r.exitCode,0,r.stderr);const plan=JSON.parse(r.stdout);assert(!r.stdout.includes(temp));await assert.rejects(()=>fs.access(preferenceRoot),{code:'ENOENT'});
 r=await run(['store','apply','--preference-root',preferenceRoot,'--input',input,'--expected-plan-digest',plan.planDigest,'--json']);assert.equal(r.exitCode,0,r.stderr);assert.equal(JSON.parse(r.stdout).status,'applied');
 r=await run(['store','list','--preference-root',preferenceRoot,'--user-ref',event.userRef,'--json']);assert.equal(r.exitCode,0,r.stderr);
 r=await run(['store','apply','--preference-root',preferenceRoot,'--input',input,'--json']);assert.equal(r.exitCode,1);
 const link=path.join(temp,'link.json');await fs.symlink(input,link);r=await run(['validate','--kind','preference-store-event','--input',link,'--json']);assert.equal(r.exitCode,1);
 const invalid=Buffer.from(JSON.stringify({...event,reason:'invalid-marker'}));invalid[invalid.indexOf('invalid-marker')]=0xff;await fs.writeFile(input,invalid);r=await run(['validate','--kind','preference-store-event','--input',input,'--json']);assert.equal(r.exitCode,1);assert(!r.stderr.includes(temp));
}finally{await fs.rm(temp,{recursive:true,force:true})}
console.log('design-hub preference cli selftest: PASS');
