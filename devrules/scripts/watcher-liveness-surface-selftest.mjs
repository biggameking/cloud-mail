#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fixture } from './watcher-test-support.mjs';
import { runWatcherCli } from './devrules-lib/watcher-command.mjs';
import { parseWatcherArgs } from './devrules-lib/watcher-arguments.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function deferred() { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; }

test('CLI passes callback deadline into lazy host resolution and reports nonzero timeout', async (t) => {
  const f = await fixture(); t.after(f.dispose); await f.call('start');
  const gate = deferred(); let output = ''; let providedSignal;
  const result = await runWatcherCli(['run', 'test', '--adapter', 'registered', '--state', f.stateFile,
    '--callback-timeout-ms', '20', '--max-run-ms', '500', '--apply'], {
    resolveAdapter: async (_id, options) => { providedSignal = options.signal; return gate.promise; },
    environment: { now: f.now }, stdout: (s) => { output += s; },
  });
  assert.equal(result.exitCode, 1); assert.equal(result.status, 'callback-timeout');
  assert.match(output, /Phase: resolve-adapter/); assert.equal(providedSignal.aborted, true);
  gate.resolve({}); await sleep(5);
  assert.equal((await f.call('status')).mission.workItems.length, 0);
});

test('only explicit run flags control lifetime; JSON cannot supply authority or retry state', async (t) => {
  const f = await fixture(); t.after(f.dispose);
  assert.equal(parseWatcherArgs(['run', 'test', '--callback-timeout-ms', '300', '--max-run-ms', '500']).options.maxRunMs, '500');
  for (const flag of ['--callback-timeout-ms', '--max-run-ms']) {
    assert.throws(() => parseWatcherArgs(['start', 'test', flag, '500']), /run/);
  }
  const input = path.join(f.root, 'input.json');
  for (const field of ['callbackTimeoutMs', 'maxRunMs', 'controlEpoch', 'resourceWait', 'expectedControlEpoch']) {
    await fs.writeFile(input, JSON.stringify({ [field]: 1 }));
    await assert.rejects(runWatcherCli(['observe', '--input', input], { stdout: () => {} }), /input cannot set/);
  }
  let help = '';
  await runWatcherCli(['help'], { stdout: (s) => { help += s; } });
  assert.match(help, /--callback-timeout-ms/); assert.match(help, /--max-run-ms/);
});

test('actual Pi module uses native adapter, keeps status inert and preempts on main-host events', async (t) => {
  const temporary = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'watcher-native-liveness-'));
  t.after(() => fs.rm(temporary, { recursive: true, force: true }));
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'modules/super-watcher/module.json'), 'utf8'));
  assert.equal(manifest.revision, 6);
  assert(manifest.resources.find((v) => v.id === 'kernel').files.includes('watcher-run-control.mjs'));
  for (const name of new Set(['safe-files.mjs', ...manifest.resources.find((v) => v.id === 'kernel').files])) {
    await fs.copyFile(path.join(root, 'scripts/devrules-lib', name), path.join(temporary, name));
  }
  for (const name of ['pi-super-watcher-extension.ts', 'pi-module-super-watcher-registration.ts']) {
    await fs.copyFile(path.join(root, 'hooks', name), path.join(temporary, name));
  }
  // Actual module registration -> actual Pi adapter -> actual CLI/store/runner.
  // Only Goal's model/native-proof service is replaced; no installed Pi claim.
  await fs.writeFile(path.join(temporary, 'probe.mjs'), `
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import register from './pi-module-super-watcher-registration.ts';
import {runWatcherStoreCommand as store} from './watcher-store.mjs';
import {digest} from './watcher-contract.mjs';
const events = new Map(); const commands = new Map(); const notices = [];
const project = path.resolve('project'); await fs.mkdir(project);
const artifact = path.join(project,'result.txt'); await fs.writeFile(artifact,'independent observation');
let mode = 'normal'; let done = false; let calls = 0; let released; let entered;
let entering; let executionSignal;
const service = {
  describe: async () => ({root:project,goalId:'fixture',goalRef:'pi-goal:fixture',objective:'Bounded phase',criteria:['Observed result']}),
  readProof: async (_ctx,_ref,{signal}={}) => {
    signal?.throwIfAborted();
    if (!done) return {ok:false,reason:'not yet observed'};
    const content = await fs.readFile(artifact,'utf8');
    assert.equal(content,'independent observation');
    return {ok:true,verifierId:'independent-fixture',verifierContextId:'independent-context',
      subjectRevision:digest(content),observedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),
      evidence:[{ref:artifact,digest:digest(content)}]};
  },
  reconcile: async () => ({outcome:'unknown'}),
  execute: async (_ctx,{signal,beforeEffect}) => {
    calls++; executionSignal=signal; entered?.();
    if(mode!=='normal') await new Promise((resolve)=>{released=resolve});
    signal.throwIfAborted(); await beforeEffect(); done=true;
    return {status:'completed',evidenceCandidate:'goal:fixture'};
  }
};
const pi={registerCommand:(n,c)=>commands.set(n,c),on:(n,fn)=>events.set(n,fn)};
const context={services:new Map([['goal-kernel',{supervision:service}],['governed-orchestration',{}]])};
const registration=register(pi,context);
assert.equal(registration.preemptionInstalled,true);
assert.deepEqual([...commands.keys()],['watcher']);
const ctx={cwd:project,ui:{notify:(message,level)=>notices.push({message,level})}};
const invoke=(raw)=>commands.get('watcher').handler(raw,ctx);
for (const event of ['normal','before_agent_start','session_shutdown','session_before_switch','session_before_fork','session_before_tree']) {
  mode=event;done=false; const mission=event.replaceAll('_','-');
  const state=path.resolve(mission+'.json');
  const flags=' --state "'+state+'"';
  await invoke('adopt-goal '+mission+flags); await invoke('start '+mission+flags);
  entering=new Promise((resolve)=>{entered=resolve});
  const run=invoke('run '+mission+flags+' --adapter pi-goal --allowed-path result.txt --poll-ms 5 --heartbeat-ms 5 --max-run-ms 2000 --callback-timeout-ms 500');
  await entering;
  if (event!=='normal') {
    await invoke('status '+mission+flags);
    assert.equal(executionSignal.aborted,false,'status must not cancel running work');
    await events.get(event)({},ctx);
    await run;
    assert.equal(executionSignal.aborted,true);
    assert.equal((await store('status',{stateFile:state,mission})).mission.status,'paused');
    released(); await sleep(10);
    assert.equal(done,false,'late callback must not execute after host preemption');
    assert.equal((await store('status',{stateFile:state,mission})).mission.workItems[0].status,'uncertain');
  } else {
    await run;
    assert.equal((await store('status',{stateFile:state,mission})).mission.status,'completed');
  }
}
assert.equal(calls,6);
assert(!notices.some((n)=>n.level==='error'),JSON.stringify(notices));
console.log('actual Pi registration/adapter liveness: PASS');
`);
  const result = spawnSync(process.execPath, ['--experimental-strip-types', 'probe.mjs'], {
    cwd: temporary, encoding: 'utf8', timeout: 15000,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /liveness: PASS/);
});
