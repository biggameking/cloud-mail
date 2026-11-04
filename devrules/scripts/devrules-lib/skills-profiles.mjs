import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { movePathAcrossDevices } from './cross-device-move.mjs';
import { currentDeviceId } from './device-registry.mjs';
import { normalizeRel, nowIso, writeText } from './fs-actions.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';
import { reconcileSkillProfileSurface } from './skills-profile-surfaces.mjs';
import {
  collectSkillsInventory,
  defaultSkillRoots,
  resolveSkillsLocation,
} from './skills-inventory.mjs';
import {
  buildSkillsManifestAudit,
  readSkillsManifest,
} from './skills-manifest.mjs';
import { authoritySymlinks } from './skills-authority.mjs';
import { readVerifiedMaintainedSkillsBundle } from './skills-bundle-source.mjs';
import {
  DEFAULT_SKILL_PROFILE_MIGRATIONS,
  DEFAULT_SKILL_PROFILE_SEEDS,
} from './skills-profile-defaults.mjs';
import { buildSkillsProfileAudit, buildSkillsProfileStatus } from './skills-profile-audit.mjs';
import {
  compareProfileText as compareText,
  DEFAULT_SKILL_PROFILE_SURFACES as DEFAULT_SURFACES,
  parseProfileCsv as parseCsv,
  readProfileJsonOptional as readJsonOptional,
  readSkillsProfiles as readProfiles,
  requireProfileName,
  resolveProfileSkills,
  skillsProfilePath as profilePath,
  skillsProfileStatePath as profileStatePath,
  uniqueProfileValues as uniqueSorted,
  validateSkillsProfiles as validateProfiles,
} from './skills-profile-core.mjs';

const MANAGED_GROK_START = '# DEVRULES:SKILLS-PROFILE-START';
const MANAGED_GROK_END = '# DEVRULES:SKILLS-PROFILE-END';

async function emptyDirectoryTree(directory) {
  const stat = await fs.lstat(directory).catch(() => null);
  if (!stat?.isDirectory() || stat.isSymbolicLink()) return false;
  for (const child of await fs.readdir(directory)) {
    if (!(await emptyDirectoryTree(path.join(directory, child)))) return false;
  }
  return true;
}

function profileMigrationsStatePath(authorityRoot, options = {}) {
  const env = options.env || process.env;
  return path.resolve(
    options.profileMigrationsStatePath
      || env.DEVRULES_SKILLS_PROFILE_MIGRATIONS_STATE
      || path.join(authorityRoot, '.devrules', 'profile-migrations.json'),
  );
}

function validProfileMigrationsState(value) {
  if (!value) return { schemaVersion: 1, applied: [] };
  if (value.schemaVersion !== 1 || !Array.isArray(value.applied)) {
    throw new Error('Skill profile migrations state must use schemaVersion 1 with an applied array');
  }
  const ids = new Set();
  const applied = value.applied.map((entry) => {
    if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || !entry.id) {
      throw new Error('Skill profile migrations state contains an invalid entry');
    }
    if (ids.has(entry.id)) throw new Error(`Duplicate Skill profile migration state: ${entry.id}`);
    ids.add(entry.id);
    return {
      id: entry.id,
      appliedAt: String(entry.appliedAt || ''),
      appliedBy: String(entry.appliedBy || ''),
      profiles: uniqueSorted(entry.profiles || []),
      skippedProfiles: uniqueSorted(entry.skippedProfiles || []),
      skills: uniqueSorted(entry.skills || []),
    };
  });
  return { schemaVersion: 1, applied };
}

function seededProfiles(available) {
  return DEFAULT_SKILL_PROFILE_SEEDS.map((profile) => ({
    ...profile,
    extends: profile.name === 'core' ? [] : ['core'],
    skills: profile.skills.filter((skill) => available.has(skill)),
  })).filter((profile) => profile.skills.length || profile.name === 'core');
}

