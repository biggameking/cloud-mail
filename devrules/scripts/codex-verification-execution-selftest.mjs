#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeCodexVerificationTool, fingerprint, runGuardedVerification } from '../hooks/codex-verification-execution.mjs';
import { checkObservedProjectExecutionCache, recordProjectExecutionCache, computeProjectExecutionFingerprint } from './devrules-lib/project-directory-runtime.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-codex-check-'));
const root = path.join(temp, 'repo');
const counter = path.join(temp, 'runs.txt');
const command = 'node --test scripts/check-selftest.mjs';
const event = (toolUseId, cmd = command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash',
  tool_input: { command: cmd, cwd: root }, cwd: root,
  session_id: 'test-session', tool_use_id: toolUseId });
const source = (passes) => `import assert from 'node:assert/strict';
import fs from 'node:fs';
const counter = ${JSON.stringify(counter)};
fs.appendFileSync(counter, 'run\\n');
await new Promise((resolve) => setTimeout(resolve, 250));
assert.equal(2 + 2, ${passes ? 4 : 5});\n`;

async function guarded(toolUseId, sessionId = 'test-session') {
  const admission = await beforeCodexVerificationTool({ ...event(toolUseId), session_id: sessionId }, root, { templateRoot });
  assert.equal(admission.status, 'guarded');
  assert.equal(admission.updatedInput.cwd, root);
  const result = spawnSync(admission.updatedInput.command, { shell: true, cwd: root, encoding: 'utf8' });
  return result;
}

async function guardedAsync(toolUseId) {
  const admission = await beforeCodexVerificationTool(event(toolUseId), root, { templateRoot });
  assert.equal(admission.status, 'guarded');
  return new Promise((resolve) => {
    const child = spawn(admission.updatedInput.command, { shell: true, cwd: root });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.once('exit', (code) => resolve({ status: code, output }));
  });
}

