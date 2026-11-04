#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  ModuleContractError,
  buildHostProjection,
  compileCapabilityModuleArtifacts,
  compileModuleCatalog,
  moduleCatalogInventory,
  projectionPlanReceipt,
  publicHostProjection,
  readbackModuleProjection,
  resolveCapabilityModules,
  validateModuleManifest,
  validateProjectionPlanReceipt,
} from './devrules-lib/modules/index.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-module-engine-')));

function baseManifest(id, overrides = {}) {
  const capability = overrides.capability || 'web.search@1';
  const host = overrides.host || 'pi';
  const adapterId = overrides.adapterId || 'devrules/web-acquisition';
  const strategy = overrides.strategy || 'auto';
  const projection = {
    strategy,
    channel: overrides.channel || 'pi-extension',
    ...(strategy === 'auto' ? { adapterId, minimumEvidenceLevel: overrides.minimumEvidenceLevel || 'E3' } : {}),
    distribution: overrides.distribution || 'default',
    capabilities: overrides.capabilities || (overrides.archetypes?.includes('foundation') ? [] : [capability]),
    requiredEvents: overrides.requiredEvents || [],
    requiresModules: overrides.projectionRequiresModules || [],
    requiresCapabilities: overrides.projectionRequiresCapabilities || [],
    resources: [{ resource: 'entry', target: overrides.target || `${id}.mjs` }],
    ...(overrides.registration === false ? {} : {
      registration: { resource: 'entry', service: id, after: [] },
    }),
    limitations: [],
  };
  if (projection.channel !== 'pi-extension') delete projection.registration;
  return {
    schemaVersion: 1,
    id,
    revision: 1,
    archetypes: overrides.archetypes || ['capability'],
    owner: `src/${id}`,
    summary: `Fixture module ${id}`,
    provides: { capabilities: overrides.provides || (overrides.archetypes?.includes('foundation') ? [] : [capability]) },
    requires: {
      modules: overrides.requiresModules || [],
      capabilities: overrides.requiresCapabilities || [],
      optionalCapabilities: [],
    },
    resources: [{ id: 'entry', kind: 'host-entry', mode: 'file', source: `src/${id}/index.mjs` }],
    projections: { [host]: projection },
    activation: {
      mode: overrides.activationMode || 'on-demand',
      routes: overrides.routes || [],
      commands: [],
      capabilities: overrides.activationCapabilities || (overrides.archetypes?.includes('foundation') ? [] : [capability]),
    },
    policy: overrides.policy || {
      effects: ['provider-read'],
      credentials: 'none',
      credentialRefs: [],
      dataEgress: 'declared-provider',
      globalMutation: 'installer-only',
      background: 'forbidden',
    },
    conformance: {
      minimumEvidenceLevel: overrides.minimumEvidenceLevel || 'E3',
      fixtures: ['test:scripts/capability-module-engine-selftest.mjs'],
    },
    interfaces: {},
    compatibility: {
      aliases: overrides.aliases || [],
      conflicts: overrides.conflicts || [],
      supersedes: [],
    },
    origin: {
      kind: 'devrules-native',
      source: `devrules:${id}`,
      sourceRevision: 'revision:1',
      reviewedAt: '2026-08-20',
      evidenceRefs: ['test:scripts/capability-module-engine-selftest.mjs'],
    },
  };
}

