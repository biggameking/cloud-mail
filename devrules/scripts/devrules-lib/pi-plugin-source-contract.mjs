import { createHash } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

import {
  EXTERNAL_CAPABILITY_ADOPTION_RELATIVE_PATH,
  LEGACY_PI_PLUGIN_MANIFEST_RELATIVE_PATH,
} from './external-capability-adoption-store.mjs';

export const RESOURCE_TYPES = Object.freeze(['extensions', 'skills', 'prompts', 'themes']);
export const LEGACY_MANIFEST_RELATIVE_PATH = LEGACY_PI_PLUGIN_MANIFEST_RELATIVE_PATH;
export const ADOPTION_REGISTRY_RELATIVE_PATH = EXTERNAL_CAPABILITY_ADOPTION_RELATIVE_PATH;

/** Read JSON with retry on transient Windows file locks. */
async function readJsonFile(filePath) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const text = await fs.readFile(filePath, 'utf8');
      return JSON.parse(text);
    } catch (error) {
      if (error?.code === 'EBUSY' || error?.code === 'EPERM') {
        await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
        continue;
      }
      throw error;
    }
  }
  throw new Error(`unable to read ${filePath}`);
}

export async function readJsonSnapshot(filePath, fallback = null) {
  try {
    return { path: filePath, exists: true, value: await readJsonFile(filePath), error: null };
  } catch (error) {
    if (error?.code === 'ENOENT') return { path: filePath, exists: false, value: fallback, error: null };
    return {
      path: filePath,
      exists: true,
      value: fallback,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function packageSource(entry) {
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry === 'object' && typeof entry.source === 'string') return entry.source;
  return '';
}

export function packageEntries(settings) {
  return Array.isArray(settings?.packages) ? settings.packages : [];
}

export function devrulesRoot(repo) {
  const resolved = realpathIfPresent(path.resolve(repo));
  if (existsSync(path.join(resolved, 'always-readme.md'))) return resolved;
  return path.join(resolved, 'devrules');
}

export function devrulesFilePath(repo, relativePath) {
  return path.join(devrulesRoot(repo), relativePath);
}

function parseNpmSpec(spec) {
  const trimmed = spec.trim();
  const separator = trimmed.startsWith('@')
    ? (trimmed.lastIndexOf('@') > trimmed.indexOf('/') ? trimmed.lastIndexOf('@') : -1)
    : trimmed.lastIndexOf('@');
  const name = separator > 0 ? trimmed.slice(0, separator) : trimmed;
  const version = separator > 0 ? trimmed.slice(separator + 1) : '';
  if (!/^(?:@[a-z0-9._~-]+\/)?[a-z0-9._~-]+$/i.test(name)) {
    throw new Error(`invalid npm package name: ${name || '(empty)'}`);
  }
  const exact = /^(?:v)?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version);
  return { name, version, exact };
}

function parseGitSource(source) {
  const withoutPrefix = source.startsWith('git:') ? source.slice(4) : source;
  const hashIndex = withoutPrefix.lastIndexOf('#');
  const raw = hashIndex >= 0 ? withoutPrefix.slice(0, hashIndex) : withoutPrefix;
  const ref = hashIndex >= 0 ? withoutPrefix.slice(hashIndex + 1) : '';
  let host = '';
  let repoPath = '';
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
      const parsed = new URL(raw);
      host = parsed.hostname;
      repoPath = parsed.pathname.replace(/^\/+/, '');
    } else if (/^[^/@\s]+@[^:/\s]+:/.test(raw)) {
      const match = raw.match(/^[^@]+@([^:]+):(.+)$/);
      host = match?.[1] || '';
      repoPath = match?.[2] || '';
    } else {
      const slash = raw.indexOf('/');
      if (slash > 0) {
        host = raw.slice(0, slash);
        repoPath = raw.slice(slash + 1);
      }
    }
  } catch {
    return null;
  }
  repoPath = repoPath.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
  if (!host || !repoPath || repoPath.split('/').some((part) => !part || part === '.' || part === '..')) return null;
  return { host: host.toLowerCase(), path: repoPath, ref };
}

