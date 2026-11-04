#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  isPathWithinRoot,
  readTaskArtifactRegistry,
  runTaskArtifactCommand,
} from './devrules-lib/task-artifact-registry.mjs';
import {
  applyTaskArtifactRemoval,
  planTaskArtifactCleanup,
  cleanupReleasedTaskArtifacts,
} from './devrules-lib/task-artifact-cleanup.mjs';
import { auditTaskArtifacts } from './devrules-lib/task-artifact-audit.mjs';
import {
  runTaskArtifactCommandLine,
  taskArtifactArgumentDefaults,
  taskArtifactPreflight,
} from './devrules-lib/idle-resource-artifact-commands.mjs';

import { testApplyInspectsOnlyItsArtifact } from './devrules-lib/task-artifact-cleanup-selftest.mjs';

const OWNER = {
  available: true,
  error: '',
  processes: [{
    pid: 4242,
    parentPid: 1,
    processGroupId: 4242,
    name: 'task-runner',
    startTime: '20260729100000.000000+480',
  }],
};
const NO_OWNER = { available: true, error: '', processes: [] };

async function claim({
  registryFile,
  artifactRoot,
  artifactPath,
  artifactId,
  now,
  taskId = 'task',
  orphanPolicy = 'release-only',
  apply = true,
}) {
  return runTaskArtifactCommand({
    command: 'artifact-claim',
    apply,
    filePath: registryFile,
    projectId: 'project',
    taskId,
    artifactId,
    artifactRoot,
    artifactPath,
    artifactKind: 'isolated-verification',
    artifactLifecycle: 'ephemeral',
    requiredBytes: 100,
    reserveBytes: 100,
    ownerPid: 4242,
    orphanPolicy,
    inventory: OWNER,
    now,
  });
}

