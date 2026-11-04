#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { capabilityLifecycleCatalog, validateCapabilityLifecycleCatalog } from './devrules-lib/capability-lifecycle-catalog.mjs';
import {
  compileModuleCatalog,
  matchExternalAdoptionToModules,
} from './devrules-lib/modules/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = await compileModuleCatalog(root);

function adoption(source, identity, capabilities) {
  return {
    id: 'adoption-0123456789abcdef',
    source: { canonical: source, identity },
    capabilities: capabilities.map((capability) => {
      const [id, version] = capability.split('@');
      return { id, version: Number(version) };
    }),
  };
}

const exact = matchExternalAdoptionToModules(catalog, adoption(
  'npm:pi-web-access@0.24.0',
  'npm:pi-web-access',
  ['web.search@1', 'web.fetch@1'],
));
assert.equal(exact.status, 'matched-shared-module');
assert.equal(exact.matchedModule.moduleId, 'web-acquisition');
assert.equal(exact.matchedModule.capabilityCoverage.complete, true);
assert.equal(exact.matchedModule.lifecycleImplementationId, 'pi-web-acquisition');
assert.equal(exact.promotionAuthorized, false);
assert.equal(exact.replacementRuntimeAttributionAllowed, false);

const oldRevision = matchExternalAdoptionToModules(catalog, adoption(
  'npm:pi-web-access@0.23.0',
  'npm:pi-web-access',
  ['web.search@1'],
));
assert.equal(oldRevision.status, 'source-revision-mismatch');
assert.equal(oldRevision.matchedModule, null);

const otherProvider = matchExternalAdoptionToModules(catalog, adoption(
  'connector:other-search@1',
  'connector:other-search',
  ['web.search@1'],
));
assert.equal(otherProvider.status, 'existing-capability-owner');
assert.deepEqual(otherProvider.capabilityOwnerIds, ['web-acquisition']);

const unknown = matchExternalAdoptionToModules(catalog, adoption(
  'connector:unmapped@1',
  'connector:unmapped',
  [],
));
assert.equal(unknown.status, 'no-shared-module');

const emptyExact = matchExternalAdoptionToModules(catalog, adoption(
  'npm:pi-web-access@0.24.0',
  'npm:pi-web-access',
  [],
));
assert.equal(emptyExact.status, 'no-shared-module', 'an empty capability set may not match a shared module');
assert.equal(emptyExact.matchedModule, null);

const lifecycle = capabilityLifecycleCatalog();
assert.deepEqual(validateCapabilityLifecycleCatalog(lifecycle), []);
for (const implementation of lifecycle.implementations) {
  const module = catalog.graph.modules.get(implementation.moduleId);
  assert.ok(module, `lifecycle module link must resolve: ${implementation.moduleId}`);
  assert.equal(module.manifest.lifecycle.implementationId, implementation.id);
  assert.deepEqual(
    implementation.capabilities.map(({ identity }) => identity).sort(),
    [...module.manifest.provides.capabilities].sort(),
  );
  assert.equal(implementation.rollback.identity, module.manifest.origin.source);
  assert.equal(implementation.rollback.sourceRevision, module.manifest.origin.sourceRevision);
}

console.log('capability module adoption/lifecycle selftest: PASS');
