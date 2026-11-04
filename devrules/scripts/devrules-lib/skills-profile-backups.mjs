import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { movePathAcrossDevices } from './cross-device-move.mjs';
import { currentDeviceId } from './device-registry.mjs';
import { normalizeRel, nowIso } from './fs-actions.mjs';
import { atomicWriteFile } from './safe-files.mjs';
import {
  skillsProfileBackupRoot,
  skillsTransactionRoot,
} from './skills-backup-paths.mjs';
import { defaultSkillRoots } from './skills-inventory.mjs';

const PROFILE_SURFACES = ['agents', 'codex', 'cursor', 'gemini', 'antigravity', 'grok'];

function profileStatePath(options = {}) {
  if (options.statePath) return path.resolve(options.statePath);
  if (process.env.DEVRULES_SKILLS_PROFILE_STATE) {
    return path.resolve(process.env.DEVRULES_SKILLS_PROFILE_STATE);
  }
  return path.join(os.homedir(), '.config', 'devrules', 'skills-profile-state.json');
}

async function readJsonOptional(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`Cannot read JSON ${filePath}: ${error.message}`);
  }
}

function relocatePath(sourceRoot, destinationRoot, candidate) {
  const relative = path.relative(sourceRoot, candidate);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return candidate;
  return normalizeRel(path.join(destinationRoot, relative));
}

async function finishProfileBackupRelocation(journal, journalPath, statePath, apply) {
  const actions = [];
  for (const item of journal.items) {
    const sourceExists = await fs.lstat(item.source).then(() => true).catch(() => false);
    const destinationExists = await fs.lstat(item.destination).then(() => true).catch(() => false);
    if (sourceExists && destinationExists) {
      throw new Error(`Profile backup relocation has both source and destination: ${item.source}`);
    }
    if (!sourceExists && !destinationExists) {
      throw new Error(`Profile backup relocation cannot find source or destination: ${item.source}`);
    }
    if (sourceExists) {
      actions.push({ action: 'relocate-profile-backups', path: item.source, target: item.destination });
      if (apply) {
        await fs.mkdir(path.dirname(item.destination), { recursive: true });
        await movePathAcrossDevices(item.source, item.destination);
        item.state = 'moved';
        journal.state = 'moving';
        journal.updatedAt = nowIso();
        await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
      }
    } else {
      actions.push({ action: 'keep-relocated-profile-backups', path: item.destination });
    }
  }
  const state = await readJsonOptional(statePath);
  if (state) {
    const rewriteBackups = (backups) => Object.fromEntries(
      Object.entries(backups || {}).map(([target, backup]) => {
        let nextBackup = backup;
        for (const item of journal.items) {
          nextBackup = relocatePath(item.source, item.destination, nextBackup);
        }
        return [target, nextBackup];
      }),
    );
    const rewritten = rewriteBackups(state.originalBackups);
    const changed = JSON.stringify(rewritten) !== JSON.stringify(state.originalBackups || {});
    const rewrittenPending = Object.fromEntries(
      Object.entries(state.pendingOriginalBackups || {}).map(([target, pending]) => {
        if (!pending || typeof pending !== 'object' || typeof pending.backup !== 'string') {
          throw new Error(`Invalid pending profile backup state: ${target}`);
        }
        return [
          target,
          { ...pending, backup: rewriteBackups({ [target]: pending.backup })[target] },
        ];
      }),
    );
    const pendingChanged = JSON.stringify(rewrittenPending)
      !== JSON.stringify(state.pendingOriginalBackups || {});
    if (changed || pendingChanged) {
      actions.push({ action: 'rewrite-profile-backup-state', path: normalizeRel(statePath) });
      if (apply) {
        state.originalBackups = rewritten;
        state.pendingOriginalBackups = rewrittenPending;
        state.updatedAt = nowIso();
        await atomicWriteFile(statePath, `${JSON.stringify(state, null, 2)}\n`);
      }
    }
  }
  if (apply) {
    journal.state = 'complete';
    journal.updatedAt = nowIso();
    await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
  }
  return actions;
}

