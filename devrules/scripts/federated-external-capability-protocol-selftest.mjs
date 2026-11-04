#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  defaultExternalCapabilityBudget,
  defaultExternalCapabilityPermissions,
  sealExternalCapabilityRecord,
  validateInvocationPlan,
} from './devrules-lib/federated-external-capability-contract.mjs';
import {
  externalCapabilityDigest,
  sealExternalCapabilityRegistry,
} from './devrules-lib/external-capability-adoption-contract.mjs';
import {
  externalCapabilityProviderCatalogDigest,
  externalCapabilityProviderHealthDigest,
} from './devrules-lib/external-capability-provider-contract.mjs';
import {
  createFederatedExternalCapabilityInvocationPlan,
  externalCapabilityOfferDigest,
  resolveFederatedExternalCapabilities,
} from './devrules-lib/federated-external-capability-resolver.mjs';
import { runFederatedExternalCapabilityCli } from './devrules-lib/federated-external-capability-command.mjs';

const d = (char) => `sha256:${char.repeat(64)}`;
const NOW = '2026-09-02T10:00:00.000Z';
const LATER = '2026-10-02T10:00:00.000Z';
const PROJECT_REF = 'project-0123456789abcdef';
const capability = { id: 'frontend.visual.procedural-asset', version: 1 };
const offer = {
  capability,
  useCases: ['visual.offline-procedural-asset'],
  excludedUseCases: ['ui.general-design'],
  platforms: ['node-build-tool'],
  requiredProjectConstraints: ['asset-contract', 'deterministic-seed'],
  excludedProjectConstraints: ['runtime.native-only'],
  limitations: ['Candidate output requires separate product review.'],
};
const provider = {
  id: 'provider:example.asset-tool',
  displayName: 'Example Asset Tool',
  kind: 'package',
  source: {
    canonical: 'git:https://example.invalid/example/asset-tool.git#0123456789abcdef0123456789abcdef01234567',
    identity: 'git:example.asset-tool',
    type: 'git',
    version: '1.0.0',
    ref: '0123456789abcdef0123456789abcdef01234567',
    pinned: true,
    immutable: true,
    integrity: null,
    contentDigest: d('a'),
  },
  provenance: {
    publisher: 'example',
    repository: 'https://example.invalid/example/asset-tool',
    license: 'MIT',
    reviewedAt: NOW,
    reviewedBy: 'project-owner',
  },
  compatibility: { hosts: ['codex'] },
  offers: [offer],
  health: null,
  authority: {
    candidateOnly: true,
    adoptionRequired: true,
    installAuthorized: false,
    executionAuthorized: false,
    credentialsAuthorized: false,
    networkAuthorized: false,
    globalMutationAuthorized: false,
    productionAuthorized: false,
    routeEligible: false,
  },
  notes: ['Self-test fixture only.'],
};
provider.health = {
  status: 'healthy',
  checkedAt: NOW,
  expiresAt: LATER,
  sourceRef: provider.source.ref,
  sourceDigest: provider.source.contentDigest,
  evidenceRef: 'test:federated-external-capability',
  receiptDigest: null,
};
provider.health.receiptDigest = externalCapabilityProviderHealthDigest(provider.health);
const providerCatalog = {
  schemaVersion: 1,
  recordType: 'devrules-external-capability-provider-catalog',
  catalogRole: 'descriptive-candidate-index',
  updatedAt: NOW,
  providers: [provider],
  digest: null,
};
providerCatalog.digest = externalCapabilityProviderCatalogDigest(providerCatalog);

function request(overrides = {}) {
  return sealExternalCapabilityRecord({
    schemaVersion: 1,
    recordType: 'devrules-capability-request',
    id: 'request:selftest.asset',
    projectRef: PROJECT_REF,
    capability,
    scenario: 'devrules.asset-generation',
    host: 'codex',
    platform: 'node-build-tool',
    useCase: 'visual.offline-procedural-asset',
    projectConstraints: ['asset-contract', 'deterministic-seed'],
    inputKinds: ['image.png'],
    outputKinds: ['model.glb'],
    permissions: defaultExternalCapabilityPermissions({ workspaceWrite: true }),
    budget: defaultExternalCapabilityBudget({
      maxDurationSeconds: 600,
      maxCpuSeconds: 600,
      maxGpuSeconds: 600,
      maxOutputBytes: 10000000,
    }),
    evidenceRequired: ['evidence:asset.preview'],
    allowDegraded: false,
    fallback: { mode: 'manual', capability: null, note: 'Return to manual asset production.' },
    createdAt: NOW,
    expiresAt: LATER,
    ...overrides,
  });
}