async function stagedChecks() {
  const statePath = path.join(root, 'docs/execution-plan/current.json');
  await fs.mkdir(path.dirname(statePath), { recursive: true });
  const entry = { command, cwd: '.', inputsComplete: true,
    inputs: ['scripts/check-selftest.mjs', 'src', 'package-lock.json', 'node_modules/fixture'],
    environment: [], tools: ['node'], outputs: ['test-results/result.json'],
    stage: { source: 'docs/execution-plan/current.json', stageField: ['phase', 'status'],
      checkpointField: ['phase', 'id'], allowed: ['acceptance'], deferrable: true } };
  const declarationPath = path.join(root, 'devrules/config/verification-reuse.json');
  const writeDeclaration = (value = entry) => fs.writeFile(declarationPath,
    JSON.stringify({ schemaVersion: 2, assumeNoExternalInputs: true, commands: [value] }));
  const writeState = (id, status, extra = {}) => fs.writeFile(statePath,
    JSON.stringify({ phase: { id, status }, ...extra }));
  const runs = async () => (await fs.readFile(counter, 'utf8')).trim().split('\n').length;
  let count = await runs();
  const expect = async (id, kind, session) => {
    const result = await guarded(id, session);
    assert.equal(result.status, kind === 'deferred' ? 75 : 0, `${id}: ${result.stderr}`);
    assert.equal(result.stdout.includes('reused its previous result'), kind === 'reused', id);
    if (kind === 'run') count += 1;
    assert.equal(await runs(), count, `${id}: actual child starts`);
    return result;
  };
  const cacheRoot = path.join(root, 'devrules/runtime/cache/executions');
  const cacheFile = path.join(cacheRoot, (await fs.readdir(cacheRoot)).find((name) => name.endsWith('.json')));
  const originalTest = await fs.readFile(path.join(root, 'scripts/check-selftest.mjs'), 'utf8');
  await writeDeclaration();
  await writeState('feature-a', 'implementation');
  const previousCache = await fs.readFile(cacheFile, 'utf8');
  for (let i = 0; i < 3; i += 1) await expect(`mid-project-deferral-${i}`, 'deferred');
  assert.equal(await fs.readFile(cacheFile, 'utf8'), previousCache, 'deferral does not rewrite current evidence');
  assert.equal(await fs.readFile(path.join(root, 'scripts/check-selftest.mjs'), 'utf8'), originalTest);
  await writeState('feature-a', 'acceptance');
  await expect('first-owning-checkpoint', 'run');
  const acceptedCache = await fs.readFile(cacheFile, 'utf8');
  await expect('same-checkpoint', 'reused');
  await expect('new-session-same-checkpoint', 'reused', 'resumed-session');
  await writeState('feature-a', 'acceptance', { note: 'unrelated progress update' });
  await expect('unrelated-state-detail', 'reused');
  assert.equal(await fs.readFile(cacheFile, 'utf8'), acceptedCache, 'reuse remains read-only');
  // Move the real checkpoint at the input-read boundary, after selection but
  // before a cached hit could otherwise be returned for the former checkpoint.
  const originalReadFile = fs.readFile;
  let moveCheckpoint = true;
  fs.readFile = async function(file, ...args) {
    const value = await originalReadFile.call(this, file, ...args);
    if (moveCheckpoint && file === path.join(root, 'scripts/check-selftest.mjs')) {
      moveCheckpoint = false;
      await writeState('feature-b', 'acceptance');
    }
    return value;
  };
  try {
    const identity = JSON.stringify(['', command]);
    const key = `native-${crypto.createHash('sha256').update(identity).digest('hex').slice(0, 32)}`;
    const result = await runGuardedVerification({ repo: root, cwd: root, command, identity, key }, { templateRoot });
    assert.equal(result.status, 'deferred', 'a former checkpoint cache hit is not current acceptance');
  } finally { fs.readFile = originalReadFile; }
  assert.equal(await runs(), count);
  await writeState('feature-b', 'acceptance');
  await expect('new-checkpoint-needs-own-proof', 'run');
  const beforeUnavailable = await fs.readFile(cacheFile, 'utf8');
  for (const value of ['{', JSON.stringify({ phase: { id: 'feature-b', status: 1 } }), ' '.repeat(65537)]) {
    await fs.writeFile(statePath, value);
    await expect('unavailable-stage', 'deferred');
  }
  await fs.unlink(statePath);
  await expect('missing-stage', 'deferred');
  assert.equal(await fs.readFile(cacheFile, 'utf8'), beforeUnavailable);
  await writeState('feature-b', 'acceptance');
  await expect('repaired-same-stage', 'reused');
  // The selected checkpoint, not the full task record, binds successful proof.
  await fs.writeFile(path.join(root, 'scripts/check-selftest.mjs'), `${originalTest}
fs.writeFileSync('docs/execution-plan/current.json', JSON.stringify({phase:{id:'feature-c',status:'acceptance'}}));
`);
  const changed = await expect('checkpoint-changed-during-run', 'run');
  assert.match(changed.stderr, /checkpoint changed/);
  assert.equal(JSON.parse(await fs.readFile(cacheFile, 'utf8')).success, false,
    'a new incomplete observation cannot leave the previous cached success active');
  await expect('settled-new-checkpoint', 'run');
  await expect('settled-new-checkpoint-reused', 'reused');
  await fs.writeFile(path.join(root, 'scripts/check-selftest.mjs'), originalTest);
  await writeDeclaration({ ...entry, stage: { ...entry.stage, deferrable: false } });
  assert.equal((await beforeCodexVerificationTool(event('no-deferral-authority'), root, { templateRoot })).status, 'degraded');
  await writeDeclaration({ ...entry, inputs: [...entry.inputs, 'docs'] });
  assert.equal((await beforeCodexVerificationTool(event('self-invalidating-stage'), root, { templateRoot })).status, 'degraded');
  // Removing only the optional policy restores ordinary checks; no global gate.
  const { stage: unused, ...ordinary } = entry;
  await writeDeclaration(ordinary);
  await writeState('feature-c', 'implementation');
  await expect('ordinary-check-not-deferred', 'run');
  assert.equal((await fs.readdir(cacheRoot)).filter((name) => name.endsWith('.json')).length, 1);
  assert.deepEqual(await fs.readdir(path.join(cacheRoot, 'locks')), []);
  console.log('staged verification: no early launch; checkpoint freshness; resume reuse; no duplicate state');
}