function profileMigrationPlan(existingProfiles, state, available, options = {}) {
  const profiles = existingProfiles.map((profile) => ({
    ...profile,
    extends: [...profile.extends],
    skills: [...profile.skills],
  }));
  const byName = new Map(profiles.map((profile) => [profile.name, profile]));
  const applied = [...state.applied];
  const appliedIds = new Set(applied.map((entry) => entry.id));
  const changedProfiles = new Set();
  const pending = [];
  for (const migration of DEFAULT_SKILL_PROFILE_MIGRATIONS) {
    if (appliedIds.has(migration.id)) continue;
    const unavailable = migration.skills.filter((skill) => !available.has(skill));
    if (unavailable.length) {
      pending.push({ id: migration.id, reason: 'required Skill is not sealed', skills: unavailable });
      continue;
    }
    const touched = [];
    const skipped = [];
    for (const profileName of migration.profiles) {
      const profile = byName.get(profileName);
      if (!profile) {
        skipped.push(profileName);
        continue;
      }
      const nextSkills = uniqueSorted([...profile.skills, ...migration.skills]);
      if (JSON.stringify(nextSkills) !== JSON.stringify(profile.skills)) {
        profile.skills = nextSkills;
        changedProfiles.add(profileName);
      }
      touched.push(profileName);
    }
    applied.push({
      id: migration.id,
      appliedAt: nowIso(),
      appliedBy: options.deviceId || currentDeviceId(),
      profiles: touched,
      skippedProfiles: skipped,
      skills: migration.skills,
    });
    appliedIds.add(migration.id);
  }
  return {
    profiles: profiles.sort((left, right) => compareText(left.name, right.name)),
    state: { schemaVersion: 1, applied },
    changedProfiles: [...changedProfiles].sort(compareText),
    pending,
  };
}

export async function reconcileDefaultSkillProfiles(options = {}) {
  const audit = await buildSkillsManifestAudit(options);
  if (!audit.manifest || audit.issues.length) {
    throw new Error('Authority manifest must be sealed and current before default Skill profile reconciliation');
  }
  const authorityRoot = audit.authorityRoot;
  const profileFile = profilePath(authorityRoot);
  const migrationStateFile = profileMigrationsStatePath(authorityRoot, options);
  const available = new Set((await readSkillsManifest(authorityRoot)).manifest.skills.map((skill) => skill.skillId));
  const existing = await readProfiles(authorityRoot);
  const state = validProfileMigrationsState(await readJsonOptional(migrationStateFile));
  const initialProfiles = existing?.profiles || seededProfiles(available);
  const planned = profileMigrationPlan(initialProfiles, state, available, options);
  const profilesPayload = { schemaVersion: 1, profiles: planned.profiles };
  validateProfiles(profilesPayload, profileFile);
  const profilesText = `${JSON.stringify(profilesPayload, null, 2)}\n`;
  const stateText = `${JSON.stringify(planned.state, null, 2)}\n`;
  const existingProfilesText = await fs.readFile(profileFile, 'utf8').catch((error) => (error.code === 'ENOENT' ? null : Promise.reject(error)));
  const existingStateText = await fs.readFile(migrationStateFile, 'utf8').catch((error) => (error.code === 'ENOENT' ? null : Promise.reject(error)));
  const profilesChanged = existingProfilesText !== profilesText;
  const stateChanged = existingStateText !== stateText;
  const actions = [];
  if (!profilesChanged && !stateChanged) {
    return {
      schemaVersion: 1,
      mode: 'current',
      authorityRoot,
      profiles: planned.profiles,
      changedProfiles: [],
      pending: planned.pending,
      actions,
    };
  }
  if (options.apply !== true) {
    if (profilesChanged) await writeText(profileFile, profilesText, false, actions, 'apply additive default Skill profile migrations');
    if (stateChanged) await writeText(migrationStateFile, stateText, false, actions, 'record applied default Skill profile migrations');
    return {
      schemaVersion: 1,
      mode: 'dry-run',
      authorityRoot,
      profiles: planned.profiles,
      changedProfiles: planned.changedProfiles,
      pending: planned.pending,
      actions,
    };
  }
  const lockPath = path.join(authorityRoot, '.devrules', 'profile-migrations.lock');
  await withFileLock(lockPath, async () => {
    const freshProfilesText = await fs.readFile(profileFile, 'utf8').catch((error) => (error.code === 'ENOENT' ? null : Promise.reject(error)));
    const freshStateText = await fs.readFile(migrationStateFile, 'utf8').catch((error) => (error.code === 'ENOENT' ? null : Promise.reject(error)));
    if (freshProfilesText !== existingProfilesText || freshStateText !== existingStateText) {
      throw new Error('Skill profile definitions changed during migration; no concurrent external-sync bytes were overwritten');
    }
    if (profilesChanged) await writeText(profileFile, profilesText, true, actions, 'apply additive default Skill profile migrations');
    if (stateChanged) await writeText(migrationStateFile, stateText, true, actions, 'record applied default Skill profile migrations');
  });
  const verifiedProfiles = await fs.readFile(profileFile, 'utf8');
  const verifiedState = await fs.readFile(migrationStateFile, 'utf8');
  if (verifiedProfiles !== profilesText || verifiedState !== stateText) {
    throw new Error('Skill profile migration could not verify its exact post-write bytes');
  }
  return {
    schemaVersion: 1,
    mode: 'applied',
    authorityRoot,
    profiles: planned.profiles,
    changedProfiles: planned.changedProfiles,
    pending: planned.pending,
    actions,
  };
}


