#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  applyCloudLocalProject,
  normalizeRemoteUrl,
  runCloudLocalProjectCli,
} from './devrules-lib/cloud-local-project-handoff.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-handoff-boundaries-'));
const failures = [];
let checks = 0;
const git = (repo, args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
const exists = (file) => fs.lstat(file).then(() => true, (error) => { if (error.code === 'ENOENT') return false; throw error; });

async function repository(directory, remote = '') {
  await fs.mkdir(directory, { recursive: true });
  git(directory, ['init', '-q']);
  if (remote) git(directory, ['remote', 'add', 'origin', remote]);
  await fs.writeFile(path.join(directory, 'README.md'), 'owned handoff boundary fixture\n');
  git(directory, ['add', 'README.md']);
  git(directory, ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture']);
  return directory;
}

async function test(name, callback) {
  checks += 1;
  const directory = path.join(root, String(checks));
  await fs.mkdir(directory);
  try {
    await callback(directory);
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

async function fixture(directory) {
  const workspace = path.join(directory, 'workspace');
  const existing = await repository(path.join(workspace, 'alpha'), 'https://github.com/acme/alpha.git');
  const input = { schemaVersion: 1, recordType: 'cloud-local-project-handoff', repository: 'acme/alpha' };
  const context = {
    workspaceRoots: [workspace], registryRoot: '', runtimeDeviceId: 'fixture-device', deviceId: 'fixture-device',
    homeDir: directory, stateRoot: path.join(directory, 'private-state'), env: {},
  };
  const cli = (action, args) => runCloudLocalProjectCli([
    action, '--registry-root=', '--workspace-root', workspace, '--state-root', context.stateRoot,
    '--runtime-device-id', 'fixture-device', '--device-id', 'fixture-device', '--json', ...args,
  ], { stdout: () => {} });
  return { workspace, existing, input, context, cli };
}

try {
  for (const remote of ['git@github.com:acme/devrules.git', 'git@ssh.example.invalid:teams/tasks.git', 'git@git.example.invalid:acme/alpha.git']) {
    await test(`valid SCP remote ${remote}`, async () => {
      const result = normalizeRemoteUrl(remote);
      assert.equal(result.protocol, 'ssh');
      assert.equal(result.value, remote);
    });
  }
  for (const host of ['git hub.invalid', 'git\thub.invalid', 'git@hub.invalid', 'git\\hub.invalid']) {
    await test(`invalid SCP host ${JSON.stringify(host)}`, async () => {
      assert.throws(() => normalizeRemoteUrl(`git@${host}:acme/alpha.git`), /remoteUrl/);
    });
  }
  for (const flags of [['--apply=false'], ['--apply', 'false'], ['--apply=invalid'], ['--apply', 'invalid']]) {
    await test(`no write authority from ${flags.join(' ')}`, async (directory) => {
      const { cli, context } = await fixture(directory);
      await assert.rejects(cli('apply', ['--repository', 'acme/alpha', ...flags]), /requires --apply|must be true or false|accepts one command/);
      assert.equal(await exists(context.stateRoot), false);
    });
  }
  for (const flags of [['--allow-name-fallback=false'], ['--allow-name-fallback', 'false']]) {
    await test(`no name fallback from ${flags.join(' ')}`, async (directory) => {
      const { cli, workspace, context } = await fixture(directory);
      await repository(path.join(workspace, 'named'));
      const result = await cli('resolve', ['--repository', 'acme/named', ...flags]);
      assert.equal(result.result.status, 'not-found');
      assert.equal(await exists(context.stateRoot), false);
    });
  }
  await test('explicit true still permits local receipt', async (directory) => {
    const { cli, context } = await fixture(directory);
    const result = await cli('apply', ['--repository', 'acme/alpha', '--apply=true']);
    assert.equal(result.result.applied, true);
    assert.equal((await fs.stat(result.result.receiptPath)).mode & 0o777, 0o600);
    if (process.platform !== 'win32') assert.equal((await fs.stat(context.stateRoot)).mode & 0o777, 0o700);
  });

  for (const kind of ['leaf-alias', 'ancestor-alias', 'home-alias']) {
    await test(`private receipt rejects ${kind}`, async (directory) => {
      const { existing, input, context } = await fixture(directory);
      const target = kind === 'home-alias' ? directory : path.join(existing, 'nested-state');
      await fs.mkdir(target, { recursive: true });
      const alias = path.join(directory, 'state-alias');
      await fs.symlink(target, alias, process.platform === 'win32' ? 'junction' : 'dir');
      const stateRoot = kind === 'ancestor-alias' ? path.join(alias, 'receipts') : alias;
      const before = await fs.readdir(target);
      const mode = (await fs.stat(target)).mode & 0o777;
      await assert.rejects(applyCloudLocalProject(input, { ...context, stateRoot, apply: true }), /Git worktree|unsafe.*state root/);
      assert.deepEqual(await fs.readdir(target), before);
      assert.equal((await fs.stat(target)).mode & 0o777, mode);
      assert.equal(await fs.readlink(alias), target);
    });
  }
  for (const kind of ['existing-git', 'prospective-git', 'state-file', 'state-file-parent']) {
    await test(`reject ${kind} state before local clone`, async (directory) => {
      const { existing, workspace, input, context } = await fixture(directory);
      const source = await repository(path.join(directory, 'source-beta'), 'https://github.com/acme/beta.git');
      const destination = path.join(workspace, 'beta');
      let stateRoot;
      if (kind === 'existing-git') stateRoot = path.join(existing, 'private-state');
      else if (kind === 'prospective-git') stateRoot = path.join(destination, 'private-state');
      else {
        const file = path.join(directory, 'state-file');
        await fs.writeFile(file, 'preserve this file');
        stateRoot = kind === 'state-file' ? file : path.join(file, 'receipts');
      }
      await assert.rejects(applyCloudLocalProject({ ...input, repository: 'acme/beta', sourcePath: source }, {
        ...context, stateRoot, apply: true,
      }));
      assert.equal(await exists(destination), false, 'invalid state must not leave a cloned checkout');
      if (kind.startsWith('state-file')) assert.equal(await fs.readFile(path.join(directory, 'state-file'), 'utf8'), 'preserve this file');
    });
  }
  await test('safe local clone and private receipt remain supported', async (directory) => {
    const { input, context } = await fixture(directory);
    const source = await repository(path.join(directory, 'source-beta'), 'https://github.com/acme/beta.git');
    const result = await applyCloudLocalProject({ ...input, repository: 'acme/beta', sourcePath: source }, { ...context, apply: true });
    assert.equal(result.status, 'materialized');
    assert.equal(await fs.readFile(path.join(result.resolution.localPath, 'README.md'), 'utf8'), 'owned handoff boundary fixture\n');
    assert.equal((await fs.stat(result.receiptPath)).mode & 0o777, 0o600);
  });
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
assert.equal(failures.length, 0, `${failures.length}/${checks} handoff boundary checks failed: ${failures.join(', ')}`);
console.log(`cloud-local handoff boundary selftest: PASS (${checks} checks)`);
