import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { discoverProjectAdapterSnapshot } from './devrules-lib/design-hub/project-native-adapter.mjs';

async function createAuthorityProject(name) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), `${name}-`));
  await fs.mkdir(path.join(root, 'docs', 'design-materials'), { recursive: true });
  await fs.writeFile(
    path.join(root, 'PRD.md'),
    '# Product\n\nA bounded project used to verify target and source discovery.\n',
  );
  await fs.writeFile(
    path.join(root, 'docs', 'design-materials', 'README.md'),
    '# Design authority\n\nProject-native design decisions remain authoritative.\n',
  );
  await fs.writeFile(
    path.join(root, 'package.json'),
    `${JSON.stringify({ name, private: true }, null, 2)}\n`,
  );
  return root;
}

async function writeMany(directory, count, nameFor, content = 'x') {
  await fs.mkdir(directory, { recursive: true });
  for (let start = 0; start < count; start += 50) {
    const end = Math.min(count, start + 50);
    await Promise.all(Array.from({ length: end - start }, (_, offset) => {
      const index = start + offset;
      return fs.writeFile(path.join(directory, nameFor(index)), content);
    }));
  }
}

const monorepo = await createAuthorityProject('design-hub-multiplatform-monorepo');
try {
  await fs.mkdir(path.join(monorepo, '.storybook'), { recursive: true });
  await fs.mkdir(path.join(monorepo, 'ios'), { recursive: true });
  await fs.mkdir(path.join(monorepo, 'android'), { recursive: true });
  await fs.writeFile(
    path.join(monorepo, '.storybook', 'main.ts'),
    'export default { stories: ["../src/**/*.stories.tsx"] };\n',
  );
  await fs.writeFile(path.join(monorepo, 'ios', 'Info.plist'), '<plist></plist>\n');
  await fs.writeFile(
    path.join(monorepo, 'android', 'AndroidManifest.xml'),
    '<manifest></manifest>\n',
  );

  const snapshot = await discoverProjectAdapterSnapshot(monorepo);
  assert.ok(snapshot.targets.includes('web'));
  assert.ok(snapshot.targets.includes('apple'));
  assert.ok(snapshot.targets.includes('android'));
  assert.equal(
    snapshot.targets.includes('react-native'),
    false,
    'coexisting web, Apple and Android sources must not imply React Native',
  );
} finally {
  await fs.rm(monorepo, { recursive: true, force: true });
}

const reactNative = await createAuthorityProject('design-hub-explicit-react-native');
try {
  await fs.writeFile(
    path.join(reactNative, 'metro.config.js'),
    'module.exports = {};\n',
  );
  const snapshot = await discoverProjectAdapterSnapshot(reactNative);
  assert.ok(snapshot.targets.includes('react-native'));
  assert.ok(snapshot.structuredSources.some(({ path: sourcePath, target }) => (
    sourcePath === 'metro.config.js' && target === 'react-native'
  )));
} finally {
  await fs.rm(reactNative, { recursive: true, force: true });
}

const unrelatedLarge = await createAuthorityProject('design-hub-large-unrelated-scan');
try {
  await writeMany(
    path.join(unrelatedLarge, 'many-files'),
    1100,
    (index) => `entry-${String(index).padStart(4, '0')}.txt`,
  );
  const snapshot = await discoverProjectAdapterSnapshot(unrelatedLarge);
  assert.equal(snapshot.status, 'ready');
  assert.equal(snapshot.limits.truncated, false);
  assert.ok(snapshot.limits.observedFiles > 2000);
  assert.equal(snapshot.projectWrites, 0);
  assert.equal(snapshot.networkRequests, 0);
} finally {
  await fs.rm(unrelatedLarge, { recursive: true, force: true });
}

const relevantBounded = await createAuthorityProject('design-hub-relevant-preview-bound');
try {
  await writeMany(
    path.join(relevantBounded, '.storybook'),
    1001,
    (index) => `preview-${String(index).padStart(4, '0')}.stories.tsx`,
    'export default {};\n',
  );
  const snapshot = await discoverProjectAdapterSnapshot(relevantBounded);
  assert.equal(snapshot.status, 'truncated');
  assert.equal(snapshot.limits.truncated, true);
  assert.equal(snapshot.projectWrites, 0);
  assert.equal(snapshot.networkRequests, 0);
} finally {
  await fs.rm(relevantBounded, { recursive: true, force: true });
}

const symlinkProject = await createAuthorityProject('design-hub-symlink-scan');
const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'design-hub-outside-source-'));
try {
  await fs.writeFile(path.join(outside, 'preview.ts'), 'export default {};\n');
  let symlinkSupported = true;
  try {
    await fs.symlink(path.join(outside, 'preview.ts'), path.join(symlinkProject, 'preview.ts'));
  } catch {
    symlinkSupported = false;
  }
  if (symlinkSupported) {
    const snapshot = await discoverProjectAdapterSnapshot(symlinkProject);
    assert.ok(!snapshot.structuredSources.some(({ path: sourcePath }) => sourcePath === 'preview.ts'));
  }
} finally {
  await fs.rm(symlinkProject, { recursive: true, force: true });
  await fs.rm(outside, { recursive: true, force: true });
}

const ignoredCache = await createAuthorityProject('design-hub-ignored-private-cache');
try {
  execFileSync('git', ['init', '-q', ignoredCache]);
  await fs.writeFile(path.join(ignoredCache, '.gitignore'), 'private-cache/\n');
  const nested = path.join(ignoredCache, 'private-cache', ...Array(18).fill('nested'));
  await fs.mkdir(nested, { recursive: true });
  await fs.writeFile(path.join(nested, 'Info.plist'), Buffer.alloc(1024 * 1024 + 1));
  await fs.mkdir(path.join(ignoredCache, 'KeyFiles'), { recursive: true });
  await fs.writeFile(path.join(ignoredCache, 'KeyFiles', 'Info.plist'), Buffer.alloc(1024 * 1024 + 1));
  const trackedPreview = path.join(ignoredCache, 'private-cache', 'preview.ts');
  await fs.writeFile(trackedPreview, 'export default {};\n');
  execFileSync('git', ['-C', ignoredCache, 'add', '-f', 'private-cache/preview.ts']);
  const snapshot = await discoverProjectAdapterSnapshot(ignoredCache);
  assert.equal(snapshot.status, 'ready', 'ignored caches and protected sources cannot truncate native discovery');
  assert.ok(snapshot.structuredSources.some(source => source.path === 'private-cache/preview.ts'), 'explicitly tracked source remains discoverable');
  assert.ok(!snapshot.structuredSources.some(source => source.path.startsWith('KeyFiles/')));
} finally {
  await fs.rm(ignoredCache, { recursive: true, force: true });
}

console.log('design-hub project-native adapter hardening selftest: PASS');