async function scopedChecks() {
  const declarationPath = path.join(root, 'devrules/config/verification-reuse.json');
  const scoped = { command, cwd: '.', inputsComplete: true,
    inputs: ['scripts/check-selftest.mjs', 'src', 'package-lock.json', 'node_modules/fixture'],
    environment: ['DEVRULES_SCOPE_SAMPLE'], tools: ['node'], outputs: ['test-results/result.json'] };
  const writeDeclaration = (entry = scoped, extra = []) => fs.writeFile(declarationPath,
    JSON.stringify({ schemaVersion: 2, assumeNoExternalInputs: true, commands: [entry, ...extra] }));
  const runs = async () => (await fs.readFile(counter, 'utf8')).trim().split('\n').length;
  let count = await runs();
  const expectRun = async (id, reuse = false) => {
    const result = await guarded(id);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.includes('reused its previous result'), reuse, id);
    if (!reuse) count += 1;
    assert.equal(await runs(), count, `${id}: observe test-process launches, not a status label`);
  };
  const originalEnvironment = process.env.DEVRULES_SCOPE_SAMPLE;
  const originalPath = process.env.PATH;
  const originalCodexHome = process.env.CODEX_HOME;
  try {
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.mkdir(path.join(root, 'node_modules/fixture'), { recursive: true });
    await fs.writeFile(path.join(root, 'src/value.json'), '4');
    await fs.writeFile(path.join(root, 'node_modules/fixture/value.json'), '4');
    await fs.writeFile(path.join(root, 'package-lock.json'), '{}');
    const checkedSource = `${source(true)}
assert.equal(JSON.parse(fs.readFileSync('src/value.json', 'utf8')), 4);
assert.equal(JSON.parse(fs.readFileSync('node_modules/fixture/value.json', 'utf8')), 4);
fs.mkdirSync('test-results', {recursive: true});
fs.writeFileSync('test-results/result.json', 'verified');
`;
    await fs.writeFile(path.join(root, 'scripts/check-selftest.mjs'), checkedSource);
    await writeDeclaration();
    await expectRun('scoped-first');
    await expectRun('scoped-reuse', true);
    await fs.writeFile(path.join(root, 'notes.md'), 'unrelated report');
    assert.equal(spawnSync('git', ['-C', root, 'add', 'notes.md']).status, 0);
    assert.equal(spawnSync('git', ['-C', root, '-c', 'user.name=fixture', '-c',
      'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', '-c',
      'core.hooksPath=/dev/null', 'commit', '-qm', 'unrelated']).status, 0);
    await writeDeclaration(scoped, [{ command: 'other-check', cwd: '.' }]);
    await expectRun('unrelated-file-commit-and-other-declaration', true);
    // Each relevant change must cause exactly one new process start.
    for (const input of ['src/value.json', 'node_modules/fixture/value.json', 'package-lock.json']) {
      await fs.appendFile(path.join(root, input), '\n');
      await expectRun(`changed-${input}`);
    }
    await fs.mkdir(path.join(root, 'src/empty'));
    await expectRun('added-empty-input-directory');
    await fs.rmdir(path.join(root, 'src/empty'));
    await expectRun('removed-input-directory');
    process.env.DEVRULES_SCOPE_SAMPLE = 'synthetic-first';
    await expectRun('changed-environment');
    await expectRun('same-environment', true);
    if (process.platform !== 'win32') {
      process.env.CODEX_HOME = path.join(temp, 'codex-home');
      const aliases = path.join(process.env.CODEX_HOME, 'tmp/arg0');
      await fs.mkdir(aliases, { recursive: true });
      const binary = path.join(temp, 'codex');
      await fs.writeFile(binary, 'fixture executable identity', { mode: 0o700 });
      const directories = [];
      for (const suffix of ['fixtureA', 'fixtureB']) {
        const directory = path.join(aliases, `codex-arg0${suffix}`);
        await fs.mkdir(directory, { mode: suffix === 'fixtureA' ? 0o700 : 0o755 });
        await fs.writeFile(path.join(directory, '.lock'), '');
        for (const name of ['apply_patch', 'applypatch', 'codex-execve-wrapper']) {
          await fs.symlink(binary, path.join(directory, name));
        }
        directories.push(directory);
      }
      process.env.PATH = `${directories[0]}${path.delimiter}${originalPath || ''}`;
      await expectRun('first-native-alias-directory');
      process.env.PATH = `${directories[1]}${path.delimiter}${originalPath || ''}`;
      await expectRun('new-native-session-identical-helper-meaning', true);
      await fs.appendFile(binary, '\nchanged executable identity');
      await expectRun('changed-native-helper-executable');
      await fs.writeFile(path.join(directories[1], 'unreviewed-helper'), 'extra');
      await expectRun('unexpected-helper-directory-content');
      process.env.PATH = originalPath;
    }
    const bin = path.join(temp, 'bin');
    await fs.mkdir(bin);
    const tool = path.join(bin, process.platform === 'win32' ? 'fixture-proof-tool.CMD' : 'fixture-proof-tool');
    await fs.writeFile(tool, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    process.env.PATH = `${bin}${path.delimiter}${originalPath || ''}`;
    await writeDeclaration({ ...scoped, tools: ['fixture-proof-tool'] });
    await expectRun('declared-tool');
    await expectRun('same-tool', true);
    await fs.appendFile(tool, '# changed tool bytes\n');
    await expectRun('changed-tool');
    await writeDeclaration(scoped);
    await fs.writeFile(path.join(root, 'test-results/result.json'), 'corrupted');
    await expectRun('modified-output');
    await fs.unlink(path.join(root, 'test-results/result.json'));
    await expectRun('missing-output');
    // A missing declared input is part of the fingerprint, not a skipped scan.
    await writeDeclaration({ ...scoped, inputs: [...scoped.inputs, 'optional.json'] });
    await expectRun('declared-missing-input');
    await fs.writeFile(path.join(root, 'optional.json'), 'present');
    await expectRun('created-declared-input');
    await fs.unlink(path.join(root, 'optional.json'));
    await expectRun('deleted-declared-input');
    await writeDeclaration(scoped);
    await fs.writeFile(path.join(root, 'scripts/check-selftest.mjs'),
      `${checkedSource}fs.appendFileSync('src/value.json', '\\n');\n`);
    await expectRun('inputs-change-during-run');
    await expectRun('unstable-success-is-not-reused');
    await fs.writeFile(path.join(root, 'scripts/check-selftest.mjs'), checkedSource);
    await expectRun('settled-again');
    // A linked ancestor and an unresolved tool both degrade to an actual run.
    await fs.symlink(path.join(root, 'src'), path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    await writeDeclaration({ ...scoped, inputs: [...scoped.inputs, 'linked/value.json'] });
    await expectRun('linked-input');
    await expectRun('linked-input-again');
    await fs.unlink(path.join(root, 'linked'));
    await writeDeclaration({ ...scoped, tools: ['missing-fixture-tool-for-reuse'] });
    await expectRun('unresolved-tool');
    await expectRun('unresolved-tool-again');
    for (const entry of [
      { ...scoped, inputsComplete: false },
      { ...scoped, inputs: ['../outside'] },
      { ...scoped, inputs: ['devrules/runtime/cache'] },
      { ...scoped, inputs: ['src'], outputs: ['src/generated.json'] },
    ]) {
      await writeDeclaration(entry);
      assert.equal((await beforeCodexVerificationTool(event('invalid-scope'), root,
        { templateRoot })).status, 'degraded');
    }
    await writeDeclaration(scoped, [scoped]);
    assert.equal((await beforeCodexVerificationTool(event('ambiguous'), root,
      { templateRoot })).status, 'degraded');
    await writeDeclaration(scoped);
    const staleOwner = { computeProjectExecutionFingerprint: async () => ({ fingerprint: 'untrusted' }) };
    await assert.rejects(fingerprint(root, { command, cwd: root }, staleOwner,
      { schemaVersion: 2, ...scoped }), /runtime lacks complete scoped input scanning/);
    await assert.rejects(computeProjectExecutionFingerprint(root, {
      contract: { roots: {}, profile: 'test', catalogVersion: 2 }, inputs: ['src'],
      strictInputs: true, maxFiles: 1,
    }), /file limit exceeded/);
    const records = (await fs.readdir(path.join(root, 'devrules/runtime/cache/executions')))
      .filter((name) => name.endsWith('.json'));
    assert.equal(records.length, 1, 'all revisions update the existing stable key');
    const saved = await fs.readFile(path.join(root, 'devrules/runtime/cache/executions', records[0]), 'utf8');
    assert(!saved.includes('synthetic-first'), 'environment values stay out of saved results');
    console.log('scoped verification: unrelated edits reused; relevant inputs/outputs rerun; state bounded');
  } finally {
    if (originalPath === undefined) delete process.env.PATH;
    else process.env.PATH = originalPath;
    if (originalEnvironment === undefined) delete process.env.DEVRULES_SCOPE_SAMPLE;
    else process.env.DEVRULES_SCOPE_SAMPLE = originalEnvironment;
    if (originalCodexHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = originalCodexHome;
  }
}

try {
  await fs.mkdir(path.join(root, 'scripts'), { recursive: true });
  assert.equal(spawnSync('git', ['init', '-q', root]).status, 0);
  await fs.writeFile(path.join(root, 'scripts/check-selftest.mjs'), source(true));
  assert.equal((await beforeCodexVerificationTool(event('not-declared'), root,
    { templateRoot })).status, 'uncovered');
  await fs.mkdir(path.join(root, 'devrules/config'), { recursive: true });
  await fs.writeFile(path.join(root, 'devrules/config/verification-reuse.json'),
    JSON.stringify({ schemaVersion: 1, assumeNoExternalInputs: true, commands: [command] }));
  assert.equal((await guarded('first')).status, 0);
  const second = await guarded('second');
  assert.equal(second.status, 0);
  assert.match(second.stdout, /reused its previous result/);
  assert.equal((await fs.readFile(counter, 'utf8')).trim().split('\n').length, 1,
    'the duplicate test process must not start');
  await fs.mkdir(path.join(root, 'node_modules'));
  assert.equal((await guarded('installed-dependencies')).status, 0);
  assert.equal((await fs.readFile(counter, 'utf8')).trim().split('\n').length, 2,
    'unverified installed dependencies must prevent reuse');
  await fs.rm(path.join(root, 'node_modules'), { recursive: true });
  await fs.writeFile(path.join(root, 'scripts/check-selftest.mjs'), `${source(true)}// changed input\n`);
  const simultaneous = await Promise.all([guardedAsync('third-a'), guardedAsync('third-b')]);
  assert(simultaneous.every(({ status }) => status === 0), JSON.stringify(simultaneous));
  assert(simultaneous.some(({ output }) => output.includes('reused its previous result')),
    'one simultaneous request must reuse the other result');
  assert.equal((await fs.readFile(counter, 'utf8')).trim().split('\n').length, 3);
  await fs.writeFile(path.join(root, 'scripts/check-selftest.mjs'), source(false));
  assert.notEqual((await guarded('failure')).status, 0);
  assert.notEqual((await guarded('retry')).status, 0, 'failures must not be reused');
  assert.equal((await fs.readFile(counter, 'utf8')).trim().split('\n').length, 5);
  const failureCacheRoot = path.join(root, 'devrules/runtime/cache/executions');
  const failureCacheName = (await fs.readdir(failureCacheRoot)).find((name) => name.endsWith('.json'));
  assert.equal(JSON.parse(await fs.readFile(path.join(failureCacheRoot, failureCacheName), 'utf8')).success, false,
    'a failed new run must retire the previous cached success');
  await fs.writeFile(path.join(root, 'scripts/check-selftest.mjs'), `${source(true)}// changed input\n`);
  const repaired = await guarded('restored-after-failure');
  assert.equal(repaired.status, 0);
  assert(!repaired.stdout.includes('reused its previous result'), 'old success cannot be resurrected after a failed run');
  assert.equal((await fs.readFile(counter, 'utf8')).trim().split('\n').length, 6);
  assert.equal((await beforeCodexVerificationTool({ ...event('missing'), tool_use_id: '' }, root,
    { templateRoot })).status, 'uncovered');
  assert.equal((await beforeCodexVerificationTool(event('composed', `${command} && echo done`), root,
    { templateRoot })).status, 'uncovered');

  const identity = JSON.stringify(['', command]);
  const key = `native-${crypto.createHash('sha256').update(identity).digest('hex').slice(0, 32)}`;
  await recordProjectExecutionCache(root, key, { success: true,
    fingerprint: `sha256:${'0'.repeat(64)}`, command: identity }, true);
  assert.equal((await checkObservedProjectExecutionCache(root, key, `sha256:${'0'.repeat(64)}`, identity)).hit, false);
  await scopedChecks();
  await stagedChecks();
  console.log('codex verification execution selftest: PASS');
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
