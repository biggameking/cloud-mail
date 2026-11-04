import fs from 'node:fs/promises';
import path from 'node:path';

import { normalizeRel } from './fs-actions.mjs';
import {
  collectSkillsInventory,
  defaultSkillRoots,
  resolveSkillsLocation,
} from './skills-inventory.mjs';
import {
  DEFAULT_SKILL_PROFILE_SURFACES,
  readProfileJsonOptional,
  readSkillsProfiles,
  requireProfileName,
  resolveProfileSkills,
  skillsProfilePath,
  skillsProfileStatePath,
  uniqueProfileValues,
} from './skills-profile-core.mjs';
import { readVerifiedMaintainedSkillsBundle } from './skills-bundle-source.mjs';

function sameValues(left, right) {
  return JSON.stringify(uniqueProfileValues(left)) === JSON.stringify(uniqueProfileValues(right));
}

async function pathState(filePath) {
  const stat = await fs.lstat(filePath).catch((error) => (error.code === 'ENOENT' ? null : Promise.reject(error)));
  if (!stat) return { exists: false, symbolicLink: false, realPath: '' };
  return {
    exists: true,
    symbolicLink: stat.isSymbolicLink(),
    realPath: await fs.realpath(filePath).catch(() => ''),
  };
}

export async function buildSkillsProfileStatus(options = {}) {
  const audit = await buildSkillsProfileAudit(options);
  return {
    schemaVersion: 1,
    authorityRoot: audit.authorityRoot,
    status: audit.status,
    profiles: audit.profiles,
    activeProfiles: audit.activeProfiles,
    activeSkills: audit.activeSkills,
    reviewSkills: audit.reviewSkills,
    statePath: audit.statePath,
    projection: audit.projection,
  };
}

