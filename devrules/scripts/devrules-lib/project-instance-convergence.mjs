import fs from 'node:fs/promises';
import path from 'node:path';

import {
  collectExistingReadmeAnchors,
  ensureReadmeAnchors,
  README_ANCHOR_SCHEMA_VERSION,
  README_ANCHOR_SKIP_DIRS,
  README_ANCHOR_SOURCE_EXTENSIONS,
} from './readme-anchors.mjs';
import {
  normalizeRel,
  pathExists,
  readText,
  writeText,
} from './fs-actions.mjs';
import { isNestedGitRepoDir } from './repo-discovery.mjs';
import {
  assertSafeProjectDirectory,
  normalizeProjectRelativePath,
  projectInstancePathError,
  readProjectInstanceManifest,
} from './project-instance-manifest.mjs';

export const PROJECT_INSTANCE_CONVERGENCE_SCHEMA_VERSION = 1;

const STRONG_SEMANTIC_DIRECTORY = /^(?:api|auth|authentication|account|accounts|billing|checkout|core|data|domain|features?|infrastructure|integrations?|jobs?|migrations?|modules?|native|payments?|persistence|services?|storage|sync)$/i;
const SEMANTIC_MANIFEST_FILES = new Set([
  'package.json', 'Cargo.toml', 'pyproject.toml', 'go.mod', 'pom.xml',
  'build.gradle', 'build.gradle.kts', 'Package.swift',
]);
const SEMANTIC_PUBLIC_ENTRY_FILES = new Set([
  'index.ts', 'index.tsx', 'index.js', 'index.jsx', 'lib.rs', 'mod.rs',
]);

async function containsAnchorSource(dirPath, depth = 1) {
  if (depth < 0) return false;
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (entry.isFile() && README_ANCHOR_SOURCE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) return true;
    if (entry.isDirectory() && !README_ANCHOR_SKIP_DIRS.has(entry.name)) {
      const childPath = path.join(dirPath, entry.name);
      if (await isNestedGitRepoDir(childPath)) continue;
      if (await containsAnchorSource(childPath, depth - 1)) return true;
    }
  }
  return false;
}