export async function commandSkillsProfileInit(options, context) {
  const result = await reconcileDefaultSkillProfiles(options);
  context.output(result, options, (data) => console.log(`Skills profiles: ${data.mode} (${data.profiles.length})`));
  return result;
}

export async function commandSkillsProfileDefine(options, context) {
  const authorityRoot = resolveSkillsLocation(options).authorityRoot;
  const existing = await readProfiles(authorityRoot) || { schemaVersion: 1, profiles: [] };
  const name = requireProfileName(options.name);
  const skills = parseCsv(options.skills);
  if (!skills.length) throw new Error('skills profile define requires --skills <id,id>');
  const known = new Set((await readSkillsManifest(authorityRoot)).manifest.skills.map((skill) => skill.skillId));
  const unknown = skills.filter((skill) => !known.has(skill));
  if (unknown.length) throw new Error(`Profile contains skills outside the sealed authority: ${unknown.join(', ')}`);
  const next = {
    name,
    description: String(options.description || ''),
    extends: parseCsv(options.extends),
    skills,
  };
  const profiles = [...existing.profiles.filter((profile) => profile.name !== name), next]
    .sort((a, b) => compareText(a.name, b.name));
  validateProfiles({ schemaVersion: 1, profiles }, profilePath(authorityRoot));
  const actions = [];
  await writeText(
    profilePath(authorityRoot),
    `${JSON.stringify({ schemaVersion: 1, profiles }, null, 2)}\n`,
    options.apply === true,
    actions,
    `define synced skill profile ${name}`,
  );
  const result = {
    schemaVersion: 1,
    mode: options.apply === true ? 'applied' : 'dry-run',
    authorityRoot: normalizeRel(authorityRoot),
    profile: next,
    actions,
  };
  context.output(result, options, (data) => console.log(`Skills profile ${data.profile.name}: ${data.mode}`));
  return result;
}

function removeManagedGrokBlock(content) {
  const pattern = new RegExp(`\\n?${MANAGED_GROK_START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${MANAGED_GROK_END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n?`, 'g');
  return String(content || '').replace(pattern, '\n').trimEnd();
}

function nextGrokConfig(content, disabledSkills) {
  const base = removeManagedGrokBlock(content);
  if (/^\s*\[skills\]\s*$/m.test(base)) {
    throw new Error('Existing unmanaged [skills] table in Grok config requires manual reconciliation');
  }
  const block = [
    MANAGED_GROK_START,
    '[skills]',
    `disabled = ${JSON.stringify(disabledSkills)}`,
    MANAGED_GROK_END,
  ].join('\n');
  return `${base}${base ? '\n\n' : ''}${block}\n`;
}

