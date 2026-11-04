#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { observeCodexGoalProductTurn } from '../hooks/codex-goal-product-stall.mjs';
import { goalFuseConfig } from '../hooks/goal-fuse-policy.mjs';
import { readGoalFuseReport, runGoalFuseReportCli } from './devrules-lib/goal-fuse-report.mjs';
import { cliCommandMetadata } from './devrules-lib/cli-command-registry.mjs';
const temp=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'goal-fuse-report-')));
const root=path.join(temp,'.local/share/devrules/goal-fuse-v1');
const start=Date.parse('2026-10-01T00:00:00Z');
const hash=(s)=>crypto.createHash('sha256').update(s).digest('hex');
const observe=(repo,sessionKey,i,at,extra={},settings={})=>observeCodexGoalProductTurn({repo,sessionKey,triggerKind:'goal',homeDir:temp,digest:'product-a',
  event:{type:'stop',turnRef:`t${i}`,stopRef:`s${i}`,at,...extra},config:goalFuseConfig({goalFuse:{mode:'shadow',...settings}})});
const snapshot=async(dir)=>{
  const rows=[];
  for(const entry of await fs.readdir(dir,{withFileTypes:true})) {
    const file=path.join(dir,entry.name);
    if(entry.isDirectory())rows.push(...await snapshot(file));
    else {const info=await fs.stat(file);rows.push([file,hash(await fs.readFile(file)),info.mtimeMs,info.mode]);}
  }
  return rows.sort();
};
try {
  const absent=await readGoalFuseReport({dataRoot:root});
  assert.equal(absent.status,'absent');assert.equal(absent.summary.shadowWouldBlockEvents,null,'missing observations are not zero');
  await assert.rejects(fs.access(root));
  const a=path.join(temp,'synthetic-project-a'),b=path.join(temp,'synthetic-project-b');
  await observe(a,'session-a',0,start);
  for(let i=1;i<=4;i++)await observe(a,'session-a',i,start+i*60000);
  await observe(a,'session-a',5,start+86400000);
  await observe(a,'session-enforce',0,start-60000,{}, {mode:'enforce',noProgressTurns:1});
  await observe(a,'session-enforce',1,start,{}, {mode:'enforce',noProgressTurns:1});
  for(let i=1;i<=2;i++)await observe(b,'session-b',i,start+86400000+i*60000,{wait:{reasonId:'synthetic-wall'}},{noProgressTurns:99});
  const before=await snapshot(root);
  const report=await readGoalFuseReport({dataRoot:root});
  assert.equal(report.status,'ok');assert.equal(report.readOnly,true);
  assert.deepEqual(report.summary,{observedEvents:5,shadowWouldBlockEvents:4,projects:2,partialLines:0});
  assert.equal(report.groups.length,3,'counts are grouped by rule, opaque project and UTC date');
  const first=report.groups.find(r=>r.date==='2026-10-01');
  assert.equal(first.count,2);assert.equal(first.firstAt,'2026-10-01T00:03:00.000Z');
  assert.equal(first.projectRef,`project-${hash(a).slice(0,20)}`);
  assert.doesNotMatch(JSON.stringify(report),/synthetic-project|synthetic-wall|session-a|transcript_path/,'report exposes no event text or paths');
  assert.deepEqual(await snapshot(root),before,'report must not create locks, repair files, or change bytes/mtime');
  assert.equal(cliCommandMetadata('goal-fuse').mutability,'read-only');
  const output=execFileSync(process.execPath,['scripts/devrules.mjs','goal-fuse','report','--data-root',root,'--json'],{encoding:'utf8'});
  assert.deepEqual(JSON.parse(output),report,'actual public CLI delegates to the read-only report');
  for(const args of [['report','--apply'],['report','--data-root'],['repair'],['report','--unknown']])await assert.rejects(runGoalFuseReportCli(args));
  const file=path.join(root,hash(a).slice(0,20),hash('session-a').slice(0,24),'events.jsonl');
  const original=await fs.readFile(file);
  await fs.appendFile(file,'{"rule":');
  assert.equal((await readGoalFuseReport({dataRoot:root})).summary.partialLines,1,'concurrent partial append stays unknown');
  await fs.writeFile(file,Buffer.concat([original,Buffer.from('{"command":"synthetic-private-text"}\n')]));
  await assert.rejects(readGoalFuseReport({dataRoot:root}),/Invalid Goal fuse event metadata/);
  let failure;
  try{execFileSync(process.execPath,['scripts/devrules.mjs','goal-fuse','report','--data-root',root,'--json'],{encoding:'utf8',stdio:'pipe'});}catch(error){failure=error;}
  assert.equal(failure.status,1);assert.doesNotMatch(failure.stderr,/synthetic-private-text|synthetic-project/);
  await fs.unlink(file);await fs.writeFile(path.join(temp,'outside.jsonl'),original);await fs.symlink(path.join(temp,'outside.jsonl'),file);
  await assert.rejects(readGoalFuseReport({dataRoot:root}),/non-regular event ledgers/);
  await fs.symlink(root,path.join(temp,'linked-root'));
  await assert.rejects(readGoalFuseReport({dataRoot:path.join(temp,'linked-root')}),/canonical regular directories/);
  console.log('Goal fuse report selftest: PASS');
} finally {await fs.rm(temp,{recursive:true,force:true});}
