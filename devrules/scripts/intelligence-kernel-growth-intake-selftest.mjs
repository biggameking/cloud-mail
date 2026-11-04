#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mutateGrowthState, readGrowthState, resolveGrowthStatePaths } from './devrules-lib/intelligence-kernel/growth-store.mjs';
import { recordGrowthSignal, importLegacyGrowthSignals } from './devrules-lib/intelligence-kernel/growth.mjs';
import { normalizeGrowthSignal } from './devrules-lib/intelligence-kernel/growth-signal.mjs';
import { collectLegacyGrowthSignals } from './devrules-lib/intelligence-kernel/legacy-growth-adapter.mjs';

const now = '2026-08-30T12:00:00.000Z';
const signal = { problem: 'The current owner omits an observed bounded behavior.', sourceRef: 'test:observed', evidence: [] };
const failures = [];
let checked = 0;
async function check(name, run) {
  checked += 1;
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-growth-intake-'));
  try { await run(root); } catch (error) { failures.push(`${name}: ${error.message}`); }
  finally { await fs.rm(root, { recursive: true, force: true }); }
}
const ioError = (code) => Object.assign(new Error(`injected-${code}`), { code });

await check('lock write failure releases owned descriptor and file', async (root) => {
  const paths = await resolveGrowthStatePaths(root);
  const open = fs.open; let handle; let closed = false;
  fs.open = async (...args) => {
    const result = await open(...args);
    if (args[0] === paths.lockPath) {
      handle = result; const close = result.close.bind(result);
      result.close = async () => { closed = true; return close(); };
      result.writeFile = async () => { throw ioError('EIO'); };
    }
    return result;
  };
  try {
    await assert.rejects(() => recordGrowthSignal(root, signal, { now, apply: true }), { code: 'EIO' });
    assert.equal(closed, true, 'owned lock descriptor leaked');
    assert.equal(await fs.lstat(paths.lockPath).catch((e) => { if (e.code === 'ENOENT') return null; throw e; }), null, 'owned lock file leaked');
  } finally { fs.open = open; if (handle && !closed) await handle.close(); }
});
await check('private directory permission failure cannot be ignored', async (root) => {
  const paths = await resolveGrowthStatePaths(root); const chmod = fs.chmod;
  fs.chmod = async (target, ...args) => { if (target === paths.growthDir) throw ioError('EACCES'); return chmod(target, ...args); };
  try { await assert.rejects(() => recordGrowthSignal(root, signal, { now, apply: true }), { code: 'EACCES' }); }
  finally { fs.chmod = chmod; }
});
if (process.platform !== 'win32') {
  await check('directory fsync error cannot be reported as success', async (root) => {
    const paths = await resolveGrowthStatePaths(root); const open = fs.open;
    fs.open = async (...args) => { const result = await open(...args); if (args[0] === paths.growthDir) result.sync = async () => { throw ioError('EIO'); }; return result; };
    try { await assert.rejects(() => recordGrowthSignal(root, signal, { now, apply: true }), { code: 'EIO' }); }
    finally { fs.open = open; }
  });
}
for (const apply of [false, true]) await check(`no-op must not mutate returned state (apply=${apply})`, async (root) => {
  await assert.rejects(() => mutateGrowthState(root, (state) => { state.updatedAt = '2026-08-30T13:00:00.000Z'; return { changed: false }; }, { now, apply }), /no-op.*state/i);
});
await check('repeat import returns actual persisted no-op state', async (root) => {
  await fs.mkdir(path.join(root, 'memory'));
  await fs.writeFile(path.join(root, 'memory/evolution-suggestions.md'), '# Suggestions\n\n## Bounded gap\nOne recorded candidate.\n');
  await importLegacyGrowthSignals(root, {}, { now, apply: true });
  const before = await readGrowthState(root, { now });
  const again = await importLegacyGrowthSignals(root, {}, { now: '2026-08-30T13:00:00.000Z', apply: true });
  const after = await readGrowthState(root, { now });
  assert.equal(again.changed, false); assert.deepEqual(again.state, after.state); assert.equal(before.stateDigest, after.stateDigest);
});
await check('source access errors are not missing sources', async (root) => {
  const lstat = fs.lstat;
  fs.lstat = async (target, ...args) => { if (String(target).endsWith('evolution-suggestions.md')) throw ioError('EACCES'); return lstat(target, ...args); };
  try { await assert.rejects(() => collectLegacyGrowthSignals(root), { code: 'EACCES' }); }
  finally { fs.lstat = lstat; }
});
await check('malformed structured metadata is not silently discarded', async (root) => {
  await fs.mkdir(path.join(root, 'memory'));
  await fs.writeFile(path.join(root, 'memory/evolution-suggestions.md'), '<!-- DEVRULES:DEBUG-CANDIDATE:one -->\n<!-- DEVRULES:EVOLUTION-METADATA:{broken} -->\nA recorded problem.\n');
  await assert.rejects(() => collectLegacyGrowthSignals(root), /metadata|JSON/);
});
for (const input of [{ ...signal, problem: {} }, { ...signal, scope: [] }, { ...signal, candidateOnly: false }, { ...signal, unknown: 'must not discard' }]) {
  await check('growth normalization rejects malformed or unknown fields', async () => {
    assert.throws(() => normalizeGrowthSignal(input, { now }), (error) => error.name === 'IntelligenceKernelContractError');
  });
}
await check('owned lock is released after sync failure', async (root) => {
  const paths = await resolveGrowthStatePaths(root); const open = fs.open;
  fs.open = async (...args) => { const result = await open(...args); if (args[0] === paths.lockPath) result.sync = async () => { throw ioError('EIO'); }; return result; };
  try { await assert.rejects(() => recordGrowthSignal(root, signal, { now, apply: true }), { code: 'EIO' }); }
  finally { fs.open = open; }
  assert.equal(await fs.lstat(paths.lockPath).catch((e) => { if (e.code === 'ENOENT') return null; throw e; }), null);
  assert.equal((await recordGrowthSignal(root, signal, { now, apply: true })).changed, true);
});
await check('failed temp write preserves previous committed state', async (root) => {
  await recordGrowthSignal(root, signal, { now, apply: true });
  const before = await readGrowthState(root, { now }); const open = fs.open;
  fs.open = async (...args) => { const result = await open(...args); if (String(args[0]).endsWith('.tmp')) result.writeFile = async () => { throw ioError('ENOSPC'); }; return result; };
  try { await assert.rejects(() => recordGrowthSignal(root, { ...signal, sourceRef: 'test:new-source' }, { now, apply: true }), { code: 'ENOSPC' }); }
  finally { fs.open = open; }
  const after = await readGrowthState(root, { now }); assert.equal(after.stateDigest, before.stateDigest);
  assert.deepEqual((await fs.readdir(after.paths.growthDir)).sort(), ['state.json']);
});
await check('cleanup preserves a concurrently replaced lock', async (root) => {
  const paths = await resolveGrowthStatePaths(root);
  await assert.rejects(() => mutateGrowthState(root, async () => {
    await fs.rename(paths.lockPath, paths.lockPath + '.previous');
    await fs.writeFile(paths.lockPath, 'different owner', { flag: 'wx' });
    return { changed: false };
  }, { now, apply: true }), { code: 'intelligence-growth-file-ownership-changed' });
  assert.equal(await fs.readFile(paths.lockPath, 'utf8'), 'different owner');
});
await check('malformed saved state is preserved and never replaced', async (root) => {
  await recordGrowthSignal(root, signal, { now, apply: true });
  const paths = await resolveGrowthStatePaths(root); await fs.writeFile(paths.statePath, '{broken');
  await assert.rejects(() => recordGrowthSignal(root, signal, { now, apply: true }), /invalid JSON/);
  assert.equal(await fs.readFile(paths.statePath, 'utf8'), '{broken');
  assert.deepEqual((await fs.readdir(paths.growthDir)).sort(), ['state.json']);
});
for (const [name, bytes, expected] of [['invalid UTF-8',Buffer.from([0xff,0xfe]),/valid UTF-8/],['oversized state',Buffer.alloc(8*1024*1024+1,32),/exceeds/]]) await check(name,async(root)=>{
  await recordGrowthSignal(root,signal,{now,apply:true});const paths=await resolveGrowthStatePaths(root);await fs.writeFile(paths.statePath,bytes);
  await assert.rejects(()=>recordGrowthSignal(root,signal,{now,apply:true}),expected);assert.deepEqual(await fs.readFile(paths.statePath),bytes);
});
await check('symlink state does not overwrite its target',async(root)=>{
  await recordGrowthSignal(root,signal,{now,apply:true});const paths=await resolveGrowthStatePaths(root);const target=path.join(root,'untouched.json');
  await fs.writeFile(target,'preserved');await fs.unlink(paths.statePath);await fs.symlink(target,paths.statePath);
  await assert.rejects(()=>recordGrowthSignal(root,signal,{now,apply:true}),/symbolic link/);assert.equal(await fs.readFile(target,'utf8'),'preserved');
});
await check('owned interrupted writer preserves state and needs deliberate lock recovery',async(root)=>{
  await recordGrowthSignal(root,signal,{now,apply:true});const before=await readGrowthState(root,{now});
  const code=`import {mutateGrowthState} from ${JSON.stringify(new URL('./devrules-lib/intelligence-kernel/growth-store.mjs',import.meta.url).href)}; await mutateGrowthState(${JSON.stringify(root)},async()=>{ process.stdout.write('LOCK_HELD\\n'); await new Promise(()=>{setInterval(()=>{},1000)}); },{apply:true,now:${JSON.stringify(now)}});`;
  const child=spawn(process.execPath,['--input-type=module','-e',code],{stdio:['ignore','pipe','pipe']});
  let ready=false;
  try {
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Owned fixture writer did not acquire its lock')),10000);
      child.once('error',(error)=>{clearTimeout(timer);reject(error)});
      child.stdout.on('data',(data)=>{if(String(data).includes('LOCK_HELD')){ready=true;clearTimeout(timer);resolve()}});
      child.once('exit',()=>{if(!ready){clearTimeout(timer);reject(new Error('Owned fixture writer exited before lock acquisition'))}});
    });
    const identity=await fs.lstat(before.paths.lockPath);assert.equal((await fs.readFile(before.paths.lockPath,'utf8')).trim(),String(child.pid));
    const exited=once(child,'exit');child.kill('SIGKILL');await exited;
    assert.equal((await readGrowthState(root,{now})).stateDigest,before.stateDigest);
    await assert.rejects(()=>recordGrowthSignal(root,signal,{now,apply:true}),{code:'intelligence-growth-state-locked'});
    const held=await fs.lstat(before.paths.lockPath);assert.equal(held.ino,identity.ino);assert.equal(held.dev,identity.dev);
    await fs.unlink(before.paths.lockPath); // Only our exited fixture process's verified lock.
    assert.equal((await recordGrowthSignal(root,signal,{now,apply:true})).changed,false);
  } finally {if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill('SIGKILL');await exited;}}
});
assert.deepEqual(failures, [], `${failures.length}/${checked} failed\n${failures.join('\n')}`);
process.stdout.write(`intelligence-kernel growth intake selftest: PASS (${checked} cases)\n`);