function looksLikeGitSource(source) {
  return source.startsWith('git:')
    || /^https?:\/\//i.test(source)
    || /^ssh:\/\//i.test(source)
    || /^[^/@\s]+@[^:/\s]+:/.test(source)
    || /^(?:github\.com|gitlab\.com|bitbucket\.org)\//i.test(source);
}

function realpathIfPresent(target) {
  try {
    return realpathSync.native(target);
  } catch {
    return target;
  }
}

export function parseSource(source, repo, { fromSettings = false } = {}) {
  const input = String(source || '').trim();
  const repoRoot = realpathIfPresent(path.resolve(repo));
  if (!input) throw new Error('plugin source must not be empty');
  if (input.startsWith('npm:')) {
    const npm = parseNpmSpec(input.slice(4));
    return {
      input,
      canonical: input,
      settingsSource: input,
      type: 'npm',
      identity: `npm:${npm.name}`,
      packageName: npm.name,
      version: npm.version || null,
      ref: null,
      pinned: npm.exact,
      immutableRef: npm.exact,
      expectedPath: path.join(repoRoot, '.pi', 'npm', 'node_modules', ...npm.name.split('/')),
    };
  }
  if (looksLikeGitSource(input)) {
    const git = parseGitSource(input);
    if (!git) throw new Error(`invalid git package source: ${input}`);
    return {
      input,
      canonical: input,
      settingsSource: input,
      type: 'git',
      identity: `git:${git.host}/${git.path}`,
      packageName: null,
      version: null,
      ref: git.ref || null,
      pinned: Boolean(git.ref),
      immutableRef: /^[0-9a-f]{40}$/i.test(git.ref),
      expectedPath: path.join(repoRoot, '.pi', 'git', git.host, ...git.path.split('/')),
    };
  }
  const base = fromSettings ? path.join(repoRoot, '.pi') : repoRoot;
  const resolved = realpathIfPresent(path.resolve(base, input));
  const relative = path.relative(path.join(repoRoot, '.pi'), resolved) || '.';
  return {
    input,
    canonical: resolved,
    settingsSource: relative,
    type: 'local',
    identity: `local:${resolved}`,
    packageName: null,
    version: null,
    ref: null,
    pinned: false,
    immutableRef: false,
    expectedPath: resolved,
  };
}

export function sourceForOutput(parsed) {
  return {
    input: parsed.input,
    canonical: parsed.canonical,
    settingsSource: parsed.settingsSource,
    type: parsed.type,
    identity: parsed.identity,
    packageName: parsed.packageName,
    version: parsed.version,
    ref: parsed.ref,
    pinned: parsed.pinned,
    immutableRef: parsed.immutableRef,
  };
}

export function settingsEntryIdentity(entry, repo) {
  const source = packageSource(entry);
  if (!source) return null;
  try {
    return parseSource(source, repo, { fromSettings: true }).identity;
  } catch {
    return null;
  }
}

export function nextPackagesForOperation(beforePackages, parsed, operation) {
  const matchIndex = beforePackages.findIndex((entry) => settingsEntryIdentity(entry, parsed.repo) === parsed.identity);
  if (operation === 'install') {
    const nextEntry = parsed.settingsSource;
    if (matchIndex < 0) return { kind: 'add', before: beforePackages, after: [...beforePackages, nextEntry] };
    const existing = beforePackages[matchIndex];
    if (packageSource(existing) === nextEntry) return { kind: 'none', before: beforePackages, after: beforePackages };
    const replacement = typeof existing === 'string' ? nextEntry : { ...existing, source: nextEntry };
    const after = [...beforePackages];
    after[matchIndex] = replacement;
    return { kind: 'replace', before: beforePackages, after };
  }
  if (operation === 'remove') {
    if (matchIndex < 0) return { kind: 'none', before: beforePackages, after: beforePackages };
    return {
      kind: 'remove',
      before: beforePackages,
      after: beforePackages.filter((entry) => settingsEntryIdentity(entry, parsed.repo) !== parsed.identity),
    };
  }
  return { kind: 'none', before: beforePackages, after: beforePackages };
}

function agentDir(dependencies = {}) {
  return path.resolve(
    dependencies.agentDir
      || process.env.PI_CODING_AGENT_DIR
      || path.join(process.env.USERPROFILE || process.env.HOME || homedir(), '.pi', 'agent'),
  );
}

