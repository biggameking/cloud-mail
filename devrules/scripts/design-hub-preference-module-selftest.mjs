import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditCapabilityModules,
  compileCapabilityModuleArtifacts,
} from './devrules-lib/modules/audit.mjs';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = await compileModuleCatalog(root);
const module = catalog.modules.find(({ id }) => id === 'design-preference-learning');
assert.ok(module);
assert.equal(module.manifest.revision, 1);
assert.equal(module.manifest.origin.sourceRevision, 'revision:1');
assert.deepEqual(module.manifest.provides.capabilities, [
  'design.preference-learning@1',
]);
assert.equal(
  catalog.graph.capabilityOwners.get('design.preference-learning@1'),
  'design-preference-learning',
);
assert.deepEqual(module.manifest.requires.modules, [
  'design-intelligence-hub',
  'design-intent-compiler',
  'design-knowledge-retrieval',
  'design-direction-synthesis',
  'design-critique-pairwise',
  'design-project-compilation',
]);
assert.deepEqual(module.manifest.projections, {});
assert.deepEqual(module.manifest.policy, {
  effects: ['local-read', 'local-write'],
  credentials: 'none',
  credentialRefs: [],
  dataEgress: 'none',
  globalMutation: 'forbidden',
  background: 'forbidden',
});
assert.deepEqual(module.manifest.activation.routes, ['design-preference-learning']);
assert.deepEqual(module.manifest.activation.commands, ['design-hub-preference']);
assert.deepEqual(module.manifest.activation.capabilities, ['design.preference-learning@1']);

for (const fixture of module.manifest.conformance.fixtures) {
  const relativePath = fixture.replace(/^test:/, '');
  await fs.access(path.join(root, relativePath));
}

function resourcePaths(manifest) {
  return new Set(manifest.resources.flatMap((resource) => {
    if (resource.mode === 'file') return [resource.source];
    if (resource.mode === 'set') {
      return resource.files.map((file) => `${resource.source}/${file}`);
    }
    return [`${resource.source}/**`];
  }));
}
const preferencePaths = resourcePaths(module.manifest);
for (const requiredId of module.manifest.requires.modules) {
  const dependency = catalog.modules.find(({ id }) => id === requiredId);
  assert.ok(dependency, requiredId);
  const overlap = [...preferencePaths]
    .filter((entry) => resourcePaths(dependency.manifest).has(entry));
  assert.deepEqual(overlap, [], `${requiredId}: ${overlap.join(', ')}`);
}

const commandResource = module.manifest.resources
  .find(({ id }) => id === 'preference-command');
assert.equal(commandResource?.source, 'scripts/design-hub-preference.mjs');
const routeResource = module.manifest.resources
  .find(({ id }) => id === 'preference-routes');
assert.equal(routeResource?.source, 'hooks/hooks.preference.module.json');
const templateResource = module.manifest.resources
  .find(({ id }) => id === 'preference-templates');
assert.equal(templateResource?.files.length, 8);

const compile = await compileCapabilityModuleArtifacts(root, { apply: false });
assert.equal(compile.status, 'current', JSON.stringify(compile.actions));
const audit = await auditCapabilityModules(root);
assert.equal(
  audit.status,
  'pass',
  audit.checks.filter(({ ok }) => !ok)
    .map(({ name, detail }) => `${name}: ${detail}`)
    .join('; '),
);

console.log('design-hub preference module selftest: PASS');