async function testExplicitReleaseLifecycle(root) {
  const registryFile = path.join(root, 'config', 'task-artifacts.json');
  const artifactRoot = path.join(root, 'artifacts');
  const artifactPath = path.join(artifactRoot, 'verification-a');
  await fs.mkdir(artifactPath, { recursive: true });
  await fs.writeFile(path.join(artifactPath, 'result.bin'), 'result', 'utf8');
  const started = new Date('2026-07-29T02:00:00.000Z');

  const dryRun = await claim({
    registryFile,
    artifactRoot,
    artifactPath,
    artifactId: 'verify-a',
    now: started,
    apply: false,
  });
  assert.equal(dryRun.status, 'dry-run');
  await assert.rejects(fs.access(registryFile), 'claim must not write without --apply');

  const claimed = await claim({
    registryFile,
    artifactRoot,
    artifactPath,
    artifactId: 'verify-a',
    now: started,
  });
  assert.equal(claimed.status, 'pass');
  assert.equal(claimed.artifact.path, artifactPath);
  assert.equal(claimed.artifact.requiredBytes, 100);
  assert.equal(claimed.artifact.reserveBytes, 100);

  const movedPath = path.join(artifactRoot, 'verification-a-moved');
  await fs.mkdir(movedPath);
  const movedClaim = await claim({
    registryFile,
    artifactRoot,
    artifactPath: movedPath,
    artifactId: 'verify-a',
    now: new Date(started.getTime() + 1000),
  });
  assert.equal(movedClaim.status, 'fail');
  assert.match(movedClaim.error, /cannot be moved/);

  const takeover = await runTaskArtifactCommand({
    command: 'artifact-claim',
    apply: true,
    filePath: registryFile,
    projectId: 'project',
    taskId: 'task',
    artifactId: 'verify-a',
    artifactRoot,
    artifactPath,
    artifactKind: 'isolated-verification',
    artifactLifecycle: 'ephemeral',
    requiredBytes: 100,
    reserveBytes: 100,
    ownerPid: 5252,
    inventory: {
      available: true,
      error: '',
      processes: [{ pid: 5252, name: 'other-runner', startTime: '20260729100100.000000+480' }],
    },
    now: new Date(started.getTime() + 2000),
  });
  assert.equal(takeover.status, 'fail');
  assert.match(takeover.error, /cannot be taken over/);

  const active = await planTaskArtifactCleanup({
    filePath: registryFile,
    inventory: OWNER,
    nowMs: started.getTime() + 24 * 60 * 60 * 1000,
  });
  assert.equal(active.actions.length, 0);
  assert.equal(active.states['project/task/verify-a'].state, 'ACTIVE', 'a live exact owner protects the artifact even when old');

  const releasedAt = new Date('2026-07-29T03:00:00.000Z');
  const released = await runTaskArtifactCommand({
    command: 'artifact-release',
    apply: true,
    filePath: registryFile,
    projectId: 'project',
    taskId: 'task',
    artifactId: 'verify-a',
    now: releasedAt,
  });
  assert.equal(released.status, 'pass');
  assert(released.artifact.lastKnownBytes > 0);
  const releaseRetry = await runTaskArtifactCommand({ command: 'artifact-release', apply: true,
    filePath: registryFile, projectId: 'project', taskId: 'task', artifactId: 'verify-a',
    now: new Date(releasedAt.getTime() + 120 * 60 * 1000) });
  assert.equal(releaseRetry.applied, false, 'an unchanged release retry must not postpone reclamation');
  assert.deepEqual(releaseRetry.artifact, released.artifact);

  const grace = await planTaskArtifactCleanup({
    filePath: registryFile,
    inventory: OWNER,
    nowMs: releasedAt.getTime() + 239 * 60 * 1000,
    orphanGraceMinutes: 240,
    reclaimGraceMinutes: 240,
  });
  assert.equal(grace.actions.length, 0);
  assert.equal(grace.states['project/task/verify-a'].state, 'RELEASE_GRACE');

  await fs.writeFile(path.join(artifactPath, 'late-write.bin'), 'changed after release', 'utf8');
  const changed = await planTaskArtifactCleanup({
    filePath: registryFile,
    inventory: OWNER,
    nowMs: releasedAt.getTime() + 241 * 60 * 1000,
    orphanGraceMinutes: 240,
    reclaimGraceMinutes: 240,
  });
  assert.equal(changed.actions.length, 0);
  assert.equal(changed.states['project/task/verify-a'].state, 'UNKNOWN');
  assert.match(changed.states['project/task/verify-a'].reason, /changed after explicit release/);

  const rereleasedAt = new Date('2026-07-29T06:00:00.000Z');
  const rereleased = await runTaskArtifactCommand({
    command: 'artifact-release',
    apply: true,
    filePath: registryFile,
    projectId: 'project',
    taskId: 'task',
    artifactId: 'verify-a',
    now: rereleasedAt,
  });
  assert.equal(rereleased.status, 'pass');

  const confirmAt = rereleasedAt.getTime() + 241 * 60 * 1000;
  const confirmationPlan = await planTaskArtifactCleanup({
    filePath: registryFile,
    inventory: OWNER,
    nowMs: confirmAt,
    orphanGraceMinutes: 240,
    reclaimGraceMinutes: 240,
  });
  assert.equal(confirmationPlan.actions.length, 1);
  assert.equal(confirmationPlan.actions[0].kind, 'taskArtifact.confirmReclaim');

  const lockPath = `${registryFile}.lock`;
  await fs.writeFile(lockPath, `${process.pid}\n`, 'utf8');
  const lockedConfirmation = await applyTaskArtifactRemoval(confirmationPlan.actions[0], {
    filePath: registryFile,
    inventory: OWNER,
    nowMs: confirmAt,
    orphanGraceMinutes: 240,
    reclaimGraceMinutes: 240,
  });
  assert.equal(lockedConfirmation.applied, false);
  assert.match(lockedConfirmation.detail, /registry is locked/);
  await fs.access(artifactPath);
  await fs.rm(lockPath);

  const confirmed = await applyTaskArtifactRemoval(confirmationPlan.actions[0], {
    filePath: registryFile,
    inventory: OWNER,
    nowMs: confirmAt,
    orphanGraceMinutes: 240,
    reclaimGraceMinutes: 240,
  });
  assert.equal(confirmed.applied, true);
  assert.equal(confirmed.deferred, true);
  await fs.access(artifactPath);
  const confirmationRetry = await runTaskArtifactCommand({ command: 'artifact-release', apply: true,
    filePath: registryFile, projectId: 'project', taskId: 'task', artifactId: 'verify-a',
    now: new Date(confirmAt + 60 * 1000) });
  assert.equal(confirmationRetry.artifact.reclaimConfirmedAt, new Date(confirmAt).toISOString(),
    'an unchanged release retry must retain the separate reclaim confirmation');

  const confirmationGrace = await planTaskArtifactCleanup({
    filePath: registryFile,
    inventory: OWNER,
    nowMs: confirmAt + 239 * 60 * 1000,
    orphanGraceMinutes: 240,
    reclaimGraceMinutes: 240,
  });
  assert.equal(confirmationGrace.actions.length, 0);
  assert.equal(confirmationGrace.states['project/task/verify-a'].state, 'RECLAIM_GRACE');

  const cleanupAt = confirmAt + 241 * 60 * 1000;
  const cleanupPlan = await planTaskArtifactCleanup({
    filePath: registryFile,
    inventory: OWNER,
    nowMs: cleanupAt,
    orphanGraceMinutes: 240,
    reclaimGraceMinutes: 240,
  });
  assert.equal(cleanupPlan.actions.length, 1);
  assert.equal(cleanupPlan.actions[0].kind, 'taskArtifact.remove');

  const applied = await applyTaskArtifactRemoval(cleanupPlan.actions[0], {
    filePath: registryFile,
    inventory: OWNER,
    nowMs: cleanupAt,
    orphanGraceMinutes: 240,
    reclaimGraceMinutes: 240,
    removeTree: async (target) => {
      await assert.rejects(fs.access(lockPath), 'recursive deletion must run outside the global registry lock');
      await fs.rm(target, { recursive: true, force: true });
    },
  });
  assert.equal(applied.applied, true);
  await assert.rejects(fs.access(artifactPath));
  const registry = await readTaskArtifactRegistry({ filePath: registryFile });
  assert.deepEqual(registry.registry.artifacts, []);
}

