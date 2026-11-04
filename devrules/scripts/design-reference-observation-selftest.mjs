#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sanitizeReferenceObservation, validateReferenceObservation } from './devrules-lib/design-hub/reference-observation.mjs';
import { runDesignHubCli } from './devrules-lib/design-hub-command.mjs';
const input = {schemaVersion:1,status:'complete',observedAt:'2026-09-05T00:00:00.000Z',
  source:{url:'https://example.com/private-reference?campaign=example#frame',revision:'a'.repeat(40),rightsMode:'reference-only',access:'public'},
  title:'Distinctive product identity',html:'<div class="secret-layout">Product copy</div>',screenshot:'raw-pixels',
  collectors:[{id:'colors',status:'complete',observations:[{axis:'color',value:'#112233',count:2,selector:'.product-secret'}]},
    {id:'type',status:'complete',observations:[{axis:'font-family',value:'sans-serif',count:4}]}]};
const original = JSON.stringify(input);
const output = sanitizeReferenceObservation(input);
assert.equal(output.status,'complete'); assert.equal(validateReferenceObservation(output).status,'valid');
assert.equal(JSON.stringify(input),original);
for (const banned of ['Distinctive','Product copy','raw-pixels','example.com','campaign','product-secret','selector','secret-layout']) assert(!JSON.stringify(output).includes(banned));
assert(Object.values(output.limits).every(value=>value===false));
for(let i=0;i<10;i++) assert.deepEqual(sanitizeReferenceObservation(input),output);
const reorder={...input,source:Object.fromEntries(Object.entries(input.source).reverse())};
assert.deepEqual(sanitizeReferenceObservation(reorder),output);
for(const key of ['Cookie','Authorization','accessToken','private_key','database_url']) {
  const bad={...input,discarded:{[key]:'SENSITIVE-FIXTURE'}};
  assert.throws(()=>sanitizeReferenceObservation(bad),error=>/sensitive-input/.test(error.message)&&!error.message.includes('SENSITIVE-FIXTURE'));
}
const hidden={...input,html:'sk-'+'a'.repeat(24)};
assert.throws(()=>sanitizeReferenceObservation(hidden),/sensitive-input/);
for(const url of ['http://example.com','https://127.0.0.1','https://2130706433','https://[::1]','https://localhost','https://service.internal']) assert.throws(()=>sanitizeReferenceObservation({...input,source:{...input.source,url}}),/source-url/);
assert.throws(()=>sanitizeReferenceObservation({...input,rawUrl:'https://user:password@example.com'}),/sensitive-input/);
assert.throws(()=>sanitizeReferenceObservation({...input,observedAt:'2026-02-31T00:00:00.000Z'}),/input-contract/);
const failed=structuredClone(input);failed.collectors[0].status='failed';
assert.equal(sanitizeReferenceObservation(failed).status,'partial');
assert.equal(sanitizeReferenceObservation({...input,status:'failed'}).status,'failed');
const empty={...input,collectors:[{id:'colors',status:'complete',observations:[]}]};
assert.equal(sanitizeReferenceObservation(empty).status,'failed');
const missing={...input,collectors:[{id:'colors',status:'complete'}]};
assert.throws(()=>sanitizeReferenceObservation(missing),/collector-contract/);
const filtered=structuredClone(input);filtered.collectors[0].observations.push({axis:'raw-css',value:'arbitrary-product-identity',count:1});
assert.equal(sanitizeReferenceObservation(filtered).status,'partial');
for(const mutate of [v=>{v.collectors[0].facts[0].count++},v=>{v.limits.network=true},v=>{v.extra='unapproved'}]) {
  const v=structuredClone(output);mutate(v);assert.throws(()=>validateReferenceObservation(v));
}
const deep=structuredClone(input);let cursor=deep;for(let i=0;i<20;i++){cursor.extra={};cursor=cursor.extra;}assert.throws(()=>sanitizeReferenceObservation(deep),/input-budget/);
const cyclic=structuredClone(input);cyclic.extra=cyclic;assert.throws(()=>sanitizeReferenceObservation(cyclic),/cyclic-input/);
const root=await fs.mkdtemp(path.join(os.tmpdir(),'design-reference-test-'));
try {
 const raw=path.join(root,'input.json'),safe=path.join(root,'safe.json');
 await fs.writeFile(raw,JSON.stringify(input)); let stdout='',stderr='';
 const result=await runDesignHubCli(['reference','sanitize','--input',raw,'--json'],{stdout:x=>stdout+=x,stderr:x=>stderr+=x});
 assert.equal(result.exitCode,0,stderr);assert.deepEqual(JSON.parse(stdout),output);
 await fs.writeFile(safe,stdout);assert.equal((await runDesignHubCli(['reference','validate','--input',safe,'--json'])).exitCode,0);
 await fs.writeFile(raw,JSON.stringify(empty));assert.equal((await runDesignHubCli(['reference','sanitize','--input',raw,'--json'])).exitCode,1);
 await fs.writeFile(raw,JSON.stringify(hidden));stderr='';assert.equal((await runDesignHubCli(['reference','sanitize','--input',raw],{stderr:x=>stderr+=x})).exitCode,1);assert(!stderr.includes('a'.repeat(24)));
 assert.equal((await runDesignHubCli(['reference','sanitize','--input',safe,'--apply'])).exitCode,1);
 assert.deepEqual((await fs.readdir(root)).sort(),['input.json','safe.json']);
} finally {await fs.rm(root,{recursive:true,force:true});}
process.stdout.write('design reference observation selftest: PASS\n');
