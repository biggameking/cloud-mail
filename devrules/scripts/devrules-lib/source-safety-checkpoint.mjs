import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { currentDeviceId } from './device-registry.mjs';
import { runGit } from './git-repository.mjs';
import {
  checkpointBlockers,
  inspectSourceState,
  SOURCE_JOURNAL_DIR,
  sourceRepositoryKey,
} from './source-safety-state.mjs';

function json(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function ensurePrivateDirectory(directory) {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.chmod(directory, 0o700).catch(() => {});
}

async function writePrivate(filePath, content) {
  await ensurePrivateDirectory(path.dirname(filePath));
  await fs.writeFile(filePath, content, { mode: 0o600 });
  await fs.chmod(filePath, 0o600).catch(() => {});
}

async function journalIsIgnored(repo) {
  const result = await runGit(repo, ['check-ignore', '-q', '--', `${SOURCE_JOURNAL_DIR}/probe`], { allowFailure: true });
  return result.ok;
}

function checkpointId(deviceId, fingerprint) {
  return `${deviceId}-${fingerprint}`;
}

function localCheckpointRoot(state, options) {
  if (options.checkpointRoot) return path.resolve(options.checkpointRoot);
  const repositoryKey = sourceRepositoryKey(state.repo, state.repository.remote);
  return path.join(options.homeDir || os.homedir(), '.config', 'devrules', 'source-checkpoints', repositoryKey);
}

function sharedCheckpointRoot(state, options) {
  if (options.journalRoot) return path.resolve(options.journalRoot);
  return path.join(state.repo, SOURCE_JOURNAL_DIR);
}

async function copySnapshotFile(repo, targetRoot, entry) {
  if (entry.kind !== 'file') return;
  const source = path.join(repo, entry.path);
  const target = path.join(targetRoot, 'files', ...entry.path.split('/'));
  await ensurePrivateDirectory(path.dirname(target));
  await fs.copyFile(source, target);
  await fs.chmod(target, 0o600).catch(() => {});
}

async function createHistoryBundle(state, targetDirectory) {
  if (!state.repository.head) return null;
  let args = ['bundle', 'create', path.join(targetDirectory, 'history.bundle'), 'HEAD'];
  let kind = 'complete-head';
  if (state.repository.upstream && state.repository.ahead > 0) {
    args = [...args, `^${state.repository.upstream}`];
    kind = 'ahead-of-upstream';
  } else if (state.repository.upstream) {
    return null;
  }
  const bundle = await runGit(state.repo, args, { allowFailure: true });
  if (!bundle.ok) throw new Error(`failed to preserve local Git history: ${bundle.stderr || bundle.stdout}`);
  const verify = await runGit(state.repo, ['bundle', 'verify', path.join(targetDirectory, 'history.bundle')], { allowFailure: true });
  if (!verify.ok) throw new Error(`local Git history bundle failed verification: ${verify.stderr || verify.stdout}`);
  const bundlePath = path.join(targetDirectory, 'history.bundle');
  await fs.chmod(bundlePath, 0o600).catch(() => {});
  const hash = crypto.createHash('sha256').update(await fs.readFile(bundlePath)).digest('hex');
  return {
    kind,
    prerequisite: kind === 'ahead-of-upstream' ? state.repository.upstreamSha : '',
    hash,
  };
}

async function buildCheckpoint(state, destination, id, deviceId) {
  await ensurePrivateDirectory(destination);
  for (const entry of state.files) await copySnapshotFile(state.repo, destination, entry);
  const history = await createHistoryBundle(state, destination);
  const manifest = {
    schemaVersion: 1,
    kind: 'devrules-source-checkpoint',
    checkpointId: id,
    createdAt: new Date().toISOString(),
    deviceId,
    source: {
      branch: state.repository.branch,
      head: state.repository.head,
      upstream: state.repository.upstream,
      upstreamSha: state.repository.upstreamSha,
      ahead: state.repository.ahead,
      behind: state.repository.behind,
      relation: state.relation,
      dirty: state.dirty,
      fingerprint: state.fingerprint,
    },
    changes: state.changes,
    files: state.files,
    history,
    recovery: {
      baseCommit: state.repository.head,
      filePayloadRoot: 'files/',
      historyBundle: history ? 'history.bundle' : '',
      rule: 'Restore or merge by path and hash against baseCommit; never replace the source tree wholesale.',
    },
  };
  await writePrivate(path.join(destination, 'manifest.json'), json(manifest));
  return manifest;
}

async function finalizeDirectory(temporary, destination) {
  await ensurePrivateDirectory(path.dirname(destination));
  await fs.rename(temporary, destination);
}

async function mirrorCheckpoint(localDirectory, sharedDirectory) {
  const temporary = `${sharedDirectory}.tmp-${process.pid}-${crypto.randomUUID()}`;
  await ensurePrivateDirectory(path.dirname(sharedDirectory));
  try {
    await fs.cp(localDirectory, temporary, { recursive: true, errorOnExist: true, force: false });
    await fs.chmod(temporary, 0o700).catch(() => {});
    await finalizeDirectory(temporary, sharedDirectory);
  } finally {
    await fs.rm(temporary, { recursive: true, force: true }).catch(() => {});
  }
}

function safePayloadPath(checkpointDirectory, relativePath) {
  const normalized = String(relativePath || '').replaceAll('\\', '/').replace(/^\.\/+/, '');
  if (!normalized || path.isAbsolute(normalized) || normalized === '..' || normalized.startsWith('../')) {
    return null;
  }
  const payloadRoot = path.resolve(checkpointDirectory, 'files');
  const candidate = path.resolve(payloadRoot, ...normalized.split('/'));
  const relative = path.relative(payloadRoot, candidate);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return null;
  }
  return candidate;
}

