#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runTaskArtifactProcess } from './devrules-lib/task-artifact-runner.mjs';
import { parseIdleResourceArgs } from './devrules-lib/idle-resource-options.mjs';
import { runTaskArtifactCommandLine } from './devrules-lib/idle-resource-artifact-commands.mjs';

async function testCliWorkingDirectoryForwarding(root) {
  const selectedCwd = path.join(root, 'selected-project');
  const args = parseIdleResourceArgs(['artifact-run', '--run-cwd', selectedCwd, '--', 'fixture-command']);
  let received;
  await runTaskArtifactCommandLine(args, args.policy, {
    runTaskArtifactProcess: async (options) => { received = options; return { status: 'pass' }; },
  });
  assert.equal(received.runCwd, selectedCwd, 'artifact CLI must pass the selected cwd to its child runner');
  assert.deepEqual(received.runCommand, ['fixture-command']);
  const heavy = parseIdleResourceArgs(['heavy-run', '--run-cwd', selectedCwd, '--', 'fixture-command']);
  assert.equal(heavy.runCwd, selectedCwd, 'heavy-run retains its own working directory contract');
  assert.equal(parseIdleResourceArgs(['artifact-run', '--', 'fixture-command']).artifactRunCwd, process.cwd());
}

function baseOptions(root, artifactId, extra = {}) {
  return {
    apply: true,
    artifactFile: path.join(root, 'registry.json'),
    projectId: 'fixture',
    taskId: 'task',
    artifactId,
    artifactRoot: root,
    artifactPath: path.join(root, artifactId),
    artifactKind: 'verification',
    artifactLifecycle: 'ephemeral',
    requiredBytes: 100,
    reserveBytes: 100,
    runCommand: ['fixture-command', '--secret-value-is-not-reported'],
    heartbeatSeconds: 1,
    ...extra,
  };
}

function registryRecorder({ claimStatus = 'pass', releaseStatus = 'pass' } = {}) {
  const commands = [];
  const inputs = [];
  return {
    commands,
    inputs,
    run: async (input) => {
      commands.push(input.command);
      inputs.push(input);
      const status = input.command === 'artifact-claim'
        ? claimStatus
        : (input.command === 'artifact-release' ? releaseStatus : 'pass');
      return { command: input.command, status, applied: status === 'pass', error: status === 'pass' ? '' : `${input.command} failed` };
    },
  };
}

async function testDryRun(root) {
  const artifactPath = path.join(root, 'dry-run');
  let executed = false;
  const result = await runTaskArtifactProcess(baseOptions(root, 'dry-run', { apply: false }), {
    execute: async () => {
      executed = true;
      return { exitCode: 0, signal: '', error: '' };
    },
  });
  assert.equal(result.status, 'dry-run');
  assert.equal(executed, false);
  await assert.rejects(fs.access(artifactPath));
}

{
  let executed = false;
  const result = await runTaskArtifactProcess(baseOptions(os.tmpdir(), 'resource-refusal'), {
    preflight: async () => ({ status: 'fail', reason: 'artifact root lacks the declared build budget plus recovery reserve; hold the new material lane and run a triggered read-only audit' }),
    execute: async () => { executed = true; },
  });
  assert.equal(result.executed, false);
  assert.equal(result.resourceDeferred, true);
  assert.equal(executed, false);
}

async function testSuccessAndEnvironment(root) {
  const registry = registryRecorder();
  let observedEnvironment;
  const result = await runTaskArtifactProcess(baseOptions(root, 'success', {
    heartbeatTtlMinutes: 90,
    orphanGraceMinutes: 360,
  }), {
    registryCommand: registry.run,
    execute: async (_command, options) => {
      observedEnvironment = options.env;
      await fs.writeFile(options.env.DEVRULES_ARTIFACT_PATH + '/result.txt', 'ok');
      return { exitCode: 0, signal: '', error: '' };
    },
  });
  assert.equal(result.status, 'pass');
  assert.deepEqual(registry.commands, ['artifact-claim', 'artifact-release']);
  assert.equal(registry.inputs[0].ownerPid, process.pid);
  assert.equal(observedEnvironment.DEVRULES_PROJECT_ID, 'fixture');
  assert.equal(registry.inputs[0].heartbeatTtlMinutes, 90);
  assert.equal(registry.inputs[0].orphanGraceMinutes, 360);
  assert.equal(result.executable, 'fixture-command');
  assert.equal(JSON.stringify(result).includes('secret-value-is-not-reported'), false);
}

