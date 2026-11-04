import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { pathExists, readText, writeText, writeTextIfChanged } from './fs-actions.mjs';

export const PROJECT_BUILD_CACHE_SCHEMA_VERSION = 1;
export const PROJECT_BUILD_CACHE_PROFILE = path.join('devrules', 'memory', 'build-cache-profile.json');
export const PROJECT_BUILD_CACHE_ROOT = '.build';

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;
const TIMESTAMP_PATTERN = /(?:^|[-_.])(?:20\d{6}|\d{8}t\d{6}|\d{10,13})(?:$|[-_.])/i;
const execFileAsync = promisify(execFile);
const COMMAND_FILE_PATTERN = /(?:^|\/)(?:Makefile|Justfile|[^/]+\.(?:sh|bash|zsh|fish|ps1|cmd|bat|xcconfig|ya?ml))$/i;
const NONSTANDARD_BUILD_PATTERNS = Object.freeze([
  ['external-derived-data', /-derivedDataPath(?:\s+|=)[^\n]*(?:\/(?:private\/)?tmp\/|\/Volumes\/|\$\{?(?:TMPDIR|TEMP|TMP)\}?)/i],
  ['task-specific-derived-data', /-derivedDataPath(?:\s+|=)[^\n]*(?:task[_-]?id|thread[_-]?id|attempt[_-]?key|mktemp|[0-9a-f]{8}-[0-9a-f-]{27,})/i],
  ['external-swiftpm-cache', /--scratch-path(?:\s+|=)[^\n]*(?:\/(?:private\/)?tmp\/|\/Volumes\/|\$\{?(?:TMPDIR|TEMP|TMP)\}?)/i],
  ['task-specific-swiftpm-cache', /--scratch-path(?:\s+|=)[^\n]*(?:task[_-]?id|thread[_-]?id|attempt[_-]?key|mktemp|[0-9a-f]{8}-[0-9a-f-]{27,})/i],
]);

export function canonicalProjectId(value) {
  const normalized = String(value || '').trim().toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  if (!normalized) throw new Error('projectId must contain a stable letter or number');
  return normalized;
}

function repositoryNameFromRemote(remoteUrl) {
  const value = String(remoteUrl || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
  if (!value) return '';
  const withoutScheme = value.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const slashIndex = withoutScheme.indexOf('/');
  const pathPart = slashIndex >= 0 ? withoutScheme.slice(slashIndex + 1) : withoutScheme;
  const name = pathPart.split('/').filter(Boolean).pop()?.replace(/\.git$/i, '') || '';
  try {
    return name ? canonicalProjectId(name) : '';
  } catch {
    return '';
  }
}

/**
 * Resolve the stable identity for a repository checkout.
 *
 * A linked worktree has a task-specific directory name, but it remains the
 * same logical project. Prefer the repository name from origin and retain the
 * directory name as a bounded compatibility alias. Repositories without a
 * remote (fixtures and brand-new local projects) continue to use the
 * checkout directory name.
 */
export async function resolveProjectBuildCacheIdentity(repoPath) {
  const resolvedRepo = path.resolve(repoPath);
  const directoryProjectId = canonicalProjectId(path.basename(resolvedRepo));
  let remoteProjectId = '';
  try {
    const { stdout } = await execFileAsync('git', ['-C', resolvedRepo, 'remote', 'get-url', 'origin'], {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
    });
    remoteProjectId = repositoryNameFromRemote(stdout);
  } catch {
    // A remote is optional for local fixtures and newly initialized projects.
  }
  const projectId = remoteProjectId || directoryProjectId;
  return {
    projectId,
    directoryProjectId,
    remoteProjectId,
    source: remoteProjectId ? 'origin' : 'directory',
    acceptedProjectIds: [...new Set([projectId, remoteProjectId, directoryProjectId].filter(Boolean))],
  };
}

export function validateReusableCacheKey(cacheKey, taskId = '') {
  const value = String(cacheKey || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,79}$/.test(value)) {
    throw new Error('reusable cache key must be a stable 2-80 character lowercase identifier');
  }
  if (UUID_PATTERN.test(value) || TIMESTAMP_PATTERN.test(value)) {
    throw new Error('reusable cache key must not contain a UUID or timestamp');
  }
  if (taskId && value === String(taskId).trim().toLowerCase()) {
    throw new Error('reusable cache key must not be the task id');
  }
  return value;
}

