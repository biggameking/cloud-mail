import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as publicContract from './devrules-lib/design-hub/adapter-contract.mjs';

import {
  DOMAIN_CONTRACTS,
  LEGACY_WORKFLOW_CAPABILITY_MAP,
  ROUTING_CONTRACTS,
} from '../hooks/host-capability-definitions.mjs';
import { cliCommandMetadata } from './devrules-lib/cli-command-registry.mjs';
import {
  auditCapabilityModules,
  compileCapabilityModuleArtifacts,
} from './devrules-lib/modules/audit.mjs';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = await compileModuleCatalog(root);
const module = catalog.modules.find(({ id }) => id === 'design-project-compilation');
const hub = catalog.modules.find(({ id }) => id === 'design-intelligence-hub');
const routing = catalog.modules.find(({ id }) => id === 'routing-runtime');
assert.ok(module);
assert.ok(hub);
assert.ok(routing);
const isolated = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-adapter-module-'));
try {
  const runtime = module.manifest.resources.find(({ files }) => files?.includes('adapter-contract.mjs'));
  const declared = new Set(catalog.modules.flatMap((entry) => entry.resources
    .flatMap((resource) => resource.files.map((file) => file.source))));
  const runtimePaths = [
    ...runtime.files.map((name) => `${runtime.source}/${name}`),
    `${runtime.source}/contract.mjs`, `${runtime.source}/direction-contract.mjs`,
    'scripts/devrules-lib/retrospective-privacy.mjs',
  ];
  for (const relative of runtimePaths) {
    assert.ok(declared.has(relative), `undeclared runtime dependency: ${relative}`);
    await fs.mkdir(path.dirname(path.join(isolated, relative)), { recursive: true });
    await fs.copyFile(path.join(root, relative), path.join(isolated, relative));
  }
  const deployed = await import(pathToFileURL(path.join(isolated, runtime.source, 'adapter-contract.mjs')).href);
  assert.deepEqual(Object.keys(deployed).sort(), Object.keys(publicContract).sort());
  const descriptor = JSON.parse(await fs.readFile(path.join(root, 'templates/design-hub/production-adapter-descriptor.template.json')));
  assert.deepEqual(deployed.validateDesignAdapterContract('production-adapter-descriptor', descriptor), publicContract.validateDesignAdapterContract('production-adapter-descriptor', descriptor));
} finally {
  await fs.rm(isolated, { recursive: true, force: true });
}
assert.equal(module.manifest.revision, 7);
assert.equal(module.manifest.origin.sourceRevision, 'revision:7');
assert.match(module.manifest.summary, /Critique, Pairwise Request, Blind Board and Decision Receipt/);
assert.match(module.manifest.summary, /reports bounded or incomplete sources/);


assert.ok(module.manifest.conformance.fixtures.includes('test:scripts/design-hub-adapter-intake-selftest.mjs'));
assert.deepEqual(module.manifest.provides.capabilities, ['design.project-compilation@1']);
assert.equal(
  catalog.graph.capabilityOwners.get('design.project-compilation@1'),
  'design-project-compilation',
);
assert.deepEqual(module.manifest.requires.modules, [
  'design-intelligence-hub',
  'design-intent-compiler',
  'design-knowledge-retrieval',
  'design-direction-synthesis',
  'design-critique-pairwise',
  'safeguard',
]);
assert.deepEqual(DOMAIN_CONTRACTS['design.project-compilation'], [
  'bind-selected-direction-and-decision',
  'discover-project-native-structured-sources',
  'preserve-healthy-project-stack',
  'plan-optional-adapter-use',
  'preserve-generated-file-ownership-and-regeneration',
  'emit-zero-write-project-compilation-receipt',
]);
assert.ok(DOMAIN_CONTRACTS['conversation.context-management']);
assert.ok(DOMAIN_CONTRACTS['goal.proof-gate']);
assert.ok(DOMAIN_CONTRACTS['orchestration.pipeline']);
assert.equal(LEGACY_WORKFLOW_CAPABILITY_MAP['context-injection'], 'routing.context-injection');
assert.ok(ROUTING_CONTRACTS['routing.context-injection']);
assert.equal(cliCommandMetadata('design-hub')?.exportName, 'runDesignHubCli');
assert.ok(hub.manifest.requires.modules.includes('routing-runtime'));
assert.ok(hub.manifest.requires.capabilities.includes('routing.context-injection@1'));
assert.ok(hub.manifest.requires.optionalCapabilities.includes('design.project-compilation@1'));
assert.ok(hub.manifest.activation.routes.includes('design-project-compilation'));
assert.ok(routing.manifest.requires.modules.includes('safeguard'));
assert.ok(routing.manifest.provides.capabilities.includes('routing.context-injection@1'));
assert.ok(routing.manifest.projections.pi);
assert.ok(routing.manifest.resources
  .find(({ id }) => id === 'global-routing-runtime')
  .files.includes('hooks.adapter.module.json'));
assert.ok(routing.manifest.conformance.fixtures.includes(
  'test:scripts/design-hub-adapter-routing-selftest.mjs',
));
for (const required of [
  'test:scripts/design-hub-project-native-adapter-hardening-selftest.mjs',
  'test:scripts/design-hub-project-compilation-chain-selftest.mjs',
]) {
  assert.ok(module.manifest.conformance.fixtures.includes(required), required);
}

for (const fixture of module.manifest.conformance.fixtures) {
  const relativePath = fixture.replace(/^test:/, '');
  await fs.access(path.join(root, relativePath));
}

function resourcePaths(manifest) {
  return new Set(manifest.resources.flatMap((resource) => {
    if (resource.mode === 'file') return [resource.source];
    if (resource.mode === 'set') return resource.files.map((file) => `${resource.source}/${file}`);
    return [`${resource.source}/**`];
  }));
}
const phase5 = resourcePaths(module.manifest);
for (const requiredId of module.manifest.requires.modules) {
  const owner = catalog.modules.find(({ id }) => id === requiredId);
  assert.ok(owner, requiredId);
  const overlap = [...phase5].filter((entry) => resourcePaths(owner.manifest).has(entry));
  assert.deepEqual(overlap, [], `${requiredId}: ${overlap.join(', ')}`);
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

console.log('design-hub adapter module selftest: PASS');