function adoption(state = 'reviewed') {
  const active = ['reviewed', 'installed', 'observing', 'retained'].includes(state);
  return {
    id: 'adoption-0123456789abcdef',
    host: 'codex',
    kind: 'package',
    source: structuredClone(provider.source),
    scope: 'project',
    projectRef: PROJECT_REF,
    provenance: {
      publisher: 'example',
      repository: 'https://example.invalid/example/asset-tool',
      license: 'MIT',
      retrievedAt: NOW,
      reviewedAt: active ? NOW : null,
      reviewedBy: active ? 'project-owner' : null,
    },
    capabilities: [{
      id: capability.id,
      version: capability.version,
      expectedUseCases: ['visual.offline-procedural-asset'],
      nativeAlternatives: ['manual-asset-production'],
      rationale: 'Use one reviewed external implementation behind a fixed Adapter.',
    }],
    resources: [],
    authority: {
      installer: 'device-owner',
      decisionActor: 'project-owner',
      maxSideEffect: 'project-files',
      projectTrustRequired: true,
      globalMutationProhibited: true,
    },
    privacy: {
      credentialsOwner: 'none',
      dataEgress: 'blocked',
      cookieAuth: 'blocked',
      cachePolicy: 'project-private',
      logPolicy: 'structural-only',
      sensitiveInputs: 'blocked',
    },
    lifecycle: {
      state,
      proposedAt: NOW,
      reviewedAt: active ? NOW : null,
      installedAt: ['installed', 'observing', 'retained'].includes(state) ? NOW : null,
      updatedAt: NOW,
      retiredAt: state === 'retired' ? NOW : null,
      supersededBy: state === 'superseded' ? 'adoption-fedcba9876543210' : null,
    },
    observation: {
      structuralStatus: 'current',
      aggregate: null,
      reviewedCases: [],
      failures: [],
      limitations: [],
      lastObservedAt: null,
    },
    evolution: {
      candidateId: null,
      existingOwner: null,
      disposition: 'experiment',
      promotionRef: null,
      monitoringRefs: [],
    },
  };
}

function adoptionRegistry(entries = [adoption()]) {
  return sealExternalCapabilityRegistry({
    schemaVersion: 1,
    recordType: 'devrules-external-capability-adoptions',
    projectRef: PROJECT_REF,
    updatedAt: NOW,
    adoptions: entries,
  });
}

function bindingCatalog(bindingOverrides = {}) {
  return sealExternalCapabilityRecord({
    schemaVersion: 1,
    protocolVersion: 1,
    recordType: 'devrules-external-capability-domain-binding-catalog',
    domain: 'devrules',
    updatedAt: NOW,
    bindings: [{
      id: 'binding:devrules.asset-tool',
      providerRef: provider.id,
      capability,
      sourceDigest: provider.source.contentDigest,
      offerDigest: externalCapabilityOfferDigest(provider, offer),
      state: 'approved',
      scenarios: ['devrules.asset-generation'],
      hosts: ['codex'],
      platforms: ['node-build-tool'],
      permissionsCeiling: defaultExternalCapabilityPermissions({ workspaceWrite: true }),
      budgetCeiling: defaultExternalCapabilityBudget({
        maxDurationSeconds: 900,
        maxCpuSeconds: 900,
        maxGpuSeconds: 900,
        maxOutputBytes: 20000000,
      }),
      outputAuthority: 'candidate-only',
      evidenceRefs: ['evidence:binding.review'],
      reviewedAt: NOW,
      expiresAt: LATER,
      fallback: { mode: 'manual', capability: null, note: 'Use the reviewed manual workflow.' },
      ...bindingOverrides,
    }],
  });
}