export async function buildSkillsProfileAudit(options = {}) {
  const authorityRoot = resolveSkillsLocation(options).authorityRoot;
  const profiles = await readSkillsProfiles(authorityRoot);
  const statePath = skillsProfileStatePath(options);
  const state = await readProfileJsonOptional(statePath);
  const base = {
    schemaVersion: 1,
    authorityRoot: normalizeRel(authorityRoot),
    profiles: profiles?.profiles || [],
    activeProfiles: state?.activeProfiles || [],
    activeSkills: state?.activeSkills || [],
    reviewSkills: state?.reviewSkills || [],
    statePath: normalizeRel(statePath),
  };
  if (!state) {
    return {
      ...base,
      status: profiles ? 'inactive' : 'unconfigured',
      projection: { status: 'not-active', surfaceCount: 0, expectedTargetCount: 0, managedTargetCount: 0, backupCount: 0, issueCount: 0, warningCount: 0 },
      issues: [],
      warnings: [],
      remediation: null,
    };
  }

  const issues = [];
  const warnings = [];
  const addIssue = (code, target, message) => issues.push({ code, path: normalizeRel(target), message });
  const addWarning = (code, target, message) => warnings.push({ code, path: normalizeRel(target), message });
  if (state.schemaVersion !== 1) addIssue('PROFILE_STATE_SCHEMA', statePath, 'active profile state must use schemaVersion 1');
  if (state.phase !== 'active') addIssue('PROFILE_STATE_PHASE', statePath, `active profile state phase is ${state.phase || 'missing'}`);
  if (!profiles) {
    addIssue('PROFILE_DEFINITIONS_MISSING', skillsProfilePath(authorityRoot), 'active profile state has no synced profile definitions');
  } else {
    try {
      const expectedSkills = resolveProfileSkills(profiles.profiles, (state.activeProfiles || []).map(requireProfileName));
      if (!sameValues(expectedSkills, state.activeSkills || [])) {
        addIssue('PROFILE_SELECTION_DRIFT', statePath, 'active skill state no longer matches its profile definitions');
      }
    } catch (error) {
      addIssue('PROFILE_SELECTION_INVALID', statePath, error instanceof Error ? error.message : String(error));
    }
  }

  const roots = defaultSkillRoots(options).filter((rootInfo) => DEFAULT_SKILL_PROFILE_SURFACES.includes(rootInfo.surface));
  const inventory = await collectSkillsInventory(options);
  const maintained = await readVerifiedMaintainedSkillsBundle(options);
  const authorityById = new Map(
    inventory.definitions
      .filter((definition) => definition.authority)
      .map((definition) => [definition.skillId, definition]),
  );
  const definitionByPath = new Map(
    inventory.definitions.map((definition) => [normalizeRel(definition.discoveryPath), definition]),
  );
  const rootStates = new Map();
  for (const rootInfo of roots) rootStates.set(rootInfo.surface, await pathState(rootInfo.root));
  const expectedTargets = new Set();
  for (const skillId of uniqueProfileValues(state.activeSkills || [])) {
    const definition = authorityById.get(skillId);
    if (!definition) {
      addIssue('PROFILE_AUTHORITY_MISSING', authorityRoot, `active skill is missing from the authority: ${skillId}`);
      continue;
    }
    // Maintained bundle projections are audited by `skills bundle status` and
    // intentionally remain outside profile-owned symlink/backup state.
    if (maintained.ids.has(skillId)) continue;
    for (const rootInfo of roots) {
      const target = normalizeRel(path.join(rootInfo.root, skillId));
      expectedTargets.add(target);
      const managed = state.managedTargets?.[target];
      if (!managed) {
        addIssue('PROFILE_TARGET_UNTRACKED', target, `expected ${rootInfo.surface} projection is not tracked`);
        continue;
      }
      if (managed.skillId !== skillId || managed.surface !== rootInfo.surface) {
        addIssue('PROFILE_TARGET_METADATA', target, 'managed projection metadata does not match its surface and skill');
      }
      if (normalizeRel(managed.source) !== normalizeRel(definition.discoveryPath)) {
        addIssue('PROFILE_TARGET_SOURCE', target, 'managed projection source no longer matches the skill authority');
      }
      const inspected = await pathState(target);
      if (!inspected.exists) {
        addIssue('PROFILE_TARGET_MISSING', target, 'managed skill projection is missing');
      } else if (!inspected.symbolicLink) {
        const mirrored = rootStates.get(rootInfo.surface)?.symbolicLink
          && definitionByPath.get(target)?.digest === definition.digest;
        if (mirrored) {
          addWarning(
            'PROFILE_TARGET_EXTERNAL_MIRROR',
            target,
            'a symlinked external surface provides a byte-identical directory copy instead of the managed link',
          );
        } else {
          addIssue('PROFILE_TARGET_NOT_LINK', target, 'managed skill projection became a non-symlink');
        }
      } else {
        const sourceRealPath = await fs.realpath(definition.discoveryPath).catch(() => '');
        if (!sourceRealPath || inspected.realPath !== sourceRealPath) {
          addIssue('PROFILE_TARGET_WRONG_LINK', target, 'managed skill projection points outside its authority definition');
        }
      }
    }
  }
  for (const target of Object.keys(state.managedTargets || {})) {
    if (!expectedTargets.has(normalizeRel(target))) {
      addIssue('PROFILE_TARGET_STALE', target, 'managed target is no longer selected by the active profile');
    }
  }
  for (const [target, backup] of Object.entries(state.originalBackups || {})) {
    if (!(await pathState(backup)).exists) {
      addIssue('PROFILE_BACKUP_MISSING', backup, `original skill backup for ${normalizeRel(target)} is missing`);
    }
  }
  for (const [target, pending] of Object.entries(state.pendingOriginalBackups || {})) {
    addIssue(
      'PROFILE_BACKUP_PENDING',
      pending?.backup || target,
      `original skill backup for ${normalizeRel(target)} has not reached a completed state`,
    );
  }
  return {
    ...base,
    status: issues.length ? 'drifted' : 'active',
    projection: {
      status: issues.length ? 'drifted' : 'current',
      surfaceCount: roots.length,
      expectedTargetCount: expectedTargets.size,
      managedTargetCount: Object.keys(state.managedTargets || {}).length,
      backupCount: Object.keys(state.originalBackups || {}).length,
      pendingBackupCount: Object.keys(state.pendingOriginalBackups || {}).length,
      issueCount: issues.length,
      warningCount: warnings.length,
    },
    issues,
    warnings,
    remediation: issues.length
      ? `devrules skills profile reconcile${(state.activeProfiles || []).length ? ` --profiles ${state.activeProfiles.join(',')}` : ''} --apply --json`
      : null,
  };
}