async function discoverStrongSemanticModules(repoPath, sourceRoots, config, profile, options = {}) {
  const maxDepth = Math.max(1, Math.min(3, Number(options.semanticDiscoveryDepth || 3)));
  const configuredPerRoot = Number(config?.detection?.semanticModules?.maxAutomaticPerSourceRoot || 12);
  const perRootLimit = Math.max(1, Math.min(24, Number(options.maxSemanticPerSourceRoot || configuredPerRoot || 12)));
  const ignored = new Set((config?.detection?.ignoreDirs || []).map((value) => String(value).toLowerCase()));
  const discovered = [];

  async function walk(sourceRoot, dirPath, depth) {
    if (depth > maxDepth || discovered.filter((value) => value.startsWith(`${sourceRoot}/`)).length >= perRootLimit) return;
    let entries;
    try {
      entries = await fs.readdir(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const name = entry.name;
      if (README_ANCHOR_SKIP_DIRS.has(name) || ignored.has(name.toLowerCase()) || name === 'devrules') continue;
      const full = path.join(dirPath, name);
      if (await isNestedGitRepoDir(full)) continue;
      const rel = normalizeRel(path.relative(repoPath, full));
      let childEntries = [];
      try { childEntries = await fs.readdir(full, { withFileTypes: true }); } catch { /* continue below */ }
      const hasManifestBoundary = childEntries.some((candidate) => candidate.isFile() && SEMANTIC_MANIFEST_FILES.has(candidate.name));
      const hasPublicEntry = childEntries.some((candidate) => candidate.isFile() && SEMANTIC_PUBLIC_ENTRY_FILES.has(candidate.name));
      const strongName = STRONG_SEMANTIC_DIRECTORY.test(name);
      const shouldAnchor = hasManifestBoundary || strongName || (profile === 'full' && hasPublicEntry);
      if (shouldAnchor && await containsAnchorSource(full, 2)) discovered.push(rel);
      if (depth < maxDepth) await walk(sourceRoot, full, depth + 1);
      if (discovered.filter((value) => value.startsWith(`${sourceRoot}/`)).length >= perRootLimit) break;
    }
  }

  for (const sourceRoot of sourceRoots) {
    await walk(sourceRoot, path.join(repoPath, sourceRoot), 1);
  }
  return uniquePaths(discovered);
}

function requireSafePath(value, field) {
  const normalized = normalizeProjectRelativePath(value);
  if (!normalized) throw projectInstancePathError(field, value);
  return normalized;
}

function uniquePaths(values, field = 'path') {
  if (!Array.isArray(values)) throw projectInstancePathError(field, values);
  return [...new Set(values
    .map((value, index) => requireSafePath(value, `${field}[${index}]`)))]
    .sort((left, right) => left.localeCompare(right));
}

function appendUnique(values, value) {
  const result = Array.isArray(values) ? [...values] : [];
  if (!result.includes(value)) result.push(value);
  return result;
}

async function readJson(filePath) {
  try {
    return JSON.parse(await readText(filePath));
  } catch {
    return null;
  }
}

async function existingPaths(repoPath, values, field = 'project-instance-paths') {
  const result = [];
  const seenRealpaths = new Set();
  const repoRealpath = await fs.realpath(repoPath).catch(() => repoPath);
  for (const rel of uniquePaths(values, field)) {
    await assertSafeProjectDirectory(repoPath, rel, field);
    const full = path.join(repoPath, rel);
    if (await isNestedGitRepoDir(full)) continue;
    if (!(await pathExists(full))) continue;
    const realpath = await fs.realpath(full);
    const identity = realpath;
    if (seenRealpaths.has(identity)) continue;
    seenRealpaths.add(identity);
    const canonical = normalizeRel(path.relative(repoRealpath, realpath));
    if (!canonical || canonical.startsWith('../') || path.isAbsolute(canonical)) {
      throw projectInstancePathError(field, rel);
    }
    result.push(canonical);
  }
  return result;
}

function normalizeConfigPaths(config) {
  const normalized = structuredClone(config || {});
  const sourceRoots = normalized.detection?.sourceRoots;
  const semanticModules = normalized.detection?.semanticModules;
  for (const [group, fields] of [
    ['detection.sourceRoots', ['include', 'exclude']],
    ['detection.semanticModules', ['include', 'exclude', 'promoteCandidates', 'ignoreCandidates']],
  ]) {
    const target = group === 'detection.sourceRoots' ? sourceRoots : semanticModules;
    if (!target) continue;
    for (const field of fields) {
      if (target[field] === undefined) continue;
      target[field] = uniquePaths(target[field], `${group}.${field}`);
    }
  }
  return normalized;
}

async function resolveProjectConfig(repoPath, options) {
  if (options.config) return normalizeConfigPaths(options.config);
  const module = await import('./repo-config.mjs');
  return normalizeConfigPaths((await module.loadRepoConfig(repoPath)).config);
}

function normalizeAnchorCandidates(values, field) {
  if (!Array.isArray(values)) throw projectInstancePathError(field, values);
  return values.map((candidate, index) => {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      throw projectInstancePathError(`${field}[${index}].path`, candidate);
    }
    const candidatePath = requireSafePath(candidate.path, `${field}[${index}].path`);
    if (candidate.reason !== undefined && typeof candidate.reason !== 'string') {
      throw projectInstancePathError(`${field}[${index}].reason`, candidate.reason);
    }
    return {
      path: candidatePath,
      ...(candidate.reason === undefined ? {} : { reason: candidate.reason }),
    };
  });
}

async function resolveDetection(repoPath, config, options) {
  if (Array.isArray(options.sourceRoots)) {
    return {
      sourceRoots: await existingPaths(repoPath, options.sourceRoots, 'options.sourceRoots'),
      classified: {
        semanticModules: await existingPaths(repoPath, options.semanticModules || [], 'options.semanticModules'),
        anchorCandidates: normalizeAnchorCandidates(options.anchorCandidates || [], 'options.anchorCandidates'),
      },
    };
  }
  const module = await import('./stack-detection.mjs');
  const sourceRoots = await (options.detectSourceRoots || module.detectSourceRoots)(repoPath, config);
  const classify = options.classifySemanticModuleRoots || module.classifySemanticModuleRoots;
  const detectedSourceRoots = await existingPaths(repoPath, sourceRoots, 'detected.sourceRoots');
  const classified = await classify(repoPath, detectedSourceRoots, config);
  return {
    sourceRoots: detectedSourceRoots,
    classified: {
      semanticModules: await existingPaths(repoPath, classified?.semanticModules || [], 'detected.semanticModules'),
      anchorCandidates: normalizeAnchorCandidates(classified?.anchorCandidates || [], 'detected.anchorCandidates'),
    },
  };
}

