#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {readGrowthState,recordGrowthSignal,importLegacyGrowthSignals,auditGrowthState} from './devrules-lib/intelligence-kernel/index.mjs';
const values=process.argv.slice(2),args={};
while(values.length){const key=values.shift();if(!['--source-env','--phase4-ref'].includes(key)||!values.length)throw new Error('usage: --source-env NAME --phase4-ref EXACT_ACCEPTED_COMMIT');args[key]=values.shift();}
if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(args['--source-env']??'')||!/^[a-f0-9]{40}$/.test(args['--phase4-ref']??''))throw new Error('explicit source environment name and exact accepted Phase4 SHA required');
const source=process.env[args['--source-env']];if(!source)throw new Error('source environment variable is not set');
const info=await fs.lstat(source);if(!info.isFile()||info.isSymbolicLink()||info.size>8*1024*1024)throw new Error('legacy source must be a bounded regular file');
const original=await fs.readFile(source),hash=b=>crypto.createHash('sha256').update(b).digest('hex'),sourceHash=hash(original);
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),sandbox=await fs.mkdtemp(path.join(os.tmpdir(),'devrules-outcome-migration-'));
try{
 await fs.chmod(sandbox,0o700);const prior=path.join(sandbox,'phase4'),target=path.join(sandbox,'target');await fs.mkdir(prior);await fs.mkdir(path.join(target,'memory'),{recursive:true});
 const archive=path.join(sandbox,'phase4.tar');execFileSync('git',['archive','--format=tar',`--output=${archive}`,args['--phase4-ref']],{cwd:repo,timeout:30000});execFileSync('tar',['-xf',archive,'-C',prior],{timeout:30000});
 const old=await import(pathToFileURL(path.join(prior,'scripts/devrules-lib/intelligence-kernel/growth.mjs')));
 await fs.writeFile(path.join(target,'memory/evolution-suggestions.md'),original,{mode:0o600});
 const now='2026-08-31T00:00:00.000Z';
 const dry=await old.importLegacyGrowthSignals(target,{}, {now});assert.equal(dry.applied,false);await assert.rejects(()=>fs.lstat(path.join(target,'.devrules')),e=>e.code==='ENOENT');
 const imported=await old.importLegacyGrowthSignals(target,{}, {apply:true,now});
 const statePath=path.join(target,'.devrules/intelligence-kernel/growth/state.json'),backup=await fs.readFile(statePath),legacy=JSON.parse(backup);assert.equal(legacy.schemaVersion,1);assert.ok(legacy.signals.length>0,'real legacy source must contain candidate records');
 const upgraded=await readGrowthState(target);assert.equal(upgraded.state.schemaVersion,2);for(const key of ['signals','migrationReceipts'])assert.deepEqual(upgraded.state[key],legacy[key]);assert.deepEqual(await fs.readFile(statePath),backup);
 const noop=await importLegacyGrowthSignals(target,{}, {apply:true,now});assert.equal(noop.changed,false);assert.deepEqual(await fs.readFile(statePath),backup);
 await recordGrowthSignal(target,{kind:'manual',problem:'Verify explicit v2 write preserves imported legacy evidence.',scope:'migration-rehearsal',sourceOwner:'self-iteration-delivery',sourceRef:'test:v2-migration',contextKey:'migration-context',evidence:[]},{apply:true,now});
 const v2=(await readGrowthState(target)).state;assert.equal(v2.schemaVersion,2);assert.equal(v2.revision,legacy.revision+1);assert.deepEqual(v2.signals.slice(0,legacy.signals.length),legacy.signals);assert.equal((await auditGrowthState(target)).status,'pass');
 await fs.writeFile(statePath,backup);assert.deepEqual(await fs.readFile(statePath),backup);assert.equal((await readGrowthState(target)).state.schemaVersion,2);assert.deepEqual(await fs.readFile(statePath),backup);
 assert.equal(hash(await fs.readFile(source)),sourceHash);assert.deepEqual(await fs.readFile(path.join(target,'memory/evolution-suggestions.md')),original);
 console.log(JSON.stringify({status:'pass',phase4Commit:args['--phase4-ref'],sourceBytes:original.length,sourceDigest:sourceHash,importedCandidates:legacy.signals.length,readUpgradeWrites:false,idempotentApplyWrites:false,explicitV2Write:true,backupRestore:true,originalSourceUnchanged:true,scope:'real legacy candidate bytes through accepted Phase4 writer; no pre-existing deployed v1 state or real outcome eligibility claimed'},null,2));
}finally{await fs.rm(sandbox,{recursive:true,force:true});}