async function testOwnerExitLifecycle(root) {
  const registryFile = path.join(root, 'owner-exit.json');
  const artifactRoot = path.join(root, 'owner-exit-root');
  const artifactPath = path.join(artifactRoot, 'verification-b');
  await fs.mkdir(artifactPath, { recursive: true });
  await fs.writeFile(path.join(artifactPath, 'build.bin'), 'build', 'utf8');
  const claimedAt = new Date('2026-07-29T02:00:00.000Z');
  const claimed = await claim({
    registryFile,
    artifactRoot,
    artifactPath,
    artifactId: 'verify-b',
    now: claimedAt,
    orphanPolicy: 'owner-exit',
  });
  assert.equal(claimed.status, 'pass');

  const tooEarly = await planTaskArtifactCleanup({
    filePath: registryFile,
    inventory: NO_OWNER,
    nowMs: claimedAt.getTime() + 299 * 60 * 1000,
    heartbeatTtlMinutes: 60,
    orphanGraceMinutes: 240,
    reclaimGraceMinutes: 240,
  });
  assert.equal(tooEarly.actions.length, 0);
  assert.equal(tooEarly.states['project/task/verify-b'].state, 'UNKNOWN');

  const pendingConfirmation = await planTaskArtifactCleanup({
    filePath: registryFile,
    inventory: NO_OWNER,
    nowMs: claimedAt.getTime() + 301 * 60 * 1000,
    heartbeatTtlMinutes: 60,
    orphanGraceMinutes: 240,
    reclaimGraceMinutes: 240,
  });
  assert.equal(pendingConfirmation.actions.length, 1);
  assert.equal(pendingConfirmation.actions[0].kind, 'taskArtifact.confirmReclaim');
  assert.equal(pendingConfirmation.states['project/task/verify-b'].state, 'PENDING_CONFIRMATION');
}

function cacheOwnerInventory(owner) {
  return { available: true, error: '', processes: [owner] };
}

function cacheBuildActivity({ xcode = [], swift = [] } = {}) {
  return {
    available: true,
    xcode: { active: xcode.length > 0, processes: xcode },
    swift: { active: swift.length > 0, processes: swift },
  };
}

async function reusableCacheClaim({
  registryFile,
  projectRoot,
  taskId,
  owner,
  inventory,
  now,
  getBuildActivity,
  getManagedProcessInventory,
  heartbeatTtlMinutes,
  orphanGraceMinutes,
  getHostBootTimeMs,
  hostPlatform,
  artifactLifecycle = 'reusable-cache',
  apply = true,
}) {
  return runTaskArtifactCommand({
    command: 'artifact-claim',
    apply,
    filePath: registryFile,
    projectId: path.basename(projectRoot),
    taskId,
    artifactId: 'xcode-derived-data',
    artifactPath: path.join(projectRoot, '.build', 'devrules', 'xcode-derived-data'),
    artifactRoot: projectRoot,
    artifactKind: 'derived-data',
    artifactLifecycle,
    projectRoot,
    requiredBytes: 100,
    reserveBytes: 100,
    ownerPid: owner.pid,
    ownerName: owner.name,
    ownerStartTime: owner.startTime,
    heartbeatTtlMinutes,
    orphanGraceMinutes,
    inventory,
    getManagedProcessInventory: getManagedProcessInventory || (async () => inventory),
    getBuildActivity,
    getHostBootTimeMs,
    hostPlatform,
    now,
  });
}

async function releaseReusableCache({ registryFile, projectRoot, taskId, now }) {
  return runTaskArtifactCommand({
    command: 'artifact-release',
    apply: true,
    filePath: registryFile,
    projectId: path.basename(projectRoot),
    taskId,
    artifactId: 'xcode-derived-data',
    artifactPath: path.join(projectRoot, '.build', 'devrules', 'xcode-derived-data'),
    artifactRoot: projectRoot,
    artifactKind: 'derived-data',
    artifactLifecycle: 'reusable-cache',
    projectRoot,
    now,
  });
}

