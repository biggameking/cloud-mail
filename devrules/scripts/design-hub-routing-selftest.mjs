import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { fileBytes, readJson } from '../hooks/fractal-routing-support.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const moduleRegistry = JSON.parse(await fsp.readFile(path.join(root, 'hooks', 'hooks.module.json'), 'utf8'));
assert.equal(moduleRegistry.schemaVersion, 3);
assert.deepEqual(moduleRegistry.hooks.map(({ id }) => id), [
  'design-intelligence-hub',
  'design-direction-exploration',
]);

function route(prompt) {
  return routeFractalContext(root, { prompt, prefix: '.', maxRoutes: 8 });
}

const explicit = route('Implement and validate the Design Intelligence Hub source registry and Session contract.');
assert.ok(explicit.routes.some(({ id }) => id === 'design-intelligence-hub'));
assert.equal(explicit.receipt.unresolvedDependencies.length, 0);

for (const relPath of ['design-hub/knowledge-registry.json', 'devrules/design-hub/knowledge-registry.json']) {
  const result = routeFractalContext(root, { relPaths: [relPath], prefix: '.', maxRoutes: 8 });
  assert.ok(result.routes.some(({ id }) => id === 'design-intelligence-hub'), relPath);
}
for (const relPath of ['design-hub/styles/catalog.json', 'design-hub/experience-packs/catalog.json', 'devrules/design-hub/evaluation/ui-reconstruction-cases/catalog.json']) {
  const result = routeFractalContext(root, { relPaths: [relPath], prefix: '.', maxRoutes: 8 });
  assert.ok(!result.routes.some(({ id }) => id === 'design-intelligence-hub'), relPath);
  assert.ok(!route(`Update ${relPath}`).routes.some(({ id }) => id === 'design-intelligence-hub'), relPath);
}

const highImpact = route('Design a new product main interface with three structurally distinct design directions, a signature move, product specificity, and anti-references.');
assert.ok(highImpact.routes.some(({ id }) => id === 'design-direction-exploration'));
assert.ok(highImpact.routes.some(({ id }) => id === 'ui-design-standards'));
assert.equal(highImpact.receipt.unresolvedDependencies.length, 0);

for (const prompt of [
  'Adjust the spacing inside the existing settings button and preserve the established design system.',
  'Add an empty state to the current page without changing its visual direction.',
]) {
  const result = route(prompt);
  assert.ok(!result.routes.some(({ id }) => id === 'design-intelligence-hub'));
  assert.ok(!result.routes.some(({ id }) => id === 'design-direction-exploration'));
}

for (const prompt of [
  'Reproduce this screenshot pixel-perfect at the exact viewport.',
  '按给定 Figma 设计稿做高保真还原，不要开放式改版。',
]) {
  const result = route(prompt);
  assert.ok(!result.routes.some(({ id }) => id === 'design-direction-exploration'));
}

const overlayRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'design-hub-routing-'));
try {
  const hooks = path.join(overlayRoot, 'hooks');
  await fsp.mkdir(hooks);
  const modulePath = path.join(hooks, 'hooks.module.json');
  const localPath = path.join(hooks, 'hooks.local.json');
  await fsp.writeFile(modulePath, JSON.stringify({
    schemaVersion: 3,
    hooks: [{ id: 'same-route', when: 'module', workflows: [] }],
  }));
  await fsp.writeFile(localPath, JSON.stringify({
    schemaVersion: 3,
    hooks: [
      { id: 'same-route', when: 'local', workflows: [] },
      { id: 'local-only', when: 'local-only', workflows: [] },
    ],
  }));
  const merged = readJson(localPath);
  assert.equal(merged.hooks.find(({ id }) => id === 'same-route').when, 'local');
  assert.ok(merged.hooks.some(({ id }) => id === 'local-only'));
  assert.ok(fileBytes(localPath) >= fs.statSync(localPath).size + fs.statSync(modulePath).size);
} finally {
  await fsp.rm(overlayRoot, { recursive: true, force: true });
}

process.stdout.write('design-hub routing selftest: PASS\n');
