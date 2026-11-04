#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  resolveFederatedExternalCapability,
  runFederatedExternalCapabilityCli,
} from './devrules-lib/federated-external-capability.mjs';
import {
  sealExternalCapabilityProviderCatalog,
  sealExternalCapabilityProviderHealth,
} from './devrules-lib/external-capability-provider-contract.mjs';
import {
  buildExternalSidecarRecord,
  emptyExternalSidecarCatalog,
  sealExternalSidecarCatalog,
} from './devrules-lib/external-capability-sidecar-contract-base.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const now = '2026-09-04T08:00:00.000Z';
const baseProvider = JSON.parse(await fs.readFile(
  path.join(root, 'integrations/external-capability-providers/catalog.json'),
  'utf8',
));
const emptySidecars = emptyExternalSidecarCatalog(now);

const native = resolveFederatedExternalCapability({
  host: 'pi',
  capability: 'web.fetch@1',
  platform: 'browser',
  providerCatalog: baseProvider,
  sidecarCatalog: emptySidecars,
  now,
});
assert.equal(native.status, 'resolved-native');
assert.equal(native.selected.lane, 'host-capability');
assert.equal(native.authority.executionAuthorized, false);

const externalCatalog = structuredClone(baseProvider);
const provider = externalCatalog.providers.find((entry) => entry.id === 'provider:vercel-labs.vgpu');
assert.ok(provider, 'VGPU provider fixture must remain registered');
provider.source.contentDigest = `sha256:${'a'.repeat(64)}`;
provider.health = sealExternalCapabilityProviderHealth({
  status: 'healthy',
  checkedAt: '2026-09-04T07:00:00.000Z',
  expiresAt: '2026-09-11T07:00:00.000Z',
  sourceRef: provider.source.ref,
  sourceDigest: provider.source.contentDigest,
  evidenceRef: 'test:federated-capability',
});
const healthyProviders = sealExternalCapabilityProviderCatalog(externalCatalog);
const sidecar = buildExternalSidecarRecord({
  id: 'vgpu-candidate',
  displayName: 'VGPU candidate',
  source: 'npm:@example/vgpu@1.0.0',
  capabilities: ['frontend.visual.webgpu-effect'],
  state: 'candidate',
  now,
});
const sidecarCatalog = sealExternalSidecarCatalog({
  ...emptySidecars,
  updatedAt: now,
  sidecars: [sidecar],
});
const external = resolveFederatedExternalCapability({
  host: 'codex',
  capability: 'frontend.visual.webgpu-effect@1',
  platform: 'browser',
  useCase: 'visual.dynamic-webgpu-effect',
  projectConstraints: [
    'approved-visual-direction', 'browser-target', 'runtime-fallback',
    'reduced-motion-contract', 'performance-budget',
  ],
  providerCatalog: healthyProviders,
  sidecarCatalog,
  now,
});
assert.equal(external.status, 'external-proof-required');
assert.equal(external.selected, null);
assert.equal(external.lanes.providers.candidates.length, 1);
assert.equal(external.lanes.sidecars.length, 1);
assert.equal(external.guarantees.candidateIsNotRoute, true);
assert.equal(external.guarantees.noMutation, true);
const disabledSidecars = structuredClone(sidecarCatalog);
disabledSidecars.sidecars[0].state = 'disabled';
const sealedDisabledSidecars = sealExternalSidecarCatalog(disabledSidecars);
assert.equal(resolveFederatedExternalCapability({
  host: 'codex', capability: 'frontend.visual.webgpu-effect@1', platform: 'browser',
  providerCatalog: baseProvider, sidecarCatalog: sealedDisabledSidecars, now,
}).lanes.sidecars.length, 0);
assert.throws(() => resolveFederatedExternalCapability({
  host: 'codex', capability: 'frontend.visual.webgpu-effect@0', platform: 'browser',
  providerCatalog: baseProvider, sidecarCatalog: emptySidecars, now,
}), /positive safe integer/);

const malformedProviders = structuredClone(healthyProviders);
malformedProviders.displayName = 'tampered';
const sidecarSurvivesBlockedProviderLane = resolveFederatedExternalCapability({
  host: 'codex',
  capability: 'frontend.visual.webgpu-effect@1',
  platform: 'browser',
  providerCatalog: malformedProviders,
  sidecarCatalog,
  adoptionSnapshot: {
    status: 'blocked',
    authority: 'dual-invalid',
    digest: null,
    issues: ['fixture conflict'],
  },
  now,
});
assert.equal(sidecarSurvivesBlockedProviderLane.status, 'external-proof-required');
assert.equal(sidecarSurvivesBlockedProviderLane.lanes.providers.status, 'blocked');
assert.equal(sidecarSurvivesBlockedProviderLane.lanes.adoption.status, 'blocked');
assert.equal(sidecarSurvivesBlockedProviderLane.lanes.sidecars.length, 1);

let stdout = '';
const cli = await runFederatedExternalCapabilityCli([
  'resolve', '--repo', root, '--host', 'pi', '--capability', 'web.fetch@1',
  '--platform', 'browser', '--json',
], { stdout: (value) => { stdout += value; } }, {
  readCatalogs: async () => ({ providerCatalog: baseProvider, sidecarCatalog: emptySidecars }),
  readAdoptionSnapshot: async () => ({
    status: 'pass',
    authority: 'external-capability-adoptions',
    digest: `sha256:${'b'.repeat(64)}`,
    adoptions: [],
    issues: [],
  }),
  now: () => now,
});
assert.equal(cli.exitCode, 0);
assert.equal(JSON.parse(stdout).status, 'resolved-native');
assert.equal(JSON.parse(stdout).lanes.adoption.authority, 'external-capability-adoptions');

process.stdout.write('federated external capability selftest: PASS\n');
