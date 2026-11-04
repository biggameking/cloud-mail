import { execFile as execFileCallback } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import {
  PrivatePilotError,
  privatePilotRepositoryStatesEqual,
  runDesignHubCritiquePrivatePilot,
  snapshotPrivatePilotRepository,
  snapshotPrivatePilotWorkingTree,
} from './design-hub-critique-private-pilot.mjs';

const execFile = promisify(execFileCallback);

async function git(repo, args) {
  const result = await execFile('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  });
  return result.stdout.trim();
}

async function createCleanRepository(
  root,
  name,
  productSentence,
  { originName = name } = {},
) {
  const repo = path.join(root, name);
  await fs.mkdir(path.join(repo, 'docs', 'design-materials'), { recursive: true });
  await fs.mkdir(path.join(repo, 'src', 'components'), { recursive: true });
  await fs.mkdir(path.join(repo, '.pilot-cache'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'PRD.md'),
    `# Product\n\n${productSentence}\n`,
  );
  await fs.writeFile(
    path.join(repo, 'docs', 'design-materials', 'README.md'),
    '# Current design authority\n\nThe project owns its product-specific design decisions.\n',
  );
  await fs.writeFile(
    path.join(repo, 'src', 'components', 'PrimaryView.tsx'),
    'export const PrimaryView = () => null;\n',
  );
  await fs.writeFile(
    path.join(repo, 'package.json'),
    `${JSON.stringify({ name, private: true }, null, 2)}\n`,
  );
  await fs.writeFile(path.join(repo, '.gitignore'), '.pilot-cache/\n');
  await fs.writeFile(path.join(repo, '.pilot-cache', 'ignored-state.bin'), 'stable-ignored-bytes\n');

  await execFile('git', ['init', repo], {
    encoding: 'utf8',
    windowsHide: true,
  });
  await git(repo, ['config', 'user.name', 'Design Hub Selftest']);
  await git(repo, ['config', 'user.email', 'design-hub-selftest@example.invalid']);
  await git(repo, [
    'remote', 'add', 'origin', `https://github.com/example-private/${originName}.git`,
  ]);
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-m', 'test: initialize private pilot fixture']);
  assert.equal(await git(repo, ['status', '--porcelain']), '');
  return repo;
}

const temporaryRoot = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'design-hub-private-pilot-selftest-'));
try {
  const mobileRepo = await createCleanRepository(
    temporaryRoot,
    'private-mobile-fixture',
    'A focused mobile-consumer workflow with authentic user-owned content.',
  );
  const toolRepo = await createCleanRepository(
    temporaryRoot,
    'private-dense-tool-fixture',
    'A high-density operational tool with evidence, state and recovery requirements.',
  );

  const ignoredPath = path.join(mobileRepo, '.pilot-cache', 'ignored-state.bin');
  const stableSnapshot = await snapshotPrivatePilotRepository(mobileRepo);
  await fs.writeFile(ignoredPath, 'changed-ignored-bytes\n');
  const changedIgnoredSnapshot = await snapshotPrivatePilotRepository(mobileRepo);
  assert.notEqual(
    changedIgnoredSnapshot.workingTreeDigest,
    stableSnapshot.workingTreeDigest,
    'changes to ignored file metadata must invalidate the repository snapshot',
  );
  await fs.writeFile(ignoredPath, 'stable-ignored-bytes\n');
  const restoredSnapshot = await snapshotPrivatePilotRepository(mobileRepo);
  assert.equal(
    privatePilotRepositoryStatesEqual(stableSnapshot, restoredSnapshot),
    false,
    'restoring ignored content does not erase the observed metadata change',
  );

  const beforeMobile = await snapshotPrivatePilotRepository(mobileRepo);
  const beforeTool = await snapshotPrivatePilotRepository(toolRepo);
  const result = await runDesignHubCritiquePrivatePilot({ mobileRepo, toolRepo });

  assert.equal(result.status, 'pass');
  assert.equal(result.pilots.length, 2);
  assert.equal(result.crossPilot.distinctRepositories, true);
  assert.equal(result.crossPilot.distinctGitRepositories, true);
  assert.equal(result.crossPilot.distinctOriginRepositories, true);
  assert.equal(result.crossPilot.distinctOutcomes, true);
  assert.equal(result.privacy.projectIdentityStored, false);
  assert.equal(result.privacy.projectPathStored, false);
  assert.equal(result.privacy.rawProjectContentStored, false);
  assert.equal(result.privacy.privateUiStored, false);
  assert.equal(result.privacy.privateProjectScreenshotBytesStored, false);
  assert.equal(result.privacy.sharedEvidenceBytesStored, false);
  assert.equal(result.privacy.authorityDigestStored, false);
  assert.equal(result.privacy.originIdentityStored, false);
  assert.equal(result.privacy.gitCommonDirectoryStored, false);
  assert.equal(result.privacy.workingTreeDigestStored, false);
  assert.equal(result.privacy.temporarySyntheticEvidenceCleaned, true);

  for (const pilot of result.pilots) {
    assert.equal(pilot.gitCheckoutVerified, true);
    assert.equal(pilot.originRemotePresent, true);
    assert.equal(pilot.visualObservationMode, 'unavailable');
    assert.ok(pilot.notObservedRoleCount > 0);
    assert.equal(pilot.selectionOwner, 'user');
    assert.equal(pilot.promotion, 'candidate-observation-only');
    assert.equal(pilot.preferencePersistence, 'forbidden-phase-4');
    assert.equal(pilot.projectGitStateByteIdentical, true);
    assert.equal(pilot.projectWorkingTreeByteIdentical, false);
    assert.equal(pilot.projectNonCredentialSourceBytesIdentical, true);
    assert.equal(pilot.ignoredAndCredentialFileMetadataUnchanged, true);
    assert.equal(pilot.credentialContentRead, false);
    assert.equal(pilot.ignoredAndUntrackedBytesIncluded, false);
    assert.equal(pilot.gitInternalMetadataExcluded, true);
    assert.equal(pilot.projectWriteCount, 0);
    assert.equal(pilot.preferenceWriteCount, 0);
    assert.equal(pilot.workspaceLifecycle, 'planned-applied-cleaned');
  }

  const afterMobile = await snapshotPrivatePilotRepository(mobileRepo);
  const afterTool = await snapshotPrivatePilotRepository(toolRepo);
  assert.equal(privatePilotRepositoryStatesEqual(beforeMobile, afterMobile), true);
  assert.equal(privatePilotRepositoryStatesEqual(beforeTool, afterTool), true);
  assert.equal(await git(mobileRepo, ['status', '--porcelain']), '');
  assert.equal(await git(toolRepo, ['status', '--porcelain']), '');

  const serialized = JSON.stringify(result);
  for (const forbidden of [
    temporaryRoot,
    mobileRepo,
    toolRepo,
    'private-mobile-fixture',
    'private-dense-tool-fixture',
    'focused mobile-consumer workflow',
    'high-density operational tool',
    'example-private',
    beforeMobile.originIdentity,
    beforeMobile.commonDirIdentity,
    beforeMobile.workingTreeDigest,
  ]) {
    assert.ok(!serialized.includes(forbidden), forbidden);
  }

  const duplicateOriginRepo = await createCleanRepository(
    temporaryRoot,
    'private-mobile-copy-fixture',
    'A second checkout that must not masquerade as a distinct product.',
    { originName: 'private-mobile-fixture' },
  );
  await assert.rejects(
    () => runDesignHubCritiquePrivatePilot({
      mobileRepo,
      toolRepo: duplicateOriginRepo,
    }),
    (error) => error instanceof PrivatePilotError
      && error.code === 'distinct-origin-repositories-required',
  );

  const linkedWorktree = path.join(temporaryRoot, 'private-mobile-linked-worktree');
  await git(mobileRepo, ['branch', 'private-pilot-linked-selftest']);
  await git(mobileRepo, [
    'worktree', 'add', linkedWorktree, 'private-pilot-linked-selftest',
  ]);
  await assert.rejects(
    () => runDesignHubCritiquePrivatePilot({ mobileRepo, toolRepo: linkedWorktree }),
    (error) => error instanceof PrivatePilotError
      && error.code === 'distinct-git-repositories-required',
  );

  // Existing user work is an input to a read-only pilot, never cleanup work.
  const productPath = path.join(mobileRepo, 'PRD.md');
  await fs.appendFile(productPath, '\nStaged product decision.\n');
  await git(mobileRepo, ['add', 'PRD.md']);
  await fs.appendFile(productPath, '\nUnstaged product decision.\n');
  await fs.writeFile(path.join(mobileRepo, 'user-draft.md'), 'Private unfinished work.\n');
  const dirtyBefore = await snapshotPrivatePilotRepository(mobileRepo, { requireClean: false });
  assert.equal(dirtyBefore.clean, false);
  // Exact devrules source acceptance still uses the clean default.
  await assert.rejects(
    () => snapshotPrivatePilotRepository(mobileRepo),
    (error) => error.code === 'clean-checkout-required',
  );
  const dirtyResult = await runDesignHubCritiquePrivatePilot({ mobileRepo, toolRepo });
  assert.equal(dirtyResult.status, 'pass');
  const dirtyAfter = await snapshotPrivatePilotRepository(mobileRepo, { requireClean: false });
  assert.equal(privatePilotRepositoryStatesEqual(dirtyBefore, dirtyAfter), true);

  // Porcelain v2 includes index object IDs: staging changes must be caught even
  // when the working bytes and the short status categories remain unchanged.
  const workingBytes = await fs.readFile(productPath);
  await fs.writeFile(productPath, 'A different staged decision.\n');
  await git(mobileRepo, ['add', 'PRD.md']);
  await fs.writeFile(productPath, workingBytes);
  const changedIndex = await snapshotPrivatePilotRepository(mobileRepo, { requireClean: false });
  assert.notEqual(changedIndex.statusDigest, dirtyAfter.statusDigest);
  assert.equal(changedIndex.workingTreeDigest, dirtyAfter.workingTreeDigest);
  assert.equal(privatePilotRepositoryStatesEqual(dirtyAfter, changedIndex), false);

  const failingRoot = path.join(temporaryRoot, 'read-failure');
  await fs.mkdir(failingRoot);
  await fs.writeFile(path.join(failingRoot, 'a.bin'), 'first');
  await fs.writeFile(path.join(failingRoot, 'b.bin'), 'second');
  const originalOpen = fs.open;
  const openedHandles = [];
  fs.open = async (target, ...args) => {
    if (target === path.join(failingRoot, 'a.bin')) throw new Error('injected-read-failure');
    const handle = await originalOpen(target, ...args);
    const close = handle.close.bind(handle);
    openedHandles.push(handle);
    handle.close = close;
    return handle;
  };
  try {
    await assert.rejects(() => snapshotPrivatePilotWorkingTree(failingRoot), /injected-read-failure/);
    assert.ok(openedHandles.length > 0);
    assert.ok(openedHandles.every(handle => handle.fd === -1), 'failed parallel snapshots must drain all opened reads');
  } finally {
    fs.open = originalOpen;
  }

  const sensitiveRoot = path.join(temporaryRoot, 'credential-metadata-only');
  await fs.mkdir(path.join(sensitiveRoot, 'KeyFiles'), { recursive: true });
  await fs.writeFile(path.join(sensitiveRoot, '.env.local'), 'dummy-fixture-value\n');
  await fs.writeFile(path.join(sensitiveRoot, 'KeyFiles', 'fixture.p8'), 'dummy-fixture-value\n');
  fs.open = async () => { throw new Error('credential-content-must-not-be-opened'); };
  let sensitiveBefore;
  try {
    sensitiveBefore = await snapshotPrivatePilotWorkingTree(sensitiveRoot);
    assert.equal(sensitiveBefore.metadataOnlyFileCount, 2);
    assert.equal(sensitiveBefore.totalBytes, 0);
  } finally {
    fs.open = originalOpen;
  }
  await fs.writeFile(path.join(sensitiveRoot, '.env.local'), 'changed-dummy-fixture-value\n');
  const sensitiveAfter = await snapshotPrivatePilotWorkingTree(sensitiveRoot);
  assert.notEqual(sensitiveAfter.digest, sensitiveBefore.digest);

  console.log('design-hub critique private pilot harness selftest: PASS');
} finally {
  await fs.rm(temporaryRoot, { recursive: true, force: true });
}