function adoptionProfile(manifest, config) {
  const candidate = String(manifest?.adoptionProfile || config?.initialization?.defaultAdoptionProfile || 'minimal')
    .trim()
    .toLowerCase();
  return ['minimal', 'standard', 'full'].includes(candidate) ? candidate : 'minimal';
}

function comparableManifest(value) {
  const copy = structuredClone(value || {});
  delete copy.updatedAt;
  if (copy.contextFractalProjection) delete copy.contextFractalProjection.appliedAt;
  return copy;
}

async function updateManifestProjection({
  templateMetadataRoot,
  manifest,
  manifestPath,
  profile,
  sourceRoots,
  semanticModules,
  anchorCandidates,
  existingAnchorCount,
  apply,
  actions,
}) {
  const template = await readJson(path.join(templateMetadataRoot, 'template.json'));
  const created = !manifest;
  const base = manifest || {
    schemaVersion: 1,
    system: 'devrules',
    initializedAt: new Date().toISOString(),
  };
  const next = {
    ...base,
    sourceRoots,
    semanticModules,
    anchorCandidates: (anchorCandidates || []).slice(0, 100),
    contextFractalProjection: {
      schemaVersion: PROJECT_INSTANCE_CONVERGENCE_SCHEMA_VERSION,
      readmeAnchorSchemaVersion: README_ANCHOR_SCHEMA_VERSION,
      mode: profile === 'full' ? 'semantic-fractal' : 'source-root-and-strong-boundaries',
      sourceRoots,
      semanticModules,
      anchorCount: existingAnchorCount,
      appliedAt: manifest?.contextFractalProjection?.appliedAt || new Date().toISOString(),
    },
  };
  const versionChanged = Boolean(
    template?.version
    && String(template.version) !== String(manifest?.devrulesVersion || ''),
  );
  const revisionChanged = Boolean(
    Number.isSafeInteger(Number(template?.revision))
    && Number(template.revision) !== Number(manifest?.devrulesRevision || 0),
  );
  if (template?.version) next.devrulesVersion = String(template.version);
  if (Number.isSafeInteger(Number(template?.revision))) next.devrulesRevision = Number(template.revision);
  if (versionChanged || revisionChanged) next.templateSyncApplied = true;
  next.installedModules = appendUnique(base.installedModules, 'context-fractal');
  next.enabledModules = appendUnique(base.enabledModules, 'context-fractal');
  next.dormantModules = next.installedModules.filter((moduleId) => !next.enabledModules.includes(moduleId));

  if (!created && JSON.stringify(comparableManifest(next)) === JSON.stringify(comparableManifest(manifest))) {
    actions.push({ action: 'skip', path: manifestPath, reason: 'project instance projection already current' });
    return { status: 'current', changed: false, versionChanged: false, created: false };
  }

  next.updatedAt = new Date().toISOString();
  next.contextFractalProjection.appliedAt = next.updatedAt;
  await writeText(
    manifestPath,
    `${JSON.stringify(next, null, 2)}\n`,
    apply,
    actions,
    versionChanged
      || revisionChanged
      ? `converge project instance to devrules ${next.devrulesVersion} revision ${next.devrulesRevision} and README schema ${README_ANCHOR_SCHEMA_VERSION}`
      : `converge project README projection to schema ${README_ANCHOR_SCHEMA_VERSION}`,
  );
  return {
    status: apply ? 'applied' : 'planned',
    changed: true,
    versionChanged: versionChanged || revisionChanged,
    created,
  };
}

/**
 * Converge the generated project-instance surfaces that must follow a devrules
 * apply. This is deliberately invoked from the shared Project Truth apply
 * boundary because init, repository sync, workspace sync, and automatic
 * template update already pass through that boundary after core-orchestration
 * bytes are available.
 *
 * The operation never adopts an unrelated repository: a project-local
 * devrules/always-readme.md must already exist (or have just been copied by an
 * explicit initialization). Existing human README content and project-owned
 * Project Context blocks are preserved by readme-anchors.mjs.
 */
