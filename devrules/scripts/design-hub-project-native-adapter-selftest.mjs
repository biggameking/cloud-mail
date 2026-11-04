import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { adapterFixture } from './design-hub-adapter-fixtures.mjs';
import {
  discoverProjectAdapterSnapshot,
  inspectProjectAdapterSnapshot,
} from './devrules-lib/design-hub/project-native-adapter.mjs';

async function writeNoiseFiles(root, count) {
  await fs.mkdir(root, { recursive: true });
  for (let start = 0; start < count; start += 50) {
    const end = Math.min(count, start + 50);
    await Promise.all(Array.from({ length: end - start }, (_, offset) => {
      const index = start + offset;
      return fs.writeFile(
        path.join(root, `file-${String(index).padStart(4, '0')}.txt`),
        `irrelevant-${index}\n`,
      );
    }));
  }
}

const fixture = await adapterFixture();
const externalRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'design-hub-adapter-external-'));
try {
  const first = fixture.snapshot;
  const second = await discoverProjectAdapterSnapshot(fixture.repo);
  assert.deepEqual(second, first);
  assert.equal(first.status, 'ready');
  assert.equal(first.projectWrites, 0);
  assert.equal(first.networkRequests, 0);
  assert.ok(first.targets.includes('web'));
  assert.deepEqual(first.sourcePriority, [
    'project-design-authority',
    'project-tokens-themes',
    'project-components',
    'project-assets',
    'external-structured-metadata',
    'pixel-reference-last',
  ]);

  const sourcePaths = first.structuredSources.map(({ path: value }) => value);
  assert.ok(sourcePaths.includes('package.json'));
  assert.ok(sourcePaths.includes('src/components/PrimaryView.tsx'));
  assert.ok(sourcePaths.includes('src/theme/tokens.ts'));
  assert.ok(sourcePaths.includes('src/assets/icon.svg'));
  assert.ok(sourcePaths.includes('.storybook/main.ts'));
  assert.ok(sourcePaths.every((entry) => !entry.includes('node_modules')));
  assert.deepEqual(sourcePaths, [...sourcePaths].sort());

  const ownerKinds = new Set(first.owners.map(({ kind }) => kind));
  assert.ok(ownerKinds.has('component'));
  assert.ok(ownerKinds.has('token'));
  assert.ok(ownerKinds.has('asset'));
  assert.ok(first.owners.every(({ disposition }) => disposition === 'preserve'));
  assert.ok(first.authorityRoots.some(({ kind }) => kind === 'product-authority'));
  assert.ok(first.authorityRoots.some(({ kind }) => kind === 'design-authority'));
  assert.equal(first.limits.truncated, false);

  const noiseRoot = path.join(fixture.repo, 'misc-noise');
  await writeNoiseFiles(noiseRoot, 1100);
  const largeRepository = await discoverProjectAdapterSnapshot(fixture.repo);
  assert.equal(largeRepository.status, 'ready');
  assert.equal(largeRepository.limits.truncated, false);
  assert.ok(largeRepository.limits.maxFiles >= 40_000);
  assert.ok(largeRepository.limits.observedFiles > 2000);
  assert.deepEqual(
    largeRepository.structuredSources.map(({ path: value }) => value),
    sourcePaths,
  );
  await fs.rm(noiseRoot, { recursive: true, force: true });

  await fs.mkdir(path.join(fixture.repo, 'ios'), { recursive: true });
  await fs.mkdir(path.join(fixture.repo, 'android'), { recursive: true });
  await fs.writeFile(path.join(fixture.repo, 'ios', 'Info.plist'), '<plist></plist>\n');
  await fs.writeFile(
    path.join(fixture.repo, 'android', 'AndroidManifest.xml'),
    '<manifest></manifest>\n',
  );
  const nativeMarkers = await discoverProjectAdapterSnapshot(fixture.repo);
  assert.ok(nativeMarkers.targets.includes('apple'));
  assert.ok(nativeMarkers.targets.includes('android'));
  assert.ok(!nativeMarkers.targets.includes('react-native'));

  const outsideMetro = path.join(externalRoot, 'metro.config.js');
  await fs.writeFile(outsideMetro, 'module.exports = {};\n');
  const linkedMetro = path.join(fixture.repo, 'metro.config.js');
  let symlinkCreated = false;
  try {
    await fs.symlink(outsideMetro, linkedMetro);
    symlinkCreated = true;
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOSYS'].includes(error?.code)) throw error;
  }
  if (symlinkCreated) {
    const symlinkSafe = await discoverProjectAdapterSnapshot(fixture.repo);
    assert.ok(!symlinkSafe.structuredSources.some(({ path: value }) => value === 'metro.config.js'));
    assert.ok(!symlinkSafe.targets.includes('react-native'));
    await fs.rm(linkedMetro, { force: true });
  }

  await fs.writeFile(linkedMetro, 'module.exports = {};\n');
  const explicitReactNative = await discoverProjectAdapterSnapshot(fixture.repo);
  assert.ok(explicitReactNative.targets.includes('react-native'));
  await fs.rm(linkedMetro, { force: true });

  let deep = path.join(fixture.repo, 'deep');
  for (let index = 0; index < 18; index += 1) deep = path.join(deep, `level-${index}`);
  await fs.mkdir(deep, { recursive: true });
  await fs.writeFile(path.join(deep, 'metro.config.js'), 'module.exports = {};\n');
  const depthBounded = await discoverProjectAdapterSnapshot(fixture.repo);
  assert.equal(depthBounded.status, 'truncated');
  assert.equal(depthBounded.limits.truncated, true);
  await fs.rm(path.join(fixture.repo, 'deep'), { recursive: true, force: true });

  const inspected = await inspectProjectAdapterSnapshot(fixture.repo);
  assert.equal(inspected.command, 'design-hub adapter snapshot');
  assert.equal(inspected.projectWrites, 0);
  assert.equal(inspected.networkRequests, 0);
  assert.ok(inspected.limitations.includes('separate-traversal-and-relevant-record-budgets'));
  assert.ok(inspected.limitations.includes('symlink-and-repository-escape-safe'));
  assert.ok(inspected.limitations.includes('target-detection-requires-observed-platform-markers'));
  assert.ok(!JSON.stringify(inspected).includes(fixture.repo));

  console.log('design-hub project-native adapter selftest: PASS');
} finally {
  await fixture.cleanup();
  await fs.rm(externalRoot, { recursive: true, force: true });
}
