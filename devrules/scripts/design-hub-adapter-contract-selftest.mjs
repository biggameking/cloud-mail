import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DESIGN_ADAPTER_CONTRACT_KINDS,
  DesignAdapterContractError,
  validateDesignAdapterContract,
} from './devrules-lib/design-hub/adapter-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = [
  ['production-adapter-registry', 'design-hub/adapter-registry.json'],
  ['production-adapter-descriptor', 'templates/design-hub/production-adapter-descriptor.template.json'],
  ['project-adapter-snapshot', 'templates/design-hub/project-adapter-snapshot.template.json'],
  ['project-compilation-request', 'templates/design-hub/project-compilation-request.template.json'],
  ['project-compilation-plan', 'templates/design-hub/project-compilation-plan.template.json'],
  ['project-compilation-receipt', 'templates/design-hub/project-compilation-receipt.template.json'],
];

assert.deepEqual(DESIGN_ADAPTER_CONTRACT_KINDS, fixtures.map(([kind]) => kind));
const loaded = new Map();
for (const [kind, relativePath] of fixtures) {
  const value = JSON.parse(await fs.readFile(path.join(root, relativePath), 'utf8'));
  loaded.set(kind, value);
  assert.equal(validateDesignAdapterContract(kind, value).status, 'valid', kind);
}

const unknown = structuredClone(loaded.get('project-compilation-request'));
unknown.unreviewed = true;
assert.throws(
  () => validateDesignAdapterContract('project-compilation-request', unknown),
  (error) => error instanceof DesignAdapterContractError && error.code === 'unknown-field',
);

const writePermission = structuredClone(loaded.get('project-compilation-request'));
writePermission.permissions.projectWrite = true;
assert.throws(
  () => validateDesignAdapterContract('project-compilation-request', writePermission),
  /cloud-permission-forbidden/,
);

const missingNative = structuredClone(loaded.get('project-compilation-request'));
missingNative.requestedAdapterIds = ['storybook'];
assert.throws(
  () => validateDesignAdapterContract('project-compilation-request', missingNative),
  /project-native-adapter-required/,
);

const generated = structuredClone(loaded.get('project-compilation-plan'));
generated.generatedFilePlan.push({ path: 'generated.css' });
assert.throws(
  () => validateDesignAdapterContract('project-compilation-plan', generated),
  /generated-file-plan-empty-cloud/,
);

const unsafePath = structuredClone(loaded.get('project-adapter-snapshot'));
unsafePath.structuredSources[0].path = '../outside.json';
assert.throws(
  () => validateDesignAdapterContract('project-adapter-snapshot', unsafePath),
  /path|relative/i,
);

const effectReceipt = structuredClone(loaded.get('project-compilation-receipt'));
effectReceipt.projectWrites = 1;
assert.throws(
  () => validateDesignAdapterContract('project-compilation-receipt', effectReceipt),
  /receipt-effect-boundary/,
);

const nativeDescriptor = structuredClone(loaded.get('production-adapter-descriptor'));
for (const reviewAfter of ['2026-02-30', '2026-04-31', '2025-02-29']) {
  assert.throws(() => validateDesignAdapterContract('production-adapter-descriptor', {
    ...nativeDescriptor, reviewAfter,
  }), /invalid-date/);
}
assert.equal(validateDesignAdapterContract('production-adapter-descriptor', {
  ...nativeDescriptor, reviewAfter: '2024-02-29',
}).status, 'valid');
for (const status of ['ready', 'coarse', 'conflict']) {
  const truncated = structuredClone(loaded.get('project-adapter-snapshot'));
  truncated.status = status;
  truncated.limits.truncated = true;
  assert.throws(() => validateDesignAdapterContract('project-adapter-snapshot', truncated), /snapshot-truncation-state/);
  truncated.status = 'truncated';
  assert.equal(validateDesignAdapterContract('project-adapter-snapshot', truncated).status, 'valid');
}
nativeDescriptor.networkMode = 'explicit-local-only';
assert.throws(
  () => validateDesignAdapterContract('production-adapter-descriptor', nativeDescriptor),
  /project-native-policy/,
);

const externalDescriptor = structuredClone(
  loaded.get('production-adapter-registry').adapters.find(({ id }) => id === 'storybook'),
);
externalDescriptor.installMode = 'none';
assert.throws(
  () => validateDesignAdapterContract('production-adapter-descriptor', externalDescriptor),
  /external-implicit-runtime-forbidden/,
);

console.log('design-hub adapter contract selftest: PASS');
