import { projectSourcePaths, readBoundedProjectSource } from './bounded-project-source.mjs';
import { sensitiveRelativePath } from '../../../hooks/safeguard-safe-io.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertDesignHubPublicSafe,
  designHubDigest,
} from './contract.mjs';
import {
  DESIGN_PROJECT_COMPILATION_CAPABILITY,
  validateDesignAdapterContract,
} from './adapter-contract.mjs';
import { discoverDesignIntentAuthorities } from './authority-discovery-v2.mjs';

const MAX_EXTRA_FILES = 20_000;
const MAX_EXTRA_RELEVANT_FILES = 1_000;
const MAX_EXTRA_DIRECTORIES = 5_000;
const MAX_EXTRA_FILE_BYTES = 1024 * 1024;
const MAX_EXTRA_DEPTH = 16;
const SOURCE_PRIORITY = Object.freeze([
  'project-design-authority',
  'project-tokens-themes',
  'project-components',
  'project-assets',
  'external-structured-metadata',
  'pixel-reference-last',
]);
const EXCLUDED_DIRECTORIES = new Set([
  '.git', '.hg', '.svn', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache',
  '.build', '.swiftpm', 'node_modules', 'vendor', 'Pods', 'DerivedData', 'dist',
  'build', 'Build', 'coverage', 'target', 'releases', 'devrules',
]);

function slash(value) {
  return String(value).split(path.sep).join('/');
}
function contentDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}
function ownerId(kind, sourcePath) {
  return `${kind}-${crypto.createHash('sha256').update(sourcePath).digest('hex').slice(0, 16)}`;
}
function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === ''
    || (!relative.startsWith(`..${path.sep}`)
      && relative !== '..'
      && !path.isAbsolute(relative));
}
function targetForPath(relativePath) {
  const lower = relativePath.toLowerCase();
  if (lower === 'project.godot' || lower.endsWith('.gd') || lower.includes('/godot/')) return 'godot';
  if (lower === 'projectsettings/projectversion.txt'
    || lower.endsWith('.unity')
    || lower.includes('/projectsettings/')) return 'unity';
  if (lower.endsWith('.dart') || lower.endsWith('pubspec.yaml')) return 'flutter';
  if (lower.includes('metro.config.')
    || lower.includes('react-native.config.')
    || lower.includes('/react-native/')) return 'react-native';
  if (lower.endsWith('.swift')
    || lower.endsWith('info.plist')
    || lower.endsWith('package.swift')
    || lower.endsWith('project.pbxproj')
    || lower.includes('.xcassets/')) return 'apple';
  if (lower.endsWith('.kt')
    || lower.endsWith('.kts')
    || lower.endsWith('androidmanifest.xml')
    || lower.startsWith('res/')
    || lower.includes('/res/')) return 'android';
  if (/\.(?:vue|svelte|html|astro|css|scss)$/.test(lower)
    || lower.includes('vite.config.')
    || lower.includes('next.config.')
    || lower.includes('astro.config.')
    || lower.startsWith('.storybook/')) return 'web';
  return 'generic';
}
function extraClassification(relativePath) {
  const lower = relativePath.toLowerCase();
  if (lower.startsWith('.storybook/')
    || /\.stories\.[cm]?[jt]sx?$/.test(lower)
    || /(^|\/)preview\.[cm]?[jt]s$/.test(lower)) {
    return { kind: 'preview', target: lower.includes('react-native') ? 'react-native' : 'web' };
  }
  if (lower === 'project.godot'
    || lower === 'projectsettings/projectversion.txt'
    || lower.endsWith('androidmanifest.xml')
    || lower.endsWith('info.plist')
    || lower.endsWith('package.swift')
    || lower.endsWith('pubspec.yaml')
    || lower.endsWith('project.pbxproj')
    || lower.includes('metro.config.')
    || lower.includes('react-native.config.')
    || lower.includes('vite.config.')
    || lower.includes('next.config.')
    || lower.includes('astro.config.')
    || lower.includes('tailwind.config.')) {
    return { kind: 'platform-config', target: targetForPath(relativePath) };
  }
  return null;
}