async function testReusableCacheWriterLeaseRecovery(root) {
  const projectRoot = path.join(root, 'fixture-project');
  const registryFile = path.join(root, 'reusable-cache-registry.json');
  const artifactPath = path.join(projectRoot, '.build', 'devrules', 'xcode-derived-data');
  await fs.mkdir(path.join(projectRoot, '.git'), { recursive: true });
  await fs.mkdir(artifactPath, { recursive: true });
  await fs.writeFile(path.join(artifactPath, 'existing-cache.bin'), 'keep this reusable cache', 'utf8');

  const oldOwner = { pid: 4242, name: 'old-task-runner', startTime: 'old-start' };
  const newOwner = { pid: 5252, name: 'new-task-runner', startTime: 'new-start' };
  const claimedAt = new Date('2026-07-29T02:00:00.000Z');
  const firstClaim = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-08',
    owner: oldOwner,
    inventory: cacheOwnerInventory(oldOwner),
    now: claimedAt,
  });
  assert.equal(firstClaim.status, 'pass');

  const newInventory = cacheOwnerInventory(newOwner);
  const heartbeatTooFresh = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-09',
    owner: newOwner,
    inventory: newInventory,
    now: new Date(claimedAt.getTime() + 5 * 60 * 60 * 1000 - 1),
    getBuildActivity: async () => cacheBuildActivity(),
    apply: false,
  });
  assert.equal(heartbeatTooFresh.status, 'fail');
  assert.match(heartbeatTooFresh.error, /TTL plus owner-exit grace/);

  const longerConfiguredWindow = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-09',
    owner: newOwner,
    inventory: newInventory,
    now: new Date(claimedAt.getTime() + 6 * 60 * 60 * 1000),
    heartbeatTtlMinutes: 120,
    orphanGraceMinutes: 300,
    getBuildActivity: async () => cacheBuildActivity(),
    apply: false,
  });
  assert.equal(longerConfiguredWindow.status, 'fail');
  assert.match(longerConfiguredWindow.error, /TTL plus owner-exit grace/);

  const unavailableOwnerInventory = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-09',
    owner: newOwner,
    inventory: { available: false, error: 'simulated inventory failure', processes: [] },
    now: new Date(claimedAt.getTime() + 6 * 60 * 60 * 1000),
    getBuildActivity: async () => cacheBuildActivity(),
    apply: false,
  });
  assert.equal(unavailableOwnerInventory.status, 'fail');
  assert.match(unavailableOwnerInventory.error, /managed process inventory is unavailable/);

  const unobservedRequester = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-09',
    owner: newOwner,
    inventory: { available: true, error: '', processes: [] },
    now: new Date(claimedAt.getTime() + 6 * 60 * 60 * 1000),
    getBuildActivity: async () => cacheBuildActivity(),
    apply: false,
  });
  assert.equal(unobservedRequester.status, 'fail');
  assert.match(unobservedRequester.error, /requesting cache owner identity is not present/);

  const reusedPidInventory = {
    available: true,
    error: '',
    processes: [oldOwner, newOwner].map((item) => item.pid === oldOwner.pid
      ? { ...item, name: 'different-process', startTime: 'reused-start' }
      : item),
  };
  const reusedPid = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-09',
    owner: newOwner,
    inventory: reusedPidInventory,
    now: new Date(claimedAt.getTime() + 6 * 60 * 60 * 1000),
    getBuildActivity: async () => cacheBuildActivity(),
    apply: false,
  });
  assert.equal(reusedPid.status, 'fail');
  assert.match(reusedPid.error, /PID belongs to a different process identity/);

  const sameProjectBuild = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-09',
    owner: newOwner,
    inventory: newInventory,
    now: new Date(claimedAt.getTime() + 6 * 60 * 60 * 1000),
    getBuildActivity: async () => cacheBuildActivity({
      xcode: [{ pid: 8100, rootPid: 8100, target: { projectName: path.basename(projectRoot) } }],
    }),
    apply: false,
  });
  assert.equal(sameProjectBuild.status, 'fail');
  assert.match(sameProjectBuild.error, /still targets this project cache/);

  const unknownProjectBuild = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-09',
    owner: newOwner,
    inventory: newInventory,
    now: new Date(claimedAt.getTime() + 6 * 60 * 60 * 1000),
    getBuildActivity: async () => cacheBuildActivity({
      xcode: [{ pid: 8150, rootPid: 8150 }],
    }),
    apply: false,
  });
  assert.equal(unknownProjectBuild.status, 'fail');
  assert.match(unknownProjectBuild.error, /unknown project target/);

  const unavailableBuildInventory = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-09',
    owner: newOwner,
    inventory: newInventory,
    now: new Date(claimedAt.getTime() + 6 * 60 * 60 * 1000),
    getBuildActivity: async () => ({ available: false, error: 'simulated process listing failure' }),
    apply: false,
  });
  assert.equal(unavailableBuildInventory.status, 'fail');
  assert.match(unavailableBuildInventory.error, /build process inventory is unavailable/);

  let revalidationCalls = 0;
  const writerAppearsDuringClaim = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-09',
    owner: newOwner,
    inventory: newInventory,
    now: new Date(claimedAt.getTime() + 6 * 60 * 60 * 1000),
    getBuildActivity: async () => {
      revalidationCalls += 1;
      return revalidationCalls === 1
        ? cacheBuildActivity()
        : cacheBuildActivity({
          xcode: [{ pid: 8180, rootPid: 8180, target: { projectName: path.basename(projectRoot) } }],
        });
    },
  });
  assert.equal(writerAppearsDuringClaim.status, 'fail');
  assert.equal(revalidationCalls, 2, 'apply must recheck active build writers under the registry lock');
  const beforeRecovery = await readTaskArtifactRegistry({ filePath: registryFile });
  assert.equal(beforeRecovery.registry.artifacts[0].taskId, 'BOX-08');

  let ownerRevalidationCalls = 0;
  const ownerAppearsDuringClaim = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-09',
    owner: newOwner,
    inventory: newInventory,
    getManagedProcessInventory: async () => {
      ownerRevalidationCalls += 1;
      return {
        available: true,
        error: '',
        processes: [oldOwner, newOwner],
      };
    },
    now: new Date(claimedAt.getTime() + 6 * 60 * 60 * 1000),
    getBuildActivity: async () => cacheBuildActivity(),
  });
  assert.equal(ownerAppearsDuringClaim.status, 'fail');
  assert.equal(ownerRevalidationCalls, 1, 'apply must refresh managed process evidence under the registry lock');
  assert.match(ownerAppearsDuringClaim.error, /exact recorded cache writer is still running/);

  const unrelatedBuild = cacheBuildActivity({
    xcode: [{ pid: 8200, rootPid: 8200, target: { projectName: 'ExampleAudioProject' } }],
    swift: [{ pid: 8201, rootPid: 8200 }],
  });
  // Six hours is enough for evidence-backed transfer under the default
  // release-only cleanup policy; the separate 14-day retirement floor does
  // not apply to the reusable-cache writer lease.
  const recover = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-09',
    owner: newOwner,
    inventory: newInventory,
    now: new Date(claimedAt.getTime() + 6 * 60 * 60 * 1000),
    getBuildActivity: async () => unrelatedBuild,
  });
  assert.equal(recover.status, 'pass');
  assert.match(recover.reason, /stale reusable cache writer lease recovered/);
  assert.equal(recover.artifact.ownerPid, newOwner.pid);
  assert.equal(recover.artifact.orphanPolicy, 'release-only');
  assert.equal(await fs.readFile(path.join(artifactPath, 'existing-cache.bin'), 'utf8'), 'keep this reusable cache');

  const registry = await readTaskArtifactRegistry({ filePath: registryFile });
  assert.equal(registry.registry.artifacts.length, 1);
  assert.equal(registry.registry.artifacts[0].taskId, 'BOX-09');
  assert.equal(registry.registry.artifacts[0].releasedAt, '');
}

