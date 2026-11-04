import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cliCommandMetadata } from './devrules-lib/cli-command-registry.mjs';
import { auditCapabilityModules, compileCapabilityModuleArtifacts } from './devrules-lib/modules/audit.mjs';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';
import { buildHostProjection } from './devrules-lib/modules/projection.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = await compileModuleCatalog(root);
const module = catalog.modules.find(({ id }) => id === 'design-intelligence-hub');
const direction = catalog.modules.find(({ id }) => id === 'design-direction-synthesis');
const review = catalog.modules.find(({ id }) => id === 'design-critique-pairwise');
const compilation = catalog.modules.find(({ id }) => id === 'design-project-compilation');
assert.ok(module);
assert.ok(direction);
assert.ok(review);
assert.ok(compilation);
assert.equal(module.manifest.revision, 11);
assert.equal(module.manifest.origin.sourceRevision, 'revision:11');
assert.ok(module.manifest.activation.routes.includes('website-reconstruction'));
assert.ok(module.manifest.resources.some(item => item.source === 'workflows/website-reconstruction.md'));
assert.ok(module.manifest.resources.some(item => item.source === 'scripts/design-lib/website-observation.mjs'));
assert.ok(module.manifest.resources.find(({ id }) => id === 'design-hub-runtime').files.includes('reference-observation.mjs'));
assert.match(module.manifest.summary, /fail-closed project authority discovery/);
assert.match(module.manifest.summary, /separate traversal and relevant-record budgets/);
assert.deepEqual(module.manifest.provides.capabilities, ['design.hub-contract@1']);
assert.deepEqual(module.manifest.projections, {});
assert.ok(module.manifest.requires.modules.includes('routing-runtime'));
assert.ok(module.manifest.requires.modules.includes('safeguard'));
assert.deepEqual(module.manifest.requires.optionalCapabilities, [
  'design.intent@1',
  'design.knowledge-retrieval@1',
  'design.direction-synthesis@1',
  'design.critique@1',
  'design.pairwise-preference@1',
  'design.project-compilation@1',
  'skills.dispatch@1',
]);
assert.ok(!module.manifest.provides.capabilities.some((identity) => identity !== 'design.hub-contract@1'));
assert.equal(catalog.graph.capabilityOwners.get('design.hub-contract@1'), 'design-intelligence-hub');
assert.equal(catalog.graph.capabilityOwners.get('design.direction-synthesis@1'), 'design-direction-synthesis');
assert.equal(catalog.graph.capabilityOwners.get('design.critique@1'), 'design-critique-pairwise');
assert.equal(catalog.graph.capabilityOwners.get('design.pairwise-preference@1'), 'design-critique-pairwise');
assert.equal(catalog.graph.capabilityOwners.get('design.project-compilation@1'), 'design-project-compilation');
assert.ok(module.manifest.activation.routes.includes('design-project-compilation'));

const routingModule = catalog.modules.find(({ id }) => id === 'routing-runtime');
assert.ok(routingModule);
// The design hub depends on these interfaces, not the routing module's release
// counter or the independent revision recorded in its origin provenance.
for (const capability of ['routing.prompt@1', 'routing.context-injection@1', 'skills.dispatch@1']) {
  assert.ok(routingModule.manifest.provides.capabilities.includes(capability));
  assert.equal(catalog.graph.capabilityOwners.get(capability), 'routing-runtime');
}
assert.ok(routingModule.manifest.requires.modules.includes('safeguard'));
const routingFiles = routingModule.manifest.resources
  .find(({ id }) => id === 'global-routing-runtime')
  .files;
assert.ok(routingFiles.includes('hooks.module.json'));
assert.ok(routingFiles.includes('hooks.review.module.json'));
assert.ok(routingFiles.includes('hooks.adapter.module.json'));
assert.ok(routingFiles.includes('codex-task-communication-state.mjs'));
assert.ok(routingFiles.includes('project-portfolio-cross-record-validation.mjs'));
assert.ok(routingFiles.includes('project-portfolio-pending-decisions.mjs'));
assert.ok(routingFiles.includes('fractal-routing-finish.mjs'));
assert.ok(routingFiles.includes('fractal-routing-format.mjs'));
assert.ok(routingFiles.includes('fractal-routing-matching.mjs'));

const codexProjection = buildHostProjection(catalog, { host: 'codex', channel: 'global-hooks' });
assert.equal(codexProjection.status, 'pass', codexProjection.issues.join('; '));
assert.ok(codexProjection.files.some(({ target }) => target === 'hooks.module.json'));
assert.ok(codexProjection.files.some(({ target }) => target === 'hooks.review.module.json'));
assert.ok(codexProjection.files.some(({ target }) => target === 'hooks.adapter.module.json'));
assert.equal(cliCommandMetadata('design-hub')?.exportName, 'runDesignHubCli');
assert.equal(cliCommandMetadata('design-hub-direction')?.exportName, 'runDesignHubDirectionCli');
assert.equal(cliCommandMetadata('design-hub-review')?.exportName, 'runDesignHubReviewCli');

const compile = await compileCapabilityModuleArtifacts(root, { apply: false });
assert.equal(compile.status, 'current', JSON.stringify(compile.actions));
const audit = await auditCapabilityModules(root);
assert.equal(audit.status, 'pass', audit.checks.filter(({ ok }) => !ok).map(({ name, detail }) => `${name}: ${detail}`).join('; '));

process.stdout.write('design-hub module selftest: PASS\n');
