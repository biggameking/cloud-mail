#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DOMAIN_CONTRACTS } from '../hooks/host-capability-definitions.mjs';
import {
  sealExternalCapabilityProviderCatalog,
  sealExternalCapabilityProviderHealth,
  validateExternalCapabilityProviderCatalog,
} from './devrules-lib/external-capability-provider-contract.mjs';
import {
  readExternalCapabilityProviderCatalog,
  resolveExternalCapabilityProviderCandidates,
} from './devrules-lib/external-capability-provider-candidates.mjs';
import {
  parseExternalCapabilityProviderCandidateArgs,
  runExternalCapabilityProviderCandidatesCli,
} from './devrules-lib/external-capability-provider-command.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const STATIC_CATALOG = path.join(ROOT, 'integrations', 'external-capability-providers', 'catalog.json');
const NOW = '2026-08-29T08:00:00.000Z';
const SOURCE_DIGEST = `sha256:${'a'.repeat(64)}`;
const REQUIRED = [
  'approved-visual-direction',
  'browser-target',
  'runtime-fallback',
  'reduced-motion-contract',
  'performance-budget',
];

function query(overrides = {}) {
  return {
    capability: 'frontend.visual.webgpu-effect@1',
    host: 'codex',
    platform: 'browser',
    useCase: 'visual.dynamic-webgpu-effect',
    projectConstraints: REQUIRED,
    now: NOW,
    ...overrides,
  };
}

function healthyCatalog(base) {
  const next = structuredClone(base);
  const provider = next.providers.find((entry) => entry.id === 'provider:vercel-labs.vgpu');
  assert.ok(provider, 'VGPU candidate fixture is required');
  provider.source.contentDigest = SOURCE_DIGEST;
  provider.health = sealExternalCapabilityProviderHealth({
    status: 'healthy',
    checkedAt: '2026-08-29T07:00:00.000Z',
    expiresAt: '2026-09-05T07:00:00.000Z',
    sourceRef: provider.source.ref,
    sourceDigest: SOURCE_DIGEST,
    evidenceRef: 'test:scripts/external-capability-provider-selftest.mjs#healthy-fixture',
  });
  return sealExternalCapabilityProviderCatalog(next);
}

function adoptionFor(provider, overrides = {}) {
  return {
    id: 'adoption-1111111111111111',
    host: 'codex',
    source: structuredClone(provider.source),
    lifecycle: { state: 'observing' },
    ...overrides,
  };
}

function hasReason(result, reason) {
  return result.rejected.some((item) => item.reasons.includes(reason));
}