async function testReusableCacheRootIdentityRecoveryAfterHostReboot(root) {
  const projectRoot = path.join(root, 'fixture-root-reboot-project');
  const registryFile = path.join(root, 'root-reboot-registry.json');
  const artifactPath = path.join(projectRoot, '.build', 'devrules', 'xcode-derived-data');
  await fs.mkdir(path.join(projectRoot, '.git'), { recursive: true });
  await fs.mkdir(artifactPath, { recursive: true });
  await fs.writeFile(path.join(artifactPath, 'existing-cache.bin'), 'keep across a root identity refresh', 'utf8');

  const oldOwner = { pid: 6242, name: 'pre-reboot-runner', startTime: '2026-07-29T08:00:00.000Z' };
  const newOwner = { pid: 6252, name: 'post-reboot-runner', startTime: '2026-07-29T09:30:00.000Z' };
  const firstClaim = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-10',
    owner: oldOwner,
    inventory: cacheOwnerInventory(oldOwner),
    now: new Date('2026-07-29T08:30:00.000Z'),
  });
  assert.equal(firstClaim.status, 'pass');
  const initialRootIdentity = firstClaim.artifact.rootIdentity;

  const released = await releaseReusableCache({
    registryFile,
    projectRoot,
    taskId: 'BOX-10',
    now: new Date('2026-07-29T08:31:00.000Z'),
  });
  assert.equal(released.status, 'pass');

  const registry = JSON.parse(await fs.readFile(registryFile, 'utf8'));
  registry.artifacts[0].rootIdentity.dev = String(Number(initialRootIdentity.dev) + 1);
  await fs.writeFile(registryFile, `${JSON.stringify(registry, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });

  const rebooted = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-11',
    owner: newOwner,
    inventory: cacheOwnerInventory(newOwner),
    now: new Date('2026-07-29T10:00:00.000Z'),
    getHostBootTimeMs: () => Date.parse('2026-07-29T09:00:00.000Z'),
    hostPlatform: 'darwin',
    getBuildActivity: async () => cacheBuildActivity(),
  });
  assert.equal(rebooted.status, 'pass');
  assert.match(rebooted.reason, /root identity refreshed after host reboot/);
  assert.equal(rebooted.artifact.rootIdentity.dev, initialRootIdentity.dev);
  assert.equal(await fs.readFile(path.join(artifactPath, 'existing-cache.bin'), 'utf8'), 'keep across a root identity refresh');

  const releasedAgain = await releaseReusableCache({
    registryFile,
    projectRoot,
    taskId: 'BOX-11',
    now: new Date('2026-07-29T10:01:00.000Z'),
  });
  assert.equal(releasedAgain.status, 'pass');

  const unchanged = JSON.parse(await fs.readFile(registryFile, 'utf8'));
  unchanged.artifacts[0].rootIdentity.dev = String(Number(initialRootIdentity.dev) + 2);
  await fs.writeFile(registryFile, `${JSON.stringify(unchanged, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  const nonCacheClaim = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-12',
    owner: { pid: 6262, name: 'current-runner', startTime: '2026-07-29T10:30:00.000Z' },
    inventory: cacheOwnerInventory({ pid: 6262, name: 'current-runner', startTime: '2026-07-29T10:30:00.000Z' }),
    now: new Date('2026-07-29T11:00:00.000Z'),
    getHostBootTimeMs: () => Date.parse('2026-07-29T09:00:00.000Z'),
    hostPlatform: 'darwin',
    artifactLifecycle: 'release',
    getBuildActivity: async () => cacheBuildActivity(),
  });
  assert.equal(nonCacheClaim.status, 'fail');
  assert.match(nonCacheClaim.error, /artifact root identity changed after its original claim/);

  const noRebootProof = await reusableCacheClaim({
    registryFile,
    projectRoot,
    taskId: 'BOX-13',
    owner: { pid: 6262, name: 'current-runner', startTime: '2026-07-29T10:30:00.000Z' },
    inventory: cacheOwnerInventory({ pid: 6262, name: 'current-runner', startTime: '2026-07-29T10:30:00.000Z' }),
    now: new Date('2026-07-29T11:00:00.000Z'),
    getHostBootTimeMs: () => Date.parse('2026-07-29T09:30:30.000Z'),
    hostPlatform: 'darwin',
    getBuildActivity: async () => cacheBuildActivity(),
  });
  assert.equal(noRebootProof.status, 'fail');
  assert.match(noRebootProof.error, /not proven to predate a host reboot/);
}

