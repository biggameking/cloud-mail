#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';
import { buildHostProjection } from './devrules-lib/modules/projection.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = await compileModuleCatalog(root);
const module = catalog.modules.find((entry) => entry.id === 'workflow-liveness-runtime');
assert.ok(module);
assert.equal(module.manifest.revision, 11);
assert.deepEqual(module.manifest.provides.capabilities, ['workflow.continuation@1']);
assert.equal(module.manifest.policy.background, 'forbidden');
assert.equal(module.manifest.policy.dataEgress, 'none');

for (const host of ['codex', 'claude-code', 'cursor', 'pi']) {
  const channel = host === 'pi' ? 'pi-extension' : 'global-hooks';
  const projection = buildHostProjection(catalog, { host, channel });
  assert.equal(projection.status, 'pass', projection.issues.join('; '));
  if (host === 'codex') for (const target of ['codex-continuity-recovery.mjs', 'codex-plan-binding.mjs']) assert.ok(projection.files.some((file) => file.target === target));
  assert.ok(projection.files.some((file) => file.target === 'workflow-liveness-core.mjs'));
  assert.ok(projection.files.some((file) => file.target === 'workflow-liveness-contract.mjs'));
  assert.ok(projection.files.some((file) => file.target === 'workflow-wait-admission.mjs'));
  assert.ok(projection.files.some((file) => file.target === 'prompt-outcome-mode.mjs'));
  assert.ok(projection.files.some((file) => file.target === 'prompt-routing-scope.mjs'));
}
assert.deepEqual(
  module.manifest.projections['claude-code'].requiredEvents,
  ['onPrompt', 'onTurnEnd'],
);
const pi = buildHostProjection(catalog, { host: 'pi', channel: 'pi-extension' });
assert.ok(pi.files.some((file) => file.target === 'pi-workflow-liveness-extension.ts'));
assert.ok(pi.files.some((file) => file.target === 'pi-module-workflow-liveness-registration.ts'));
assert.match(pi.files.find((file) => file.target === 'index.ts').content, /workflow-liveness/);

console.log('workflow-liveness-module-selftest: PASS');
