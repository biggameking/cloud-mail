import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { currentDeviceId } from './device-registry.mjs';
import { normalizeRel, nowIso } from './fs-actions.mjs';
import { atomicWriteFile } from './safe-files.mjs';
import {
  collectSkillsInventory,
  defaultSkillRoots,
} from './skills-inventory.mjs';
import { readMaintainedSkillsBundle } from './skills-bundle-authority.mjs';

async function lexists(target) {
  try {
    await fs.lstat(target);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function transactionRoot(options = {}) {
  if (options.transactionRoot) return path.resolve(options.transactionRoot);
  if (process.env.DEVRULES_SKILLS_TRANSACTION_ROOT) {
    return path.resolve(process.env.DEVRULES_SKILLS_TRANSACTION_ROOT);
  }
  return path.join(os.homedir(), '.config', 'devrules', 'skills-transactions');
}

function requireSimpleId(value, label) {
  const result = String(value || '').trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(result)) {
    throw new Error(`${label} must be lowercase kebab-case`);
  }
  return result;
}

function withinRoot(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) && !relative.includes(path.sep);
}

async function buildMigrationPlan(options = {}) {
  const skillId = requireSimpleId(options.skill, '--skill');
  const surface = requireSimpleId(options.surface, '--surface');
  const maintained = await readMaintainedSkillsBundle(options);
  if (maintained.ids.has(skillId)) {
    throw new Error(`Skill ${skillId} is maintained by the unified bundle; use skills bundle sync instead of creating a local authority symlink`);
  }
  const roots = defaultSkillRoots(options);
  const targetRoot = roots.find((rootInfo) => rootInfo.surface === surface);
  if (!targetRoot) throw new Error(`Unknown or unavailable Agent surface: ${surface}`);
  if (targetRoot.authority) throw new Error('The authority surface cannot be replaced by a managed link');
  const inventory = await collectSkillsInventory({ ...options, roots });
  const authorityDefinitions = inventory.definitions.filter((definition) => definition.authority && definition.skillId === skillId);
  if (authorityDefinitions.length !== 1) {
    throw new Error(`Expected exactly one authority definition for ${skillId}; found ${authorityDefinitions.length}`);
  }
  const source = authorityDefinitions[0].discoveryPath;
  const targetDefinitions = inventory.definitions.filter((definition) => (
    definition.surface === surface && definition.skillId === skillId
  ));
  if (targetDefinitions.length > 1) {
    throw new Error(`Multiple ${surface} definitions resolve to ${skillId}; migrate them individually before linking`);
  }
  const target = targetDefinitions[0]?.discoveryPath || path.join(targetRoot.root, path.basename(source));
  if (!withinRoot(targetRoot.root, target)) {
    throw new Error(`Migration target must be one direct child of ${targetRoot.root}`);
  }
  const sourceRealPath = await fs.realpath(source);
  const targetRealPath = await fs.realpath(target).catch(() => '');
  const current = Boolean(targetRealPath && targetRealPath === sourceRealPath);
  return {
    schemaVersion: 1,
    skillId,
    surface,
    authorityRoot: inventory.authorityRoot,
    source: normalizeRel(source),
    sourceRealPath: normalizeRel(sourceRealPath),
    targetRoot: normalizeRel(targetRoot.root),
    target: normalizeRel(target),
    targetExists: await lexists(target),
    targetRealPath: normalizeRel(targetRealPath),
    targetDigest: targetDefinitions[0]?.digest || '',
    sourceDigest: authorityDefinitions[0].digest,
    current,
    actions: current
      ? [{ action: 'skip', path: normalizeRel(target), reason: 'target already resolves to authority skill' }]
      : [
        ...(await lexists(target) ? [{ action: 'backup', path: normalizeRel(target) }] : []),
        { action: 'link', path: normalizeRel(target), target: normalizeRel(source) },
      ],
  };
}

async function writeJournal(filePath, payload) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await atomicWriteFile(filePath, `${JSON.stringify(payload, null, 2)}\n`);
}

export async function commandSkillsMigrationPlan(options, context) {
  const plan = await buildMigrationPlan(options);
  context.output(plan, options, (data) => {
    console.log(`Skills migration: ${data.current ? 'current' : 'planned'}`);
    console.log(`${data.surface}:${data.skillId} -> ${data.source}`);
    for (const action of data.actions) console.log(`- ${action.action}: ${action.path}`);
  });
  return plan;
}