async function testInterruptedAndAlreadyAbsentCleanup(root) {
  const registryFile = path.join(root, 'recovery.json');
  const artifactRoot = path.join(root, 'recovery-root');
  const artifactPath = path.join(artifactRoot, 'interrupted');
  await fs.mkdir(artifactPath, { recursive: true });
  await fs.writeFile(path.join(artifactPath, 'build.bin'), 'build');
  const claimedAt = new Date('2026-07-29T02:00:00.000Z');
  await claim({ registryFile, artifactRoot, artifactPath, artifactId: 'interrupted', now: claimedAt });
  const releasedAt = new Date('2026-07-29T03:00:00.000Z');
  await runTaskArtifactCommand({
    command: 'artifact-release',
    apply: true,
    filePath: registryFile,
    projectId: 'project',
    taskId: 'task',
    artifactId: 'interrupted',
    now: releasedAt,
  });
  const confirmAt = releasedAt.getTime() + 241 * 60 * 1000;
  const confirmationPlan = await planTaskArtifactCleanup({
    filePath: registryFile, inventory: OWNER, nowMs: confirmAt,
  });
  assert.equal(confirmationPlan.actions[0].kind, 'taskArtifact.confirmReclaim');
  const confirmed = await applyTaskArtifactRemoval(confirmationPlan.actions[0], {
    filePath: registryFile, inventory: OWNER, nowMs: confirmAt,
  });
  assert.equal(confirmed.applied, true);
  const cleanupAt = confirmAt + 241 * 60 * 1000;
  const plan = await planTaskArtifactCleanup({ filePath: registryFile, inventory: OWNER, nowMs: cleanupAt });
  assert.equal(plan.actions[0].kind, 'taskArtifact.remove');
  const interrupted = await applyTaskArtifactRemoval(plan.actions[0], {
    filePath: registryFile,
    inventory: OWNER,
    nowMs: cleanupAt,
    removeTree: async () => { throw new Error('simulated interruption'); },
  });
  assert.equal(interrupted.applied, false);
  const stagedRegistry = await readTaskArtifactRegistry({ filePath: registryFile });
  assert(stagedRegistry.registry.artifacts[0].cleanupPath);
  await assert.rejects(fs.access(artifactPath));
  const stagedGrace = await planTaskArtifactCleanup({ filePath: registryFile, inventory: OWNER, nowMs: cleanupAt });
  assert.equal(stagedGrace.actions.length, 0);
  assert.equal(stagedGrace.states['project/task/interrupted'].state, 'RECLAIM_GRACE');
  const resumeAt = cleanupAt + 241 * 60 * 1000;
  const resumePlan = await planTaskArtifactCleanup({ filePath: registryFile, inventory: OWNER, nowMs: resumeAt });
  assert.equal(resumePlan.actions[0].kind, 'taskArtifact.removeQuarantine');
  const resumed = await applyTaskArtifactRemoval(resumePlan.actions[0], {
    filePath: registryFile, inventory: OWNER, nowMs: resumeAt,
  });
  assert.equal(resumed.applied, true);

  const absentPath = path.join(artifactRoot, 'already-absent');
  await fs.mkdir(absentPath);
  await claim({ registryFile, artifactRoot, artifactPath: absentPath, artifactId: 'already-absent', now: claimedAt });
  await runTaskArtifactCommand({
    command: 'artifact-release',
    apply: true,
    filePath: registryFile,
    projectId: 'project',
    taskId: 'task',
    artifactId: 'already-absent',
    now: releasedAt,
  });
  await fs.rm(absentPath, { recursive: true });
  const absentPlan = await planTaskArtifactCleanup({
    filePath: registryFile, inventory: OWNER, nowMs: releasedAt.getTime() + 241 * 60 * 1000,
  });
  assert.equal(absentPlan.actions[0].kind, 'taskArtifact.retireMissing');
  const retired = await applyTaskArtifactRemoval(absentPlan.actions[0], { filePath: registryFile, inventory: OWNER, nowMs: cleanupAt });
  assert.equal(retired.applied, true);
  const empty = await readTaskArtifactRegistry({ filePath: registryFile });
  assert.deepEqual(empty.registry.artifacts, []);
}

