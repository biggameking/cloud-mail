import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { compileModuleCatalog } from './modules/catalog.mjs';
import {
  managedSkillManifestFromCatalog,
  renderManagedSkillManifest,
} from './modules/projection.mjs';
import { normalizeTemplateDelegatedSkillIds } from './skills-bundle-policy-contract.mjs';

const MANAGED_BY = 'devrules/global-managed-skills';
const MARKER_FILE = '.devrules-managed.json';
const MANIFEST_REL_PATH = path.join('templates', 'global-skills', 'manifest.json');
const SUPPORTED_SURFACES = new Set(['codex', 'cursor', 'claude-code', 'workbuddy']);

async function templateDelegatedSkillIds(templateRoot) {
  const policyPath = path.join(templateRoot, 'registry', 'skills-bundle-authority.json');
  const text = await readText(policyPath);
  if (!text) return new Set();
  let policy;
  try {
    policy = JSON.parse(text);
  } catch {
    throw new Error(`Skills bundle authority policy is not valid JSON: ${policyPath}`);
  }
  return new Set(normalizeTemplateDelegatedSkillIds(
    policy.templateDelegatedSkillIds,
    `Skills bundle authority policy ${policyPath}`,
  ));
}

async function readText(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return '';
    throw error;
  }
}

async function lstatIfPresent(filePath) {
  try {
    return await fs.lstat(filePath);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

async function assertNotSymlink(filePath) {
  const stat = await lstatIfPresent(filePath);
  if (stat?.isSymbolicLink()) {
    throw new Error(`Refusing to manage skill through a symbolic link: ${filePath}`);
  }
}

async function resolveSkillsRoot(home) {
  const nominalRoot = path.join(home, 'skills');
  const stat = await lstatIfPresent(nominalRoot);
  if (!stat?.isSymbolicLink()) return nominalRoot;
  const resolvedRoot = await fs.realpath(nominalRoot);
  const resolvedStat = await fs.stat(resolvedRoot);
  if (!resolvedStat.isDirectory() || path.resolve(resolvedRoot) === path.parse(resolvedRoot).root) {
    throw new Error(`Managed skill root link must resolve to a non-root directory: ${nominalRoot}`);
  }
  return resolvedRoot;
}

function digestFiles(files) {
  const hash = crypto.createHash('sha256');
  for (const file of files) {
    hash.update(file.relPath);
    hash.update('\0');
    hash.update(file.content);
    hash.update('\0');
  }
  return hash.digest('hex');
}

function digestText(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function parseSemver(value, label) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(value || ''));
  if (!match) throw new Error(`${label} must be a stable SemVer`);
  return match.slice(1).map(Number);
}

function compareSemver(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function assertSafeSegment(value, label) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(String(value || ''))) {
    throw new Error(`${label} must be a safe kebab-case identifier`);
  }
}

function assertSafeRelativePath(value, label) {
  const normalized = String(value || '').split('\\').join('/');
  if (!normalized
    || normalized.startsWith('/')
    || normalized.split('/').some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error(`${label} must be a safe relative path`);
  }
}

async function readJson(filePath, label) {
  const text = await readText(filePath);
  if (!text) throw new Error(`${label} is missing or empty: ${filePath}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} is not valid JSON: ${filePath}`);
  }
}

