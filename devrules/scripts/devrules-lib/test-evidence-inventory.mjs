import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  TEST_EVIDENCE_SCHEMA_VERSION,
  hashValue,
  normalizeRelative,
} from './test-evidence-core.mjs';
import {
  DEFAULT_EXCLUDED_TEST_DIRECTORIES,
  MAX_TEST_INSPECTION_BYTES,
  classifyProjectTestAssetPath,
  contentLooksLikeTestConfig,
  couldBeContentDetectedTestConfig,
  inspectDisabledTestMarkers,
  sourceArchiveTestRoots,
} from './test-evidence-classification.mjs';

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function detectManagedRoots(repo) {
  const roots = await exists(path.join(repo, 'devrules', 'template.json')) ? ['devrules'] : [];
  const manifest = path.join(repo, 'template.json');
  const stat = await fs.lstat(manifest).catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (stat?.isFile() && stat.size <= MAX_TEST_INSPECTION_BYTES) {
    roots.push(...sourceArchiveTestRoots(await fs.readFile(manifest, 'utf8')));
  }
  return roots;
}

function isWithinRoot(relativePath, root) {
  return relativePath === root || relativePath.startsWith(`${root}/`);
}

function shouldSkipDirectory(relativePath, managedRoots, additionalExcludes) {
  const normalized = normalizeRelative(relativePath);
  const name = path.posix.basename(normalized);
  return DEFAULT_EXCLUDED_TEST_DIRECTORIES.has(name)
    || additionalExcludes.has(name)
    || managedRoots.some((root) => isWithinRoot(normalized, root));
}

async function readTextPrefix(filePath) {
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(MAX_TEST_INSPECTION_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

async function hashRegularFile(filePath) {
  return new Promise((resolve, reject) => {
    const digest = crypto.createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => digest.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(digest.digest('hex')));
  });
}

async function assetFromPath(filePath, relativePath, category) {
  const stat = await fs.lstat(filePath);
  if (stat.isSymbolicLink()) {
    const target = await fs.readlink(filePath);
    return {
      path: relativePath,
      category,
      kind: 'symlink',
      size: Buffer.byteLength(target),
      mode: stat.mode & 0o777,
      sha256: hashValue(`symlink:${target}`),
      linkTarget: target,
      disabledMarkers: [],
    };
  }
  if (!stat.isFile()) return null;
  return {
    path: relativePath,
    category,
    kind: 'file',
    size: stat.size,
    mode: stat.mode & 0o777,
    sha256: await hashRegularFile(filePath),
    disabledMarkers: category === 'test'
      ? await inspectDisabledTestMarkers(filePath, relativePath, stat.size)
      : [],
  };
}

export async function captureProjectTestInventory(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  const managedRoots = options.managedRoots || await detectManagedRoots(repo);
  const additionalExcludes = new Set(options.excludeDirectories || []);
  const assets = [];

  async function walk(directory, relativeDirectory = '') {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const relativePath = normalizeRelative(path.posix.join(relativeDirectory, entry.name));
      const absolutePath = path.join(repo, ...relativePath.split('/'));
      if (entry.isDirectory()) {
        if (!shouldSkipDirectory(relativePath, managedRoots, additionalExcludes)) await walk(absolutePath, relativePath);
        continue;
      }
      let category = classifyProjectTestAssetPath(relativePath);
      if (!category && couldBeContentDetectedTestConfig(relativePath)) {
        if (entry.isSymbolicLink()) category = 'config';
        else if (entry.isFile()) {
          const stat = await fs.stat(absolutePath);
          if (stat.size <= MAX_TEST_INSPECTION_BYTES
            && contentLooksLikeTestConfig(relativePath, await readTextPrefix(absolutePath))) {
            category = 'config';
          }
        }
      }
      if (!category) continue;
      const asset = await assetFromPath(absolutePath, relativePath, category);
      if (asset) assets.push(asset);
    }
  }

  await walk(repo);
  assets.sort((left, right) => left.path.localeCompare(right.path));
  const identity = assets.map(({ path: assetPath, category, kind, size, mode, sha256, linkTarget = '' }) => ({
    path: assetPath,
    category,
    kind,
    size,
    mode,
    sha256,
    linkTarget,
  }));
  return {
    schemaVersion: TEST_EVIDENCE_SCHEMA_VERSION,
    recordType: 'devrules-project-test-inventory',
    repo,
    managedRoots,
    digest: hashValue(JSON.stringify(identity)),
    assets,
    summary: {
      assetCount: assets.length,
      testCount: assets.filter((asset) => asset.category === 'test').length,
      configCount: assets.filter((asset) => asset.category === 'config').length,
      fixtureCount: assets.filter((asset) => asset.category === 'fixture').length,
      snapshotCount: assets.filter((asset) => asset.category === 'snapshot').length,
      goldenCount: assets.filter((asset) => asset.category === 'golden').length,
      evidenceManifestCount: assets.filter((asset) => asset.category === 'evidence-manifest').length,
    },
  };
}