async function testCrossPlatformPathAndCapacity(root) {
  assert.equal(
    isPathWithinRoot('C:\\devrules-artifacts', 'C:\\devrules-artifacts\\task-a', path.win32),
    true,
  );
  assert.equal(
    isPathWithinRoot('C:\\devrules-artifacts', 'D:\\task-a', path.win32),
    false,
  );
  assert.equal(
    isPathWithinRoot('/var/tmp/devrules-artifacts', '/var/tmp/devrules-artifacts/task-a', path.posix),
    true,
  );
  assert.equal(
    isPathWithinRoot('/var/tmp/devrules-artifacts', '/var/tmp/other', path.posix),
    false,
  );

  const artifactRoot = path.join(root, 'capacity-root');
  await fs.mkdir(artifactRoot, { recursive: true });
  const enough = await taskArtifactPreflight({
    artifactRoot,
    requiredBytes: 400,
    reserveBytes: 500,
    statfs: async () => ({ bavail: 10, bsize: 100 }),
  });
  assert.equal(enough.status, 'pass');
  const insufficient = await taskArtifactPreflight({
    artifactRoot,
    requiredBytes: 600,
    reserveBytes: 500,
    statfs: async () => ({ bavail: 10, bsize: 100 }),
  });
  assert.equal(insufficient.status, 'fail');
  await assert.rejects(
    taskArtifactPreflight({
      artifactRoot,
      requiredBytes: 0,
      reserveBytes: 0,
      statfs: async () => ({ bavail: 10, bsize: 100 }),
    }),
    /greater than zero/,
  );
}

async function testTriggeredAudit(root) {
  const project = path.join(root, 'audit-project');
  const candidate = path.join(project, '.tmp');
  await fs.mkdir(candidate, { recursive: true });
  await fs.writeFile(path.join(candidate, 'artifact.bin'), 'temporary output');
  const normal = await auditTaskArtifacts({ roots: [project] });
  assert.equal(normal.scanned, false, 'normal path must not start a deep inventory');
  const healthyDisk = await auditTaskArtifacts({
    roots: [project],
    trigger: 'disk-pressure',
    freePercentWarn: 15,
    statfs: async () => ({ bavail: 90, blocks: 100, bsize: 1 }),
  });
  assert.equal(healthyDisk.scanned, false, 'a healthy disk-pressure probe must remain O(1)');
  const explicit = await auditTaskArtifacts({ roots: [project], trigger: 'explicit' });
  assert.equal(explicit.scanned, true);
  assert.equal(explicit.candidates[0].path, candidate);
  assert.equal(explicit.candidates[0].registered, false);
}

