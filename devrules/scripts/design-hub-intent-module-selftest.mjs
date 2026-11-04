import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DOMAIN_CONTRACTS } from '../hooks/host-capability-definitions.mjs';
import { cliCommandMetadata } from './devrules-lib/cli-command-registry.mjs';
import { auditCapabilityModules, compileCapabilityModuleArtifacts } from './devrules-lib/modules/audit.mjs';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = await compileModuleCatalog(root);
const module = catalog.modules.find(({ id }) => id === 'design-intent-compiler');
const hub = catalog.modules.find(({ id }) => id === 'design-intelligence-hub');
assert.ok(module);
assert.ok(hub);
assert.deepEqual(module.manifest.provides.capabilities, ['design.intent@1']);
assert.deepEqual(module.manifest.projections, {});
assert.deepEqual(module.manifest.requires.modules, ['design-intelligence-hub']);
assert.deepEqual(module.manifest.requires.capabilities, ['design.hub-contract@1']);
assert.equal(catalog.graph.capabilityOwners.get('design.intent@1'), 'design-intent-compiler');
assert.ok(DOMAIN_CONTRACTS['design.intent']);
assert.deepEqual(DOMAIN_CONTRACTS['design.intent'], [
  'compile-authority-bound-design-intent',
  'compile-authentic-content-state-fixtures',
  'compile-surface-graph',
  'preserve-unresolved-design-decisions',
  'emit-deterministic-intent-receipt',
]);
assert.equal(cliCommandMetadata('design-hub')?.exportName, 'runDesignHubCli');

const hubRuntime = hub.manifest.resources.find(({ id }) => id === 'design-hub-runtime');
const hubTemplates = hub.manifest.resources.find(({ id }) => id === 'design-hub-templates');
const intentRuntime = module.manifest.resources.find(({ id }) => id === 'intent-runtime');
assert.equal(hubRuntime.mode, 'set');
assert.deepEqual(hubRuntime.files, [
  'authority-discovery.mjs',
  'authority-discovery-v2.mjs',
  'contract.mjs',
  'index.mjs',
  'session.mjs',
  'source-registry.mjs',
  'bounded-project-source.mjs',
  'reference-observation.mjs',
]);
assert.equal(hubTemplates.mode, 'set');
assert.deepEqual(hubTemplates.files, [
  'candidate-plan.template.json',
  'critique-bundle.template.json',
  'design-brief.template.json',
  'design-decision-receipt.template.json',
  'design-session.template.json',
  'direction-card.template.json',
  'pairwise-preference.template.json',
  'session-bundle-receipt.template.json',
]);
assert.deepEqual(hub.manifest.requires.optionalCapabilities, [
  'design.intent@1',
  'design.knowledge-retrieval@1',
  'design.direction-synthesis@1',
  'design.critique@1',
  'design.pairwise-preference@1',
  'design.project-compilation@1',
  'skills.dispatch@1',
]);
assert.deepEqual(intentRuntime.files, [
  'intent-contract.mjs',
  'intent.mjs',
  'preference-read.mjs',
]);

function declaredResourcePaths(manifest) {
  const paths = [];
  for (const resource of manifest.resources) {
    if (resource.mode === 'file') paths.push(resource.source);
    else if (resource.mode === 'set') {
      for (const file of resource.files) paths.push(`${resource.source}/${file}`);
    } else {
      paths.push(`${resource.source}/**`);
    }
  }
  return new Set(paths);
}

const hubPaths = declaredResourcePaths(hub.manifest);
const intentPaths = declaredResourcePaths(module.manifest);
assert.deepEqual([...hubPaths].filter((entry) => intentPaths.has(entry)), []);
assert.ok(hubPaths.has('scripts/devrules-lib/design-hub/authority-discovery-v2.mjs'));
assert.ok(!intentPaths.has('scripts/devrules-lib/design-hub/authority-discovery-v2.mjs'));

const compile = await compileCapabilityModuleArtifacts(root, { apply: false });
assert.equal(compile.status, 'current', JSON.stringify(compile.actions));
const audit = await auditCapabilityModules(root);
assert.equal(
  audit.status,
  'pass',
  audit.checks.filter(({ ok }) => !ok).map(({ name, detail }) => `${name}: ${detail}`).join('; '),
);

process.stdout.write('design-hub intent module selftest: PASS\n');