export function defaultProjectBuildCacheProfile(repoPath, stack = [], projectId = '') {
  const resolvedProjectId = canonicalProjectId(projectId || path.basename(path.resolve(repoPath)));
  const normalizedStack = new Set(stack.map((item) => String(item).toLowerCase()));
  const caches = {
    build: { path: '.build/devrules/build', purpose: 'default reusable build output' },
  };
  if (normalizedStack.has('ios') || normalizedStack.has('swift')) {
    caches['xcode-derived-data'] = { path: '.build/devrules/xcode-derived-data', purpose: 'stable Xcode DerivedData' };
    caches.swiftpm = { path: '.build', purpose: 'SwiftPM shared build cache' };
  }
  return {
    schemaVersion: PROJECT_BUILD_CACHE_SCHEMA_VERSION,
    projectId: resolvedProjectId,
    ownership: 'project',
    writerLease: 'single-writer-per-cache-key',
    cacheRoot: PROJECT_BUILD_CACHE_ROOT,
    caches,
    evidence: {
      root: '.build/devrules/evidence',
      retain: ['current', 'last-failure'],
    },
    migration: {
      nonstandardPaths: 'report-and-quarantine-after-owner-check',
      allowedExternalRoots: [],
    },
  };
}

export function validateProjectBuildCacheProfile(profile, repoPath, acceptedProjectIds = null) {
  if (profile?.schemaVersion !== PROJECT_BUILD_CACHE_SCHEMA_VERSION) throw new Error('build cache profile schema is invalid');
  const expectedProjectId = canonicalProjectId(path.basename(path.resolve(repoPath)));
  const accepted = acceptedProjectIds instanceof Set
    ? acceptedProjectIds
    : new Set((Array.isArray(acceptedProjectIds) ? acceptedProjectIds : [expectedProjectId]).map(canonicalProjectId));
  const profileProjectId = canonicalProjectId(profile.projectId);
  if (!accepted.has(profileProjectId)) {
    throw new Error(`build cache profile projectId must match project identity (${[...accepted].join(' or ')})`);
  }
  if (profile.ownership !== 'project' || profile.writerLease !== 'single-writer-per-cache-key') {
    throw new Error('build cache profile ownership contract is invalid');
  }
  if (profile.cacheRoot !== PROJECT_BUILD_CACHE_ROOT) throw new Error('build cache root must be .build');
  if (!profile.caches || typeof profile.caches !== 'object' || Array.isArray(profile.caches)) throw new Error('build cache profile caches are invalid');
  for (const [cacheKey, entry] of Object.entries(profile.caches)) {
    validateReusableCacheKey(cacheKey);
    const relative = String(entry?.path || '');
    if (path.isAbsolute(relative) || (relative !== '.build' && !relative.startsWith('.build/'))) {
      throw new Error(`cache ${cacheKey} must stay inside .build`);
    }
  }
  if (!Array.isArray(profile.migration?.allowedExternalRoots) || profile.migration.allowedExternalRoots.length) {
    throw new Error('external reusable cache roots are not allowed');
  }
  return profile;
}

export async function readProjectBuildCacheProfile(repoPath) {
  const profilePath = path.join(path.resolve(repoPath), PROJECT_BUILD_CACHE_PROFILE);
  const profile = JSON.parse(await fs.readFile(profilePath, 'utf8'));
  const identity = await resolveProjectBuildCacheIdentity(repoPath);
  return { profilePath, profile: validateProjectBuildCacheProfile(profile, repoPath, identity.acceptedProjectIds), identity };
}