function adapterCatalog(adapterOverrides = {}) {
  return sealExternalCapabilityRecord({
    schemaVersion: 1,
    recordType: 'devrules-external-capability-adapter-catalog',
    updatedAt: NOW,
    adapters: [{
      id: 'adapter:example.asset-tool',
      providerRef: provider.id,
      capability,
      sourceDigest: provider.source.contentDigest,
      kind: 'local-cli',
      operation: 'render-model',
      inputKinds: ['image.png'],
      outputKinds: ['model.glb'],
      permissionsRequired: defaultExternalCapabilityPermissions({ workspaceWrite: true }),
      budgetCeiling: defaultExternalCapabilityBudget({
        maxDurationSeconds: 900,
        maxCpuSeconds: 900,
        maxGpuSeconds: 900,
        maxOutputBytes: 20000000,
      }),
      status: 'conformant',
      conformance: {
        checkedAt: NOW,
        expiresAt: LATER,
        evidenceRefs: ['test:adapter.conformance'],
        digest: d('b'),
      },
      authority: {
        installAuthorized: false,
        executionAuthorized: false,
        routingAuthorized: false,
        credentialsAuthorized: false,
        networkAuthorized: false,
        globalMutationAuthorized: false,
        publicationAuthorized: false,
        productionAuthorized: false,
        financialAuthorized: false,
      },
      ...adapterOverrides,
    }],
  });
}

function realizationCatalog(realizationOverrides = {}) {
  return sealExternalCapabilityRecord({
    schemaVersion: 1,
    recordType: 'devrules-external-capability-realization-catalog',
    deviceRef: 'device:selftest',
    updatedAt: NOW,
    providerRealizations: [{
      providerRef: provider.id,
      sourceDigest: provider.source.contentDigest,
      installationState: 'installed',
      availability: 'available',
      health: 'healthy',
      enabled: true,
      checkedAt: NOW,
      expiresAt: LATER,
      adapterIds: ['adapter:example.asset-tool'],
      ...realizationOverrides,
    }],
  });
}

const readyRequest = request();
const projectAdoptions = adoptionRegistry();
const bindings = bindingCatalog();
const adapters = adapterCatalog();
const realizations = realizationCatalog();
const ready = resolveFederatedExternalCapabilities({
  request: readyRequest,
  providerCatalog,
  projectAdoptionRegistry: projectAdoptions,
  bindingCatalog: bindings,
  adapterCatalog: adapters,
  realizationCatalog: realizations,
  now: NOW,
});
assert.equal(ready.status, 'READY');
assert.equal(ready.selected.providerRef, provider.id);
assert.equal(ready.selected.adoptionId, 'adoption-0123456789abcdef');
assert.equal(ready.selected.adoptionDigest, externalCapabilityDigest(projectAdoptions.adoptions[0]));
assert.equal(ready.authority.executionAuthorized, false);

const noAdoption = resolveFederatedExternalCapabilities({
  request: readyRequest,
  providerCatalog,
  projectAdoptionRegistry: adoptionRegistry([]),
  bindingCatalog: bindings,
  adapterCatalog: adapters,
  realizationCatalog: realizations,
  now: NOW,
});
assert.equal(noAdoption.status, 'NEEDS_REVIEW');
assert.ok(noAdoption.candidates[0].reasons.includes('project-adoption.missing'));

const proposedAdoption = resolveFederatedExternalCapabilities({
  request: readyRequest,
  providerCatalog,
  projectAdoptionRegistry: adoptionRegistry([adoption('proposed')]),
  bindingCatalog: bindings,
  adapterCatalog: adapters,
  realizationCatalog: realizations,
  now: NOW,
});
assert.equal(proposedAdoption.status, 'NEEDS_REVIEW');
assert.ok(proposedAdoption.candidates[0].reasons.includes('project-adoption.review-required'));

const rejectedAdoption = resolveFederatedExternalCapabilities({
  request: readyRequest,
  providerCatalog,
  projectAdoptionRegistry: adoptionRegistry([adoption('rejected')]),
  bindingCatalog: bindings,
  adapterCatalog: adapters,
  realizationCatalog: realizations,
  now: NOW,
});
assert.equal(rejectedAdoption.status, 'BLOCKED');
assert.ok(rejectedAdoption.candidates[0].reasons.includes('project-adoption.inactive'));

const missingRealization = resolveFederatedExternalCapabilities({
  request: readyRequest,
  providerCatalog,
  projectAdoptionRegistry: projectAdoptions,
  bindingCatalog: bindings,
  adapterCatalog: adapters,
  realizationCatalog: sealExternalCapabilityRecord({
    schemaVersion: 1,
    recordType: 'devrules-external-capability-realization-catalog',
    deviceRef: 'device:selftest',
    updatedAt: NOW,
    providerRealizations: [],
  }),
  now: NOW,
});
assert.equal(missingRealization.status, 'NEEDS_REALIZATION');