async function testNestedArtifactDirectoryRecovery(root) {
  const projectRoot = path.join(root, 'missing-cache-parents');
  await fs.mkdir(projectRoot);
  const artifactPath = path.join(projectRoot, '.build', 'devrules', 'xcode-derived-data');
  const registry = registryRecorder();
  const result = await runTaskArtifactProcess(baseOptions(projectRoot, 'xcode-derived-data', {
    artifactRoot: projectRoot,
    artifactPath,
    artifactKind: 'xcode-derived-data',
    artifactLifecycle: 'reusable-cache',
  }), {
    registryCommand: registry.run,
    execute: async (_command, options) => {
      await fs.writeFile(path.join(options.env.DEVRULES_ARTIFACT_PATH, 'result.txt'), 'ok');
      return { exitCode: 0, signal: '', error: '' };
    },
  });
  assert.equal(result.status, 'pass');
  assert.deepEqual(registry.commands, ['artifact-claim', 'artifact-release']);
  assert.equal(await fs.readFile(path.join(artifactPath, 'result.txt'), 'utf8'), 'ok');
}

async function testNestedArtifactSymlinkFailsClosed(root) {
  const projectRoot = path.join(root, 'symlink-cache-parent');
  const outside = path.join(root, 'outside-cache');
  await fs.mkdir(projectRoot);
  await fs.mkdir(outside);
  await fs.symlink(outside, path.join(projectRoot, '.build'), 'dir');
  const artifactPath = path.join(projectRoot, '.build', 'devrules', 'xcode-derived-data');
  const registry = registryRecorder();
  let executed = false;
  await assert.rejects(runTaskArtifactProcess(baseOptions(projectRoot, 'xcode-derived-data', {
    artifactRoot: projectRoot,
    artifactPath,
    artifactKind: 'xcode-derived-data',
    artifactLifecycle: 'reusable-cache',
  }), {
    registryCommand: registry.run,
    execute: async () => {
      executed = true;
      return { exitCode: 0, signal: '', error: '' };
    },
  }), /artifact path components must be real directories/);
  assert.equal(executed, false);
  assert.deepEqual(registry.commands, []);
  await assert.rejects(fs.access(path.join(outside, 'devrules')));
}

async function testFailureStillReleases(root) {
  const registry = registryRecorder();
  const result = await runTaskArtifactProcess(baseOptions(root, 'child-failure'), {
    registryCommand: registry.run,
    execute: async () => ({ exitCode: 7, signal: '', error: '' }),
  });
  assert.equal(result.status, 'partial');
  assert.equal(result.child.exitCode, 7);
  assert.notEqual(result.resourceDeferred, true, 'an executed compiler failure is not a preflight refusal');
  assert.deepEqual(registry.commands, ['artifact-claim', 'artifact-release']);
}

async function testLongRunHeartbeats(root) {
  const registry = registryRecorder();
  const result = await runTaskArtifactProcess(baseOptions(root, 'heartbeat'), {
    registryCommand: registry.run,
    execute: async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100));
      return { exitCode: 0, signal: '', error: '' };
    },
  });
  assert.equal(result.status, 'pass');
  assert.deepEqual(registry.commands, ['artifact-claim', 'artifact-heartbeat', 'artifact-release']);
}

async function testClaimFailureLeavesNoEmptyDirectory(root) {
  const registry = registryRecorder({ claimStatus: 'fail' });
  const options = baseOptions(root, 'claim-failure');
  const result = await runTaskArtifactProcess(options, { registryCommand: registry.run });
  assert.equal(result.status, 'fail');
  assert.equal(result.executed, false);
  await assert.rejects(fs.access(options.artifactPath));
}

async function testReleaseFailureIsNotSuccess(root) {
  const registry = registryRecorder({ releaseStatus: 'fail' });
  const result = await runTaskArtifactProcess(baseOptions(root, 'release-failure'), {
    registryCommand: registry.run,
    execute: async () => ({ exitCode: 0, signal: '', error: '' }),
  });
  assert.equal(result.status, 'fail');
  assert.equal(result.release.status, 'fail');
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'task-artifact-runner-selftest-'));
  try {
    await testCliWorkingDirectoryForwarding(root);
    await testDryRun(root);
    await testSuccessAndEnvironment(root);
    await testNestedArtifactDirectoryRecovery(root);
    await testNestedArtifactSymlinkFailsClosed(root);
    await testFailureStillReleases(root);
    await testLongRunHeartbeats(root);
    await testClaimFailureLeavesNoEmptyDirectory(root);
    await testReleaseFailureIsNotSuccess(root);
    process.stdout.write('task artifact runner selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`task artifact runner selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
