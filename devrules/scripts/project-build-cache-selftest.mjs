#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  canonicalProjectId,
  ensureProjectBuildCache,
  readProjectBuildCacheProfile,
} from './devrules-lib/project-build-cache.mjs';
import { readTaskArtifactRegistry, runTaskArtifactCommand } from './devrules-lib/task-artifact-registry.mjs';

const inventory = (pid, name) => ({
  available: true,
  error: '',
  processes: [{ pid, name, startTime: `2026-08-06T${String(pid - 4000).padStart(2, '0')}:00:00.000Z` }],
});

async function claim(options, pid, taskId, artifactId = 'xcode-derived-data', includeProjectRoot = true) {
  return runTaskArtifactCommand({
    command: 'artifact-claim',
    apply: true,
    filePath: options.registryFile,
    projectId: path.basename(options.repo),
    ...(includeProjectRoot ? { projectRoot: options.repo } : {}),
    taskId,
    artifactId,
    artifactRoot: options.repo,
    artifactPath: options.cachePath,
    artifactKind: 'xcode-derived-data',
    artifactLifecycle: 'reusable-cache',
    requiredBytes: 1,
    reserveBytes: 1,
    ownerPid: pid,
    ownerName: 'cache-writer',
    inventory: inventory(pid, 'cache-writer'),
    now: new Date(`2026-08-06T${String(pid - 4000).padStart(2, '0')}:00:00.000Z`),
  });
}