async function regularFileWithoutSymlink(root, target) {
  const relative = path.relative(root, target);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return null;
  }
  let current = root;
  const segments = relative.split(path.sep);
  for (let index = 0; index < segments.length; index += 1) {
    current = path.join(current, segments[index]);
    const stat = await fs.lstat(current).catch((error) => (
      ['ENOENT', 'ENOTDIR'].includes(error?.code) ? null : Promise.reject(error)
    ));
    if (!stat || stat.isSymbolicLink()) return null;
    if (index < segments.length - 1 && !stat.isDirectory()) return null;
    if (index === segments.length - 1 && !stat.isFile()) return null;
  }
  return current;
}

async function checkpointSnapshot(directory, expected) {
  const directoryStat = await fs.lstat(directory).catch((error) => (
    ['ENOENT', 'ENOTDIR'].includes(error?.code) ? null : Promise.reject(error)
  ));
  if (!directoryStat) return { exists: false, valid: false, reason: 'missing' };
  if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) {
    return { exists: true, valid: false, reason: 'checkpoint path is not a regular directory' };
  }
  const manifestPath = path.join(directory, 'manifest.json');
  if (!(await regularFileWithoutSymlink(directory, manifestPath))) {
    return { exists: true, valid: false, reason: 'manifest is missing or not a regular file' };
  }
  const raw = await fs.readFile(manifestPath, 'utf8');
  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch {
    return { exists: true, valid: false, reason: 'manifest is not valid JSON' };
  }
  if (
    manifest?.schemaVersion !== 1
    || manifest?.kind !== 'devrules-source-checkpoint'
    || manifest?.checkpointId !== expected.id
    || manifest?.deviceId !== expected.deviceId
    || manifest?.source?.fingerprint !== expected.fingerprint
    || !Array.isArray(manifest?.files)
  ) {
    return { exists: true, valid: false, reason: 'manifest identity does not match the requested source state' };
  }
  for (const entry of manifest.files) {
    if (entry?.kind !== 'file') continue;
    const payloadPath = safePayloadPath(directory, entry.path);
    if (!payloadPath) {
      return { exists: true, valid: false, reason: `unsafe payload path in manifest: ${entry?.path || '<missing>'}` };
    }
    if (!(await regularFileWithoutSymlink(directory, payloadPath))) {
      return { exists: true, valid: false, reason: `checkpoint payload is missing or not a regular file: ${entry.path}` };
    }
    const content = await fs.readFile(payloadPath);
    const hash = crypto.createHash('sha256').update(content).digest('hex');
    if (content.byteLength !== entry.size || hash !== entry.hash) {
      return { exists: true, valid: false, reason: `checkpoint payload hash mismatch: ${entry.path}` };
    }
  }
  if (manifest.history) {
    const bundlePath = path.join(directory, 'history.bundle');
    if (!(await regularFileWithoutSymlink(directory, bundlePath))) {
      return { exists: true, valid: false, reason: 'history bundle is missing or not a regular file' };
    }
    const bundle = await fs.readFile(bundlePath);
    const hash = crypto.createHash('sha256').update(bundle).digest('hex');
    if (!manifest.history.hash || manifest.history.hash !== hash) {
      return { exists: true, valid: false, reason: 'history bundle hash mismatch' };
    }
  }
  return { exists: true, valid: true, manifest, raw };
}