async function testUnavailableCleanupFailsClosed() {
  const result = await runTaskArtifactCommandLine({
    ...taskArtifactArgumentDefaults(),
    command: 'artifact-cleanup',
    apply: true,
    projectId: '',
    taskId: '',
    roots: [],
  }, {
    taskArtifactOrphanGraceMinutes: 240,
    taskArtifactReclaimGraceMinutes: 240,
    taskArtifactHeartbeatTtlMinutes: 60,
    taskArtifactAuditFreePercentWarn: 15,
  }, {
    planTaskArtifactCleanup: async () => ({
      available: false,
      filePath: '/unavailable/task-artifacts.json',
      error: 'registry unavailable',
      registryCount: 0,
      states: {},
      actions: [],
    }),
  });
  assert.equal(result.status, 'fail');
  assert.equal(result.applied, false);
  assert.match(result.error, /registry unavailable/);

  let claimOptions;
  await runTaskArtifactCommandLine({
    ...taskArtifactArgumentDefaults(),
    command: 'artifact-claim',
    apply: true,
    projectId: 'project',
    taskId: 'task',
    artifactId: 'xcode-derived-data',
    artifactPath: '/tmp/project/.build/devrules/xcode-derived-data',
    artifactRoot: '/tmp/project',
    artifactKind: 'derived-data',
    artifactLifecycle: 'reusable-cache',
    artifactProjectRoot: '/tmp/project',
    artifactRequiredBytes: 100,
    artifactReserveBytes: 100,
  }, {
    taskArtifactOrphanGraceMinutes: 360,
    taskArtifactReclaimGraceMinutes: 240,
    taskArtifactHeartbeatTtlMinutes: 90,
    taskArtifactAuditFreePercentWarn: 15,
  }, {
    runTaskArtifactCommand: async (options) => {
      claimOptions = options;
      return { command: options.command, status: 'pass' };
    },
  });
  assert.equal(claimOptions.heartbeatTtlMinutes, 90);
  assert.equal(claimOptions.orphanGraceMinutes, 360);
}

async function testReleasedTaskCloseout(root) {
  const registryFile = path.join(root, 'closeout.json');
  const artifactRoot = path.join(root, 'closeout');
  const releasedAt = new Date('2026-07-29T03:00:00.000Z');
  for (const artifactId of ['released', 'active', 'other-task', 'changed']) {
    const artifactPath = path.join(artifactRoot, artifactId);
    await fs.mkdir(artifactPath, { recursive: true });
    await fs.writeFile(path.join(artifactPath, 'proof.txt'), artifactId);
    const taskId = artifactId === 'other-task' ? 'other' : 'task';
    await claim({ registryFile, artifactRoot, artifactPath, artifactId, taskId, now: releasedAt });
    if (artifactId !== 'active') await runTaskArtifactCommand({ command: 'artifact-release', apply: true,
      filePath: registryFile, projectId: 'project', taskId, artifactId, now: releasedAt });
  }
  const before = await readTaskArtifactRegistry({ filePath: registryFile });
  await fs.writeFile(path.join(artifactRoot, 'changed', 'proof.txt'), 'changed after explicit release');
  const nowMs = releasedAt.getTime() + 241 * 60 * 1000;
  const confirmed = await cleanupReleasedTaskArtifacts('task', { filePath: registryFile, inventory: OWNER, nowMs });
  assert.equal(confirmed.results.length, 1, 'turn closeout must advance only explicit releases of its exact task');
  assert.equal(confirmed.status, 'deferred', 'identity mismatches must not be reported as successful reclamation');
  assert.equal(confirmed.pendingIdentity, 1);
  await cleanupReleasedTaskArtifacts('task', { filePath: registryFile, inventory: OWNER, nowMs });
  const removed = await cleanupReleasedTaskArtifacts('task', { filePath: registryFile, inventory: OWNER, nowMs: nowMs + 241 * 60 * 1000 });
  assert.equal(removed.results.length, 1);
  await assert.rejects(fs.access(path.join(artifactRoot, 'released')), { code: 'ENOENT' });
  const after = await readTaskArtifactRegistry({ filePath: registryFile });
  for (const artifactId of ['active', 'other-task', 'changed']) {
    await fs.access(path.join(artifactRoot, artifactId));
    assert.deepEqual(after.registry.artifacts.find((r) => r.artifactId === artifactId),
      before.registry.artifacts.find((r) => r.artifactId === artifactId), 'unreleased and parallel task bytes remain unchanged');
  }
  assert.equal((await cleanupReleasedTaskArtifacts('task', { filePath: registryFile, inventory: OWNER, nowMs })).results.length, 0,
    'repeated completed cleanup must not recreate or mutate an artifact');
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'task-artifact-registry-selftest-'));
  try {
    await testExplicitReleaseLifecycle(root);
    await testReleasedTaskCloseout(root);
    await testOwnerExitLifecycle(root);
    await testReusableCacheWriterLeaseRecovery(root);
    await testReusableCacheRootIdentityRecoveryAfterHostReboot(root);
    await testInterruptedAndAlreadyAbsentCleanup(root);
    await testApplyInspectsOnlyItsArtifact(root, { claim, inventory: OWNER });
    await testCrossPlatformPathAndCapacity(root);
    await testTriggeredAudit(root);
    await testUnavailableCleanupFailsClosed();
    process.stdout.write('task artifact registry selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`task artifact registry selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
