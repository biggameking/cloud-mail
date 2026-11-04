#!/usr/bin/env node
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {runTemplateAutoUpdate,readTemplateAutoUpdateStatus,readTemplateAutoUpdateHistory} from './devrules-lib/template-auto-update-core.mjs';
const execFileAsync=promisify(execFile);
async function run(command, args) {
  const result = await execFileAsync(command, args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 60_000, windowsHide: true });
  return result.stdout.trim();
}

async function git(repo, ...args) { return run('git', ['-C', repo, ...args]); }

async function write(filePath, content) { await fs.mkdir(path.dirname(filePath), { recursive: true }); await fs.writeFile(filePath, content); }

async function writeJson(filePath, value) { await write(filePath, `${JSON.stringify(value, null, 2)}\n`); }

async function configure(repo) {
  await git(repo, 'config', 'user.name', 'template auto update selftest');
  await git(repo, 'config', 'user.email', 'template-auto-update@example.invalid');
}

async function publish(source, fixture, version, revision) {
  await writeJson(path.join(source, 'template.json'), { schemaVersion: 1, templateId: fixture.templateId, version, revision,
    sourceRepository: fixture.remote, gitHosting: { defaultBranch: 'main' } });
  await write(path.join(source, 'CHANGELOG.md'), `# Changelog\n\n## [${version}] - 2026-07-19\n`);
  await write(path.join(source, 'always-readme.md'), `# ${version}\n`);
  await write(path.join(source, 'rules/rule.md'), `# ${version}\n`);
  await write(path.join(source, 'scripts/devrules.mjs'), `const VERSION = '${version}';\n`);
  await git(source, 'add', '-A');
  await git(source, 'commit', '-m', `release ${version}`);
  await git(source, 'tag', '-a', `v${version}`, '-m', `v${version}`);
  await git(source, 'push', '-u', 'origin', 'main');
  await git(source, 'push', 'origin', `v${version}`);
}
async function fixture(root, update = false) {
  const value = { root, templateId: 'selftest/template-auto-update', deviceId: 'auto-update-device',
    remotePath: path.join(root, 'template.git'), source: path.join(root, 'source'), workspace: path.join(root, 'workspace'),
    releases: path.join(root, 'runtime/releases'), downloads: path.join(root, 'downloads') };
  value.remote = pathToFileURL(value.remotePath).href;
  value.currentRoot = path.join(value.releases, 'v3.3.0');
  await Promise.all([value.workspace, value.releases, value.downloads].map((directory) => fs.mkdir(directory, { recursive: true })));
  await run('git', ['init', '--bare', '--initial-branch=main', value.remotePath]);
  await git(value.remotePath, 'config', 'uploadpack.allowFilter', 'true');
  await run('git', ['init', '--initial-branch=main', value.source]);
  await configure(value.source); await git(value.source, 'remote', 'add', 'origin', value.remote);
  await publish(value.source, value, '3.3.0', 35);
  await run('git', ['clone', value.remote, value.currentRoot]);
  if (update) await publish(value.source, value, '3.4.0', 36);
  await git(value.currentRoot, 'fetch', '--prune', '--tags', 'origin');
  value.runtimeConfig = path.join(root, 'device/runtime.json');
  value.registryRoot = path.join(root, 'registry-authority');
  value.statusPath = path.join(root, 'device/status.json'); value.lockPath = path.join(root, 'device/update.lock');
  value.projectStatePath = path.join(root, 'device/project-state.json');
  value.initializeCalls = []; value.syncCalls = []; value.inspectCalls = []; value.settleCalls = [];
  await writeJson(value.runtimeConfig, { schemaVersion: 1, sourceRoot: value.source,
    templateRoot: value.currentRoot, workspaceRoots: [value.workspace] });
  return value;
}

function options(value, events=[]) {
 const env={...process.env,DEVRULES_DEVICE_ID:value.deviceId};
 for(const key of ['DEVRULES_TEMPLATE_ROOT','DEVRULES_WORKSPACE_ROOTS','DEVRULES_RUNTIME_CONFIG','DEVRULES_SKILLS_BUNDLE_REPO']) delete env[key];
 return {env,homeDir:path.join(value.root,'home'),deviceId:value.deviceId,apply:true,
 runtimeConfigPath:value.runtimeConfig,statusPath:value.statusPath,lockPath:value.lockPath,projectStatePath:value.projectStatePath,
 deviceCommitLedgerPath:path.join(value.root,'device/commit-ledger.json'),registryRoot:value.registryRoot,
 releasesDirectory:value.releases,temporaryDirectory:value.downloads,
 resolveRegisteredProjects:async()=>({deviceId:value.deviceId,workspaces:[],workspaceCount:0,projectCount:0}),
 syncMaintainedSkillsBundle:async()=>({status:'pass',actions:[]}),
 ...Object.fromEntries(['GlobalAssets','MaintenanceAgent','AutoUpdateAgent','RetrospectiveAgent'].map(name=>[
  'refresh'+name,async({templateRoot})=>{events.push(name+':'+path.basename(templateRoot));return {status:'pass',actions:[]};}
 ]))};
}
const root=await fs.mkdtemp(path.join(os.tmpdir(),'devrules-update-boundary-'));
try {
 const current=await fixture(path.join(root,'current'));
 for(const [status,expected] of [['pass','up-to-date'],['skipped','up-to-date'],['blocked','deferred'],['deferred','deferred'],['fail','failed'],['unexpected','failed']]) {
   const opts={...options(current),syncMaintainedSkillsBundle:async()=>({status,actions:[]})};
   const result=await runTemplateAutoUpdate(opts);assert.equal(result.status,expected,status);
   assert.equal(result.updateApplied,false);assert.equal((await readTemplateAutoUpdateStatus(opts)).status,expected);
   assert.equal((await readTemplateAutoUpdateHistory({...opts,limit:1})).status,'pass');
 }
 const update=await fixture(path.join(root,'update'),true);
 for(const mode of ['runtime-fails','surface-blocked','restored']) {
  const events=[];let switches=0;
  const opts={...options(update,events),
   switchRuntime:async({runtime,templateRoot})=>{switches++;if(switches>1&&mode==='runtime-fails')throw new Error('fixture rollback write failed');const config=JSON.parse(await fs.readFile(runtime.configPath,'utf8'));await writeJson(runtime.configPath,{...config,templateRoot});},
   readActivatedRuntime:async()=>{throw new Error('fixture activation readback failed');}};
  if(mode==='surface-blocked')opts.refreshGlobalAssets=async()=>{events.push('blocked-global');return {status:'blocked',actions:[]};};
  const result=await runTemplateAutoUpdate(opts);assert.equal(result.status,'failed');assert.equal(switches,2);
  const rollback=result.activation.rollback;
  assert.equal(rollback.runtime,mode!=='runtime-fails');
  assert.equal(rollback.deviceSurfaces,mode==='restored');
  if(mode==='runtime-fails')assert.deepEqual(events,[], 'failed runtime restore must not refresh old device files');
  if(mode==='surface-blocked')assert.match(rollback.errors.join('\n'),/surface.*blocked/);
  if(mode==='restored')assert.equal(events.length,4);
  // Isolated fixture preparation for the next independent rollback scenario.
  const config=JSON.parse(await fs.readFile(update.runtimeConfig,'utf8'));await writeJson(update.runtimeConfig,{...config,templateRoot:update.currentRoot});
 }
 console.log('template auto-update boundary selftest: ok');
} finally {await fs.rm(root,{recursive:true,force:true});}
