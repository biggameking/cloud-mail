#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import {
  applyCloudLocalProject,
  planCloudLocalProject,
  resolveCloudLocalProject,
  validateInputShape,
} from './devrules-lib/cloud-local-project-handoff.mjs';

const run = promisify(execFile);
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-cloud-local-project-'));
const workspace = path.join(root, 'workspace');
const source = path.join(root, 'source-alpha');
const sourceBeta = path.join(root, 'source-beta');
const credentialOrigin = path.join(workspace, 'credential-origin');
const stateRoot = path.join(root, 'state');
const env = {
  DEVRULES_SOURCE_ROOT: '',
  DEVRULES_RUNTIME_CONFIG: path.join(root, 'missing-runtime.json'),
};

async function git(repo, args) {
  return run('git', ['-C', repo, ...args], { env });
}

async function initRepository(repo, remote = '') {
  await fs.mkdir(repo, { recursive: true });
  await run('git', ['init', '-q', repo], { env });
  await fs.writeFile(path.join(repo, 'README.md'), `${path.basename(repo)}\n`);
  await git(repo, ['add', 'README.md']);
  await run('git', ['-C', repo, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture'], { env });
  if (remote) await git(repo, ['remote', 'add', 'origin', remote]);
}

function input(overrides = {}) {
  return {
    schemaVersion: 1,
    recordType: 'cloud-local-project-handoff',
    cloudSource: 'webcodex',
    cloudTaskRef: 'task-001',
    repository: 'acme/alpha',
    projectName: 'Alpha',
    ...overrides,
  };
}

const context = {
  workspaceRoots: [workspace],
  registryRoot: '',
  deviceId: 'fixture-device',
  runtimeDeviceId: 'fixture-device',
  stateRoot,
  homeDir: root,
  env,
};

try {
  await fs.mkdir(workspace, { recursive: true });
  await initRepository(source, 'https://github.com/acme/alpha.git');
  await initRepository(sourceBeta, 'https://github.com/acme/beta.git');
  await initRepository(credentialOrigin, ['https://', 'u', ':', 'p', '@github.com/acme/unsafe.git'].join(''));
  const existing = path.join(workspace, 'alpha-local');
  await run('git', ['clone', '-q', '--no-local', source, existing], { env });
  await git(existing, ['remote', 'set-url', 'origin', 'https://github.com/acme/alpha.git']);

  assert.equal(validateInputShape(input()).repository, 'acme/alpha');
  assert.throws(() => validateInputShape({ ...input(), token: 'secret' }), /unsupported field/);
  assert.throws(() => validateInputShape({ ...input(), remoteUrl: 'https://user:pass@github.com/acme/alpha.git' }), /without credentials/);

  const matched = await resolveCloudLocalProject(input(), context);
  assert.equal(matched.status, 'matched');
  assert.equal(matched.resolution.method, 'git-remote');
  assert.equal(matched.resolution.localPath, await fs.realpath(existing));
  assert.equal(matched.nextAction, 'run-local-agent-in-matched-repository');

  const planReuse = await planCloudLocalProject(input(), context);
  assert.equal(planReuse.status, 'matched');
  assert.equal(planReuse.plan.action, 'reuse');

  const conflictingWorkspace = path.join(root, 'conflicting-workspace');
  const conflictingName = path.join(conflictingWorkspace, 'wanted-project');
  await initRepository(conflictingName, 'https://github.com/other/unrelated.git');
  const conflictingMatch = await resolveCloudLocalProject(input({
    repository: 'acme/wanted', projectName: 'wanted-project', allowNameFallback: true,
  }), { ...context, workspaceRoots: [conflictingWorkspace] });

  const wrongHostSource = path.join(root, 'wrong-host-source');
  await initRepository(wrongHostSource, 'https://git.example.invalid/acme/wanted.git');
  const wrongHostPlan = await planCloudLocalProject(input({
    repository: 'acme/wanted', projectName: 'Wanted',
    remoteUrl: 'https://github.com/acme/wanted.git', sourcePath: wrongHostSource,
  }), context);
  assert.deepEqual(
    [conflictingMatch.status, wrongHostPlan.status, wrongHostPlan.blockReason],
    ['not-found', 'blocked', 'source-remote-host-mismatch'],
    'names cannot override a contradictory origin and local clone sources must match the requested host',
  );

  const unsafeOrigin = await resolveCloudLocalProject(input({
    repository: 'acme/unsafe',
    projectName: 'credential-origin',
    allowNameFallback: true,
  }), context);
  assert.equal(unsafeOrigin.status, 'not-found');
  assert.equal(unsafeOrigin.resolution.examinedRepositoryCount, 2);
  const unsafeSource = await planCloudLocalProject(input({
    repository: 'acme/unsafe',
    projectName: 'credential-origin',
    sourcePath: credentialOrigin,
  }), context);
  assert.equal(unsafeSource.status, 'blocked');
  assert.equal(unsafeSource.blockReason, 'source-remote-contains-credentials');

  const materializedInput = input({ projectName: 'Beta', repository: 'acme/beta', sourcePath: sourceBeta, destinationName: 'beta' });
  const materializedPlan = await planCloudLocalProject(materializedInput, context);
  assert.equal(materializedPlan.status, 'ready');
  assert.equal(materializedPlan.plan.method, 'git-clone-local');
  assert.equal(await fs.lstat(path.join(workspace, 'beta')).catch(() => null), null);

  const applied = await applyCloudLocalProject(materializedInput, { ...context, apply: true });
  assert.equal(applied.status, 'materialized');
  assert.equal(applied.applied, true);
  assert.equal(applied.resolution.localPath, await fs.realpath(path.join(workspace, 'beta')));
  assert.equal(applied.nextAction, 'run-local-agent-on-deferred-cloud-work');
  assert.equal((await fs.stat(applied.receiptPath)).mode & 0o777, 0o600);
  assert.equal(JSON.stringify(applied).includes('DO_NOT_EXPOSE'), false);

  const secondPlan = await planCloudLocalProject(materializedInput, context);
  assert.equal(secondPlan.status, 'matched');
  assert.equal(secondPlan.plan.action, 'reuse');

  const rootA = path.join(root, 'workspace-a');
  const rootB = path.join(root, 'workspace-b');
  await fs.mkdir(rootA, { recursive: true });
  await fs.mkdir(rootB, { recursive: true });
  await initRepository(path.join(rootA, 'same-name'));
  await initRepository(path.join(rootB, 'same-name'));
  const ambiguous = await resolveCloudLocalProject(input({ repository: 'acme/other', projectName: 'same-name', allowNameFallback: true }), {
    ...context,
    workspaceRoots: [rootA, rootB],
  });
  assert.equal(ambiguous.status, 'ambiguous');
  assert.equal(ambiguous.resolution.method, 'directory-name');

  const noSource = await planCloudLocalProject(input({ repository: 'acme/missing' }), context);
  assert.equal(noSource.status, 'blocked');
  assert.equal(noSource.blockReason, 'cloud-handoff-did-not-provide-a-source');

  console.log('cloud-local project handoff selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