export async function projectSettingsSnapshot(repo) {
  return readJsonSnapshot(path.join(repo, '.pi', 'settings.json'), null);
}

export async function globalSettingsSnapshot(dependencies = {}) {
  return readJsonSnapshot(path.join(agentDir(dependencies), 'settings.json'), { packages: [] });
}

export async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

export async function readPackageManifest(target) {
  const snapshot = await readJsonSnapshot(path.join(target, 'package.json'), null);
  return snapshot.error ? { value: null, error: snapshot.error } : { value: snapshot.value, error: null };
}

export function resourceInventoryFromPackage(manifest) {
  const pi = manifest?.pi && typeof manifest.pi === 'object' ? manifest.pi : {};
  return Object.fromEntries(RESOURCE_TYPES.map((type) => [type, Array.isArray(pi[type]) ? pi[type] : []]));
}

function normalizeLicense(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof value.type === 'string') return value.type;
  return null;
}

function repositoryLocator(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof value.url === 'string') return value.url;
  return null;
}

async function npmRegistryMetadata(parsed, dependencies = {}) {
  if (parsed.type !== 'npm' || !parsed.version || !parsed.pinned) return null;
  const fetchImpl = dependencies.fetch || globalThis.fetch;
  if (typeof fetchImpl !== 'function') return null;
  const url = `https://registry.npmjs.org/${encodeURIComponent(parsed.packageName)}/${encodeURIComponent(parsed.version.replace(/^v/, ''))}`;
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return { error: `registry HTTP ${response.status}`, url };
    const value = await response.json();
    return { value, url, error: null };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error), url };
  }
}

export async function inspectSource(parsed, dependencies = {}) {
  const installed = await pathExists(parsed.expectedPath);
  const installedManifest = installed ? await readPackageManifest(parsed.expectedPath) : { value: null, error: null };
  const registry = await npmRegistryMetadata(parsed, dependencies);
  const metadata = registry?.value || installedManifest.value;
  const resources = resourceInventoryFromPackage(metadata);
  const digest = installedManifest.value
    ? createHash('sha256').update(JSON.stringify(installedManifest.value)).digest('hex')
    : null;
  return {
    provenance: {
      status: metadata ? 'observed' : 'unknown',
      publisher: metadata?._npmUser?.name || metadata?.author?.name || metadata?.author || null,
      repository: repositoryLocator(metadata?.repository),
      registryUrl: registry?.url || null,
      error: registry?.error || installedManifest.error || null,
    },
    version: metadata?.version || parsed.version || null,
    integrity: metadata?.dist?.integrity || null,
    manifestDigest: digest,
    license: normalizeLicense(metadata?.license),
    resources,
    permissions: {
      process: 'full-system-access',
      filesystem: 'full-system-access',
      network: 'package-defined',
      credentials: 'package-defined',
      reviewRequired: true,
    },
    installedPath: parsed.expectedPath,
    installed,
  };
}

function manifestEntries(snapshot) {
  if (!snapshot?.value || !Array.isArray(snapshot.value.entries)) return [];
  return snapshot.value.entries;
}

function adoptionEntries(snapshot) {
  if (!snapshot?.value) return [];
  if (Array.isArray(snapshot.value.entries)) return snapshot.value.entries;
  if (Array.isArray(snapshot.value.adoptions)) return snapshot.value.adoptions;
  return [];
}

export function adoptionSource(entry) {
  return entry?.source?.canonical || entry?.canonicalSource || entry?.source || '';
}

export async function adoptionSnapshots(repo) {
  const legacy = await readJsonSnapshot(devrulesFilePath(repo, LEGACY_MANIFEST_RELATIVE_PATH), null);
  const generic = await readJsonSnapshot(devrulesFilePath(repo, ADOPTION_REGISTRY_RELATIVE_PATH), null);
  const authority = generic.exists ? 'external-capability-adoptions' : legacy.exists ? 'pi-plugin-manifest-compat' : 'none';
  const entries = generic.exists ? adoptionEntries(generic) : manifestEntries(legacy);
  return { authority, entries, legacy, generic };
}

export async function canonicalRepo(repo) {
  try {
    return await fs.realpath(repo);
  } catch (error) {
    throw new Error(`repository path is unavailable: ${repo} (${error instanceof Error ? error.message : String(error)})`);
  }
}