export async function convergeProjectInstance(repoPath, apply, actions = [], options = {}) {
  const repo = path.resolve(repoPath);
  const devrulesRoot = path.join(repo, 'devrules');
  const manifestPath = path.join(devrulesRoot, 'manifest.json');
  const manifest = await readProjectInstanceManifest(manifestPath);
  const hasProjectInstance = await pathExists(path.join(devrulesRoot, 'always-readme.md'));
  const plannedInstance = !hasProjectInstance && options.allowPlannedInstance === true && apply !== true;
  if (!hasProjectInstance && !plannedInstance) {
    return {
      schemaVersion: PROJECT_INSTANCE_CONVERGENCE_SCHEMA_VERSION,
      status: 'skipped',
      reason: 'no-project-local-devrules-instance',
      repo,
      changed: false,
    };
  }
  // The active runtime is the version authority for an existing project too.
  // Falling back to the project copy is kept only for direct library callers
  // that do not have a runtime context; every CLI apply path passes the active
  // immutable release through options.templateRoot.
  const templateMetadataRoot = options.templateRoot
    ? path.resolve(String(options.templateRoot))
    : devrulesRoot;
  if (plannedInstance && !(await pathExists(path.join(templateMetadataRoot, 'template.json')))) {
    return {
      schemaVersion: PROJECT_INSTANCE_CONVERGENCE_SCHEMA_VERSION,
      status: 'skipped',
      reason: 'planned-instance-template-authority-unavailable',
      repo,
      changed: false,
    };
  }

  const actionStart = actions.length;
  const config = await resolveProjectConfig(repo, options);
  const profile = adoptionProfile(manifest, config);
  const existingAnchors = await collectExistingReadmeAnchors(repo);
  const detection = await resolveDetection(repo, config, options);

  const sourceRoots = await existingPaths(repo, [
    ...detection.sourceRoots,
    ...(manifest?.sourceRoots || []),
  ], 'convergence.sourceRoots');
  const strongSemanticModules = await discoverStrongSemanticModules(repo, sourceRoots, config, profile, options);
  const explicitSemantic = [
    ...(manifest?.semanticModules || []),
    ...(config?.detection?.semanticModules?.include || []),
    ...(config?.detection?.semanticModules?.promoteCandidates || []),
    ...existingAnchors.map((anchor) => anchor.path),
    ...strongSemanticModules,
  ];
  const semanticModules = await existingPaths(repo, profile === 'full'
    ? [...explicitSemantic, ...(detection.classified.semanticModules || [])]
    : explicitSemantic, 'convergence.semanticModules');
  const semanticWithoutRoots = semanticModules.filter((candidate) => !sourceRoots.includes(candidate));
  const anchorCandidates = profile === 'full'
    ? normalizeAnchorCandidates(detection.classified.anchorCandidates || [], 'convergence.anchorCandidates')
    : normalizeAnchorCandidates(manifest?.anchorCandidates || [], 'manifest.anchorCandidates');

  await ensureReadmeAnchors(repo, sourceRoots, semanticWithoutRoots, apply, actions);

  const targetCount = uniquePaths([...sourceRoots, ...semanticWithoutRoots]).length;
  const manifestProjection = await updateManifestProjection({
    templateMetadataRoot,
    manifest,
    manifestPath,
    profile,
    sourceRoots,
    semanticModules: semanticWithoutRoots,
    anchorCandidates,
    existingAnchorCount: targetCount,
    apply,
    actions,
  });

  return {
    schemaVersion: PROJECT_INSTANCE_CONVERGENCE_SCHEMA_VERSION,
    status: manifestProjection.changed
      ? manifestProjection.status
      : targetCount > 0 ? 'current' : 'no-source-roots',
    repo,
    apply: apply === true,
    profile,
    plannedInstance,
    readmeAnchorSchemaVersion: README_ANCHOR_SCHEMA_VERSION,
    sourceRoots,
    semanticModules: semanticWithoutRoots,
    upgradedExistingAnchors: existingAnchors.filter((anchor) => anchor.schemaVersion < README_ANCHOR_SCHEMA_VERSION).length,
    anchorCount: targetCount,
    manifest: manifestProjection,
    changed: manifestProjection.changed || actions.slice(actionStart).some((action) => (
      ['write', 'copy'].includes(action.action)
      && String(action.path || '').endsWith('README.md')
    )),
  };
}
