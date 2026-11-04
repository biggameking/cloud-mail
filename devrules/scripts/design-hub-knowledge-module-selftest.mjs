import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditCapabilityModules,
  compileCapabilityModuleArtifacts,
} from './devrules-lib/modules/audit.mjs';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = await compileModuleCatalog(root);
const module = catalog.modules.find(({ id }) => id === 'design-knowledge-retrieval');

assert.ok(module);
assert.equal(module.manifest.revision, 3);
assert.deepEqual(module.manifest.provides.capabilities, ['design.knowledge-retrieval@1']);
assert.deepEqual(module.manifest.projections, {});
assert.equal(
  catalog.graph.capabilityOwners.get('design.knowledge-retrieval@1'),
  'design-knowledge-retrieval',
);
assert.ok(module.manifest.requires.modules.includes('design-intent-compiler'));
assert.ok(module.manifest.conformance.fixtures.includes(
  'test:scripts/design-hub-knowledge-routing-selftest.mjs',
));
assert.ok(module.manifest.conformance.fixtures.includes(
  'test:scripts/design-hub-knowledge-real-catalog-selftest.mjs',
));

const compile = await compileCapabilityModuleArtifacts(root, { apply: false });
assert.equal(compile.status, 'current', JSON.stringify(compile.actions));

const audit = await auditCapabilityModules(root);
assert.equal(
  audit.status,
  'pass',
  audit.checks
    .filter(({ ok }) => !ok)
    .map(({ name, detail }) => `${name}: ${detail}`)
    .join('; '),
);

console.log('design-hub knowledge module selftest: PASS');