export async function readEnabledGlobalSkills(templateRoot, surface) {
  if (!SUPPORTED_SURFACES.has(surface)) throw new Error(`Unsupported managed skill surface: ${surface}`);
  const manifestPath = path.join(templateRoot, MANIFEST_REL_PATH);
  const [catalog, template, compatibilityManifest, delegatedSkillIds] = await Promise.all([
    compileModuleCatalog(templateRoot),
    readJson(path.join(templateRoot, 'template.json'), 'Template manifest'),
    readText(manifestPath),
    templateDelegatedSkillIds(templateRoot),
  ]);
  const manifest = managedSkillManifestFromCatalog(catalog);
  if (compatibilityManifest !== renderManagedSkillManifest(catalog)) {
    throw new Error(`Managed skill compatibility manifest is stale; run devrules module compile --apply: ${manifestPath}`);
  }
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.skills)) {
    throw new Error(`Managed skill manifest must use schemaVersion 1 with a skills array: ${manifestPath}`);
  }
  const currentVersion = parseSemver(template?.version, 'template.json version');
  const seen = new Set();
  const enabled = [];
  for (const skill of manifest.skills) {
    assertSafeSegment(skill?.id, 'Managed skill id');
    if (seen.has(skill.id)) throw new Error(`Managed skill id is duplicated: ${skill.id}`);
    seen.add(skill.id);
    if (typeof skill.defaultEnabled !== 'boolean') {
      throw new Error(`Managed skill ${skill.id} defaultEnabled must be boolean`);
    }
    if (delegatedSkillIds.has(skill.id) && skill.defaultEnabled) {
      throw new Error(`Bundle-delegated managed skill ${skill.id} must set defaultEnabled=false so the template installer cannot compete with its authority projection`);
    }
    const enabledSince = parseSemver(skill.enabledSince, `Managed skill ${skill.id} enabledSince`);
    if (!Array.isArray(skill.surfaces) || skill.surfaces.length === 0
      || skill.surfaces.some((entry) => !SUPPORTED_SURFACES.has(entry))) {
      throw new Error(`Managed skill ${skill.id} has invalid surfaces`);
    }
    if (!Array.isArray(skill.files) || skill.files.length === 0) {
      throw new Error(`Managed skill ${skill.id} must declare files`);
    }
    const uniqueFiles = new Set();
    for (const relPath of skill.files) {
      assertSafeRelativePath(relPath, `Managed skill ${skill.id} file`);
      if (uniqueFiles.has(relPath)) throw new Error(`Managed skill ${skill.id} duplicates file ${relPath}`);
      uniqueFiles.add(relPath);
    }
    for (const [relPath, digests] of Object.entries(skill.legacyFileDigests || {})) {
      if (!uniqueFiles.has(relPath)
        || !Array.isArray(digests)
        || digests.some((digest) => !/^[a-f0-9]{64}$/.test(String(digest)))) {
        throw new Error(`Managed skill ${skill.id} has invalid legacy digests for ${relPath}`);
      }
    }
    if (skill.defaultEnabled
      && skill.surfaces.includes(surface)
      && compareSemver(currentVersion, enabledSince) >= 0) {
      enabled.push(skill);
    }
  }
  const globalSkillsRoot = path.dirname(manifestPath);
  const assetIds = (await fs.readdir(globalSkillsRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const declaredIds = [...seen].sort();
  const undeclared = assetIds.filter((id) => !seen.has(id));
  const missing = declaredIds.filter((id) => !assetIds.includes(id));
  const unknownDelegations = [...delegatedSkillIds].filter((id) => !seen.has(id));
  if (undeclared.length > 0 || missing.length > 0) {
    throw new Error(`Managed skill manifest and asset directories differ: undeclared=${undeclared.join(',') || 'none'}; missing=${missing.join(',') || 'none'}`);
  }
  if (unknownDelegations.length > 0) {
    throw new Error(`Skills bundle authority delegates unknown template Skill(s): ${unknownDelegations.join(',')}`);
  }
  return enabled;
}

async function canonicalSkill(templateRoot, skill) {
  const sourceRoot = path.join(templateRoot, 'templates', 'global-skills', skill.id);
  const files = [];
  for (const relPath of skill.files) {
    const sourcePath = path.join(sourceRoot, relPath);
    const content = await readText(sourcePath);
    if (!content) throw new Error(`Managed skill asset is missing or empty: ${sourcePath}`);
    files.push({ relPath, content });
  }
  return { ...skill, files, digest: digestFiles(files) };
}

function markerText(skill) {
  return `${JSON.stringify({
    schemaVersion: 1,
    managedBy: MANAGED_BY,
    skillId: skill.id,
    enabledSince: skill.enabledSince,
    sourceDigest: skill.digest,
  }, null, 2)}\n`;
}

async function readMarker(markerPath) {
  const text = await readText(markerPath);
  if (!text) return { exists: false, valid: false, value: null, text: '' };
  try {
    const value = JSON.parse(text);
    return {
      exists: true,
      valid: value?.schemaVersion === 1
        && value?.managedBy === MANAGED_BY
        && typeof value?.skillId === 'string'
        && (value?.enabledSince === undefined || /^\d+\.\d+\.\d+$/.test(value.enabledSince))
        && typeof value?.sourceDigest === 'string',
      value,
      text,
    };
  } catch {
    return { exists: true, valid: false, value: null, text };
  }
}

async function inspectInstalledSkill(home, canonical) {
  const skillsRoot = await resolveSkillsRoot(home);
  const targetRoot = path.join(skillsRoot, canonical.id);
  const markerPath = path.join(targetRoot, MARKER_FILE);
  await assertNotSymlink(targetRoot);
  await assertNotSymlink(markerPath);
  const marker = await readMarker(markerPath);
  const installedFiles = [];
  for (const file of canonical.files) {
    const targetPath = path.join(targetRoot, file.relPath);
    await assertNotSymlink(targetPath);
    installedFiles.push({
      ...file,
      targetPath,
      installed: await readText(targetPath),
    });
  }
  return { targetRoot, markerPath, marker, files: installedFiles };
}

function assertOwnershipSafe(installed, canonical) {
  if (installed.marker.exists) {
    if (!installed.marker.valid || installed.marker.value.skillId !== canonical.id) {
      throw new Error(`Managed skill marker is invalid or belongs to another skill: ${installed.markerPath}`);
    }
    return;
  }
  const conflicts = installed.files.filter((file) => {
    if (!file.installed || file.installed === file.content) return false;
    const approvedLegacyDigests = canonical.legacyFileDigests?.[file.relPath] || [];
    return !approvedLegacyDigests.includes(digestText(file.installed));
  });
  if (conflicts.length > 0) {
    throw new Error(`Unmanaged skill conflicts with devrules asset: ${conflicts.map((file) => file.targetPath).join(', ')}`);
  }
}

export async function planGlobalManagedSkills(templateRoot, home, surface, actions) {
  for (const definition of await readEnabledGlobalSkills(templateRoot, surface)) {
    const canonical = await canonicalSkill(templateRoot, definition);
    const installed = await inspectInstalledSkill(home, canonical);
    assertOwnershipSafe(installed, canonical);
    for (const file of installed.files) {
      if (file.installed !== file.content) {
        actions.push({
          kind: file.installed ? 'update' : 'create',
          path: file.targetPath,
          content: file.content,
        });
      }
    }
    const expectedMarker = markerText(canonical);
    if (installed.marker.text !== expectedMarker) {
      actions.push({
        kind: installed.marker.exists ? 'update' : 'create',
        path: installed.markerPath,
        content: expectedMarker,
      });
    }
  }
}

export async function auditGlobalManagedSkills(templateRoot, home, surface) {
  const checks = [];
  for (const definition of await readEnabledGlobalSkills(templateRoot, surface)) {
    const canonical = await canonicalSkill(templateRoot, definition);
    const installed = await inspectInstalledSkill(home, canonical);
    const filesCurrent = installed.files.every((file) => file.installed === file.content);
    const markerCurrent = installed.marker.valid
      && installed.marker.value.skillId === canonical.id
      && installed.marker.value.enabledSince === canonical.enabledSince
      && installed.marker.value.sourceDigest === canonical.digest;
    checks.push({
      name: `${surface}-managed-skill-${canonical.id}`,
      ok: filesCurrent && markerCurrent,
      detail: installed.targetRoot,
    });
  }
  return checks;
}