const readBoundedAdapterSource = (root, target) => readBoundedProjectSource(root, target, MAX_EXTRA_FILE_BYTES);

async function collectAdapterSpecificSources(root) {
  const records = [];
  const rootReal = await fs.realpath(root);
  let observedFiles = 0;
  let relevantFiles = 0;
  let observedDirectories = 0;
  let truncated = false;
  let sourcePaths;
  try {
    sourcePaths = await projectSourcePaths(rootReal);
  } catch {
    return { records, observedFiles: 0, truncated: true };
  }

  async function visit(directory, relativeDirectory = '', depth = 0) {
    if (truncated) return;
    if (depth > MAX_EXTRA_DEPTH) {
      truncated = true;
      return;
    }
    const state = await fs.lstat(directory).catch(() => null);
    if (!state) {
      truncated = true;
      return;
    }
    if (state.isSymbolicLink()) return;
    if (!state.isDirectory()) {
      truncated = true;
      return;
    }
    const realDirectory = await fs.realpath(directory).catch(() => '');
    if (!realDirectory || !inside(rootReal, realDirectory)) {
      truncated = true;
      return;
    }
    observedDirectories += 1;
    if (observedDirectories > MAX_EXTRA_DIRECTORIES) {
      truncated = true;
      return;
    }
    let entries;
    try {
      entries = await fs.readdir(realDirectory, { withFileTypes: true });
    } catch {
      truncated = true;
      return;
    }
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      if (truncated) break;
      const relativePath = relativeDirectory
        ? `${relativeDirectory}/${entry.name}`
        : entry.name;
      if (sensitiveRelativePath(relativePath)) continue;
      if (sourcePaths && !sourcePaths.files.has(relativePath)
        && !sourcePaths.directories.has(relativePath)) continue;
      const absolutePath = path.join(realDirectory, entry.name);
      const entryState = await fs.lstat(absolutePath).catch(() => null);
      if (!entryState) {
        truncated = true;
        break;
      }
      if (entryState.isSymbolicLink()) continue;
      if (entryState.isDirectory()) {
        if (EXCLUDED_DIRECTORIES.has(entry.name)) continue;
        await visit(absolutePath, relativePath, depth + 1);
        continue;
      }
      if (!entryState.isFile()) continue;
      observedFiles += 1;
      if (observedFiles > MAX_EXTRA_FILES) {
        truncated = true;
        break;
      }
      const classification = extraClassification(slash(relativePath));
      if (!classification) continue;
      relevantFiles += 1;
      if (relevantFiles > MAX_EXTRA_RELEVANT_FILES) {
        truncated = true;
        break;
      }
      let source;
      try {
        source = await readBoundedAdapterSource(rootReal, absolutePath);
      } catch {
        truncated = true;
        break;
      }
      if (!source) continue;
      records.push({
        path: slash(relativePath),
        digest: contentDigest(source.bytes),
        size: source.size,
        kind: classification.kind,
        target: classification.target,
      });
    }
  }

  await visit(rootReal);
  return {
    records,
    observedFiles: Math.min(observedFiles, MAX_EXTRA_FILES),
    truncated,
  };
}

