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
const module = catalog.modules.find(({ id }) => id === 'delivery-validation-lanes');
assert.ok(module);
assert.equal(module.manifest.revision, 2);
assert.deepEqual(module.manifest.provides.capabilities, [
  'delivery.validation-lanes@1',
]);
assert.equal(
  catalog.graph.capabilityOwners.get('delivery.validation-lanes@1'),
  'delivery-validation-lanes',
);
assert.deepEqual(module.manifest.projections, {});
assert.deepEqual(module.manifest.policy.effects, ['local-read']);
assert.equal(module.manifest.policy.dataEgress, 'none');
assert.equal(module.manifest.policy.globalMutation, 'forbidden');
assert.equal(module.manifest.policy.background, 'forbidden');

const resources = new Map(module.manifest.resources.map((item) => [item.id, item]));
assert.equal(
  resources.get('validation-lanes-runtime')?.source,
  'scripts/devrules-lib/delivery/validation-lanes.mjs',
);
assert.equal(
  resources.get('validation-lanes-route')?.source,
  'hooks/hooks.delivery-validation.module.json',
);
for (const fixture of [
  'test:scripts/delivery-validation-lanes-selftest.mjs',
  'test:scripts/delivery-validation-lanes-cli-selftest.mjs',
  'test:scripts/delivery-validation-lanes-routing-selftest.mjs',
  'test:scripts/delivery-validation-lanes-module-selftest.mjs',
]) {
  assert.ok(module.manifest.conformance.fixtures.includes(fixture), fixture);
}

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

console.log('delivery validation lanes module selftest: PASS');