async function updateClaudeSettings(home, selected, allSkills, blockedSkills, previousOverrides, apply) {
  const settingsPath = path.join(home, '.claude', 'settings.json');
  const current = await readJsonOptional(settingsPath) || {};
  const overrides = { ...(current.skillOverrides || {}) };
  const selectedSet = new Set(selected);
  const blockedSet = new Set(blockedSkills);
  for (const skill of allSkills) {
    if (selectedSet.has(skill)) {
      if (['off', 'user-invocable-only'].includes(overrides[skill])) delete overrides[skill];
    } else {
      overrides[skill] = blockedSet.has(skill) ? 'off' : 'user-invocable-only';
    }
  }
  const next = { ...current, skillOverrides: overrides };
  if (apply) {
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await atomicWriteFile(settingsPath, `${JSON.stringify(next, null, 2)}\n`);
  }
  return {
    path: normalizeRel(settingsPath),
    previousOverrides: previousOverrides || current.skillOverrides || {},
    automaticDisabledCount: allSkills.length - selected.length,
  };
}

export async function commandSkillsProfileActivate(options, context) {
  const names = parseCsv(options.profiles || options.profile);
  if (!names.length) throw new Error('skills profile activate requires --profiles <name,name>');
  const audit = await buildSkillsManifestAudit(options);
  if (!audit.manifest || audit.issues.length) {
    throw new Error('Authority manifest must be sealed and current before profile activation');
  }
  const symlinks = await authoritySymlinks(options);
  if (symlinks.length) {
    throw new Error(`Authority contains ${symlinks.length} outward skill symlink(s); run skills authority materialize --apply, then reseal`);
  }
  const authorityBackupContaminants = [
    path.join(audit.authorityRoot, '.devrules', 'backups'),
    path.join(audit.authorityRoot, '.claude', 'backups'),
  ];
  for (const contaminant of authorityBackupContaminants) {
    if (await fs.lstat(contaminant).then(() => true).catch(() => false)) {
      throw new Error('Authority backups remain inside the skill discovery tree; run skills authority relocate-backups --apply');
    }
  }
  const profilesFile = await readProfiles(audit.authorityRoot);
  if (!profilesFile) throw new Error('Skills profiles are not initialized');
  const legacyBackupRoots = defaultSkillRoots(options)
    .filter((rootInfo) => DEFAULT_SURFACES.includes(rootInfo.surface))
    .map((rootInfo) => path.join(rootInfo.root, '.devrules-backups'));
  const existingLegacyBackupRoots = [];
  for (const legacyRoot of legacyBackupRoots) {
    if (await fs.lstat(legacyRoot).then(() => true).catch(() => false)) {
      existingLegacyBackupRoots.push(legacyRoot);
    }
  }
  if (existingLegacyBackupRoots.length) {
    throw new Error(
      `Legacy profile backups remain inside Agent discovery roots; run skills profile relocate-backups --apply (${existingLegacyBackupRoots.length} root(s))`,
    );
  }
  const requested = names.map(requireProfileName);
  const selected = resolveProfileSkills(profilesFile.profiles, requested);
  const maintained = await readVerifiedMaintainedSkillsBundle(options);
  const bundleSelected = selected.filter((skillId) => maintained.ids.has(skillId));
  const manifest = (await readSkillsManifest(audit.authorityRoot)).manifest;
  const manifestById = new Map(manifest.skills.map((skill) => [skill.skillId, skill]));
  const allBlockedSkills = manifest.skills.filter((skill) => skill.trust.status === 'blocked').map((skill) => skill.skillId);
  const missing = selected.filter((skill) => !manifestById.has(skill));
  if (missing.length) throw new Error(`Profiles reference missing authority skills: ${missing.join(', ')}`);
  const blocked = selected.filter((skill) => manifestById.get(skill).trust.status === 'blocked');
  if (blocked.length) throw new Error(`Profiles contain blocked skills: ${blocked.join(', ')}`);
  const inventory = await collectSkillsInventory(options);
  const authorityDefinitions = inventory.definitions.filter((definition) => definition.authority);
  const authorityById = new Map(authorityDefinitions.map((definition) => [definition.skillId, definition]));
  // Bundle-maintained copies have their own authority, drift detection, and
  // projection state. Profiles may select them for routing/host overrides, but
  // must never replace those copies with profile-owned symlinks or backups.
  const profileManagedAuthorityById = new Map(
    [...authorityById].filter(([skillId]) => !maintained.ids.has(skillId)),
  );
  const allSkills = uniqueSorted(manifest.skills.map((skill) => skill.skillId));
  const selectedSet = new Set(selected);
  const statePath = profileStatePath(options);
  const previousState = await readJsonOptional(statePath);
  const transactionId = previousState?.transactionId || `skill-profile-${Date.now()}-${crypto.randomUUID()}`;
  const state = previousState || {
    schemaVersion: 1,
    transactionId,
    deviceId: options.deviceId || currentDeviceId(),
    createdAt: nowIso(),
    previousClaudeOverrides: null,
    previousGrokConfig: null,
    managedTargets: {},
    originalBackups: {},
    pendingOriginalBackups: {},
  };
  const home = process.env.USERPROFILE || process.env.HOME || os.homedir();
  const claudePlan = await updateClaudeSettings(
    home,
    selected,
    allSkills,
    allBlockedSkills,
    state.previousClaudeOverrides,
    false,
  );
  if (state.previousClaudeOverrides === null) state.previousClaudeOverrides = claudePlan.previousOverrides;
  const grokPath = path.join(home, '.grok', 'config.toml');
  const grokCurrent = await fs.readFile(grokPath, 'utf8').catch((error) => (error.code === 'ENOENT' ? '' : Promise.reject(error)));
  if (state.previousGrokConfig === null) state.previousGrokConfig = grokCurrent;
  state.phase = 'applying';
  state.activeProfiles = requested;
  state.activeSkills = selected;
  state.reviewSkills = selected.filter((skill) => manifestById.get(skill).trust.status === 'review');
  state.updatedAt = nowIso();
  const checkpoint = async () => {
    if (options.apply !== true) return;
    await fs.mkdir(path.dirname(statePath), { recursive: true });
    await atomicWriteFile(statePath, `${JSON.stringify(state, null, 2)}\n`);
  };
  await checkpoint();
  const claude = await updateClaudeSettings(
    home,
    selected,
    allSkills,
    allBlockedSkills,
    state.previousClaudeOverrides,
    options.apply === true,
  );
  const roots = defaultSkillRoots(options).filter((rootInfo) => DEFAULT_SURFACES.includes(rootInfo.surface));
  const surfaceResults = [];
  for (const rootInfo of roots) {
    const discoveredBySkill = new Map();
    for (const definition of inventory.definitions.filter((item) => item.surface === rootInfo.surface)) {
      if (!discoveredBySkill.has(definition.skillId)) discoveredBySkill.set(definition.skillId, []);
      discoveredBySkill.get(definition.skillId).push(definition);
    }
    const reconciled = await reconcileSkillProfileSurface({
      rootInfo,
      authorityById: profileManagedAuthorityById,
      discoveredBySkill,
      selectedSet,
      state,
      transactionId,
      apply: options.apply === true,
      checkpoint,
    });
    state.managedTargets = reconciled.managedTargets;
    state.originalBackups = reconciled.originalBackups;
    state.pendingOriginalBackups = reconciled.pendingOriginalBackups;
    await checkpoint();
    surfaceResults.push({ surface: rootInfo.surface, root: normalizeRel(rootInfo.root), actions: reconciled.actions });
  }
  // Drop managed targets that belong to a surface root that is no longer part
  // of the resolved surface set (for example a previously used `.agents/skills`
  // root that was redirected via DEVRULES_SKILLS_AGENTS_ROOT). State-only
  // cleanup: the file-system entries (symlinks or foreign directories) are
  // never touched here.
  const activeSurfaceRoots = new Set(roots.map((rootInfo) => normalizeRel(path.resolve(rootInfo.root))));
  for (const target of Object.keys(state.managedTargets || {})) {
    const targetRoot = normalizeRel(path.dirname(target));
    if (!activeSurfaceRoots.has(targetRoot)) {
      delete state.managedTargets[target];
      surfaceResults.push({ surface: 'orphan-cleanup', root: normalizeRel(target), actions: [{ action: 'drop-stale-managed-target', path: target }] });
    }
  }
  const grokNext = nextGrokConfig(grokCurrent, allSkills.filter((skill) => !selectedSet.has(skill)));
  if (Object.keys(state.pendingOriginalBackups || {}).length) {
    throw new Error('Skill profile activation has unresolved pending original backups');
  }
  if (options.apply === true) {
    await fs.mkdir(path.dirname(grokPath), { recursive: true });
    await atomicWriteFile(grokPath, grokNext);
  }
  state.phase = 'active';
  state.updatedAt = nowIso();
  const actions = [
    { action: 'update-claude-overrides', path: claude.path, automaticDisabledCount: claude.automaticDisabledCount },
    ...surfaceResults.flatMap((surface) => surface.actions),
    { action: 'update-grok-disabled', path: normalizeRel(grokPath), disabledCount: allSkills.length - selected.length },
  ];
  if (options.apply === true) {
    await checkpoint();
  }
  const result = {
    schemaVersion: 1,
    mode: options.apply === true ? 'applied' : 'dry-run',
    authorityRoot: audit.authorityRoot,
    profiles: requested,
    activeSkills: selected,
    bundleManagedSkills: uniqueSorted(bundleSelected),
    reviewSkills: state.reviewSkills,
    statePath: normalizeRel(statePath),
    surfaces: surfaceResults,
    actions,
  };
  context.output(result, options, (data) => {
    console.log(`Skills profile activation: ${data.mode}`);
    console.log(`Profiles: ${data.profiles.join(', ')}; active skills: ${data.activeSkills.length}; review: ${data.reviewSkills.length}`);
  });
  return result;
}