// Spark is a registered candidate, not an installed renderer. Exercise its offer
// separately from VGPU so unknown health cannot mask a wrongly scoped offer.
async function checkSparkCandidate(staticCatalog) {
  const providerId = 'provider:sparkjsdev.spark';
  const sourceRef = 'f22236f95fdd8078f0c12e3aab479523d401daf6';
  const providers = staticCatalog.providers.filter((entry) => entry.id === providerId);
  assert.equal(providers.length, 1, 'exactly one Spark provider is registered');
  const [provider] = providers;
  const sidecars = JSON.parse(await fs.readFile(path.join(
    ROOT, 'integrations', 'external-capability-sidecars', 'catalog.json',
  ), 'utf8')).sidecars.filter((entry) => entry.id === 'spark');
  assert.equal(sidecars.length, 1, 'exactly one universal Spark intent is registered');
  const [sidecar] = sidecars;
  assert.equal(provider.source.ref, sourceRef);
  assert.equal(provider.source.version, '2.1.0');
  assert.equal(provider.source.canonical, `git:https://github.com/sparkjsdev/spark.git#${sourceRef}`);
  for (const key of ['canonical', 'identity', 'ref', 'contentDigest']) {
    assert.equal(sidecar.source[key], provider.source[key], `Spark source ${key} agrees across catalogs`);
  }
  assert.deepEqual(sidecar.distribution, { mode: 'universal', synced: true, appliesTo: 'all-devices' });
  assert.equal(sidecar.state, 'candidate');
  assert.ok(Object.values(sidecar.authority).every((value) => value === false));
  assert.equal(provider.health.status, 'unknown');
  assert.equal(provider.source.contentDigest, null);
  for (const key of ['checkedAt', 'expiresAt', 'sourceDigest', 'evidenceRef']) {
    assert.equal(provider.health[key], null, `Spark ${key} does not invent runtime evidence`);
  }
  const hosts = ['generic', 'codex', 'claude-code', 'cursor', 'pi'];
  const useCases = ['visual.gaussian-scene-frame-export', 'media.gaussian-scene-shot-source'];
  const excludedUseCases = [
    'ui.general-design', 'ui.information-architecture', 'runtime.gaussian-scene-embedding',
    'asset.gaussian-scene-lod-build', 'asset.image-to-3d-reconstruction',
    'game.physics-or-navigation', 'media.finished-video-publication',
  ];
  const required = [
    'asset-rights-cleared', 'threejs-compatible-target', 'pinned-scene-and-camera',
    'deterministic-timeline', 'output-contract', 'workspace-write-boundary',
    'offline-render-boundary', 'performance-budget',
  ];
  assert.deepEqual(provider.compatibility.hosts, hosts);
  assert.equal(provider.offers.length, 1, 'native runtime and LoD are not frame-output offers');
  assert.deepEqual(provider.offers[0].capability, { id: 'frontend.visual.procedural-asset', version: 1 });
  assert.deepEqual(provider.offers[0].platforms, ['browser']);
  assert.deepEqual(provider.offers[0].useCases, useCases);
  assert.deepEqual(provider.offers[0].excludedUseCases, excludedUseCases);
  assert.deepEqual(provider.offers[0].requiredProjectConstraints, required);
  const sparkQuery = (overrides = {}) => ({
    capability: 'frontend.visual.procedural-asset@1', host: 'generic', platform: 'browser',
    useCase: useCases[0], projectConstraints: required, now: '2026-09-06T03:10:00.000Z',
    ...overrides,
  });
  for (const host of hosts) for (const useCase of useCases) {
    const result = resolveExternalCapabilityProviderCandidates({ catalog: staticCatalog, query: sparkQuery({ host, useCase }) });
    assert.deepEqual(result.rejected.find((entry) => entry.providerId === providerId)?.reasons,
      ['health-unknown', 'source-digest-unverified']);
    assert.ok(![...result.candidates, ...result.adopted].some((entry) => entry.providerId === providerId));
    assert.equal(result.authority.routeEligible, false);
  }

  // Synthetic eligibility only: never persist this health or use it as a receipt.
  const fixture = structuredClone(staticCatalog);
  const fixtureProvider = fixture.providers.find((entry) => entry.id === providerId);
  fixtureProvider.source.contentDigest = SOURCE_DIGEST;
  fixtureProvider.health = sealExternalCapabilityProviderHealth({
    status: 'healthy', checkedAt: '2026-09-06T03:00:00.000Z', expiresAt: '2026-09-07T03:00:00.000Z',
    sourceRef, sourceDigest: SOURCE_DIGEST,
    evidenceRef: 'test:scripts/external-capability-provider-selftest.mjs#spark-eligibility-fixture',
  });
  const eligible = sealExternalCapabilityProviderCatalog(fixture);
  assert.deepEqual(validateExternalCapabilityProviderCatalog(eligible), []);
  for (const host of hosts) for (const useCase of useCases) {
    const result = resolveExternalCapabilityProviderCandidates({ catalog: eligible, query: sparkQuery({ host, useCase }) });
    const candidate = result.candidates.find((entry) => entry.providerId === providerId);
    assert.ok(candidate, 'healthy fixture demonstrates that the bounded offer is discoverable');
    assert.equal(candidate.adoption.status, 'not-adopted');
    assert.deepEqual(candidate.authority, provider.authority, 'eligibility grants no execution authority');
  }
  const rejection = (overrides, reason) => {
    const result = resolveExternalCapabilityProviderCandidates({ catalog: eligible, query: sparkQuery(overrides) });
    assert.ok(result.rejected.find((entry) => entry.providerId === providerId)?.reasons.includes(reason));
    assert.ok(!result.candidates.some((entry) => entry.providerId === providerId));
  };
  for (const useCase of excludedUseCases) rejection({ useCase }, 'use-case-excluded');
  for (const missing of required) rejection({ projectConstraints: required.filter((item) => item !== missing) }, 'project-constraints-missing');
  for (const excluded of ['runtime.native-only', 'requires-cross-gpu-byte-identical-output']) {
    rejection({ projectConstraints: [...required, excluded] }, 'project-constraints-excluded');
  }
  rejection({ platform: 'native-swiftui' }, 'platform-ineligible');
  rejection({ platform: 'webgpu' }, 'platform-ineligible');
  assert.deepEqual(JSON.parse(await fs.readFile(STATIC_CATALOG, 'utf8')), staticCatalog,
    'Spark fixture evaluation never changes persisted candidate health');
}

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-provider-candidates-'));
try {
  for (const capability of [
    'frontend.visual.webgpu-effect',
    'frontend.visual.procedural-asset',
    'frontend.verification.gpu-pixel-proof',
  ]) assert.ok(DOMAIN_CONTRACTS[capability], `${capability} must be provider-neutral host capability`);

  const staticCatalog = JSON.parse(await fs.readFile(STATIC_CATALOG, 'utf8'));
  assert.deepEqual(validateExternalCapabilityProviderCatalog(staticCatalog), []);
  await checkSparkCandidate(staticCatalog);

  // Malformed persisted containers must reject structurally, not throw from iteration.
  for (const mutate of [
    (value) => { value.providers = {}; },
    (value) => { value.providers[0].offers = {}; },
    (value) => { value.providers[0].offers[0].excludedUseCases = {}; },
    (value) => { value.providers[0].offers[0].excludedProjectConstraints = {}; },
    (value) => { value.providers[0].offers[0].useCases = {}; value.providers[0].offers[0].excludedUseCases = ['invalid']; },
    (value) => { value.providers[0].offers[0].requiredProjectConstraints = {}; value.providers[0].offers[0].excludedProjectConstraints = ['invalid']; },
  ]) {
    const malformed = structuredClone(staticCatalog);
    mutate(malformed);
    const rejected = resolveExternalCapabilityProviderCandidates({ catalog: malformed, query: query() });
    assert.equal(rejected.status, 'blocked');
    assert.deepEqual(rejected.candidates, []);
    assert.equal(rejected.authority.installAuthorized, false);
    assert.ok(rejected.issues.some((issue) => /must contain|bounded array/.test(issue)));
  }

  const unavailable = resolveExternalCapabilityProviderCandidates({ catalog: staticCatalog, query: query() });
  assert.equal(unavailable.status, 'no-eligible-candidates');
  assert.equal(unavailable.candidates.length, 0);
  assert.ok(hasReason(unavailable, 'health-unknown'));
  assert.ok(hasReason(unavailable, 'source-digest-unverified'));

  const healthy = healthyCatalog(staticCatalog);
  assert.deepEqual(validateExternalCapabilityProviderCatalog(healthy), []);
  const healthyProvider = healthy.providers.find((entry) => entry.id === 'provider:vercel-labs.vgpu');
  const found = resolveExternalCapabilityProviderCandidates({ catalog: healthy, query: query() });
  assert.equal(found.status, 'candidates');
  assert.equal(found.candidates.length, 1);
  assert.equal(found.candidates[0].adoption.status, 'not-adopted');
  assert.deepEqual(found.candidates[0].authority, {
    candidateOnly: true,
    adoptionRequired: true,
    installAuthorized: false,
    executionAuthorized: false,
    credentialsAuthorized: false,
    networkAuthorized: false,
    globalMutationAuthorized: false,
    productionAuthorized: false,
    routeEligible: false,
  });

  const ui = resolveExternalCapabilityProviderCandidates({
    catalog: healthy,
    query: query({ useCase: 'ui.general-design' }),
  });
  assert.equal(ui.candidates.length, 0);
  assert.ok(hasReason(ui, 'use-case-excluded'));

  const platform = resolveExternalCapabilityProviderCandidates({
    catalog: healthy,
    query: query({ platform: 'native-swiftui' }),
  });
  assert.ok(hasReason(platform, 'platform-ineligible'));

  const missingConstraint = resolveExternalCapabilityProviderCandidates({
    catalog: healthy,
    query: query({ projectConstraints: REQUIRED.slice(0, -1) }),
  });
  assert.ok(hasReason(missingConstraint, 'project-constraints-missing'));

  const exactAdoption = adoptionFor(healthyProvider);
  const adopted = resolveExternalCapabilityProviderCandidates({
    catalog: healthy,
    adoptions: [exactAdoption],
    query: query(),
  });
  assert.equal(adopted.candidates.length, 0);
  assert.equal(adopted.adopted.length, 1);
  assert.equal(adopted.adopted[0].adoption.status, 'exact-source-adopted');

  const previousRevision = adoptionFor(healthyProvider, {
    source: { ...healthyProvider.source, ref: '1'.repeat(40), contentDigest: `sha256:${'b'.repeat(64)}` },
  });
  const revision = resolveExternalCapabilityProviderCandidates({
    catalog: healthy,
    adoptions: [previousRevision],
    query: query(),
  });
  assert.equal(revision.candidates.length, 1);
  assert.equal(revision.candidates[0].adoption.status, 'revision-review-required');

  const retired = resolveExternalCapabilityProviderCandidates({
    catalog: healthy,
    adoptions: [{ ...exactAdoption, lifecycle: { state: 'retired' } }],
    query: query(),
  });
  assert.equal(retired.candidates[0].adoption.status, 'not-adopted');

  const expired = structuredClone(healthy);
  const expiredProvider = expired.providers.find((entry) => entry.id === healthyProvider.id);
  expiredProvider.health = sealExternalCapabilityProviderHealth({
    ...expiredProvider.health,
    expiresAt: '2026-08-29T07:30:00.000Z',
  });
  expired.digest = sealExternalCapabilityProviderCatalog(expired).digest;
  const stale = resolveExternalCapabilityProviderCandidates({ catalog: expired, query: query() });
  assert.ok(hasReason(stale, 'health-stale'));

  const future = structuredClone(healthy);
  const futureProvider = future.providers.find((entry) => entry.id === healthyProvider.id);
  futureProvider.health = sealExternalCapabilityProviderHealth({
    ...futureProvider.health,
    checkedAt: '2026-08-30T07:00:00.000Z',
    expiresAt: '2026-09-06T07:00:00.000Z',
  });
  future.digest = sealExternalCapabilityProviderCatalog(future).digest;
  const futureResult = resolveExternalCapabilityProviderCandidates({ catalog: future, query: query() });
  assert.ok(hasReason(futureResult, 'health-check-in-future'));

  const tampered = structuredClone(healthy);
  tampered.providers.find((entry) => entry.id === healthyProvider.id).displayName = 'tampered';
  const blocked = resolveExternalCapabilityProviderCandidates({ catalog: tampered, query: query() });
  assert.equal(blocked.status, 'blocked');
  assert.ok(blocked.issues.some((item) => /digest/.test(item)));

  const executable = structuredClone(healthy);
  executable.providers.find((entry) => entry.id === healthyProvider.id).command = 'npm install';
  executable.digest = sealExternalCapabilityProviderCatalog(executable).digest;
  assert.ok(validateExternalCapabilityProviderCatalog(executable).some((item) => /unsupported field command/.test(item)));

  const unsafe = structuredClone(healthy);
  unsafe.providers.find((entry) => entry.id === healthyProvider.id).authority.executionAuthorized = true;
  unsafe.digest = sealExternalCapabilityProviderCatalog(unsafe).digest;
  assert.ok(validateExternalCapabilityProviderCatalog(unsafe).some((item) => /executionAuthorized must be false/.test(item)));

  assert.throws(() => resolveExternalCapabilityProviderCandidates({
    catalog: healthy,
    query: query({ projectConstraints: 'not-an-array' }),
  }), /array/);
  assert.throws(() => resolveExternalCapabilityProviderCandidates({
    catalog: healthy,
    query: query({ host: 'Bad Host' }),
  }), /stable-host-id/);

  const repo = path.join(temporary, 'repo');
  const catalogPath = path.join(repo, 'integrations', 'external-capability-providers', 'catalog.json');
  await fs.mkdir(path.dirname(catalogPath), { recursive: true });
  await fs.writeFile(path.join(repo, 'always-readme.md'), '# fixture\n');
  await fs.writeFile(catalogPath, `${JSON.stringify(healthy, null, 2)}\n`);
  const readback = await readExternalCapabilityProviderCatalog(repo);
  assert.equal(readback.catalog.digest, healthy.digest);
  await assert.rejects(() => readExternalCapabilityProviderCatalog(repo, catalogPath), /relative/);
  await assert.rejects(() => readExternalCapabilityProviderCatalog(repo, '../outside.json'), /remain inside/);
  if (process.platform !== 'win32') {
    const link = path.join(repo, 'catalog-link.json');
    await fs.symlink(catalogPath, link);
    await assert.rejects(() => readExternalCapabilityProviderCatalog(repo, 'catalog-link.json'), /non-symlink/);
  }

  const parsed = parseExternalCapabilityProviderCandidateArgs([
    '--repo', repo,
    '--host', 'codex',
    '--capability', 'frontend.visual.webgpu-effect@1',
    '--platform', 'browser',
    '--use-case', 'visual.dynamic-webgpu-effect',
    ...REQUIRED.flatMap((item) => ['--project-constraint', item]),
    '--json',
  ]);
  assert.equal(parsed.projectConstraints.length, REQUIRED.length);

  let stdout = '';
  const cli = await runExternalCapabilityProviderCandidatesCli([
    '--repo', repo,
    '--host', 'codex',
    '--capability', 'frontend.visual.webgpu-effect@1',
    '--platform', 'browser',
    '--use-case', 'visual.dynamic-webgpu-effect',
    ...REQUIRED.flatMap((item) => ['--project-constraint', item]),
    '--json',
  ], { stdout: (value) => { stdout += value; } }, {
    now: () => NOW,
    readCatalog: async () => ({ path: catalogPath, catalog: healthy }),
    readAdoptionSnapshot: async () => ({ status: 'pass', authority: 'none', digest: null, adoptions: [], issues: [] }),
  });
  assert.equal(cli.exitCode, 0);
  assert.equal(cli.result.candidates.length, 1);
  assert.equal(JSON.parse(stdout).authority.routeEligible, false);

  const malformedText = JSON.stringify({ ...healthy, providers: {} });
  await fs.writeFile(catalogPath, malformedText);
  stdout = '';
  let stderr = '';
  const malformedCli = await runExternalCapabilityProviderCandidatesCli([
    '--repo', repo, '--host', 'codex', '--capability', 'frontend.visual.webgpu-effect@1',
    '--platform', 'browser', '--json',
  ], { stdout: (value) => { stdout += value; }, stderr: (value) => { stderr += value; } }, {
    now: () => NOW,
    readAdoptionSnapshot: async () => ({ status: 'pass', authority: 'none', digest: null, adoptions: [], issues: [] }),
  });
  assert.equal(malformedCli.exitCode, 1);
  assert.equal(JSON.parse(stdout).status, 'blocked');
  assert.equal(stderr, '');
  assert.equal(await fs.readFile(catalogPath, 'utf8'), malformedText, 'rejection remains read-only');

  console.log('external capability provider selftest: PASS');
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}
