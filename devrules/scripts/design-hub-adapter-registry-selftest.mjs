import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  designProductionAdapterInspect,
  designProductionAdapterList,
  loadDesignProductionAdapterRegistry,
} from './devrules-lib/design-hub/adapter-registry.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const loaded = await loadDesignProductionAdapterRegistry(root);
assert.equal(loaded.registry.capability, 'design.project-compilation@1');
assert.equal(loaded.registry.adapterCount, loaded.registry.adapters.length);
assert.equal(loaded.registry.adapters[0].id, 'project-native');
assert.equal(loaded.registry.adapters.filter(({ id }) => id === 'project-native').length, 1);
assert.equal(loaded.registry.sourceAtlasDigest, loaded.sourceAtlasDigest);

for (const adapter of loaded.registry.adapters) {
  if (adapter.id === 'project-native') {
    assert.equal(adapter.status, 'implemented-plan-only');
    assert.equal(adapter.installMode, 'none');
    assert.equal(adapter.executionMode, 'read-only-plan');
    assert.equal(adapter.networkMode, 'none');
    assert.equal(adapter.projectWriteMode, 'none');
    continue;
  }
  assert.notEqual(adapter.status, 'implemented-plan-only');
  assert.notEqual(adapter.rightsMode, 'project-owned');
  assert.ok(adapter.sourceId);
  assert.ok(['descriptor-only', 'research-only', 'blocked'].includes(adapter.status));
  assert.ok(['explicit-local-only', 'forbidden'].includes(adapter.installMode));
  assert.ok(['explicit-local-only', 'forbidden'].includes(adapter.executionMode));
  assert.ok(['explicit-local-only', 'forbidden'].includes(adapter.networkMode));
}

const list = await designProductionAdapterList(root);
assert.equal(list.status, 'ready');
assert.equal(list.adapterCount, loaded.registry.adapterCount);
assert.equal(list.defaultPolicy.selection, 'project-native-first');
assert.equal(list.cloudBoundary.installAuthorized, false);
assert.equal(list.cloudBoundary.externalExecutionAuthorized, false);
assert.equal(list.cloudBoundary.networkAuthorized, false);
assert.equal(list.cloudBoundary.projectWriteAuthorized, false);
assert.equal(list.cloudBoundary.authorityPromotionAuthorized, false);
for (const adapter of list.adapters) {
  assert.equal(adapter.installAuthorized, false);
  assert.equal(adapter.projectWriteAuthorized, false);
  if (adapter.id !== 'project-native') {
    assert.equal(adapter.adoptionRequired, true);
    assert.equal(adapter.executionAuthorized, false);
  }
}

const native = await designProductionAdapterInspect(root, 'project-native');
assert.equal(native.adapter.id, 'project-native');
assert.equal(native.permissions.adopted, true);
assert.equal(native.permissions.installAuthorized, false);
assert.equal(native.permissions.projectWriteAuthorized, false);

const storybook = await designProductionAdapterInspect(root, 'storybook');
assert.equal(storybook.adapter.id, 'storybook');
assert.equal(storybook.permissions.adopted, false);
assert.equal(storybook.permissions.externalExecutionAuthorized, false);
assert.equal(storybook.source.id, 'storybook');
assert.equal(storybook.adapter.sourceStatus, storybook.source.status);
assert.equal(storybook.adapter.integrationMode, storybook.source.integrationMode);
assert.equal(storybook.adapter.reviewAfter, storybook.source.reviewAfter);

await assert.rejects(
  () => designProductionAdapterInspect(root, 'missing-adapter'),
  /adapter-unknown/,
);

console.log('design-hub adapter registry selftest: PASS');