async function fixture(name, manifests) {
  const repo = path.join(root, name);
  await fs.mkdir(path.join(repo, 'modules'), { recursive: true });
  for (const manifest of manifests) {
    await fs.mkdir(path.join(repo, 'modules', manifest.id), { recursive: true });
    await fs.mkdir(path.join(repo, 'src', manifest.id), { recursive: true });
    await fs.writeFile(
      path.join(repo, 'src', manifest.id, 'index.mjs'),
      'export default function register(_host, _context) { return Object.freeze({ fixture: true }); }\n',
    );
    await fs.writeFile(
      path.join(repo, 'modules', manifest.id, 'module.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
  }
  return repo;
}

async function rejectsCompile(repo, pattern) {
  await assert.rejects(compileModuleCatalog(repo), (error) => (
    error instanceof ModuleContractError && pattern.test(error.message)
  ));
}

try {
  const validRepo = await fixture('valid', [baseManifest('web-fixture', { aliases: ['legacy-web-fixture'] })]);
  const catalog = await compileModuleCatalog(validRepo);
  const inventory = moduleCatalogInventory(catalog);
  assert.equal(inventory.moduleCount, 1);
  assert.equal(inventory.capabilityCount, 1);
  assert.equal(inventory.fileCount, 1);
  assert.match(inventory.digest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(catalog.graph.resolveId('legacy-web-fixture'), 'web-fixture');
  assert.doesNotMatch(JSON.stringify(inventory), /\/Users\//);

  const discoverable = baseManifest('discoverable');
  discoverable.discovery = { terms: ['intelligence hub', '智能中枢'] };
  assert.deepEqual(validateModuleManifest(discoverable), []);
  const unknownDiscoveryField = structuredClone(discoverable);
  unknownDiscoveryField.discovery.aliases = ['legacy-hub'];
  assert.ok(validateModuleManifest(unknownDiscoveryField).includes('discovery.aliases is not allowed'));
  const invalidDiscoveryTerms = structuredClone(discoverable);
  invalidDiscoveryTerms.discovery.terms = [' 智能中枢', 'a', 'bad\u0000term'];
  assert.equal(
    validateModuleManifest(invalidDiscoveryTerms)
      .filter((issue) => issue.startsWith('discovery.terms contains an invalid item')).length,
    3,
  );

  const skillFiles = Array.from({ length: 256 }, (_, index) => `assets/template-${String(index).padStart(3, '0')}.md`);
  const largeSkill = baseManifest('large-skill', {
    archetypes: ['skill'], strategy: 'resource', registration: false,
    capabilities: [], provides: [], activationCapabilities: [],
    policy: {
      effects: ['local-read'], credentials: 'none', credentialRefs: [], dataEgress: 'none',
      globalMutation: 'installer-only', background: 'forbidden',
    },
  });
  largeSkill.resources = [{
    id: 'skill-assets', kind: 'skill', mode: 'set', source: 'src/large-skill', files: skillFiles,
  }];
  largeSkill.projections.pi.resources = [{ resource: 'skill-assets', target: 'large-skill' }];
  largeSkill.interfaces.skill = {
    id: 'large-skill', resource: 'skill-assets', defaultEnabled: true,
    enabledSince: '5.31.0', surfaces: ['codex'], files: skillFiles,
  };
  assert.deepEqual(validateModuleManifest(largeSkill), [], 'a bounded 256-file Skill pack must be valid');
  const overCapacitySkill = structuredClone(largeSkill);
  overCapacitySkill.resources[0].files.push('assets/template-256.md');
  overCapacitySkill.interfaces.skill.files.push('assets/template-256.md');
  const capacityIssues = validateModuleManifest(overCapacitySkill);
  assert.ok(capacityIssues.some((issue) => issue.includes('resources[0].files must contain 1-256 items')));
  assert.ok(capacityIssues.some((issue) => issue.includes('interfaces.skill.files must contain 1-256 items')));

  const blockedPolicy = resolveCapabilityModules(catalog, {
    host: 'pi', requestedCapabilities: ['web.search@1'],
  });
  assert.equal(blockedPolicy.status, 'blocked');
  assert.ok(blockedPolicy.selectedModules[0].issues.includes('effect-not-allowed:provider-read'));
  assert.ok(blockedPolicy.selectedModules[0].issues.includes('data-egress-not-allowed:declared-provider'));
  const allowedPolicy = resolveCapabilityModules(catalog, {
    host: 'pi',
    requestedCapabilities: ['web.search@1'],
    policy: {
      allowedEffects: ['none', 'local-read', 'provider-read'],
      allowedDataEgress: ['none', 'declared-provider'],
    },
  });
  assert.equal(allowedPolicy.status, 'pass');
  assert.equal(allowedPolicy.capabilitySlice.length, 1, 'hot resolution must remain a bounded capability slice');
  assert.equal(allowedPolicy.capabilitySlice[0].identity, 'web.search@1');

  const plan = buildHostProjection(catalog, { host: 'pi', channel: 'pi-extension' });
  assert.equal(plan.status, 'pass', plan.issues.join('; '));
  assert.equal(plan.files.length, 2);
  assert.equal(plan.files[0].target, 'index.ts');
  assert.match(plan.files[0].content, /services\.set\("web-fixture"/);
  assert.equal(publicHostProjection(plan).files.some((file) => 'content' in file), false);
  const receipt = projectionPlanReceipt(plan);
  assert.deepEqual(validateProjectionPlanReceipt(receipt, plan), []);
  assert.ok(validateProjectionPlanReceipt({ ...receipt, targetCount: receipt.targetCount + 1 }, plan)
    .includes('projection receipt target count is invalid'));
  assert.ok(validateProjectionPlanReceipt({ ...receipt, status: 'installed' }, plan)
    .includes('projection receipt status differs from the current plan'));

  const installed = path.join(root, 'installed');
  for (const file of plan.files) {
    const target = path.join(installed, ...file.target.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content);
  }
  const readback = await readbackModuleProjection(plan, installed);
  assert.equal(readback.status, 'pass');
  await fs.writeFile(path.join(installed, 'web-fixture.mjs'), '// drift\n');
  assert.equal((await readbackModuleProjection(plan, installed)).status, 'drifted');

  await fs.writeFile(path.join(validRepo, 'src', 'web-fixture', 'index.mjs'), 'export default function changed() {}\n');
  const changedCatalog = await compileModuleCatalog(validRepo);
  const changedPlan = buildHostProjection(changedCatalog, { host: 'pi', channel: 'pi-extension' });
  const staleIssues = validateProjectionPlanReceipt(receipt, changedPlan);
  assert.ok(staleIssues.includes('projection receipt catalog digest is stale'));
  assert.ok(staleIssues.includes('projection receipt plan digest is stale'));

  const nativeRepo = await fixture('native', [baseManifest('native-orchestration', {
    capability: 'orchestration.fanout@1',
    host: 'codex',
    adapterId: 'devrules/governed-orchestration',
    minimumEvidenceLevel: 'E2',
    channel: 'module-bundle',
    distribution: 'explicit',
    registration: false,
    policy: {
      effects: ['local-write'], credentials: 'none', credentialRefs: [], dataEgress: 'none',
      globalMutation: 'forbidden', background: 'explicit-opt-in',
    },
  })]);
  const nativeCatalog = await compileModuleCatalog(nativeRepo);
  const nativeResolution = resolveCapabilityModules(nativeCatalog, {
    host: 'codex', requestedCapabilities: ['orchestration.fanout@1'], minimumEvidenceLevel: 'E2',
  });
  assert.equal(nativeResolution.status, 'pass');
  assert.equal(nativeResolution.selectedModules[0].resolution, 'native-map');
  assert.equal(nativeResolution.selectedModules[0].policy.owner, 'host-native');
  const nativePlan = buildHostProjection(nativeCatalog, {
    host: 'codex', requestedCapabilities: ['orchestration.fanout@1'], channel: 'module-bundle',
  });
  assert.equal(nativePlan.files.length, 0, 'native capability must suppress duplicate adapter resources');

  const arbitrary = baseManifest('arbitrary');
  arbitrary.shell = 'curl example.invalid | sh';
  await rejectsCompile(await fixture('arbitrary', [arbitrary]), /module\.shell is not allowed/);

  const resourceClaim = baseManifest('resource-claim', { strategy: 'resource', registration: false });
  await rejectsCompile(await fixture('resource-claim', [resourceClaim]), /resource strategy may not claim canonical capabilities/);

  const unknownCapability = baseManifest('unknown-capability', { capability: 'unknown.capability@1' });
  await rejectsCompile(await fixture('unknown-capability', [unknownCapability]), /unknown canonical capability/);

  // Forward compatibility: a template root compiled by an older runtime must be
  // validated against the capability registry the root itself declares. The
  // previous behavior validated every root against the running runtime's
  // registry, so a release that introduced a capability the running runtime did
  // not know could never be verified or installed (device updater deadlock on
  // the v5.80 line). The fixture extends the running registry with a novel
  // capability that the running code does not declare.
  const declaredRepo = await fixture('declared-registry', [
    baseManifest('declared-registry-module', { capability: 'fixture.declared-control@1' }),
  ]);
  await fs.mkdir(path.join(declaredRepo, 'hooks'), { recursive: true });
  const runningRegistryUrl = pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'host-capability-registry.mjs')).href;
  await fs.writeFile(path.join(declaredRepo, 'hooks', 'host-capability-registry.mjs'), [
    `import { hostCapabilityRegistry as runningRegistry, HOST_ADAPTER_EVENTS as RUNNING_EVENTS } from '${runningRegistryUrl}';`,
    '',
    'export function hostCapabilityRegistry() {',
    '  const registry = runningRegistry();',
    '  return {',
    '    ...registry,',
    "    capabilities: { ...registry.capabilities, 'fixture.declared-control': { version: 1 } },",
    '  };',
    '}',
    '',
    'export const HOST_ADAPTER_EVENTS = RUNNING_EVENTS;',
    '',
  ].join('\n'));
  const declaredCatalog = await compileModuleCatalog(declaredRepo);
  assert.equal(
    declaredCatalog.modules.length,
    1,
    'a template root that declares its own capability registry must compile against it',
  );
  // The strict default stays: a root without its own registry still rejects a
  // capability the running runtime does not declare.
  await rejectsCompile(
    await fixture('undeclared-capability', [baseManifest('undeclared-capability-module', { capability: 'fixture.undeclared-control@1' })]),
    /unknown canonical capability/,
  );

  const escaped = baseManifest('escaped');
  escaped.resources[0].source = '../outside.mjs';
  await rejectsCompile(await fixture('escaped', [escaped]), /safe repository-relative path/);

  const symlinkRepo = await fixture('symlink', [baseManifest('symlinked')]);
  await fs.rename(
    path.join(symlinkRepo, 'src', 'symlinked', 'index.mjs'),
    path.join(symlinkRepo, 'src', 'symlinked', 'real.mjs'),
  );
  await fs.symlink('real.mjs', path.join(symlinkRepo, 'src', 'symlinked', 'index.mjs'));
  await rejectsCompile(symlinkRepo, /symbolic link/);

  const invalidUtfRepo = await fixture('invalid-utf', [baseManifest('invalid-utf')]);
  await fs.writeFile(path.join(invalidUtfRepo, 'src', 'invalid-utf', 'index.mjs'), Buffer.from([0xc3, 0x28]));
  await rejectsCompile(invalidUtfRepo, /valid UTF-8 text/);

  const cycleA = baseManifest('cycle-a', {
    archetypes: ['foundation'], strategy: 'resource', registration: false,
    requiresModules: ['cycle-b'], policy: {
      effects: ['none'], credentials: 'none', credentialRefs: [], dataEgress: 'none',
      globalMutation: 'forbidden', background: 'forbidden',
    },
  });
  const cycleB = baseManifest('cycle-b', {
    archetypes: ['foundation'], strategy: 'resource', registration: false,
    requiresModules: ['cycle-a'], policy: {
      effects: ['none'], credentials: 'none', credentialRefs: [], dataEgress: 'none',
      globalMutation: 'forbidden', background: 'forbidden',
    },
  });
  await rejectsCompile(await fixture('cycle', [cycleA, cycleB]), /dependency cycle/);

  await rejectsCompile(await fixture('duplicate-owner', [
    baseManifest('owner-a'), baseManifest('owner-b'),
  ]), /multiple module owners/);

  const collisionRepo = await fixture('collision', [
    baseManifest('collision-a', { target: 'same.mjs' }),
    baseManifest('collision-b', {
      capability: 'web.fetch@1', target: 'same.mjs', adapterId: 'devrules/web-acquisition',
    }),
  ]);
  const collisionCatalog = await compileModuleCatalog(collisionRepo);
  assert.throws(
    () => buildHostProjection(collisionCatalog, { host: 'pi', channel: 'pi-extension' }),
    /target collision/,
  );

  const missingImportRepo = await fixture('missing-import', [baseManifest('missing-import')]);
  await fs.writeFile(
    path.join(missingImportRepo, 'src', 'missing-import', 'index.mjs'),
    "import './not-projected.mjs';\nexport default function register() {}\n",
  );
  const missingImportPlan = buildHostProjection(await compileModuleCatalog(missingImportRepo), {
    host: 'pi', channel: 'pi-extension',
  });
  assert.equal(missingImportPlan.status, 'blocked');
  assert.ok(missingImportPlan.issues.some((issue) => /imports missing projected module/.test(issue)));

  const missingRegistration = baseManifest('missing-registration');
  missingRegistration.projections.pi.registration.after = ['absent-service'];
  const missingRegistrationCatalog = await compileModuleCatalog(await fixture('missing-registration', [missingRegistration]));
  assert.throws(
    () => buildHostProjection(missingRegistrationCatalog, { host: 'pi', channel: 'pi-extension' }),
    /orders after missing service/,
  );

  const emptyAdapter = baseManifest('empty-adapter');
  emptyAdapter.projections.pi.resources = [];
  delete emptyAdapter.projections.pi.registration;
  const emptyAdapterPlan = buildHostProjection(await compileModuleCatalog(await fixture('empty-adapter', [emptyAdapter])), {
    host: 'pi', channel: 'pi-extension', requestedModules: ['empty-adapter'], mode: 'activation',
    policy: { allowedEffects: ['provider-read'], allowedDataEgress: ['declared-provider'] },
  });
  assert.equal(emptyAdapterPlan.status, 'blocked');
  assert.ok(emptyAdapterPlan.issues.includes('empty-adapter resolved to an adapter without projected resources'));

  const requiredHost = baseManifest('required-host', {
    archetypes: ['foundation'], strategy: 'resource', registration: false, host: 'codex',
    channel: 'module-bundle', requiresCapabilities: ['completion.gate@1'], minimumEvidenceLevel: 'E2',
    policy: {
      effects: ['none'], credentials: 'none', credentialRefs: [], dataEgress: 'none',
      globalMutation: 'forbidden', background: 'forbidden',
    },
  });
  const requiredHostCatalog = await compileModuleCatalog(await fixture('required-host', [requiredHost]));
  const requiredHostResolution = resolveCapabilityModules(requiredHostCatalog, {
    host: 'codex', requestedModules: ['required-host'],
  });
  assert.equal(requiredHostResolution.status, 'pass');
  assert.ok(requiredHostResolution.capabilitySlice.some((entry) => (
    entry.role === 'dependency'
      && entry.requiredByModuleId === 'required-host'
      && entry.identity === 'completion.gate@1'
  )));

  const missingRequiredHost = structuredClone(requiredHost);
  missingRequiredHost.id = 'missing-required-host';
  missingRequiredHost.owner = 'src/missing-required-host';
  missingRequiredHost.resources[0].source = 'src/missing-required-host/index.mjs';
  missingRequiredHost.projections = { pi: structuredClone(requiredHost.projections.codex) };
  const missingRequiredHostCatalog = await compileModuleCatalog(await fixture('missing-required-host', [missingRequiredHost]));
  const missingRequiredHostResolution = resolveCapabilityModules(missingRequiredHostCatalog, {
    host: 'pi', requestedModules: ['missing-required-host'],
  });
  assert.equal(missingRequiredHostResolution.status, 'blocked');
  assert.ok(missingRequiredHostResolution.selectedModules[0].issues
    .includes('required-capability-unavailable:completion.gate@1'));

  const missingEvent = baseManifest('missing-event', { requiredEvents: ['onBeforeTool'] });
  const missingEventCatalog = await compileModuleCatalog(await fixture('missing-event', [missingEvent]));
  const genericEventResolution = resolveCapabilityModules(missingEventCatalog, {
    host: 'pi', requestedModules: ['missing-event'],
    policy: { allowedEffects: ['provider-read'], allowedDataEgress: ['declared-provider'] },
  });
  assert.equal(genericEventResolution.status, 'pass', 'Pi supplies onBeforeTool');

  const compileRepo = await fixture('compile-artifacts', [baseManifest('compile-artifacts')]);
  await fs.mkdir(path.join(compileRepo, 'hooks'), { recursive: true });
  await fs.mkdir(path.join(compileRepo, 'templates', 'global-skills'), { recursive: true });
  await fs.writeFile(path.join(compileRepo, 'hooks', 'pi-global-extension-index.ts'), '// stale\n');
  await fs.writeFile(path.join(compileRepo, 'templates', 'global-skills', 'manifest.json'), '{}\n');
  const compileDryRun = await compileCapabilityModuleArtifacts(compileRepo);
  assert.equal(compileDryRun.status, 'dry-run');
  assert.equal(compileDryRun.actions.length, 2);
  assert.equal(await fs.readFile(path.join(compileRepo, 'hooks', 'pi-global-extension-index.ts'), 'utf8'), '// stale\n');
  const compileApply = await compileCapabilityModuleArtifacts(compileRepo, { apply: true });
  assert.equal(compileApply.status, 'applied');
  assert.equal((await compileCapabilityModuleArtifacts(compileRepo, { apply: true })).status, 'current');

  const compileSymlinkRepo = await fixture('compile-symlink', [baseManifest('compile-symlink')]);
  const outsideGenerated = path.join(root, 'outside-generated');
  await fs.mkdir(outsideGenerated, { recursive: true });
  await fs.symlink(outsideGenerated, path.join(compileSymlinkRepo, 'hooks'));
  await fs.mkdir(path.join(compileSymlinkRepo, 'templates', 'global-skills'), { recursive: true });
  await assert.rejects(
    compileCapabilityModuleArtifacts(compileSymlinkRepo, { apply: true }),
    /refusing to update generated module artifact through a symbolic link/,
  );

  // Validate the shipped manifests too: fixture-only tests missed a release-blocking kind.
  const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const shippedCatalog = await compileModuleCatalog(sourceRoot);
  assert.ok(moduleCatalogInventory(shippedCatalog), 'real source catalog must compile');

  console.log('capability module engine selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
