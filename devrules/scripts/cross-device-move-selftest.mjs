#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { movePathAcrossDevices } from './devrules-lib/cross-device-move.mjs';
import { normalizeRel } from './devrules-lib/fs-actions.mjs';
import { reconcileSkillProfileSurface } from './devrules-lib/skills-profile-surfaces.mjs';

function errorWithCode(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function crossDeviceRename(source, destination) {
  const resolvedSource = path.resolve(source);
  const resolvedDestination = path.resolve(destination);
  let injected = false;
  return async (from, to) => {
    if (
      !injected
      && path.resolve(from) === resolvedSource
      && path.resolve(to) === resolvedDestination
    ) {
      injected = true;
      throw errorWithCode('EXDEV');
    }
    return fs.rename(from, to);
  };
}

async function assertNoMoveTemporaryFiles(directory) {
  const names = await fs.readdir(directory).catch((error) => (
    error.code === 'ENOENT' ? [] : Promise.reject(error)
  ));
  assert.deepEqual(names.filter((name) => name.startsWith('.devrules-move-')), []);
}

async function testDirectoryAndNestedLink(tempRoot) {
  const source = path.join(tempRoot, 'directory-source');
  const destination = path.join(tempRoot, 'directory-destination');
  await fs.mkdir(path.join(source, 'nested'), { recursive: true });
  await fs.writeFile(path.join(source, 'nested', 'value.txt'), 'preserved\n');
  await fs.symlink('nested/value.txt', path.join(source, 'relative-link'));
  const result = await movePathAcrossDevices(source, destination, {
    operations: { rename: crossDeviceRename(source, destination) },
  });
  assert.equal(result.method, 'copy-remove');
  await assert.rejects(fs.lstat(source), /ENOENT/);
  assert.equal(await fs.readFile(path.join(destination, 'nested', 'value.txt'), 'utf8'), 'preserved\n');
  assert.equal((await fs.lstat(path.join(destination, 'relative-link'))).isSymbolicLink(), true);
  assert.equal(await fs.readlink(path.join(destination, 'relative-link')), 'nested/value.txt');
  await assertNoMoveTemporaryFiles(tempRoot);
}

async function testTopLevelJunctionSemantics(tempRoot) {
  const target = path.join(tempRoot, 'junction-target');
  const source = path.join(tempRoot, 'junction-source');
  const destination = path.join(tempRoot, 'junction-destination');
  await fs.mkdir(target, { recursive: true });
  await fs.writeFile(path.join(target, 'untouched.txt'), 'target-content\n');
  await fs.symlink(target, source, 'dir');
  const result = await movePathAcrossDevices(source, destination, {
    platform: 'win32',
    operations: { rename: crossDeviceRename(source, destination) },
  });
  assert.equal(result.method, 'copy-remove');
  assert.equal((await fs.lstat(destination)).isSymbolicLink(), true);
  assert.equal(await fs.realpath(destination), await fs.realpath(target));
  assert.equal(await fs.readFile(path.join(target, 'untouched.txt'), 'utf8'), 'target-content\n');
  await assert.rejects(fs.lstat(source), /ENOENT/);
  await assertNoMoveTemporaryFiles(tempRoot);
}

async function testFailureBoundaries(tempRoot) {
  const nonExdevSource = path.join(tempRoot, 'non-exdev-source');
  const nonExdevDestination = path.join(tempRoot, 'non-exdev-destination');
  await fs.writeFile(nonExdevSource, 'source\n');
  await assert.rejects(
    movePathAcrossDevices(nonExdevSource, nonExdevDestination, {
      operations: { rename: async () => { throw errorWithCode('EACCES'); } },
    }),
    (error) => error.code === 'EACCES',
  );
  assert.equal(await fs.readFile(nonExdevSource, 'utf8'), 'source\n');
  await assert.rejects(fs.lstat(nonExdevDestination), /ENOENT/);

  const copySource = path.join(tempRoot, 'copy-failure-source');
  const copyDestination = path.join(tempRoot, 'copy-failure-destination');
  await fs.writeFile(copySource, 'source\n');
  await assert.rejects(
    movePathAcrossDevices(copySource, copyDestination, {
      operations: {
        copyFile: async () => { throw errorWithCode('EIO'); },
        rename: crossDeviceRename(copySource, copyDestination),
      },
    }),
    (error) => error.code === 'EIO',
  );
  assert.equal(await fs.readFile(copySource, 'utf8'), 'source\n');
  await assert.rejects(fs.lstat(copyDestination), /ENOENT/);

  const removeSource = path.join(tempRoot, 'remove-failure-source');
  const removeDestination = path.join(tempRoot, 'remove-failure-destination');
  await fs.writeFile(removeSource, 'source\n');
  await assert.rejects(
    movePathAcrossDevices(removeSource, removeDestination, {
      operations: {
        rename: crossDeviceRename(removeSource, removeDestination),
        unlink: async (candidate) => {
          if (path.resolve(candidate) === path.resolve(removeSource)) {
            throw errorWithCode('EACCES');
          }
          return fs.unlink(candidate);
        },
      },
    }),
    (error) => error.code === 'EACCES' && /rolled back/.test(error.message),
  );
  assert.equal(await fs.readFile(removeSource, 'utf8'), 'source\n');
  await assert.rejects(fs.lstat(removeDestination), /ENOENT/);

  const occupiedSource = path.join(tempRoot, 'occupied-source');
  const occupiedDestination = path.join(tempRoot, 'occupied-destination');
  await fs.writeFile(occupiedSource, 'source\n');
  await fs.writeFile(occupiedDestination, 'destination\n');
  await assert.rejects(
    movePathAcrossDevices(occupiedSource, occupiedDestination),
    (error) => error.code === 'EEXIST',
  );
  assert.equal(await fs.readFile(occupiedSource, 'utf8'), 'source\n');
  assert.equal(await fs.readFile(occupiedDestination, 'utf8'), 'destination\n');
  await assertNoMoveTemporaryFiles(tempRoot);
}

async function surfaceFixture(tempRoot, name) {
  const root = path.join(tempRoot, name, 'surface');
  const authority = path.join(tempRoot, name, 'authority', 'alpha-skill');
  const source = path.join(root, 'alpha-skill');
  await fs.mkdir(authority, { recursive: true });
  await fs.writeFile(path.join(authority, 'SKILL.md'), 'authority\n');
  return {
    authority,
    authorityById: new Map([['alpha-skill', {
      discoveryPath: authority,
      realPath: normalizeRel(await fs.realpath(authority)),
    }]]),
    root,
    rootInfo: { root, surface: 'codex' },
    source,
  };
}

async function testBackupIntentOrdering(tempRoot) {
  const fixture = await surfaceFixture(tempRoot, 'ordering');
  await fs.mkdir(fixture.source, { recursive: true });
  await fs.writeFile(path.join(fixture.source, 'SKILL.md'), 'original\n');
  const state = { managedTargets: {}, originalBackups: {}, pendingOriginalBackups: {} };
  const snapshots = [];
  let sawPendingBeforeMove = false;
  const result = await reconcileSkillProfileSurface({
    rootInfo: fixture.rootInfo,
    authorityById: fixture.authorityById,
    discoveredBySkill: new Map([['alpha-skill', [{ discoveryPath: fixture.source }]]]),
    selectedSet: new Set(['alpha-skill']),
    state,
    transactionId: 'ordering-transaction',
    apply: true,
    checkpoint: async () => snapshots.push(structuredClone(state)),
    movePath: async (source, destination) => {
      const key = normalizeRel(source);
      assert.equal(state.originalBackups[key], undefined);
      assert.equal(state.pendingOriginalBackups[key].backup, normalizeRel(destination));
      sawPendingBeforeMove = true;
      return movePathAcrossDevices(source, destination, {
        operations: { rename: crossDeviceRename(source, destination) },
      });
    },
  });
  const key = normalizeRel(fixture.source);
  assert.equal(sawPendingBeforeMove, true);
  assert.equal(Object.keys(result.pendingOriginalBackups).length, 0);
  assert.equal(await fs.readFile(path.join(result.originalBackups[key], 'SKILL.md'), 'utf8'), 'original\n');
  assert.equal((await fs.lstat(fixture.source)).isSymbolicLink(), true);
  assert.ok(snapshots.some((snapshot) => snapshot.pendingOriginalBackups[key]
    && !snapshot.originalBackups[key]));
  assert.ok(snapshots.some((snapshot) => snapshot.originalBackups[key]
    && !snapshot.pendingOriginalBackups[key]));
}

async function testPendingRecoveryAndAmbiguity(tempRoot) {
  const recovered = await surfaceFixture(tempRoot, 'recovered');
  const recoveredBackup = path.join(
    process.env.DEVRULES_SKILLS_PROFILE_BACKUP_ROOT,
    'recovery-transaction',
    'codex',
    'recovered-alpha-skill',
  );
  await fs.mkdir(recoveredBackup, { recursive: true });
  await fs.writeFile(path.join(recoveredBackup, 'SKILL.md'), 'recovered-original\n');
  const recoveredState = {
    managedTargets: {},
    originalBackups: {},
    pendingOriginalBackups: {
      [normalizeRel(recovered.source)]: {
        backup: normalizeRel(recoveredBackup),
        skillId: 'alpha-skill',
        surface: 'codex',
      },
    },
  };
  const result = await reconcileSkillProfileSurface({
    rootInfo: recovered.rootInfo,
    authorityById: recovered.authorityById,
    discoveredBySkill: new Map(),
    selectedSet: new Set(['alpha-skill']),
    state: recoveredState,
    transactionId: 'recovery-transaction',
    apply: true,
    checkpoint: async () => {},
  });
  assert.equal(result.originalBackups[normalizeRel(recovered.source)], normalizeRel(recoveredBackup));
  assert.equal(Object.keys(result.pendingOriginalBackups).length, 0);
  assert.ok(result.actions.some(({ action }) => action === 'recover-completed-backup'));

  const ambiguous = await surfaceFixture(tempRoot, 'ambiguous');
  const ambiguousBackup = path.join(
    process.env.DEVRULES_SKILLS_PROFILE_BACKUP_ROOT,
    'ambiguous-transaction',
    'codex',
    'ambiguous-alpha-skill',
  );
  await fs.mkdir(ambiguous.source, { recursive: true });
  await fs.mkdir(ambiguousBackup, { recursive: true });
  const ambiguousState = {
    managedTargets: {},
    originalBackups: {},
    pendingOriginalBackups: {
      [normalizeRel(ambiguous.source)]: {
        backup: normalizeRel(ambiguousBackup),
        skillId: 'alpha-skill',
        surface: 'codex',
      },
    },
  };
  await assert.rejects(
    reconcileSkillProfileSurface({
      rootInfo: ambiguous.rootInfo,
      authorityById: ambiguous.authorityById,
      discoveredBySkill: new Map(),
      selectedSet: new Set(['alpha-skill']),
      state: ambiguousState,
      transactionId: 'ambiguous-transaction',
      apply: true,
      checkpoint: async () => {},
    }),
    /both source and destination/,
  );
}

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'cross-device-move-selftest-'));
  const previousBackupRoot = process.env.DEVRULES_SKILLS_PROFILE_BACKUP_ROOT;
  process.env.DEVRULES_SKILLS_PROFILE_BACKUP_ROOT = path.join(tempRoot, 'profile-backups');
  try {
    await testDirectoryAndNestedLink(tempRoot);
    await testTopLevelJunctionSemantics(tempRoot);
    await testFailureBoundaries(tempRoot);
    await testBackupIntentOrdering(tempRoot);
    await testPendingRecoveryAndAmbiguity(tempRoot);
    process.stdout.write('cross-device move selftest: PASS\n');
  } finally {
    if (previousBackupRoot === undefined) delete process.env.DEVRULES_SKILLS_PROFILE_BACKUP_ROOT;
    else process.env.DEVRULES_SKILLS_PROFILE_BACKUP_ROOT = previousBackupRoot;
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`cross-device move selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
