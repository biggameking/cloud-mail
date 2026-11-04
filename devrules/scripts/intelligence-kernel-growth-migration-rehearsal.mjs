#!/usr/bin/env node
// Copies one explicitly selected real legacy candidate file into an owned
// sandbox. It never applies migration to the source project or prints content.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { importLegacyGrowthSignals, recordGrowthSignal, auditGrowthState } from './devrules-lib/intelligence-kernel/growth.mjs';
import { readGrowthState } from './devrules-lib/intelligence-kernel/growth-store.mjs';
const args=process.argv.slice(2);
if (args.length!==2 || !['--source','--source-env'].includes(args[0])) throw new Error('Usage: --source <actual-legacy-file> or --source-env <variable-name>');
if (args[0]==='--source-env' && !/^[A-Z][A-Z0-9_]+$/.test(args[1])) throw new Error('Source environment variable name is invalid');
const selected=args[0]==='--source-env' ? process.env[args[1]] : args[1];
if (!selected) throw new Error('An explicit real legacy source is required');
const source=path.resolve(selected); const info=await fs.lstat(source);
if (!info.isFile() || info.isSymbolicLink() || info.size>2*1024*1024) throw new Error('Source must be a bounded regular non-symlink file');
const original=await fs.readFile(source);const digest=(value)=>'sha256:'+crypto.createHash('sha256').update(value).digest('hex');
const root=await fs.mkdtemp(path.join(os.tmpdir(),'devrules-growth-real-rehearsal-'));
const now='2026-08-31T00:00:00.000Z';
try {
  await fs.chmod(root,0o700);await fs.mkdir(path.join(root,'memory'),{mode:0o700});
  const copy=path.join(root,'memory/evolution-suggestions.md');await fs.writeFile(copy,original,{mode:0o600,flag:'wx'});
  const dry=await importLegacyGrowthSignals(root,{}, {now});assert.equal(dry.applied,false);
  await assert.rejects(()=>fs.lstat(path.join(root,'.devrules')),{code:'ENOENT'});
  const applied=await importLegacyGrowthSignals(root,{}, {now,apply:true});
  assert.ok(applied.state.signals.length>0,'Selected real source has no candidates; choose another real candidate source');
  assert.ok(applied.state.signals.every((entry)=>entry.candidateOnly===true));
  const before=await readGrowthState(root,{now});const backup=await fs.readFile(before.paths.statePath);
  const repeated=await importLegacyGrowthSignals(root,{}, {now,apply:true});
  assert.equal(repeated.changed,false);assert.equal(repeated.stateDigest,before.stateDigest);
  await recordGrowthSignal(root,{problem:'Owned rollback rehearsal marker.',sourceRef:'test:rollback-rehearsal'},{now,apply:true});
  assert.notEqual((await readGrowthState(root,{now})).stateDigest,before.stateDigest);
  // Explicit restoration of this test-owned state from its preserved backup.
  await fs.writeFile(before.paths.statePath,backup,{mode:0o600});
  assert.equal((await readGrowthState(root,{now})).stateDigest,before.stateDigest);
  assert.equal((await auditGrowthState(root,{now})).status,'pass');
  assert.deepEqual(await fs.readFile(copy),original);assert.deepEqual(await fs.readFile(source),original);
  if(process.platform!=='win32') {
    assert.equal((await fs.stat(before.paths.growthDir)).mode&0o777,0o700);
    assert.equal((await fs.stat(before.paths.statePath)).mode&0o777,0o600);
  }
  process.stdout.write(JSON.stringify({schemaVersion:1,status:'pass',sourceDigest:digest(original),sourceBytes:original.length,importedSignals:applied.state.signals.length,dryRunCreatesPaths:false,sourceUnchanged:true,repeatNoOp:true,rollbackFromPreservedBackup:true,originalSourceWrites:0,limitations:['One explicitly selected real source; not every project or device.','Rollback needs the preserved state backup; no automatic stale-lock removal.']},null,2)+'\n');
} finally {await fs.rm(root,{recursive:true,force:true});}