function profileContent(repoPath, stack, projectId = '') {
  return `${JSON.stringify(defaultProjectBuildCacheProfile(repoPath, stack, projectId), null, 2)}\n`;
}

async function ensureBuildIgnore(repoPath, apply, actions) {
  const ignorePath = path.join(repoPath, '.gitignore');
  const current = await readText(ignorePath, '');
  if (current.split(/\r?\n/).some((line) => line.trim() === '/.build/' || line.trim() === '.build/')) {
    actions.push({ action: 'skip', path: ignorePath, reason: 'project build cache is already ignored' });
    return;
  }
  const prefix = current && !current.endsWith('\n') ? `${current}\n` : current;
  await writeTextIfChanged(
    ignorePath,
    `${prefix}${prefix ? '\n' : ''}# devrules project-owned reusable build cache\n/.build/\n`,
    apply,
    actions,
    'ignore project-owned reusable build cache',
  );
}

export async function ensureProjectBuildCache(repoPath, stack, apply, actions) {
  const resolvedRepo = path.resolve(repoPath);
  const profilePath = path.join(resolvedRepo, PROJECT_BUILD_CACHE_PROFILE);
  const identity = await resolveProjectBuildCacheIdentity(resolvedRepo);
  const desired = profileContent(resolvedRepo, stack, identity.projectId);
  if (!(await pathExists(profilePath))) {
    await writeText(profilePath, desired, apply, actions, 'create project build cache profile');
  } else {
    try {
      const currentProfile = validateProjectBuildCacheProfile(
        JSON.parse(await fs.readFile(profilePath, 'utf8')),
        resolvedRepo,
        identity.acceptedProjectIds,
      );
      const desiredProfile = JSON.parse(desired);
      const existingKeys = new Set(Object.keys(currentProfile.caches).map((key) => key.toLowerCase()));
      const missingCaches = Object.fromEntries(
        Object.entries(desiredProfile.caches).filter(([key]) => !existingKeys.has(key.toLowerCase())),
      );
      if (Object.keys(missingCaches).length) {
        const reconciledProfile = {
          ...currentProfile,
          caches: { ...currentProfile.caches, ...missingCaches },
        };
        validateProjectBuildCacheProfile(reconciledProfile, resolvedRepo, identity.acceptedProjectIds);
        await writeTextIfChanged(
          profilePath,
          `${JSON.stringify(reconciledProfile, null, 2)}\n`,
          apply,
          actions,
          `add missing standard project cache entries: ${Object.keys(missingCaches).join(', ')}`,
        );
      } else {
        actions.push({ action: 'skip', path: profilePath, reason: 'valid project build cache profile already exists' });
      }
    } catch (error) {
      const backupPath = path.join(resolvedRepo, 'devrules', 'memory', 'migrations', 'build-cache-profile.nonstandard.json');
      if (!apply) {
        actions.push({ action: 'quarantine', path: profilePath, to: backupPath, reason: `nonstandard build cache profile: ${error.message}`, mode: 'dry-run' });
      } else {
        await fs.mkdir(path.dirname(backupPath), { recursive: true });
        if (await pathExists(backupPath)) throw new Error(`build cache profile migration backup already exists: ${backupPath}`);
        await fs.rename(profilePath, backupPath);
        actions.push({ action: 'quarantine', path: profilePath, to: backupPath, reason: `nonstandard build cache profile: ${error.message}`, mode: 'applied' });
      }
      await writeText(profilePath, desired, apply, actions, 'replace nonstandard build cache profile with the project-owned standard');
    }
  }
  await ensureBuildIgnore(resolvedRepo, apply, actions);
  const cacheDirectory = path.join(resolvedRepo, '.build', 'devrules');
  if (!apply) {
    actions.push({ action: 'mkdir', path: cacheDirectory, reason: 'initialize stable project build cache root', mode: 'dry-run' });
  } else {
    await fs.mkdir(cacheDirectory, { recursive: true });
    actions.push({ action: 'mkdir', path: cacheDirectory, reason: 'initialize stable project build cache root', mode: 'applied' });
  }
  const audit = await auditNonstandardBuildCommands(resolvedRepo);
  if (!audit.available) {
    actions.push({ action: 'warn', path: resolvedRepo, reason: audit.error });
  } else {
    for (const finding of audit.findings) {
      actions.push({
        action: 'migration-required',
        path: path.join(resolvedRepo, finding.path),
        reason: `${finding.signals.join(', ')}; project profile and stable cache root are initialized, but executable command rewrites require a scoped owner-aware migration`,
        mode: apply ? 'applied-profile-only' : 'dry-run',
      });
    }
  }
  return { profilePath, cacheDirectory, audit };
}

