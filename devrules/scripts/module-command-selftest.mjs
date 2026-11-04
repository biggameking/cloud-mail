#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseModuleArgs,
  runModuleCli,
} from './devrules-lib/module-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function cli(argv) {
  let stdout = '';
  let stderr = '';
  const result = await runModuleCli([...argv, '--root', root, '--json'], {
    stdout: (value) => { stdout += value; },
    stderr: (value) => { stderr += value; },
  });
  return { ...result, stdout, stderr, payload: stdout ? JSON.parse(stdout) : null };
}

const catalog = await cli(['catalog']);
assert.equal(catalog.exitCode, 0, catalog.stderr);
const expectedModuleIds = [];
for (const entry of await fs.readdir(path.join(root, 'modules'), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  try {
    await fs.access(path.join(root, 'modules', entry.name, 'module.json'));
    expectedModuleIds.push(entry.name);
  } catch {
    // A documentation-only directory is not a module.
  }
}
expectedModuleIds.sort();
assert.equal(catalog.payload.moduleCount, expectedModuleIds.length);
assert.deepEqual(catalog.payload.modules.map(({ id }) => id).sort(), expectedModuleIds);
const declaredCapabilities = new Set(catalog.payload.modules.flatMap(({ capabilities }) => capabilities));
assert.equal(catalog.payload.capabilityCount, declaredCapabilities.size, 'CLI count must describe its actual unique capability inventory');
assert.deepEqual(catalog.payload.modules.find(({ id }) => id === 'devrules-intelligence-kernel')?.capabilities, [
  'intelligence.contract@1', 'intelligence.feature-assessment@1', 'intelligence.system-snapshot@1', 'intelligence.activation-gate@1', 'intelligence.self-growth@1', 'intelligence.outcome-learning@1',
]);
for (const [moduleId, capability] of [
  ['design-intelligence-hub', 'design.hub-contract@1'],
  ['design-intent-compiler', 'design.intent@1'],
  ['design-knowledge-retrieval', 'design.knowledge-retrieval@1'],
  ['design-direction-synthesis', 'design.direction-synthesis@1'],
  ['design-project-compilation', 'design.project-compilation@1'],
  ['delivery-validation-lanes', 'delivery.validation-lanes@1'],
  ['design-preference-learning', 'design.preference-learning@1'],
]) {
  assert.deepEqual(
    catalog.payload.modules.find(({ id }) => id === moduleId)?.capabilities,
    [capability],
    `${moduleId} must remain the single owner of ${capability}`,
  );
}
assert.match(catalog.payload.digest, /^sha256:[a-f0-9]{64}$/);

const blocked = await cli(['resolve', '--host', 'pi', '--capability', 'web.search@1']);
assert.equal(blocked.exitCode, 1);
assert.equal(blocked.payload.status, 'blocked');
assert.ok(blocked.payload.selectedModules.find(({ id }) => id === 'web-acquisition')
  .issues.includes('credential-references-not-allowed'));

const allowed = await cli([
  'resolve', '--host', 'pi', '--capability', 'web.search@1',
  '--allow-effect', 'local-write', '--allow-effect', 'provider-read',
  '--allow-egress', 'public-network', '--allow-credential-references',
]);
assert.equal(allowed.exitCode, 0, allowed.stderr);
assert.equal(allowed.payload.status, 'pass');
assert.equal(allowed.payload.capabilitySlice.filter(({ identity }) => identity === 'web.search@1').length, 1);

const native = await cli([
  'resolve', '--host', 'codex', '--capability', 'orchestration.fanout@1', '--minimum-level', 'E2',
]);
assert.equal(native.exitCode, 0, native.stderr);
assert.equal(native.payload.selectedModules.find(({ id }) => id === 'governed-orchestration').resolution, 'native-map');

const projection = await cli(['projection', '--host', 'pi', '--channel', 'pi-extension']);
assert.equal(projection.exitCode, 0, projection.stderr);
for (const target of [
  'goal/orchestrator.mjs',
  'goal/strict-claims.mjs',
  'goal/ui-acceptance.mjs',
  'pi-goal-orchestration-controller.mjs',
]) {
  assert.ok(projection.payload.files.some((file) => file.target === target), `Pi Goal v2 projection is missing ${target}`);
}
assert.equal(projection.payload.summary.files, projection.payload.files.length);
assert.equal(projection.payload.files.some((file) => 'content' in file), false);

const audit = await cli(['audit']);
assert.equal(audit.exitCode, 0, audit.stderr);
assert.equal(audit.payload.status, 'pass');
assert.equal(audit.payload.summary.failed, 0);

const compiled = await cli(['compile']);
assert.equal(compiled.exitCode, 0, compiled.stderr);
assert.equal(compiled.payload.status, 'current');
assert.deepEqual(compiled.payload.actions, []);

assert.equal(parseModuleArgs(['projection', '--host', 'pi']).mode, 'distribution');
assert.throws(() => parseModuleArgs(['resolve', '--wat']), /unknown module option/);
assert.throws(() => parseModuleArgs(['audit', '--apply']), /only supported by module compile/);

console.log('module command selftest: PASS');