async function main() {
  assert.equal(canonicalProjectId('项目 示例'), '项目-示例');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-build-cache-'));
  try {
    const repo = path.join(root, 'SampleApp');
    await fs.mkdir(repo, { recursive: true });
    execFileSync('git', ['init', '-q', repo]);
    await fs.writeFile(path.join(repo, '.gitignore'), 'node_modules/\n', 'utf8');
    await fs.writeFile(path.join(repo, 'run-tests.sh'), 'xcodebuild -derivedDataPath /tmp/task-$TASK_ID\n', 'utf8');
    execFileSync('git', ['-C', repo, 'add', 'run-tests.sh']);
    const dryActions = [];
    await ensureProjectBuildCache(repo, ['ios', 'swift'], false, dryActions);
    assert(dryActions.some((item) => item.action === 'write' && item.mode === 'dry-run'));
    assert(dryActions.some((item) => item.action === 'migration-required' && item.path.endsWith('run-tests.sh')));

    const actions = [];
    await ensureProjectBuildCache(repo, ['ios', 'swift'], true, actions);
    const { profile } = await readProjectBuildCacheProfile(repo);
    assert.equal(profile.projectId, 'sampleapp');
    assert.equal(profile.caches['xcode-derived-data'].path, '.build/devrules/xcode-derived-data');
    const profilePath = path.join(repo, 'devrules', 'memory', 'build-cache-profile.json');
    assert.match(await fs.readFile(path.join(repo, '.gitignore'), 'utf8'), /^\/\.build\/$/m);

    const incompleteProfile = {
      ...profile,
      caches: {
        build: profile.caches.build,
        custom: { path: '.build/custom-cache', purpose: 'preserved project cache' },
      },
    };
    await fs.writeFile(profilePath, `${JSON.stringify(incompleteProfile, null, 2)}\n`, 'utf8');
    const dryReconcile = [];
    await ensureProjectBuildCache(repo, ['ios', 'swift'], false, dryReconcile);
    assert(dryReconcile.some((item) => item.path === profilePath && item.mode === 'dry-run'));
    assert.equal((await readProjectBuildCacheProfile(repo)).profile.caches['xcode-derived-data'], undefined);

    const reconciled = [];
    await ensureProjectBuildCache(repo, ['ios', 'swift'], true, reconciled);
    const reconciledProfile = (await readProjectBuildCacheProfile(repo)).profile;
    assert.equal(reconciledProfile.caches['xcode-derived-data'].path, '.build/devrules/xcode-derived-data');
    assert.equal(reconciledProfile.caches.swiftpm.path, '.build');
    assert.equal(reconciledProfile.caches.custom.path, '.build/custom-cache');
    assert(reconciled.some((item) => item.path === profilePath && item.mode === 'applied'));

    await fs.writeFile(profilePath, '{"schemaVersion":0}\n', 'utf8');
    const repaired = [];
    await ensureProjectBuildCache(repo, ['ios'], true, repaired);
    await fs.access(path.join(repo, 'devrules', 'memory', 'migrations', 'build-cache-profile.nonstandard.json'));
    assert.equal((await readProjectBuildCacheProfile(repo)).profile.schemaVersion, 1);

    // A linked worktree is a checkout of the same logical project. Its
    // directory name is task-specific, so the origin repository name must be
    // accepted as the stable identity for profiles and artifact claims.
    execFileSync('git', ['-C', repo, 'add', '-A']);
    execFileSync('git', ['-C', repo, '-c', 'user.email=devrules-selftest@example.invalid', '-c', 'user.name=devrules selftest', 'commit', '-qm', 'seed worktree identity']);
    execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'https://github.com/example/SampleApp.git']);
    const taskRepo = path.join(root, 'SampleApp-task');
    execFileSync('git', ['-C', repo, 'worktree', 'add', '-q', taskRepo, 'HEAD']);
    try {
      const taskProfile = await readProjectBuildCacheProfile(taskRepo);
      assert.equal(taskProfile.profile.projectId, 'sampleapp');
      assert.equal(taskProfile.identity.source, 'origin');
      const taskActions = [];
      await ensureProjectBuildCache(taskRepo, ['ios'], false, taskActions);
      assert(taskActions.some((item) => item.action === 'skip' && item.path.endsWith('build-cache-profile.json')));

      const taskCachePath = path.join(taskRepo, '.build', 'devrules', 'xcode-derived-data');
      await fs.mkdir(taskCachePath, { recursive: true });
      const taskOptions = { repo: taskRepo, cachePath: taskCachePath, registryFile: path.join(root, 'task-registry.json') };
      const taskClaim = await claim(taskOptions, 4010, 'task-worktree');
      assert.equal(taskClaim.status, 'pass');
      assert.equal(taskClaim.artifact.projectId, 'sampleapp');
      const taskHeartbeat = await runTaskArtifactCommand({
        command: 'artifact-heartbeat', apply: true, filePath: taskOptions.registryFile,
        projectId: path.basename(taskRepo), projectRoot: taskRepo, artifactRoot: taskRepo,
        artifactPath: taskCachePath, taskId: 'task-worktree', artifactId: 'xcode-derived-data', artifactLifecycle: 'reusable-cache',
        now: new Date('2026-08-06T11:00:00.000Z'),
      });
      assert.equal(taskHeartbeat.status, 'pass');
      const taskRelease = await runTaskArtifactCommand({
        command: 'artifact-release', apply: true, filePath: taskOptions.registryFile,
        projectId: path.basename(taskRepo), projectRoot: taskRepo, artifactRoot: taskRepo,
        artifactPath: taskCachePath, taskId: 'task-worktree', artifactId: 'xcode-derived-data', artifactLifecycle: 'reusable-cache',
        now: new Date('2026-08-06T12:00:00.000Z'),
      });
      assert.equal(taskRelease.status, 'pass');
    } finally {
      execFileSync('git', ['-C', repo, 'worktree', 'remove', '--force', taskRepo]);
    }

    const cachePath = path.join(repo, '.build', 'devrules', 'xcode-derived-data');
    await fs.mkdir(cachePath, { recursive: true });
    const options = { repo, cachePath, registryFile: path.join(root, 'registry.json') };
    const first = await claim(options, 4001, 'task-a', 'xcode-derived-data', false);
    assert.equal(first.status, 'pass');
    assert.equal(first.artifact.projectId, 'sampleapp');

    const concurrent = await claim(options, 4002, 'task-b');
    assert.equal(concurrent.status, 'fail');
    assert.match(concurrent.error, /heartbeat has not been cold/);

    const foreignHeartbeat = await runTaskArtifactCommand({
      command: 'artifact-heartbeat', apply: true, filePath: options.registryFile,
      projectId: 'sampleapp', taskId: 'task-b', artifactId: 'xcode-derived-data',
      now: new Date('2026-08-06T02:30:00.000Z'),
    });
    assert.equal(foreignHeartbeat.status, 'fail');
    assert.match(foreignHeartbeat.error, /different task/);

    const released = await runTaskArtifactCommand({
      command: 'artifact-release', apply: true, filePath: options.registryFile,
      projectId: 'SampleApp', taskId: 'task-a', artifactId: 'xcode-derived-data',
      now: new Date('2026-08-06T03:00:00.000Z'),
    });
    assert.equal(released.status, 'pass');

    const transferred = await claim(options, 4002, 'task-b');
    assert.equal(transferred.status, 'pass');
    assert.match(transferred.reason, /transferred/);
    const registry = await readTaskArtifactRegistry({ filePath: options.registryFile });
    assert.equal(registry.registry.artifacts.length, 1);
    assert.equal(registry.registry.artifacts[0].taskId, 'task-b');
    assert.equal(registry.registry.artifacts[0].firstClaimedAt, first.artifact.claimedAt);

    const unstable = await claim(options, 4003, 'task-c', '123e4567-e89b-12d3-a456-426614174000');
    assert.equal(unstable.status, 'fail');
    assert.match(unstable.error, /UUID or timestamp/);
    process.stdout.write('project build cache selftest passed\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