export async function auditNonstandardBuildCommands(repoPath) {
  let files;
  try {
    const { stdout } = await execFileAsync('git', ['-C', repoPath, 'ls-files', '-z'], { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 });
    files = stdout.toString('utf8').split('\0').filter((item) => COMMAND_FILE_PATTERN.test(item));
  } catch (error) {
    return { available: false, findings: [], error: `build command inventory unavailable: ${error.message || String(error)}` };
  }
  const findings = [];
  for (const relativePath of files.slice(0, 5000)) {
    try {
      const content = await fs.readFile(path.join(repoPath, relativePath), 'utf8');
      const signals = NONSTANDARD_BUILD_PATTERNS.filter(([, pattern]) => pattern.test(content)).map(([id]) => id);
      if (signals.length) findings.push({ path: relativePath, signals });
    } catch {
      // A tracked command file changed during the bounded read-only scan.
    }
  }
  return { available: true, findings, scannedFiles: Math.min(files.length, 5000), truncated: files.length > 5000, error: '' };
}

export async function inspectStandardReusableCachePath({ projectRoot, projectId, cacheKey, artifactRoot, artifactPath, taskId = '' }) {
  const resolvedProjectRoot = await fs.realpath(path.resolve(projectRoot));
  const gitMarker = await fs.lstat(path.join(resolvedProjectRoot, '.git')).catch(() => null);
  if (!gitMarker || gitMarker.isSymbolicLink() || (!gitMarker.isDirectory() && !gitMarker.isFile())) {
    throw new Error('reusable cache projectRoot must be a Git worktree root');
  }
  const identity = await resolveProjectBuildCacheIdentity(resolvedProjectRoot);
  const normalizedProjectId = canonicalProjectId(projectId);
  if (!identity.acceptedProjectIds.includes(normalizedProjectId)) {
    throw new Error(`projectId must match project identity (${identity.acceptedProjectIds.join(' or ')})`);
  }
  const normalizedCacheKey = validateReusableCacheKey(cacheKey, taskId);
  const expectedRoot = resolvedProjectRoot;
  const resolvedRoot = await fs.realpath(path.resolve(artifactRoot));
  const resolvedPath = await fs.realpath(path.resolve(artifactPath));
  if (resolvedRoot !== expectedRoot) throw new Error(`reusable cache root must be the project root (${expectedRoot})`);
  const relative = path.relative(expectedRoot, resolvedPath);
  const normalizedRelative = relative.split(path.sep).join('/');
  const rootCache = normalizedRelative === PROJECT_BUILD_CACHE_ROOT || normalizedRelative.startsWith(`${PROJECT_BUILD_CACHE_ROOT}/`);
  const packageCache = /^packages\/[^/]+\/\.build(?:\/|$)/.test(normalizedRelative);
  if (!rootCache && !packageCache) {
    throw new Error('reusable cache path must stay in project .build or a stable packages/<name>/.build cache');
  }
  return {
    projectRoot: resolvedProjectRoot,
    projectId: identity.projectId,
    cacheKey: normalizedCacheKey,
    root: resolvedRoot,
    path: resolvedPath,
  };
}