export async function resolveNamedSkillProfiles(names, options = {}) {
  const authorityRoot = resolveSkillsLocation(options).authorityRoot;
  const profiles = await readProfiles(authorityRoot);
  if (!profiles) throw new Error('Skills profiles are not initialized');
  return resolveProfileSkills(profiles.profiles, names.map(requireProfileName));
}

export { buildSkillsProfileAudit, buildSkillsProfileStatus };

export async function commandSkillsProfileStatus(options, context) {
  const result = await buildSkillsProfileStatus(options);
  context.output(result, options, (data) => {
    console.log(`Skills profiles: ${data.status}`);
    console.log(`Active: ${data.activeProfiles.join(', ') || 'none'}; skills: ${data.activeSkills.length}`);
  });
  return result;
}

export async function commandSkillsProfileAudit(options, context) {
  const result = await buildSkillsProfileAudit(options);
  context.output(result, options, (data) => {
    console.log(`Skills profile audit: ${data.status}`);
    console.log(`Projection targets: ${data.projection.expectedTargetCount}; issues: ${data.projection.issueCount}`);
    for (const issue of data.issues) console.log(`- ${issue.code}: ${issue.path} (${issue.message})`);
    for (const warning of data.warnings) console.log(`- WARN ${warning.code}: ${warning.path} (${warning.message})`);
    if (data.remediation) console.log(`Repair: ${data.remediation}`);
  });
  return result;
}