const review = resolveFederatedExternalCapabilities({
  request: readyRequest,
  providerCatalog,
  projectAdoptionRegistry: projectAdoptions,
  bindingCatalog: bindingCatalog({
    state: 'candidate',
    evidenceRefs: [],
    reviewedAt: null,
    expiresAt: null,
  }),
  adapterCatalog: adapters,
  realizationCatalog: realizations,
  now: NOW,
});
assert.equal(review.status, 'NEEDS_REVIEW');

const blocked = resolveFederatedExternalCapabilities({
  request: request({
    permissions: defaultExternalCapabilityPermissions({
      network: true,
      dataEgress: true,
      workspaceWrite: true,
    }),
  }),
  providerCatalog,
  projectAdoptionRegistry: projectAdoptions,
  bindingCatalog: bindings,
  adapterCatalog: adapters,
  realizationCatalog: realizations,
  now: NOW,
});
assert.equal(blocked.status, 'BLOCKED');
assert.ok(blocked.candidates[0].reasons.includes('binding.permissions.exceeded'));

const plan = createFederatedExternalCapabilityInvocationPlan({
  request: readyRequest,
  matchPlan: ready,
  projectAdoptionRegistry: projectAdoptions,
  bindingCatalog: bindings,
  adapterCatalog: adapters,
  inputRefs: ['input:selftest.product-image'],
  outputWorkspaceRef: 'workspace:selftest.asset-output',
  now: NOW,
  ttlSeconds: 300,
});
validateInvocationPlan(plan);
assert.equal(plan.projectRef, PROJECT_REF);
assert.equal(plan.adoptionId, 'adoption-0123456789abcdef');
assert.equal(plan.adoptionRegistryDigest, projectAdoptions.digest);
assert.equal(plan.authority.executionAuthorized, false);
assert.equal(plan.authority.publicationAuthorized, false);
assert.equal(plan.authority.financialAuthorized, false);
assert.ok(!JSON.stringify(plan).includes('command'));

const commandFixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-federated-command-'));
try {
  const fixturePaths = {
    request: path.join(commandFixtureRoot, 'request.json'),
    providers: path.join(commandFixtureRoot, 'providers.json'),
    projectAdoptions: path.join(commandFixtureRoot, 'project-adoptions.json'),
    bindings: path.join(commandFixtureRoot, 'bindings.json'),
    adapters: path.join(commandFixtureRoot, 'adapters.json'),
    realizations: path.join(commandFixtureRoot, 'realizations.json'),
  };
  await Promise.all([
    fs.writeFile(fixturePaths.request, JSON.stringify(readyRequest)),
    fs.writeFile(fixturePaths.providers, JSON.stringify(providerCatalog)),
    fs.writeFile(fixturePaths.projectAdoptions, JSON.stringify(projectAdoptions)),
    fs.writeFile(fixturePaths.bindings, JSON.stringify(bindings)),
    fs.writeFile(fixturePaths.adapters, JSON.stringify(adapters)),
    fs.writeFile(fixturePaths.realizations, JSON.stringify(realizations)),
  ]);
  const commonArgs = [
    '--providers', fixturePaths.providers,
    '--project-adoptions', fixturePaths.projectAdoptions,
    '--bindings', fixturePaths.bindings,
    '--adapters', fixturePaths.adapters,
    '--realizations', fixturePaths.realizations,
    '--now', NOW,
    '--json',
  ];
  const validCli = await runFederatedExternalCapabilityCli([
    'resolve', '--request', fixturePaths.request, ...commonArgs,
  ], {});
  assert.equal(validCli.exitCode, 0);
  assert.equal(validCli.result.status, 'READY');

  const linkedRequest = path.join(commandFixtureRoot, 'request-link.json');
  await fs.symlink(fixturePaths.request, linkedRequest);
  let commandError = '';
  const linkedCli = await runFederatedExternalCapabilityCli([
    'resolve', '--request', linkedRequest, ...commonArgs,
  ], { stderr: (value) => { commandError += value; } });
  assert.equal(linkedCli.exitCode, 1);
  assert.match(commandError, /regular non-symlink file/);

  await fs.writeFile(fixturePaths.request, 'x'.repeat(4 * 1024 * 1024 + 1));
  commandError = '';
  const oversizedCli = await runFederatedExternalCapabilityCli([
    'resolve', '--request', fixturePaths.request, ...commonArgs,
  ], { stderr: (value) => { commandError += value; } });
  assert.equal(oversizedCli.exitCode, 1);
  assert.match(commandError, /between 2 bytes and 4 MiB/);
} finally {
  await fs.rm(commandFixtureRoot, { recursive: true, force: true });
}

process.stdout.write('federated external capability selftest: pass\n');
