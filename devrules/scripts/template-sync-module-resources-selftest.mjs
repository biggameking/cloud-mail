#!/usr/bin/env node
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './devrules-lib/repo-init-assets.mjs';
import {
  resolveTemplateSyncModuleResources,
} from './devrules-lib/template-sync-module-resources.mjs';
import { collectManagedTemplateFiles } from './devrules-lib/template-sync.mjs';

const templateRoot = fileURLToPath(new URL('..', import.meta.url));
const scope = await resolveTemplateSyncModuleResources(
  templateRoot,
  TEMPLATE_SYNC_DIRS,
  TEMPLATE_SYNC_ROOT_FILES,
);
const files = await collectManagedTemplateFiles(
  templateRoot,
  scope.directoryNames,
  scope.rootFiles,
  scope,
);
const byPath = new Map(files.map((file) => [file.relPath, file]));

for (const relativePath of scope.moduleResourcePaths) {
  const file = byPath.get(relativePath);
  assert.ok(file, `declared module resource must be managed: ${relativePath}`);
  assert.equal(file.moduleResource, true, `declared module resource must carry its ownership exemption: ${relativePath}`);
}

for (const relativePath of [
  'docs/delivery/validation-lanes-status.md',
  'docs/design-hub/production-adapters-status.md',
  'design-hub/adapter-registry.json',
  'intelligence-kernel/schema-registry.json',
]) {
  assert.equal(byPath.has(relativePath), true, `known external module resource must be synchronized: ${relativePath}`);
}

assert.equal(byPath.has('docs/README.md'), false, 'unrelated documentation must remain outside the module resource scope');
process.stdout.write(`template sync module resources selftest: PASS (${scope.moduleResourcePaths.size} declared files)\n`);