export async function commandSkillsProfileRelocateBackups(options, context) {
  const roots = defaultSkillRoots(options).filter((rootInfo) => PROFILE_SURFACES.includes(rootInfo.surface));
  const transactionId = `skill-profile-backups-${Date.now()}-${crypto.randomUUID()}`;
  const destinationRoot = path.join(skillsProfileBackupRoot(options), 'legacy', transactionId);
  const items = [];
  for (const rootInfo of roots) {
    const source = path.join(rootInfo.root, '.devrules-backups');
    if (!(await fs.lstat(source).then(() => true).catch(() => false))) continue;
    items.push({
      surface: rootInfo.surface,
      source: normalizeRel(source),
      destination: normalizeRel(path.join(destinationRoot, rootInfo.surface)),
      state: 'planned',
    });
  }
  if (options.apply !== true || !items.length) {
    const result = {
      schemaVersion: 1,
      mode: items.length ? 'dry-run' : 'current',
      count: items.length,
      transactionId: '',
      journalPath: '',
      actions: items.map((item) => ({
        action: 'relocate-profile-backups',
        path: item.source,
        target: item.destination,
      })),
    };
    context.output(result, options, (data) => console.log(`Skills profile backup relocation: ${data.mode} (${data.count})`));
    return result;
  }
  const journalPath = path.join(skillsTransactionRoot(options), `${transactionId}.json`);
  const journal = {
    schemaVersion: 1,
    transactionId,
    kind: 'profile-backup-relocation',
    deviceId: options.deviceId || currentDeviceId(),
    createdAt: nowIso(),
    updatedAt: nowIso(),
    state: 'planned',
    items,
  };
  await fs.mkdir(path.dirname(journalPath), { recursive: true });
  await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
  try {
    const actions = await finishProfileBackupRelocation(
      journal,
      journalPath,
      profileStatePath(options),
      true,
    );
    const result = {
      schemaVersion: 1,
      mode: 'applied',
      count: items.length,
      transactionId,
      journalPath: normalizeRel(journalPath),
      destinationRoot: normalizeRel(destinationRoot),
      actions,
    };
    context.output(result, options, (data) => console.log(`Skills profile backup relocation: ${data.mode} (${data.count})`));
    return result;
  } catch (error) {
    journal.state = 'interrupted';
    journal.error = error.message;
    journal.updatedAt = nowIso();
    await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
    throw new Error(`Profile backup relocation interrupted; journal ${journalPath}: ${error.message}`);
  }
}

export async function commandSkillsProfileRelocateBackupsRecover(options, context) {
  const transactionId = String(options.transaction || '').trim();
  if (!/^skill-profile-backups-[a-zA-Z0-9-]+$/.test(transactionId)) {
    throw new Error('skills profile relocate-backups-recover requires --transaction <skill-profile-backups-id>');
  }
  const journalPath = path.join(skillsTransactionRoot(options), `${transactionId}.json`);
  const journal = JSON.parse(await fs.readFile(journalPath, 'utf8'));
  if (
    journal.schemaVersion !== 1
    || journal.transactionId !== transactionId
    || journal.kind !== 'profile-backup-relocation'
  ) {
    throw new Error(`Invalid profile backup relocation journal: ${journalPath}`);
  }
  const actions = await finishProfileBackupRelocation(
    journal,
    journalPath,
    profileStatePath(options),
    options.apply === true,
  );
  const result = {
    schemaVersion: 1,
    mode: options.apply === true ? 'applied' : 'dry-run',
    transactionId,
    journalPath: normalizeRel(journalPath),
    actions,
  };
  context.output(result, options, (data) => console.log(`Skills profile backup relocation recovery: ${data.mode} (${data.actions.length})`));
  return result;
}
