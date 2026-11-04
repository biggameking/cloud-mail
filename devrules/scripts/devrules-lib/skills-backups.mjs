import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { currentDeviceId } from './device-registry.mjs';
import { normalizeRel, nowIso } from './fs-actions.mjs';
import { atomicWriteFile } from './safe-files.mjs';
import {
  skillsAuthorityBackupRoot,
  skillsTransactionRoot,
} from './skills-backup-paths.mjs';
import {
  collectSkillsInventory,
  defaultSkillRoots,
  resolveSkillsLocation,
} from './skills-inventory.mjs';

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function safeAuthorityRelative(authorityRoot, target) {
  const relative = path.relative(authorityRoot, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Sync conflict artifact escapes the skills authority: ${target}`);
  }
  return relative;
}

export async function commandSkillsConflictsQuarantine(options, context) {
  const authorityRoot = resolveSkillsLocation(options).authorityRoot;
  const authorityRealRoot = await fs.realpath(authorityRoot);
  const inventory = await collectSkillsInventory({
    ...options,
    roots: defaultSkillRoots(options).filter((rootInfo) => rootInfo.authority),
  });
  const artifacts = inventory.issues
    .filter((issue) => issue.kind === 'sync-conflict-artifact')
    .map((issue) => ({
      skillId: issue.skillId,
      target: issue.realPath || issue.path,
      relativePath: normalizeRel(safeAuthorityRelative(authorityRealRoot, issue.realPath || issue.path)),
    }))
    .sort((left, right) => compareText(left.relativePath, right.relativePath));
  const plan = {
    schemaVersion: 1,
    authorityRoot: normalizeRel(authorityRoot),
    count: artifacts.length,
    artifacts,
  };
  if (options.apply !== true || !artifacts.length) {
    const result = {
      ...plan,
      mode: artifacts.length ? 'dry-run' : 'current',
      transactionId: '',
      journalPath: '',
    };
    context.output(result, options, (data) => console.log(`Skills sync conflict quarantine: ${data.mode} (${data.count})`));
    return result;
  }
  const transactionId = `skill-conflicts-${Date.now()}-${crypto.randomUUID()}`;
  const journalPath = path.join(skillsTransactionRoot(options), `${transactionId}.json`);
  const backupRoot = path.join(skillsAuthorityBackupRoot(options), transactionId);
  const journal = {
    schemaVersion: 1,
    transactionId,
    kind: 'sync-conflict-quarantine',
    deviceId: options.deviceId || currentDeviceId(),
    createdAt: nowIso(),
    updatedAt: nowIso(),
    state: 'planned',
    items: artifacts.map((artifact) => ({
      ...artifact,
      backup: normalizeRel(path.join(backupRoot, artifact.relativePath)),
      state: 'planned',
    })),
  };
  await fs.mkdir(path.dirname(journalPath), { recursive: true });
  await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
  try {
    for (const item of journal.items) {
      if (!(await fs.lstat(item.target).then(() => true).catch(() => false))) {
        throw new Error(`Sync conflict artifact disappeared during transaction: ${item.target}`);
      }
      if (await fs.lstat(item.backup).then(() => true).catch(() => false)) {
        throw new Error(`Sync conflict quarantine target is occupied: ${item.backup}`);
      }
      await fs.mkdir(path.dirname(item.backup), { recursive: true });
      await fs.rename(item.target, item.backup);
      item.state = 'quarantined';
      journal.state = 'applying';
      journal.updatedAt = nowIso();
      await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
    }
    journal.state = 'complete';
    journal.updatedAt = nowIso();
    await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
  } catch (error) {
    journal.state = 'interrupted';
    journal.error = error.message;
    journal.updatedAt = nowIso();
    await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
    throw new Error(`Sync conflict quarantine interrupted; journal ${journalPath}: ${error.message}`);
  }
  const result = {
    ...plan,
    mode: 'applied',
    transactionId,
    journalPath: normalizeRel(journalPath),
    backupRoot: normalizeRel(backupRoot),
  };
  context.output(result, options, (data) => console.log(`Skills sync conflict quarantine: ${data.mode} (${data.count})`));
  return result;
}

export async function commandSkillsConflictsRecover(options, context) {
  const transactionId = String(options.transaction || '').trim();
  if (!/^skill-conflicts-[a-zA-Z0-9-]+$/.test(transactionId)) {
    throw new Error('skills conflicts recover requires --transaction <skill-conflicts-id>');
  }
  const journalPath = path.join(skillsTransactionRoot(options), `${transactionId}.json`);
  const journal = JSON.parse(await fs.readFile(journalPath, 'utf8'));
  if (
    journal.schemaVersion !== 1
    || journal.transactionId !== transactionId
    || journal.kind !== 'sync-conflict-quarantine'
  ) {
    throw new Error(`Invalid sync conflict quarantine journal: ${journalPath}`);
  }
  const actions = [];
  for (const item of journal.items) {
    const targetExists = await fs.lstat(item.target).then(() => true).catch(() => false);
    const backupExists = await fs.lstat(item.backup).then(() => true).catch(() => false);
    if (targetExists && backupExists) {
      throw new Error(`Sync conflict recovery target is occupied: ${item.target}`);
    }
    if (!targetExists && !backupExists) {
      throw new Error(`Sync conflict recovery cannot find target or backup: ${item.target}`);
    }
    actions.push({
      action: backupExists ? 'restore-sync-conflict' : 'skip-unmoved-sync-conflict',
      path: item.backup,
      target: item.target,
    });
  }
  if (options.apply === true) {
    for (const [index, item] of journal.items.entries()) {
      if (!(await fs.lstat(item.backup).then(() => true).catch(() => false))) continue;
      await fs.mkdir(path.dirname(item.target), { recursive: true });
      await fs.rename(item.backup, item.target);
      journal.items[index].state = 'restored';
      journal.updatedAt = nowIso();
      await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
    }
    journal.state = 'recovered';
    delete journal.error;
    journal.updatedAt = nowIso();
    await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
  }
  const result = {
    schemaVersion: 1,
    mode: options.apply === true ? 'applied' : 'dry-run',
    transactionId,
    journalPath: normalizeRel(journalPath),
    actions,
  };
  context.output(result, options, (data) => console.log(`Skills sync conflict recovery: ${data.mode} (${data.actions.length})`));
  return result;
}

function replacePathPrefix(value, source, destination) {
  if (typeof value === 'string') {
    const relative = path.relative(source, value);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
      return normalizeRel(path.join(destination, relative));
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => replacePathPrefix(item, source, destination));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, replacePathPrefix(item, source, destination)]),
    );
  }
  return value;
}

async function finishAuthorityBackupRelocation(journal, journalPath, options, apply) {
  const actions = [];
  for (const item of journal.items) {
    const sourceExists = await fs.lstat(item.source).then(() => true).catch(() => false);
    const destinationExists = await fs.lstat(item.destination).then(() => true).catch(() => false);
    if (sourceExists && destinationExists) {
      throw new Error(`Authority backup relocation has both source and destination: ${item.source}`);
    }
    if (!sourceExists && !destinationExists) {
      throw new Error(`Authority backup relocation cannot find source or destination: ${item.source}`);
    }
    if (sourceExists) {
      actions.push({ action: 'relocate-authority-backups', path: item.source, target: item.destination });
      if (apply) {
        await fs.mkdir(path.dirname(item.destination), { recursive: true });
        await fs.rename(item.source, item.destination);
        item.state = 'moved';
        journal.state = 'moving';
        journal.updatedAt = nowIso();
        await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
      }
    } else {
      actions.push({ action: 'keep-relocated-authority-backups', path: item.destination });
    }
  }
  const journalDirectory = skillsTransactionRoot(options);
  const journalNames = await fs.readdir(journalDirectory).catch((error) => (
    error.code === 'ENOENT' ? [] : Promise.reject(error)
  ));
  for (const name of journalNames.filter((entry) => entry.endsWith('.json')).sort(compareText)) {
    const candidatePath = path.join(journalDirectory, name);
    if (normalizeRel(candidatePath) === normalizeRel(journalPath)) continue;
    const original = await fs.readFile(candidatePath, 'utf8');
    let value;
    try {
      value = JSON.parse(original);
    } catch {
      continue;
    }
    let rewritten = value;
    for (const item of journal.items) {
      rewritten = replacePathPrefix(rewritten, item.source, item.destination);
    }
    const next = `${JSON.stringify(rewritten, null, 2)}\n`;
    if (next === original) continue;
    actions.push({ action: 'rewrite-skill-transaction-journal', path: normalizeRel(candidatePath) });
    if (apply) await atomicWriteFile(candidatePath, next);
  }
  if (apply) {
    journal.state = 'complete';
    journal.updatedAt = nowIso();
    await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
  }
  return actions;
}

export async function commandSkillsAuthorityRelocateBackups(options, context) {
  const authorityRoot = resolveSkillsLocation(options).authorityRoot;
  const transactionId = `skill-authority-backups-${Date.now()}-${crypto.randomUUID()}`;
  const destinationRoot = path.join(skillsAuthorityBackupRoot(options), 'legacy', transactionId);
  const candidates = [
    { label: 'devrules', source: path.join(authorityRoot, '.devrules', 'backups') },
    { label: 'claude', source: path.join(authorityRoot, '.claude', 'backups') },
  ];
  const items = [];
  for (const candidate of candidates) {
    if (!(await fs.lstat(candidate.source).then(() => true).catch(() => false))) continue;
    items.push({
      source: normalizeRel(candidate.source),
      destination: normalizeRel(path.join(destinationRoot, candidate.label)),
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
        action: 'relocate-authority-backups',
        path: item.source,
        target: item.destination,
      })),
    };
    context.output(result, options, (data) => console.log(`Skills authority backup relocation: ${data.mode} (${data.count})`));
    return result;
  }
  const journalPath = path.join(skillsTransactionRoot(options), `${transactionId}.json`);
  const journal = {
    schemaVersion: 1,
    transactionId,
    kind: 'authority-backup-relocation',
    deviceId: options.deviceId || currentDeviceId(),
    createdAt: nowIso(),
    updatedAt: nowIso(),
    state: 'planned',
    items,
  };
  await fs.mkdir(path.dirname(journalPath), { recursive: true });
  await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
  try {
    const actions = await finishAuthorityBackupRelocation(journal, journalPath, options, true);
    const result = {
      schemaVersion: 1,
      mode: 'applied',
      count: items.length,
      transactionId,
      journalPath: normalizeRel(journalPath),
      destinationRoot: normalizeRel(destinationRoot),
      actions,
    };
    context.output(result, options, (data) => console.log(`Skills authority backup relocation: ${data.mode} (${data.count})`));
    return result;
  } catch (error) {
    journal.state = 'interrupted';
    journal.error = error.message;
    journal.updatedAt = nowIso();
    await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
    throw new Error(`Authority backup relocation interrupted; journal ${journalPath}: ${error.message}`);
  }
}

export async function commandSkillsAuthorityRelocateBackupsRecover(options, context) {
  const transactionId = String(options.transaction || '').trim();
  if (!/^skill-authority-backups-[a-zA-Z0-9-]+$/.test(transactionId)) {
    throw new Error('skills authority relocate-backups-recover requires --transaction <skill-authority-backups-id>');
  }
  const journalPath = path.join(skillsTransactionRoot(options), `${transactionId}.json`);
  const journal = JSON.parse(await fs.readFile(journalPath, 'utf8'));
  if (
    journal.schemaVersion !== 1
    || journal.transactionId !== transactionId
    || journal.kind !== 'authority-backup-relocation'
  ) {
    throw new Error(`Invalid authority backup relocation journal: ${journalPath}`);
  }
  const actions = await finishAuthorityBackupRelocation(
    journal,
    journalPath,
    options,
    options.apply === true,
  );
  const result = {
    schemaVersion: 1,
    mode: options.apply === true ? 'applied' : 'dry-run',
    transactionId,
    journalPath: normalizeRel(journalPath),
    actions,
  };
  context.output(result, options, (data) => console.log(`Skills authority backup relocation recovery: ${data.mode} (${data.actions.length})`));
  return result;
}