function sourceRecord(record, kind) {
  return {
    path: record.path,
    digest: record.digest,
    size: record.size,
    kind,
    target: targetForPath(record.path),
  };
}
function authorityRoots(discovery) {
  return [
    ...discovery.productAuthorities.map((entry) => ({
      path: entry.path,
      digest: entry.digest,
      fileCount: entry.fileCount,
      kind: 'product-authority',
    })),
    ...discovery.designAuthorities.map((entry) => ({
      path: entry.path,
      digest: entry.digest,
      fileCount: entry.fileCount,
      kind: 'design-authority',
    })),
  ].sort((left, right) => (
    left.kind.localeCompare(right.kind) || left.path.localeCompare(right.path)
  ));
}
function deduplicateSources(records) {
  const byPath = new Map();
  for (const record of records) {
    const current = byPath.get(record.path);
    if (!current || ['preview', 'platform-config'].includes(record.kind)) {
      byPath.set(record.path, record);
    }
  }
  return [...byPath.values()].sort((left, right) => left.path.localeCompare(right.path));
}
function projectOwners(discovery) {
  return [
    ...discovery.componentOwners.map((entry) => ({
      id: ownerId('component', entry.path),
      kind: 'component',
      path: entry.path,
      digest: entry.digest,
      disposition: 'preserve',
    })),
    ...discovery.tokensAndThemes.map((entry) => ({
      id: ownerId('token', entry.path),
      kind: 'token',
      path: entry.path,
      digest: entry.digest,
      disposition: 'preserve',
    })),
    ...discovery.assetSources.map((entry) => ({
      id: ownerId('asset', entry.path),
      kind: 'asset',
      path: entry.path,
      digest: entry.digest,
      disposition: 'preserve',
    })),
  ].sort((left, right) => left.path.localeCompare(right.path));
}
function projectTargets(sources) {
  const targets = new Set(
    sources.map(({ target }) => target).filter((target) => target !== 'generic'),
  );
  if (!targets.size) targets.add('generic');
  return [...targets].sort();
}

export async function discoverProjectAdapterSnapshot(repoPath) {
  const nominal = path.resolve(String(repoPath || ''));
  const state = await fs.lstat(nominal).catch(() => null);
  if (!state?.isDirectory() || state.isSymbolicLink()) {
    throw new Error('Design Hub adapter repository root is unavailable or unsafe');
  }
  const root = await fs.realpath(nominal);
  const [discovery, extra] = await Promise.all([
    discoverDesignIntentAuthorities(root),
    collectAdapterSpecificSources(root),
  ]);
  const structuredSources = deduplicateSources([
    ...discovery.componentOwners.map((entry) => sourceRecord(entry, 'component')),
    ...discovery.tokensAndThemes.map((entry) => sourceRecord(entry, 'token-theme')),
    ...discovery.assetSources.map((entry) => sourceRecord(entry, 'asset')),
    ...discovery.manifests.map((entry) => sourceRecord(entry, 'manifest')),
    ...extra.records,
  ]);
  let status = discovery.status;
  if (discovery.limits.truncated || extra.truncated) status = 'truncated';
  const snapshot = {
    schemaVersion: 1,
    snapshotId: `snapshot-${discovery.projectRef}`,
    capability: DESIGN_PROJECT_COMPILATION_CAPABILITY,
    projectRef: discovery.projectRef,
    authority: structuredClone(discovery.authority),
    status,
    targets: projectTargets(structuredSources),
    sourcePriority: [...SOURCE_PRIORITY],
    authorityRoots: authorityRoots(discovery),
    structuredSources,
    owners: projectOwners(discovery),
    limits: {
      maxFiles: discovery.limits.maxFiles + MAX_EXTRA_FILES,
      maxFileBytes: Math.max(discovery.limits.maxFileBytes, MAX_EXTRA_FILE_BYTES),
      maxDepth: Math.max(discovery.limits.maxDepth, MAX_EXTRA_DEPTH),
      observedFiles: discovery.limits.observedFiles + extra.observedFiles,
      truncated: discovery.limits.truncated || extra.truncated,
    },
    projectWrites: 0,
    networkRequests: 0,
  };
  validateDesignAdapterContract('project-adapter-snapshot', snapshot);
  assertDesignHubPublicSafe(snapshot);
  return snapshot;
}

export async function inspectProjectAdapterSnapshot(repoPath) {
  const snapshot = await discoverProjectAdapterSnapshot(repoPath);
  return {
    schemaVersion: 1,
    command: 'design-hub adapter snapshot',
    status: snapshot.status,
    snapshot,
    snapshotDigest: designHubDigest(snapshot),
    projectWrites: 0,
    networkRequests: 0,
    limitations: [
      'bounded-source-discovery-only',
      'separate-traversal-and-relevant-record-budgets',
      'symlink-and-repository-escape-safe',
      'unreadable-or-racy-source-marks-snapshot-truncated',
      'target-detection-requires-observed-platform-markers',
      'structured-project-sources-before-pixels',
      'no-runtime-execution',
      'no-project-write',
      'no-stack-migration',
    ],
  };
}
