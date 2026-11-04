import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { movePathAcrossDevices } from './cross-device-move.mjs';
import { normalizeRel } from './fs-actions.mjs';
import { skillsProfileBackupRoot } from './skills-backup-paths.mjs';

function uniqueSorted(values) {
  return [...new Set((values || []).filter(Boolean))].sort((left, right) => (
    left < right ? -1 : left > right ? 1 : 0
  ));
}

function pathWithin(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export async function reconcileSkillProfileSurface({
  rootInfo,
  authorityById,
  discoveredBySkill,
  selectedSet,
  state,
  transactionId,
  apply,
  checkpoint,
  movePath = movePathAcrossDevices,
}) {
  const managed = state.managedTargets || {};
  const backups = state.originalBackups || {};
  const pendingBackups = state.pendingOriginalBackups || {};
  state.pendingOriginalBackups = pendingBackups;
  const actions = [];
  const pendingBackupRoot = path.join(
    skillsProfileBackupRoot(),
    transactionId,
    rootInfo.surface,
  );
  for (const [source, pending] of Object.entries(pendingBackups)) {
    if (
      !pending
      || typeof pending !== 'object'
      || typeof pending.backup !== 'string'
      || typeof pending.skillId !== 'string'
      || typeof pending.surface !== 'string'
    ) {
      throw new Error(`Invalid pending profile backup state: ${source}`);
    }
    if (pending.surface !== rootInfo.surface) continue;
    if (!pathWithin(rootInfo.root, source) || !pathWithin(pendingBackupRoot, pending.backup)) {
      throw new Error(`Pending profile backup escapes its transaction boundary: ${source}`);
    }
    const sourceExists = await fs.lstat(source).then(() => true).catch(() => false);
    const backupExists = await fs.lstat(pending.backup).then(() => true).catch(() => false);
    if (sourceExists && backupExists) {
      throw new Error(`Pending profile backup has both source and destination: ${source}`);
    }
    if (!sourceExists && !backupExists) {
      throw new Error(`Pending profile backup cannot find source or destination: ${source}`);
    }
    if (!sourceExists && backupExists) {
      backups[source] = normalizeRel(pending.backup);
      delete pendingBackups[source];
      await checkpoint();
      actions.push({
        action: 'recover-completed-backup',
        path: normalizeRel(source),
        backup: normalizeRel(pending.backup),
      });
    }
  }
  for (const [skillId, definition] of authorityById) {
    const target = path.join(rootInfo.root, skillId);
    const selected = selectedSet.has(skillId);
    const discovered = discoveredBySkill.get(skillId) || [];
    const paths = uniqueSorted([
      ...discovered.map((item) => item.discoveryPath),
      ...Object.entries(pendingBackups)
        .filter(([, pending]) => pending?.skillId === skillId && pending?.surface === rootInfo.surface)
        .map(([source]) => source),
      ...(managed[normalizeRel(target)] ? [normalizeRel(target)] : []),
      ...(await fs.lstat(target).then(() => [normalizeRel(target)]).catch(() => [])),
    ]);
    let keptTarget = false;
    for (const discoveredPath of paths) {
      const key = normalizeRel(discoveredPath);
      const exists = await fs.lstat(discoveredPath).then(() => true).catch(() => false);
      if (!exists) {
        delete managed[key];
        continue;
      }
      const resolvesToSource = await fs.realpath(discoveredPath)
        .then((value) => normalizeRel(value) === definition.realPath)
        .catch(() => false);
      if (key === normalizeRel(target) && selected && resolvesToSource && managed[key]) {
        keptTarget = true;
        actions.push({ action: 'keep-link', path: key });
        continue;
      }
      if (managed[key]) {
        const stat = await fs.lstat(discoveredPath);
        if (!stat.isSymbolicLink()) throw new Error(`Managed profile target became a non-symlink: ${discoveredPath}`);
        if (apply) await fs.unlink(discoveredPath);
        actions.push({ action: 'remove-managed-link', path: key });
      } else if (!backups[key]) {
        const relative = path.relative(rootInfo.root, discoveredPath);
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
          throw new Error(`Discovered skill path escapes its surface root: ${discoveredPath}`);
        }
        const backupKey = crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);
        const expectedBackup = path.join(
          skillsProfileBackupRoot(),
          transactionId,
          rootInfo.surface,
          `${backupKey}-${path.basename(relative)}`,
        );
        const existingPending = pendingBackups[key];
        if (existingPending && (
          existingPending.skillId !== skillId
          || existingPending.surface !== rootInfo.surface
          || normalizeRel(existingPending.backup) !== normalizeRel(expectedBackup)
        )) {
          throw new Error(`Pending profile backup does not match its planned transaction path: ${key}`);
        }
        const backup = existingPending?.backup || expectedBackup;
        if (apply) {
          if (!existingPending) {
            pendingBackups[key] = {
              backup: normalizeRel(backup),
              skillId,
              surface: rootInfo.surface,
            };
            await checkpoint();
          }
          await fs.mkdir(path.dirname(backup), { recursive: true });
          await movePath(discoveredPath, backup);
          backups[key] = normalizeRel(backup);
          delete pendingBackups[key];
          await checkpoint();
        } else {
          backups[key] = normalizeRel(backup);
        }
        actions.push({ action: 'backup-original', path: key, backup: normalizeRel(backup) });
      }
      delete managed[key];
    }
    if (!selected || keptTarget) continue;
    const relativeTarget = process.platform === 'win32'
      ? definition.discoveryPath
      : path.relative(rootInfo.root, definition.discoveryPath);
    if (apply) {
      await fs.mkdir(rootInfo.root, { recursive: true });
      await fs.symlink(relativeTarget, target, process.platform === 'win32' ? 'junction' : 'dir');
    }
    const targetKey = normalizeRel(target);
    managed[targetKey] = { skillId, surface: rootInfo.surface, source: definition.discoveryPath };
    await checkpoint();
    actions.push({ action: 'create-link', path: targetKey, target: definition.discoveryPath });
  }
  return {
    managedTargets: managed,
    originalBackups: backups,
    pendingOriginalBackups: pendingBackups,
    actions,
  };
}