function preservedCheckpointResult(initial, {
  id,
  localDestination,
  sharedDestination,
  manifest,
  applied,
  reused,
  repairedCopies = [],
}) {
  return {
    schemaVersion: 1,
    kind: 'devrules-source-checkpoint-result',
    status: 'preserved',
    applied,
    required: true,
    reused,
    repairedCopies,
    repo: initial.repo,
    checkpointId: id,
    localPath: localDestination,
    sharedPath: sharedDestination,
    fingerprint: initial.fingerprint,
    manifest,
    blockers: [],
  };
}

export async function createSourceCheckpoint(repoPath, options = {}) {
  const initial = options.state || await inspectSourceState(repoPath, { fetch: options.fetch === true });
  const blockers = checkpointBlockers(initial);
  const deviceId = String(options.deviceId || currentDeviceId());
  if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(deviceId)) {
    blockers.push('source checkpoint device identity must be a normalized lowercase device id');
  }
  if (!(await journalIsIgnored(initial.repo))) {
    blockers.push(`${SOURCE_JOURNAL_DIR}/ must be Git-ignored before shared checkpoints are enabled`);
  }
  const required = initial.hasUniqueLocalContent;
  if (blockers.length || !required || options.apply !== true) {
    return {
      schemaVersion: 1,
      kind: 'devrules-source-checkpoint-result',
      status: blockers.length ? 'blocked' : required ? 'planned' : 'current',
      applied: false,
      required,
      repo: initial.repo,
      state: initial,
      blockers,
      actions: required && !blockers.length
        ? ['create or reuse one content-addressed device-local checkpoint and one validated shared journal mirror']
        : [],
    };
  }

  const id = checkpointId(deviceId, initial.fingerprint);
  const localRoot = localCheckpointRoot(initial, options);
  const sharedRoot = sharedCheckpointRoot(initial, options);
  const localDestination = path.join(localRoot, deviceId, id);
  const sharedDestination = path.join(sharedRoot, deviceId, id);
  // Keep the temporary checkpoint beside its final destination without
  // repeating the full content-addressed id. Windows Git lockfiles otherwise
  // exceed MAX_PATH before the checkpoint can be atomically finalized.
  const localTemporary = path.join(
    localRoot,
    deviceId,
    `.tmp-${process.pid}-${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`,
  );
  const expected = { id, deviceId, fingerprint: initial.fingerprint };
  const [existingLocal, existingShared] = await Promise.all([
    checkpointSnapshot(localDestination, expected),
    checkpointSnapshot(sharedDestination, expected),
  ]);
  const invalidCopies = [
    existingLocal.exists && !existingLocal.valid ? `device-local checkpoint is invalid: ${existingLocal.reason}` : '',
    existingShared.exists && !existingShared.valid ? `shared checkpoint mirror is invalid: ${existingShared.reason}` : '',
  ].filter(Boolean);
  if (invalidCopies.length > 0) {
    return {
      schemaVersion: 1,
      kind: 'devrules-source-checkpoint-result',
      status: 'blocked',
      applied: false,
      required: true,
      reused: false,
      repairedCopies: [],
      repo: initial.repo,
      state: initial,
      checkpointId: id,
      localPath: existingLocal.exists ? localDestination : undefined,
      sharedPath: existingShared.exists ? sharedDestination : undefined,
      preservation: 'invalid-existing-copy',
      blockers: invalidCopies,
    };
  }
  if (existingLocal.valid || existingShared.valid) {
    if (existingLocal.valid && existingShared.valid && existingLocal.raw !== existingShared.raw) {
      return {
        schemaVersion: 1,
        kind: 'devrules-source-checkpoint-result',
        status: 'blocked',
        applied: false,
        required: true,
        reused: false,
        repairedCopies: [],
        repo: initial.repo,
        state: initial,
        checkpointId: id,
        localPath: localDestination,
        sharedPath: sharedDestination,
        preservation: 'mismatched-existing-copies',
        blockers: ['device-local and shared checkpoint manifests disagree for the same source fingerprint'],
      };
    }
    const repairedCopies = [];
    try {
      const stable = await inspectSourceState(initial.repo, { fetch: false });
      if (stable.fingerprint !== initial.fingerprint) {
        throw new Error('source changed before the existing checkpoint could be reused');
      }
      if (!existingLocal.valid) {
        await mirrorCheckpoint(sharedDestination, localDestination);
        repairedCopies.push('local');
      }
      if (!existingShared.valid) {
        await mirrorCheckpoint(localDestination, sharedDestination);
        repairedCopies.push('shared');
      }
      const [finalLocal, finalShared, finalState] = await Promise.all([
        checkpointSnapshot(localDestination, expected),
        checkpointSnapshot(sharedDestination, expected),
        inspectSourceState(initial.repo, { fetch: false }),
      ]);
      if (!finalLocal.valid || !finalShared.valid || finalLocal.raw !== finalShared.raw) {
        throw new Error('reused checkpoint copies failed dual-copy validation');
      }
      if (finalState.fingerprint !== initial.fingerprint) {
        return {
          schemaVersion: 1,
          kind: 'devrules-source-checkpoint-result',
          status: 'preserved-stale',
          applied: repairedCopies.length > 0,
          required: true,
          reused: true,
          repairedCopies,
          repo: initial.repo,
          checkpointId: id,
          localPath: localDestination,
          sharedPath: sharedDestination,
          fingerprint: initial.fingerprint,
          currentFingerprint: finalState.fingerprint,
          manifest: finalLocal.manifest,
          blockers: ['source changed after checkpoint reuse; rerun status before any integration'],
        };
      }
      return preservedCheckpointResult(initial, {
        id,
        localDestination,
        sharedDestination,
        manifest: finalLocal.manifest,
        applied: repairedCopies.length > 0,
        reused: true,
        repairedCopies,
      });
    } catch (error) {
      return {
        schemaVersion: 1,
        kind: 'devrules-source-checkpoint-result',
        status: 'blocked',
        applied: repairedCopies.length > 0,
        required: true,
        reused: false,
        repairedCopies,
        repo: initial.repo,
        state: initial,
        checkpointId: id,
        localPath: existingLocal.valid || repairedCopies.includes('local') ? localDestination : undefined,
        sharedPath: existingShared.valid || repairedCopies.includes('shared') ? sharedDestination : undefined,
        preservation: 'reuse-failed',
        blockers: [error.message],
      };
    }
  }
  let localPreserved = false;
  let manifest = null;
  try {
    manifest = await buildCheckpoint(initial, localTemporary, id, deviceId);
    const stable = await inspectSourceState(initial.repo, { fetch: false });
    if (stable.fingerprint !== initial.fingerprint) {
      throw new Error('source changed while the checkpoint was being captured; no reconciliation was attempted');
    }
    await finalizeDirectory(localTemporary, localDestination);
    localPreserved = true;
    await mirrorCheckpoint(localDestination, sharedDestination);
    const finalState = await inspectSourceState(initial.repo, { fetch: false });
    if (finalState.fingerprint !== initial.fingerprint) {
      return {
        schemaVersion: 1,
        kind: 'devrules-source-checkpoint-result',
        status: 'preserved-stale',
        applied: true,
        required: true,
        repo: initial.repo,
        checkpointId: id,
        localPath: localDestination,
        sharedPath: sharedDestination,
        fingerprint: initial.fingerprint,
        currentFingerprint: finalState.fingerprint,
        manifest,
        blockers: ['source changed after preservation; rerun status before any integration'],
      };
    }
    return preservedCheckpointResult(initial, {
      id,
      localDestination,
      sharedDestination,
      manifest,
      applied: true,
      reused: false,
    });
  } catch (error) {
    await fs.rm(localTemporary, { recursive: true, force: true }).catch(() => {});
    return {
      schemaVersion: 1,
      kind: 'devrules-source-checkpoint-result',
      status: 'blocked',
      applied: localPreserved,
      required: true,
      repo: initial.repo,
      state: initial,
      checkpointId: localPreserved ? id : undefined,
      localPath: localPreserved ? localDestination : undefined,
      sharedPath: undefined,
      manifest: localPreserved ? manifest : undefined,
      preservation: localPreserved ? 'local-only' : 'none',
      blockers: [
        localPreserved
          ? `the device-local checkpoint is preserved, but the shared mirror failed; reconciliation remains blocked: ${error.message}`
          : error.message,
      ],
    };
  }
}