export async function commandSkillsMigrationApply(options, context) {
  const plan = await buildMigrationPlan(options);
  if (plan.current) {
    const result = { ...plan, mode: 'current', transactionId: '', journalPath: '' };
    context.output(result, options, (data) => console.log(`Skills migration: ${data.mode}`));
    return result;
  }
  if (options.apply !== true) {
    const result = { ...plan, mode: 'dry-run', transactionId: '', journalPath: '' };
    context.output(result, options, (data) => console.log(`Skills migration: ${data.mode}`));
    return result;
  }
  const transactionId = `skill-migration-${Date.now()}-${crypto.randomUUID()}`;
  const journalPath = path.join(transactionRoot(options), `${transactionId}.json`);
  const target = plan.target;
  const source = plan.source;
  const backup = path.join(plan.targetRoot, '.devrules-backups', transactionId, path.basename(target));
  const temporaryLink = path.join(plan.targetRoot, `.devrules-link-${transactionId}`);
  const journal = {
    schemaVersion: 1,
    transactionId,
    deviceId: options.deviceId || currentDeviceId(),
    createdAt: nowIso(),
    updatedAt: nowIso(),
    state: 'planned',
    skillId: plan.skillId,
    surface: plan.surface,
    source,
    sourceRealPath: plan.sourceRealPath,
    target,
    backup: plan.targetExists ? normalizeRel(backup) : '',
    targetExisted: plan.targetExists,
  };
  await writeJournal(journalPath, journal);
  try {
    await fs.mkdir(plan.targetRoot, { recursive: true });
    if (plan.targetExists) {
      await fs.mkdir(path.dirname(backup), { recursive: true });
      await fs.rename(target, backup);
      journal.state = 'backed-up';
      journal.updatedAt = nowIso();
      await writeJournal(journalPath, journal);
    }
    const linkTarget = process.platform === 'win32'
      ? source
      : path.relative(plan.targetRoot, source);
    await fs.symlink(linkTarget, temporaryLink, process.platform === 'win32' ? 'junction' : 'dir');
    await fs.rename(temporaryLink, target);
    journal.state = 'complete';
    journal.updatedAt = nowIso();
    await writeJournal(journalPath, journal);
  } catch (error) {
    await fs.unlink(temporaryLink).catch(() => {});
    journal.state = 'interrupted';
    journal.updatedAt = nowIso();
    journal.error = error.message;
    await writeJournal(journalPath, journal);
    throw new Error(`Skill migration interrupted; recover with transaction ${transactionId}: ${error.message}`);
  }
  const result = {
    ...plan,
    mode: 'applied',
    transactionId,
    journalPath: normalizeRel(journalPath),
    backup: journal.backup,
  };
  context.output(result, options, (data) => {
    console.log(`Skills migration: ${data.mode}`);
    console.log(`Transaction: ${data.transactionId}`);
  });
  return result;
}

export async function commandSkillsMigrationRecover(options, context) {
  const transactionId = String(options.transaction || '').trim();
  if (!/^skill-migration-[a-zA-Z0-9-]+$/.test(transactionId)) {
    throw new Error('skills migrate recover requires --transaction <skill-migration-id>');
  }
  const journalPath = path.join(transactionRoot(options), `${transactionId}.json`);
  const journal = JSON.parse(await fs.readFile(journalPath, 'utf8'));
  if (journal.transactionId !== transactionId || journal.schemaVersion !== 1) {
    throw new Error(`Invalid skill migration journal: ${journalPath}`);
  }
  const maintained = await readMaintainedSkillsBundle(options);
  if (maintained.ids.has(journal.skillId)) {
    throw new Error(`Cannot recover a local authority symlink for bundle-maintained Skill ${journal.skillId}; use the bundle authority workflow`);
  }
  if (journal.state === 'recovered') {
    const result = { schemaVersion: 1, mode: 'current', transactionId, journalPath: normalizeRel(journalPath) };
    context.output(result, options, (data) => console.log(`Skills migration recovery: ${data.mode}`));
    return result;
  }
  const actions = [
    { action: 'remove-managed-link', path: journal.target },
    ...(journal.targetExisted ? [{ action: 'restore-backup', path: journal.backup, target: journal.target }] : []),
  ];
  if (options.apply !== true) {
    const result = { schemaVersion: 1, mode: 'dry-run', transactionId, journalPath: normalizeRel(journalPath), actions };
    context.output(result, options, (data) => console.log(`Skills migration recovery: ${data.mode}`));
    return result;
  }
  if (await lexists(journal.target)) {
    const stat = await fs.lstat(journal.target);
    if (!stat.isSymbolicLink()) throw new Error(`Recovery refuses to replace a non-symlink target: ${journal.target}`);
    const realPath = await fs.realpath(journal.target).catch(() => '');
    if (normalizeRel(realPath) !== journal.sourceRealPath) {
      throw new Error(`Recovery refuses to remove a link that no longer resolves to the journal source: ${journal.target}`);
    }
    await fs.unlink(journal.target);
  }
  if (journal.targetExisted) {
    if (!(await lexists(journal.backup))) throw new Error(`Migration backup is missing: ${journal.backup}`);
    await fs.mkdir(path.dirname(journal.target), { recursive: true });
    await fs.rename(journal.backup, journal.target);
  }
  journal.state = 'recovered';
  journal.updatedAt = nowIso();
  delete journal.error;
  await writeJournal(journalPath, journal);
  const result = {
    schemaVersion: 1,
    mode: 'applied',
    transactionId,
    journalPath: normalizeRel(journalPath),
    actions,
  };
  context.output(result, options, (data) => console.log(`Skills migration recovery: ${data.mode}`));
  return result;
}
