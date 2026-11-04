import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
const execFile = promisify(execFileCallback);
import { projectSourcePaths, readBoundedProjectSource } from './bounded-project-source.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { sensitiveRelativePath } from '../../../hooks/safeguard-safe-io.mjs';

import {
  assertDesignHubPublicSafe,
  designHubDigest,
} from './contract.mjs';

const MAX_FILES = 20_000;
const MAX_RELEVANT_FILES = 4_000;
const MAX_DIRECTORIES = 5_000;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_ASSET_FILE_BYTES = 4 * 1024 * 1024;
const MAX_CATEGORY_FILES = 256;
const MAX_DEPTH = 16;
const EXCLUDED_DIRECTORIES = new Set([
  '.git', '.hg', '.svn', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache',
  '.build', '.swiftpm', 'node_modules', 'vendor', 'Pods', 'DerivedData', 'dist',
  'build', 'Build', 'coverage', 'target', 'releases', 'devrules',
]);

function slash(value) {
  return String(value).split(path.sep).join('/');
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function contentDigest(value) {
  return `sha256:${sha256(value)}`;
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === ''
    || (!relative.startsWith(`..${path.sep}`)
      && relative !== '..'
      && !path.isAbsolute(relative));
}

function canonicalRemoteIdentity(remote) {
  const value = String(remote || '').trim().replaceAll('\\', '/');
  if (!value) return '';
  const scp = /^git@([^:]+):(.+)$/.exec(value);
  const normalized = scp ? `https://${scp[1]}/${scp[2]}` : value;
  return normalized.replace(/\.git$/i, '').replace(/\/$/, '').toLowerCase();
}

async function readOriginRemote(root) {
  const marker = await fs.lstat(path.join(root, '.git')).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
  if (!marker) return '';
  if (marker.isSymbolicLink() || (!marker.isFile() && !marker.isDirectory())) throw new Error('Design Hub Git identity is unsafe');
  const options = {encoding:'utf8',timeout:5000,maxBuffer:65536,env:{...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}};
  const top = (await execFile('git',['-C',root,'rev-parse','--show-toplevel'],options)).stdout.trim();
  if (await fs.realpath(top) !== root) throw new Error('Design Hub Git identity does not match repository root');
  try {
    return (await execFile('git',['-C',root,'config','--local','--get','remote.origin.url'],options)).stdout.trim();
  } catch (error) {
    if (error.code === 1 && !error.stdout && !error.stderr) return '';
    throw error;
  }
}

function productOwner(relativePath) {
  const lower = relativePath.toLowerCase();
  if (lower === 'docs/product-authority/readme.md'
    || lower === 'docs/product-authority/snapshot-manifest.json'
    || /^docs\/product-authority\/snapshot\/[^/]+-prd\.(?:md|json|ya?ml)$/.test(lower)) {
    return { rank: 0, root: 'docs/product-authority', kind: 'authority-index' };
  }
  // The concise register is a fallback when no detailed PRD exists. Its normal
  // coexistence with a PRD is not evidence that two requirements documents clash.
  if (lower === 'product.md') return { rank: 2, root: 'PRODUCT.md', kind: 'product-register' };
  if (/^(?:prd|product-requirements|requirements)\.(?:md|json|ya?ml)$/.test(lower)) {
    return { rank: 1, root: relativePath, kind: 'canonical-product' };
  }
  if (/^docs\/(?:prd|product-requirements|requirements)\.(?:md|json|ya?ml)$/.test(lower)
    || /^docs\/[^/]+-prd\.(?:md|json|ya?ml)$/.test(lower)) {
    return { rank: 1, root: relativePath, kind: 'canonical-product' };
  }
  if (/^docs\/(?:product|product-architecture|information-architecture|ia)(?:\/|\.)/.test(lower)) {
    return { rank: 3, root: relativePath, kind: 'product-support' };
  }
  if (/^(?:product|requirements)(?:\/|\.)/.test(lower)) {
    return { rank: 3, root: relativePath, kind: 'product-support' };
  }
  return null;
}

function designOwner(relativePath) {
  const lower = relativePath.toLowerCase();
  if (lower.startsWith('docs/design-materials/')) return { rank: 0, root: 'docs/design-materials' };
  if (lower === 'docs/product-authority/snapshot/design-materials-alignment.md') {
    return { rank: 1, root: relativePath };
  }
  if (lower.startsWith('docs/product-authority/snapshot/design-materials/')) {
    return { rank: 1, root: 'docs/product-authority/snapshot/design-materials' };
  }
  if (lower === 'design.md') return { rank: 2, root: 'DESIGN.md' };
  if (lower.startsWith('docs/design-system/')) return { rank: 3, root: 'docs/design-system' };
  if (lower.startsWith('docs/design/')) return { rank: 4, root: 'docs/design' };
  if (/^(?:design\.config\.json|design-system\.json|tokens\.json)$/.test(lower)) {
    return { rank: 5, root: relativePath };
  }
  return null;
}

function categoryFor(relativePath) {
  const lower = relativePath.toLowerCase();
  if (/(^|\/)(?:tokens?|theme|themes)(?:\/|\.|-)/.test(lower)
    || /(?:tailwind\.config|theme\.(?:ts|tsx|js|json|css|scss)|tokens?\.(?:ts|js|json|css))$/.test(lower)) {
    return 'token-theme';
  }
  if (/(^|\/)(?:components?|views?|screens?|pages?)\//.test(lower)
    && /\.(?:tsx?|jsx?|vue|svelte|swift|kt|kts|dart|html|astro)$/.test(lower)) {
    return 'component';
  }
  if (/(?:views?|screens?|components?|sheets?)(?:\+[^/]+)?\.swift$/.test(lower)) {
    return 'component';
  }
  if (/(?:\.xcassets\/|\/res\/(?:drawable|mipmap)|(^|\/)assets?\/|(^|\/)public\/)/.test(lower)) {
    return 'asset';
  }
  if (/(^|\/)(?:package\.json|package\.swift|cargo\.toml|pubspec\.yaml|build\.gradle(?:\.kts)?|pom\.xml|project\.pbxproj|vite\.config\.[cm]?[jt]s)$/.test(lower)) {
    return 'manifest';
  }
  return '';
}

const readBoundedAuthoritySource = (root, target) => readBoundedProjectSource(root, target, MAX_FILE_BYTES);


async function collectFiles(root) {
  const records = [];
  const rootReal = await fs.realpath(root);
  let observedFiles = 0;
  let observedDirectories = 0;
  let relevantFiles = 0;
  let truncated = false;
  let sourcePaths;
  try {
    sourcePaths = await projectSourcePaths(rootReal);
  } catch {
    return { records, observed: 0, truncated: true };
  }

  async function visit(directory, relativeDirectory = '', depth = 0) {
    if (truncated) return;
    if (depth > MAX_DEPTH) {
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
    if (observedDirectories > MAX_DIRECTORIES) {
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
      const relativePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name;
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
      if (observedFiles > MAX_FILES) {
        truncated = true;
        break;
      }

      const normalizedPath = slash(relativePath);
      const product = productOwner(normalizedPath);
      const design = designOwner(normalizedPath);
      const category = categoryFor(normalizedPath);
      if (!product && !design && !category) continue;

      relevantFiles += 1;
      if (relevantFiles > MAX_RELEVANT_FILES) {
        truncated = true;
        break;
      }

      let source;
      try {
        source = category === 'asset' && !product && !design
          ? await readBoundedProjectSource(rootReal, absolutePath, MAX_ASSET_FILE_BYTES)
          : await readBoundedAuthoritySource(rootReal, absolutePath);
      } catch {
        truncated = true;
        break;
      }
      if (!source) continue;
      records.push({
        path: normalizedPath,
        size: source.size,
        digest: contentDigest(source.bytes),
        product,
        design,
        category,
      });
    }
  }

  await visit(rootReal);
  return {
    records,
    observed: Math.min(observedFiles, MAX_FILES),
    truncated,
  };
}

function publicFile(record) {
  return { path: record.path, digest: record.digest, size: record.size };
}

function selectedProductAuthorities(records) {
  const grouped = new Map();
  for (const record of records) {
    if (!record.product) continue;
    const current = grouped.get(record.product.root) || {
      root: record.product.root,
      rank: record.product.rank,
      kind: record.product.kind,
      files: [],
    };
    current.files.push(publicFile(record));
    grouped.set(record.product.root, current);
  }
  const groups = [...grouped.values()];
  if (!groups.length) return [];
  const rank = Math.min(...groups.map(({ rank: value }) => value));
  return groups.filter(({ rank: value }) => value === rank).map((group) => ({
    path: group.root,
    digest: designHubDigest(group.files.sort((left, right) => left.path.localeCompare(right.path))),
    fileCount: group.files.length,
    kind: group.kind,
  }));
}

function selectedDesignAuthorities(records) {
  const grouped = new Map();
  for (const record of records) {
    if (!record.design) continue;
    const current = grouped.get(record.design.root) || {
      root: record.design.root,
      rank: record.design.rank,
      files: [],
    };
    current.files.push(publicFile(record));
    grouped.set(record.design.root, current);
  }
  const groups = [...grouped.values()];
  if (!groups.length) return [];
  const rank = Math.min(...groups.map(({ rank: value }) => value));
  return groups.filter(({ rank: value }) => value === rank).map((group) => ({
    path: group.root,
    digest: designHubDigest(group.files.sort((left, right) => left.path.localeCompare(right.path))),
    fileCount: group.files.length,
  }));
}

function categoryFiles(records, category, limit = MAX_CATEGORY_FILES) {
  return records
    .filter((record) => record.category === category)
    .map(publicFile)
    .sort((left, right) => left.path.localeCompare(right.path))
    .slice(0, limit);
}

export async function discoverDesignIntentAuthorities(repoPath) {
  const nominal = path.resolve(String(repoPath || ''));
  const nominalState = await fs.lstat(nominal).catch(() => null);
  if (!nominalState?.isDirectory() || nominalState.isSymbolicLink()) {
    throw new Error('Design Hub repository root is unavailable or unsafe');
  }
  const root = await fs.realpath(nominal);
  const remote = await readOriginRemote(root);
  const repositoryIdentity = canonicalRemoteIdentity(remote) || root;
  const projectRef = `project-${sha256(repositoryIdentity).slice(0, 16)}`;
  const collected = await collectFiles(root);
  const productAuthorities = selectedProductAuthorities(collected.records);
  const designAuthorities = selectedDesignAuthorities(collected.records);
  const conflicts = [];
  if (productAuthorities.length > 1) conflicts.push('multiple-equal-priority-product-authorities');
  if (designAuthorities.length > 1) conflicts.push('multiple-equal-priority-design-authorities');
  const status = conflicts.length
    ? 'conflict'
    : productAuthorities.length && designAuthorities.length
      ? 'ready'
      : 'coarse';
  const tokensAndThemes = categoryFiles(collected.records, 'token-theme');
  const componentOwners = categoryFiles(collected.records, 'component');
  const assetSources = categoryFiles(collected.records, 'asset');
  const manifests = categoryFiles(collected.records, 'manifest');
  const categoryTruncated = ['token-theme','component','asset','manifest'].some(category => collected.records.filter(record => record.category === category).length > MAX_CATEGORY_FILES);
  const authority = {
    projectAuthorityDigest: designHubDigest({
      projectRef,
      productAuthorities,
      designAuthorities,
      tokensAndThemes,
      componentOwners,
      assetSources,
      manifests,
    }),
    productAuthorityDigest: designHubDigest(productAuthorities),
    designAuthorityDigest: designHubDigest(designAuthorities),
  };
  const result = {
    schemaVersion: 2,
    status,
    projectRef,
    authority,
    productAuthorities,
    designAuthorities,
    tokensAndThemes,
    componentOwners,
    assetSources,
    manifests,
    conflicts,
    limits: {
      maxFiles: MAX_FILES,
      maxFileBytes: MAX_ASSET_FILE_BYTES,
      maxDepth: MAX_DEPTH,
      observedFiles: collected.observed,
      truncated: collected.truncated || categoryTruncated,
    },
  };
  assertDesignHubPublicSafe(result);
  return result;
}