export async function commandSkillsProfileReconcile(options, context) {
  const state = await readJsonOptional(profileStatePath(options));
  if (!state) throw new Error('skills profile reconcile requires an active profile state');
  const profiles = parseCsv(options.profiles || state.activeProfiles?.join(','));
  if (!profiles.length) throw new Error('skills profile reconcile requires active profiles or --profiles <name,name>');
  return commandSkillsProfileActivate({ ...options, profiles: profiles.join(',') }, context);
}

export async function commandSkillsProfileDeactivate(options, context) {
  const statePath = profileStatePath(options);
  const state = await readJsonOptional(statePath);
  if (!state) {
    const result = { schemaVersion: 1, mode: 'current', actions: [] };
    context.output(result, options, (data) => console.log(`Skills profile deactivation: ${data.mode}`));
    return result;
  }
  const actions = [];
  const managedTargets = new Set(Object.keys(state.managedTargets || {}));
  for (const [target, item] of Object.entries(state.managedTargets || {})) {
    if (await fs.lstat(target).then(() => true).catch(() => false)) {
      const stat = await fs.lstat(target);
      if (!stat.isSymbolicLink()) throw new Error(`Profile deactivation refuses non-symlink managed target: ${target}`);
      const realPath = await fs.realpath(target).catch(() => '');
      const sourceRealPath = await fs.realpath(item.source).catch(() => '');
      if (!realPath || realPath !== sourceRealPath) throw new Error(`Profile deactivation refuses changed managed link: ${target}`);
      if (options.apply === true) await fs.unlink(target);
      actions.push({ action: 'remove-managed-link', path: target });
    }
  }
  const originalBackups = { ...(state.originalBackups || {}) };
  for (const [target, pending] of Object.entries(state.pendingOriginalBackups || {})) {
    if (!pending || typeof pending !== 'object' || typeof pending.backup !== 'string') {
      throw new Error(`Invalid pending profile backup state: ${target}`);
    }
    if (!originalBackups[target]) originalBackups[target] = pending.backup;
  }
  const backupEntries = Object.entries(originalBackups)
    .sort(([left], [right]) => path.resolve(left).split(path.sep).length - path.resolve(right).split(path.sep).length);
  for (const [target, backup] of backupEntries) {
    const backupExists = await fs.lstat(backup).then(() => true).catch(() => false);
    if (!backupExists) {
      if (await fs.lstat(target).then(() => true).catch(() => false)) {
        actions.push({ action: 'skip-unmoved-original', path: target });
        continue;
      }
      throw new Error(`Profile original backup is missing: ${backup}`);
    }
    let targetExists = await fs.lstat(target).then(() => true).catch(() => false);
    if (targetExists && options.apply === true) {
      const emptyDirectory = await emptyDirectoryTree(target);
      if (emptyDirectory) {
        await fs.rm(target, { recursive: true });
        targetExists = false;
      }
    }
    if (
      targetExists
      && !(options.apply !== true && managedTargets.has(target))
    ) {
      const containsNestedBackup = backupEntries.some(([candidateTarget]) => {
        if (candidateTarget === target) return false;
        const relative = path.relative(target, candidateTarget);
        return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
      });
      if (containsNestedBackup) {
        actions.push({ action: 'skip-unmoved-backup-container', path: target, backup });
        continue;
      }
      throw new Error(`Profile deactivation target is occupied: ${target}`);
    }
    if (options.apply === true) {
      await fs.mkdir(path.dirname(target), { recursive: true });
      await (options.movePath || movePathAcrossDevices)(backup, target);
    }
    actions.push({ action: 'restore-original', path: backup, target });
  }
  const home = process.env.USERPROFILE || process.env.HOME || os.homedir();
  const claudePath = path.join(home, '.claude', 'settings.json');
  const claudeCurrent = await readJsonOptional(claudePath) || {};
  const claudeNext = { ...claudeCurrent, skillOverrides: state.previousClaudeOverrides || {} };
  if (options.apply === true) await atomicWriteFile(claudePath, `${JSON.stringify(claudeNext, null, 2)}\n`);
  actions.push({ action: 'restore-claude-overrides', path: normalizeRel(claudePath) });
  const grokPath = path.join(home, '.grok', 'config.toml');
  if (options.apply === true) {
    await fs.mkdir(path.dirname(grokPath), { recursive: true });
    await atomicWriteFile(grokPath, state.previousGrokConfig || '');
  }
  actions.push({ action: 'restore-grok-config', path: normalizeRel(grokPath) });
  if (options.apply === true) await fs.unlink(statePath);
  const result = {
    schemaVersion: 1,
    mode: options.apply === true ? 'applied' : 'dry-run',
    actions,
  };
  context.output(result, options, (data) => console.log(`Skills profile deactivation: ${data.mode}`));
  return result;
}
