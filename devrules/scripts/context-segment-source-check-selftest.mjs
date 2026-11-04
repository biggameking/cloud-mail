import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {verifyContextSegmentSources,createContextSegmentTraceEmitter} from './devrules-lib/context-evaluation/index.mjs';
import {runContextEvaluationCli} from './devrules-lib/context-evaluation-command.mjs';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'context-source-check-'));
const bytes='export const observed = true;\n';
const hash=`sha256:${createHash('sha256').update(bytes).digest('hex')}`;
function trace(source='repo:source.mjs',representation='exact') {
 const emitter=createContextSegmentTraceEmitter({enabled:true,traceId:'trace:source-check'});
 emitter.record('context.admit',{phase:'verify',segmentId:'segment:source',source,sourceHash:hash,segmentKind:'code-evidence',authority:'evidence',reasons:['current-code-proof'],representation,lifetime:'flow'});
 return emitter.snapshot().jsonl;
}
try {
 await fs.writeFile(path.join(root,'source.mjs'),bytes);
 assert.equal((await verifyContextSegmentSources(trace(),{repo:root})).status,'pass');
 await fs.writeFile(path.join(root,'source.mjs'),'changed');
 assert.equal((await verifyContextSegmentSources(trace(),{repo:root})).counts.changed,1);
 await fs.unlink(path.join(root,'source.mjs'));
 assert.equal((await verifyContextSegmentSources(trace(),{repo:root})).counts.missing,1);
 await fs.writeFile(path.join(root,'real.mjs'),bytes);
 await fs.symlink(path.join(root,'real.mjs'),path.join(root,'source.mjs'));
 assert.equal((await verifyContextSegmentSources(trace(),{repo:root})).counts.blocked,1);
 await fs.mkdir(path.join(root,'real'));await fs.writeFile(path.join(root,'real','source.mjs'),bytes);
 await fs.symlink(path.join(root,'real'),path.join(root,'linked'));
 assert.equal((await verifyContextSegmentSources(trace('repo:linked/source.mjs'),{repo:root})).counts.blocked,1);
 for (const source of ['repo:../outside.mjs','repo:.env','repo:source.mjs#function']) {
  assert.equal((await verifyContextSegmentSources(trace(source),{repo:root})).counts.blocked,1);
 }
 assert.equal((await verifyContextSegmentSources(trace('artifact:dynamic'),{repo:root})).counts.unverifiable,1);
 assert.equal((await verifyContextSegmentSources(trace('repo:real.mjs','extractive'),{repo:root})).counts.unverifiable,1);
 const big=await fs.open(path.join(root,'big.mjs'),'w');await big.truncate(9*1024*1024);await big.close();
 assert.equal((await verifyContextSegmentSources(trace('repo:big.mjs'),{repo:root})).counts.blocked,1);
 const input=path.join(root,'trace.jsonl');await fs.writeFile(input,trace('repo:real.mjs'));
 let output='';const result=await runContextEvaluationCli(['trace-sources','--repo',root,'--input',input,'--json'],{stdout:s=>{output+=s;},stderr:s=>{throw new Error(s);}});
 assert.equal(result.exitCode,0);assert.equal(JSON.parse(output).sourceFreshnessVerified,true);
 assert.ok(!output.includes(bytes.trim()));assert.ok(!output.includes(root));
 console.log('Context segment current source verification: PASS');
} finally {await fs.rm(root,{recursive:true,force:true});}
