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
import { readMaintainedSkillsBundle } from './skills-bundle-source.mjs';

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function uniqueSorted(values) {
  return [...new Set((values || []).filter(Boolean))].sort(compareText);
}

export async function authoritySymlinks(options = {}) {
  const roots = defaultSkillRoots(options).filter((rootInfo) => rootInfo.authority);
  const inventory = await collectSkillsInventory({ ...options, roots });
  return inventory.definitions.filter((definition) => definition.sourceKind === 'symlink');
}

export async function commandSkillsAuthorityMaterialize(options, context) {
  const symlinks = await authoritySymlinks(options);
  const maintained = await readMaintainedSkillsBundle(options);
  const managedSymlinks = symlinks.filter((definition) => maintained.ids.has(definition.skillId));
  if (managedSymlinks.length) {
    throw new Error(
      `Cannot materialize bundle-maintained Skill(s) as local authority: ${uniqueSorted(managedSymlinks.map((definition) => definition.skillId)).join(', ')}; use skills bundle sync or skills bundle adopt`,
    );
  }
  const authorityRoot = resolveSkillsLocation(options).authorityRoot;
  const plan = {
    schemaVersion: 1,
    authorityRoot: normalizeRel(authorityRoot),
    count: symlinks.length,
    skills: symlinks.map((definition) => ({
      skillId: definition.skillId,
      path: definition.discoveryPath,
      realPath: definition.realPath,
      digest: definition.digest,
    })),
  };
  if (options.apply !== true || !symlinks.length) {
    const result = { ...plan, mode: symlinks.length ? 'dry-run' : 'current', transactionId: '', journalPath: '' };
    context.output(result, options, (data) => console.log(`Skills authority materialization: ${data.mode} (${data.count})`));
    return result;
  }
  const transactionId = `skill-authority-${Date.now()}-${crypto.randomUUID()}`;
  const journalPath = path.join(skillsTransactionRoot(options), `${transactionId}.json`);
  const backupRoot = path.join(skillsAuthorityBackupRoot(options), transactionId);
  const journal = {
    schemaVersion: 1,
    transactionId,
    kind: 'authority-materialization',
    deviceId: options.deviceId || currentDeviceId(),
    createdAt: nowIso(),
    updatedAt: nowIso(),
    state: 'planned',
    items: [],
  };
  await fs.mkdir(path.dirname(journalPath), { recursive: true });
  await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
  try {
    for (const definition of symlinks) {
      const target = definition.discoveryPath;
      const temporary = path.join(authorityRoot, `.devrules-materialize-${transactionId}-${path.basename(target)}`);
      const backup = path.join(backupRoot, path.basename(target));
      await fs.cp(definition.realPath, temporary, { recursive: true, dereference: false, errorOnExist: true });
      await fs.mkdir(path.dirname(backup), { recursive: true });
      await fs.rename(target, backup);
      await fs.rename(temporary, target);
      journal.items.push({
        skillId: definition.skillId,
        target,
        backup: normalizeRel(backup),
        materializedDigest: definition.digest,
      });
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
    throw new Error(`Authority materialization interrupted; journal ${journalPath}: ${error.message}`);
  }
  const result = {
    ...plan,
    mode: 'applied',
    transactionId,
    journalPath: normalizeRel(journalPath),
    backupRoot: normalizeRel(backupRoot),
  };
  context.output(result, options, (data) => console.log(`Skills authority materialization: ${data.mode} (${data.count})`));
  return result;
}

export async function commandSkillsAuthorityMaterializeRecover(options, context) {
  const transactionId = String(options.transaction || '').trim();
  if (!/^skill-authority-[a-zA-Z0-9-]+$/.test(transactionId)) {
    throw new Error('skills authority materialize-recover requires --transaction <skill-authority-id>');
  }
  const journalPath = path.join(skillsTransactionRoot(options), `${transactionId}.json`);
  const journal = JSON.parse(await fs.readFile(journalPath, 'utf8'));
  if (journal.schemaVersion !== 1 || journal.transactionId !== transactionId || journal.kind !== 'authority-materialization') {
    throw new Error(`Invalid authority materialization journal: ${journalPath}`);
  }
  const maintained = await readMaintainedSkillsBundle(options);
  const managedItems = journal.items.filter((item) => maintained.ids.has(item.skillId));
  if (managedItems.length) {
    throw new Error(
      `Cannot restore bundle-maintained Skill(s) through local authority recovery: ${uniqueSorted(managedItems.map((item) => item.skillId)).join(', ')}; use the bundle authority workflow`,
    );
  }
  const inventory = await collectSkillsInventory({
    ...options,
    roots: defaultSkillRoots(options).filter((rootInfo) => rootInfo.authority),
  });
  const currentById = new Map(inventory.definitions.map((definition) => [definition.skillId, definition]));
  for (const item of journal.items) {
    const current = currentById.get(item.skillId);
    if (!current || current.discoveryPath !== item.target || current.digest !== item.materializedDigest) {
      throw new Error(`Recovery refuses changed materialized skill: ${item.skillId}`);
    }
    if (!(await fs.lstat(item.backup).then(() => true).catch(() => false))) {
      throw new Error(`Materialization backup is missing: ${item.backup}`);
    }
  }
  const actions = journal.items.map((item) => ({
    action: 'restore-authority-symlink',
    path: item.backup,
    target: item.target,
    digest: item.materializedDigest,
  }));
  if (options.apply === true) {
    for (const item of journal.items) {
      await fs.rm(item.target, { recursive: true });
      await fs.rename(item.backup, item.target);
    }
    journal.state = 'recovered';
    journal.updatedAt = nowIso();
    delete journal.error;
    await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
  }
  const result = {
    schemaVersion: 1,
    mode: options.apply === true ? 'applied' : 'dry-run',
    transactionId,
    journalPath: normalizeRel(journalPath),
    actions,
  };
  context.output(result, options, (data) => console.log(`Skills authority materialization recovery: ${data.mode} (${data.actions.length})`));
  return result;
}

function missingAuthorityGroups(inventory) {
  const authorityIds = new Set(inventory.definitions.filter((definition) => definition.authority).map((definition) => definition.skillId));
  const groups = new Map();
  for (const definition of inventory.definitions) {
    if (definition.authority || authorityIds.has(definition.skillId)) continue;
    if (!groups.has(definition.skillId)) groups.set(definition.skillId, []);
    groups.get(definition.skillId).push(definition);
  }
  return [...groups.entries()].sort(([left], [right]) => compareText(left, right));
}

export async function commandSkillsAuthorityImport(options, context) {
  const maintained = await readMaintainedSkillsBundle(options);
  const inventory = await collectSkillsInventory(options);
  const requestedSkill = options.skill ? String(options.skill).trim().toLowerCase() : '';
  if (!requestedSkill && options.all !== true) {
    throw new Error('skills authority import requires --skill <id> or --all');
  }
  const sourceSurface = String(options.surface || '').trim();
  const targetName = String(options['target-name'] || '').trim();
  if (targetName && (!requestedSkill || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(targetName))) {
    throw new Error('--target-name requires --skill and must be lowercase kebab-case');
  }
  const selected = [];
  const blocked = [];
  if (requestedSkill && maintained.ids.has(requestedSkill)) {
    throw new Error(`Skill ${requestedSkill} is maintained by the unified bundle; use skills bundle adopt instead of local authority import`);
  }
  for (const [skillId, definitions] of missingAuthorityGroups(inventory)) {
    if (requestedSkill && skillId !== requestedSkill) continue;
    if (maintained.ids.has(skillId)) {
      blocked.push({
        skillId,
        reason: 'Skill is declared by the unified bundle and cannot be imported into local authority',
      });
      continue;
    }
    const candidates = sourceSurface
      ? definitions.filter((definition) => definition.surface === sourceSurface)
      : definitions;
    if (!candidates.length) {
      blocked.push({ skillId, reason: `no definition on requested surface ${sourceSurface}` });
      continue;
    }
    const digests = uniqueSorted(candidates.map((definition) => definition.digest));
    if (digests.length > 1 && !sourceSurface) {
      blocked.push({
        skillId,
        reason: 'divergent definitions require --surface <surface>',
        surfaces: uniqueSorted(candidates.map((definition) => definition.surface)),
      });
      continue;
    }
    selected.push([...candidates].sort((a, b) => a.priority - b.priority || compareText(a.discoveryPath, b.discoveryPath))[0]);
  }
  if (requestedSkill && !selected.length && !blocked.length) {
    throw new Error(`Skill is already authoritative or does not exist: ${requestedSkill}`);
  }
  const ready = [];
  for (const definition of selected) {
    const target = path.join(
      inventory.authorityRoot,
      requestedSkill === definition.skillId && targetName ? targetName : definition.skillId,
    );
    if (await fs.lstat(target).then(() => true).catch(() => false)) {
      blocked.push({
        skillId: definition.skillId,
        reason: 'authority target path is occupied by a different declared skill',
        target: normalizeRel(target),
      });
    } else {
      ready.push({ ...definition, importTarget: normalizeRel(target) });
    }
  }
  const plan = {
    schemaVersion: 1,
    authorityRoot: inventory.authorityRoot,
    count: ready.length,
    imports: ready.map((definition) => ({
      skillId: definition.skillId,
      source: definition.discoveryPath,
      surface: definition.surface,
      digest: definition.digest,
      target: definition.importTarget,
    })),
    blocked,
  };
  if (options.apply !== true || !ready.length) {
    const result = {
      ...plan,
      mode: ready.length ? 'dry-run' : blocked.length ? 'blocked' : 'current',
      transactionId: '',
      journalPath: '',
    };
    context.output(result, options, (data) => console.log(`Skills authority import: ${data.mode} (${data.count}; blocked ${data.blocked.length})`));
    return result;
  }
  const transactionId = `skill-authority-import-${Date.now()}-${crypto.randomUUID()}`;
  const journalPath = path.join(skillsTransactionRoot(options), `${transactionId}.json`);
  const journal = {
    schemaVersion: 1,
    transactionId,
    kind: 'authority-import',
    deviceId: options.deviceId || currentDeviceId(),
    createdAt: nowIso(),
    updatedAt: nowIso(),
    state: 'planned',
    items: [],
  };
  await fs.mkdir(path.dirname(journalPath), { recursive: true });
  await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
  try {
    for (const definition of ready) {
      const target = definition.importTarget;
      if (await fs.lstat(target).then(() => true).catch(() => false)) {
        throw new Error(`Authority import target appeared during transaction: ${target}`);
      }
      const temporary = path.join(inventory.authorityRoot, `.devrules-import-${transactionId}-${definition.skillId}`);
      await fs.cp(definition.realPath, temporary, { recursive: true, dereference: false, errorOnExist: true });
      await fs.rename(temporary, target);
      journal.items.push({
        skillId: definition.skillId,
        source: definition.discoveryPath,
        target: normalizeRel(target),
        digest: definition.digest,
      });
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
    throw new Error(`Authority import interrupted; journal ${journalPath}: ${error.message}`);
  }
  const result = {
    ...plan,
    mode: 'applied',
    transactionId,
    journalPath: normalizeRel(journalPath),
  };
  context.output(result, options, (data) => console.log(`Skills authority import: ${data.mode} (${data.count}; blocked ${data.blocked.length})`));
  return result;
}

export async function commandSkillsAuthorityImportRecover(options, context) {
  const transactionId = String(options.transaction || '').trim();
  if (!/^skill-authority-import-[a-zA-Z0-9-]+$/.test(transactionId)) {
    throw new Error('skills authority import-recover requires --transaction <skill-authority-import-id>');
  }
  const journalPath = path.join(skillsTransactionRoot(options), `${transactionId}.json`);
  const journal = JSON.parse(await fs.readFile(journalPath, 'utf8'));
  if (journal.schemaVersion !== 1 || journal.transactionId !== transactionId || journal.kind !== 'authority-import') {
    throw new Error(`Invalid authority import journal: ${journalPath}`);
  }
  const maintained = await readMaintainedSkillsBundle(options);
  const managedItems = journal.items.filter((item) => maintained.ids.has(item.skillId));
  if (managedItems.length) {
    throw new Error(
      `Cannot recover a local authority import for bundle-maintained Skill(s): ${uniqueSorted(managedItems.map((item) => item.skillId)).join(', ')}; use the bundle authority workflow`,
    );
  }
  const inventory = await collectSkillsInventory({
    ...options,
    roots: defaultSkillRoots(options).filter((rootInfo) => rootInfo.authority),
  });
  const currentById = new Map(inventory.definitions.map((definition) => [definition.skillId, definition]));
  for (const item of journal.items) {
    const current = currentById.get(item.skillId);
    if (!current || current.discoveryPath !== item.target || current.digest !== item.digest) {
      throw new Error(`Recovery refuses changed imported skill: ${item.skillId}`);
    }
  }
  const actions = journal.items.map((item) => ({ action: 'remove-import', path: item.target, digest: item.digest }));
  if (options.apply === true) {
    for (const item of journal.items) await fs.rm(item.target, { recursive: true });
    journal.state = 'recovered';
    journal.updatedAt = nowIso();
    delete journal.error;
    await atomicWriteFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
  }
  const result = {
    schemaVersion: 1,
    mode: options.apply === true ? 'applied' : 'dry-run',
    transactionId,
    journalPath: normalizeRel(journalPath),
    actions,
  };
  context.output(result, options, (data) => console.log(`Skills authority import recovery: ${data.mode} (${data.actions.length})`));
  return result;
}
