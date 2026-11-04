import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modulePath = path.join(root, 'modules', 'design-direction-synthesis', 'module.json');
const manifest = JSON.parse(await fs.readFile(modulePath, 'utf8'));
assert.equal(manifest.id, 'design-direction-synthesis');
assert.equal(manifest.revision, 2);
assert.deepEqual(manifest.provides.capabilities, ['design.direction-synthesis@1']);
assert.deepEqual(manifest.requires.modules, [
  'design-intelligence-hub',
  'design-intent-compiler',
  'design-knowledge-retrieval',
]);
assert.deepEqual(manifest.requires.capabilities, [
  'design.hub-contract@1',
  'design.intent@1',
  'design.knowledge-retrieval@1',
]);
assert.equal(manifest.policy.dataEgress, 'none');
assert.equal(manifest.policy.background, 'forbidden');
assert.deepEqual(manifest.projections, {});
assert.equal(
  manifest.resources.find(({ id }) => id === 'direction-contract-data')?.source,
  'design-hub/direction-schema-registry.json',
);
const schemaRegistry = JSON.parse(await fs.readFile(
  path.join(root, 'design-hub', 'direction-schema-registry.json'),
  'utf8',
));
assert.equal(schemaRegistry.capability, 'design.direction-synthesis@1');
assert.deepEqual(schemaRegistry.contracts.map(({ kind }) => kind), [
  'direction-synthesis-request',
  'direction-candidate-set',
  'candidate-workspace-receipt',
  'direction-retry-plan',
]);
assert.equal(schemaRegistry.strictness.requiredDifferentAxis, 'macrostructure');
assert.equal(schemaRegistry.strictness.projectWrites, 'forbidden');
const declared = [];
for (const resource of manifest.resources) {
  if (resource.mode === 'file') declared.push(resource.source);
  else if (resource.mode === 'set') {
    for (const file of resource.files) declared.push(`${resource.source}/${file}`);
  }
}
for (const relative of declared) {
  const exists = await fs.access(path.join(root, ...relative.split('/'))).then(() => true, () => false);
  assert.ok(exists, relative);
}
const catalogPath = path.join(root, 'scripts', 'devrules-lib', 'modules', 'catalog.mjs');
if (await fs.access(catalogPath).then(() => true, () => false)) {
  const { compileModuleCatalog } = await import(pathToFileURL(catalogPath));
  const catalog = await compileModuleCatalog(root);
  const module = catalog.modules.find(({ id }) => id === manifest.id);
  assert.ok(module);
  assert.equal(catalog.graph.capabilityOwners.get('design.direction-synthesis@1'), manifest.id);
  assert.equal(catalog.graph.issues.length, 0, JSON.stringify(catalog.graph.issues));
  const owned = new Set(declared);
  for (const other of catalog.modules.filter(({ id }) => id !== manifest.id)) {
    for (const resource of other.manifest.resources) {
      const paths = resource.mode === 'file'
        ? [resource.source]
        : resource.mode === 'set'
          ? resource.files.map((file) => `${resource.source}/${file}`)
          : [`${resource.source}/**`];
      assert.deepEqual(paths.filter((entry) => owned.has(entry)), [], `${other.id} overlaps direction resources`);
    }
  }
}
console.log('design-hub direction module selftest: PASS');
