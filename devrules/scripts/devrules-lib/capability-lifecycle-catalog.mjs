import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  hostCapabilityRegistry,
  resolveHostCapabilities,
} from '../../hooks/host-capability-registry.mjs';
import { assertNoKnownSecrets } from './retrospective-privacy.mjs';
import {
  STUDIED_PI_CAPABILITY_IDS,
  STUDIED_PI_PACKAGE_SOURCES,
} from './pi-studied-capabilities.mjs';

export const CAPABILITY_LIFECYCLE_SCHEMA_VERSION = 1;
export const CAPABILITY_LIFECYCLE_RECORD_TYPE = 'devrules-capability-implementation-lifecycle';
export const CAPABILITY_LIFECYCLE_STATES = Object.freeze([
  'monitored',
  'proven',
  'revise',
  'native-map',
  'retired',
]);
export const CAPABILITY_RELEASE_STATES = Object.freeze(['pre-release', 'released', 'withdrawn']);

const lifecycleStates = new Set(CAPABILITY_LIFECYCLE_STATES);
const releaseStates = new Set(CAPABILITY_RELEASE_STATES);
const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function lifecycleModuleLinks() {
  const modulesRoot = path.join(templateRoot, 'modules');
  const links = new Map();
  for (const entry of fs.readdirSync(modulesRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const manifest = JSON.parse(fs.readFileSync(path.join(modulesRoot, entry.name, 'module.json'), 'utf8'));
    const implementationId = manifest?.lifecycle?.implementationId;
    if (!implementationId) continue;
    if (links.has(implementationId)) throw new Error(`lifecycle implementation has multiple module links: ${implementationId}`);
    links.set(implementationId, manifest.id);
  }
  return links;
}

const moduleLinks = lifecycleModuleLinks();

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

export function capabilityRuntimeIdentity(implementation) {
  return `devrules-runtime:${implementation.id}@${implementation.revision}`;
}

const bundleDefinitions = Object.freeze([
  {
    packageName: '@narumitw/pi-goal',
    id: 'pi-goal-kernel',
    adapterId: 'devrules/goal-kernel',
    owner: 'scripts/devrules-lib/goal',
    acceptanceRef: 'repo:docs/pi-plugin-capability-decoupling-implementation-ledger.md#d1',
  },
  {
    packageName: '@narumitw/pi-btw',
    id: 'pi-side-inquiry',
    adapterId: 'devrules/side-inquiry',
    owner: 'scripts/devrules-lib/side-inquiry',
    acceptanceRef: 'repo:docs/pi-plugin-capability-decoupling-implementation-ledger.md#d2',
  },
  {
    packageName: '@plannotator/pi-extension',
    id: 'pi-review-exchange',
    adapterId: 'devrules/review-exchange',
    owner: 'scripts/devrules-lib/review-exchange',
    acceptanceRef: 'repo:docs/pi-plugin-capability-decoupling-implementation-ledger.md#d3',
  },
  {
    packageName: 'pi-web-access',
    id: 'pi-web-acquisition',
    adapterId: 'devrules/web-acquisition',
    owner: 'scripts/devrules-lib/web-acquisition',
    acceptanceRef: 'repo:docs/pi-plugin-capability-decoupling-implementation-ledger.md#d4',
  },
  {
    packageName: '@quintinshaw/pi-dynamic-workflows',
    id: 'pi-governed-orchestration',
    adapterId: 'devrules/governed-orchestration',
    owner: 'scripts/devrules-lib/orchestration',
    acceptanceRef: 'repo:docs/pi-plugin-capability-decoupling-implementation-ledger.md#d5',
  },
  {
    packageName: 'billion-context-pi',
    id: 'pi-context-management',
    adapterId: 'devrules/context-management',
    owner: 'scripts/devrules-lib/context-management',
    acceptanceRef: 'repo:memory/decisions.md#billion-context-pi',
    source: 'npm:billion-context-pi@0.1.45',
    sourceRevision: 'fe55b1624fa2bf9b9642126ede769e16d8597c50',
    capabilityIds: ['conversation.context-management'],
  },
]);

function implementation(definition) {
  const source = definition.source
    ? { source: definition.source, sourceRevision: definition.sourceRevision }
    : STUDIED_PI_PACKAGE_SOURCES[definition.packageName];
  const capabilityIds = definition.capabilityIds || STUDIED_PI_CAPABILITY_IDS[definition.packageName];
  if (!source || !capabilityIds) throw new Error(`missing studied Pi package definition: ${definition.packageName}`);
  const moduleId = moduleLinks.get(definition.id);
  if (!moduleId) throw new Error(`capability lifecycle implementation lacks a module link: ${definition.id}`);
  const value = {
    id: definition.id,
    moduleId,
    revision: 1,
    host: 'pi',
    adapter: { id: definition.adapterId, version: 1 },
    owner: definition.owner,
    runtimeIdentity: '',
    release: {
      state: 'pre-release',
      version: null,
      releasedAt: null,
    },
    monitoring: {
      since: '2026-08-20',
      reviewAfter: '2026-09-20',
      transitionAuthority: 'workflow:devrules-evolution-review',
      acceptanceRef: definition.acceptanceRef,
    },
    rollback: {
      identity: source.source,
      sourceRevision: source.sourceRevision,
    },
    supersededDependencies: [{
      host: 'pi',
      kind: 'package',
      identity: `npm:${definition.packageName}`,
    }],
    capabilities: capabilityIds.map((identity) => ({
      identity: `${identity}@1`,
      state: 'monitored',
      outcomeEvidence: [],
      p1Issues: [],
      lastReviewedAt: null,
    })),
  };
  value.runtimeIdentity = capabilityRuntimeIdentity(value);
  return value;
}

function semanticCatalog() {
  return {
    schemaVersion: CAPABILITY_LIFECYCLE_SCHEMA_VERSION,
    recordType: CAPABILITY_LIFECYCLE_RECORD_TYPE,
    revision: 1,
    decisionOwner: 'devrules-evolution-review',
    implementations: bundleDefinitions.map(implementation),
  };
}

const catalogValue = (() => {
  const value = semanticCatalog();
  value.digest = digest(value);
  return deepFreeze(value);
})();

function stableId(value) {
  return /^[a-z0-9][a-z0-9._:-]*$/.test(String(value || ''));
}

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))
    && Number.isFinite(Date.parse(`${value}T00:00:00.000Z`));
}

function validEvidenceRef(value) {
  return /^(?:test|repo|artifact|receipt|sha256|workflow):[a-zA-Z0-9._:/#@-]+$/.test(String(value || ''));
}

export function capabilityLifecycleCatalog() {
  return structuredClone(catalogValue);
}

export function sealCapabilityLifecycleCatalog(input) {
  const value = structuredClone(input);
  delete value.digest;
  value.digest = digest(value);
  return value;
}

export function capabilityLifecycleImplementation(id, catalog = catalogValue) {
  return structuredClone(catalog.implementations.find((item) => item.id === id) || null);
}

export function validateCapabilityLifecycleCatalog(
  catalog = capabilityLifecycleCatalog(),
  registry = hostCapabilityRegistry(),
) {
  const issues = [];
  if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog)) return ['capability lifecycle catalog must be one object'];
  if (catalog.schemaVersion !== CAPABILITY_LIFECYCLE_SCHEMA_VERSION
    || catalog.recordType !== CAPABILITY_LIFECYCLE_RECORD_TYPE) issues.push('capability lifecycle catalog identity is invalid');
  if (!Number.isSafeInteger(catalog.revision) || catalog.revision < 1) issues.push('capability lifecycle revision is invalid');
  if (catalog.decisionOwner !== 'devrules-evolution-review') issues.push('capability lifecycle decision owner must remain devrules-evolution-review');
  if (!Array.isArray(catalog.implementations) || !catalog.implementations.length) issues.push('capability lifecycle implementations are missing');
  const semantic = structuredClone(catalog);
  delete semantic.digest;
  if (catalog.digest !== digest(semantic)) issues.push('capability lifecycle digest is stale or invalid');

  const implementationIds = new Set();
  const activeClaims = new Set();
  for (const implementationValue of catalog.implementations || []) {
    const label = String(implementationValue?.id || 'unknown-implementation');
    if (!stableId(implementationValue?.id)) issues.push(`${label} implementation id is invalid`);
    if (!stableId(implementationValue?.moduleId)
      || moduleLinks.get(implementationValue?.id) !== implementationValue.moduleId) {
      issues.push(`${label} module link is invalid or stale`);
    }
    if (implementationIds.has(implementationValue?.id)) issues.push(`${label} implementation id is duplicated`);
    implementationIds.add(implementationValue?.id);
    if (!Number.isSafeInteger(implementationValue?.revision) || implementationValue.revision < 1) issues.push(`${label} revision is invalid`);
    if (!stableId(implementationValue?.host) || !String(implementationValue?.adapter?.id || '').startsWith('devrules/')) {
      issues.push(`${label} host/adapter identity is invalid`);
    }
    if (!Number.isSafeInteger(implementationValue?.adapter?.version) || implementationValue.adapter.version < 1) issues.push(`${label} adapter version is invalid`);
    if (implementationValue?.runtimeIdentity !== capabilityRuntimeIdentity(implementationValue)) issues.push(`${label} runtime identity is inconsistent`);
    if (!String(implementationValue?.owner || '').startsWith('scripts/devrules-lib/')) issues.push(`${label} owner must be an Agent-neutral devrules Kernel`);
    if (!releaseStates.has(implementationValue?.release?.state)) issues.push(`${label} release state is invalid`);
    if (implementationValue?.release?.state === 'released') {
      if (!/^\d+\.\d+\.\d+$/.test(String(implementationValue.release.version || ''))
        || !Number.isFinite(Date.parse(String(implementationValue.release.releasedAt || '')))) {
        issues.push(`${label} released implementation lacks version/time identity`);
      }
    } else if (implementationValue?.release?.version !== null || implementationValue?.release?.releasedAt !== null) {
      issues.push(`${label} non-released implementation must not claim release identity`);
    }
    if (!validDate(implementationValue?.monitoring?.since)
      || !validDate(implementationValue?.monitoring?.reviewAfter)
      || implementationValue?.monitoring?.transitionAuthority !== 'workflow:devrules-evolution-review'
      || !validEvidenceRef(implementationValue?.monitoring?.acceptanceRef)) {
      issues.push(`${label} monitoring contract is invalid`);
    }
    if (!/^npm:(?:@[a-z0-9._~-]+\/)?[a-z0-9._~-]+@\d+\.\d+\.\d+/.test(String(implementationValue?.rollback?.identity || ''))
      || !/^[a-f0-9]{40}$/.test(String(implementationValue?.rollback?.sourceRevision || ''))) {
      issues.push(`${label} rollback identity is invalid`);
    }
    if (!Array.isArray(implementationValue?.capabilities) || !implementationValue.capabilities.length) issues.push(`${label} capabilities are missing`);
    const capabilityIds = new Set();
    for (const capability of implementationValue?.capabilities || []) {
      const identity = String(capability?.identity || '');
      const claim = `${implementationValue.host}:${identity}`;
      if (!/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+@\d+$/.test(identity)) issues.push(`${label}/${identity} capability identity is invalid`);
      if (capabilityIds.has(identity)) issues.push(`${label}/${identity} is duplicated inside the implementation`);
      capabilityIds.add(identity);
      if (activeClaims.has(claim) && capability?.state !== 'retired') issues.push(`${claim} has duplicate active implementation owners`);
      if (capability?.state !== 'retired') activeClaims.add(claim);
      if (!lifecycleStates.has(capability?.state)) issues.push(`${label}/${identity} lifecycle state is invalid`);
      if (!Array.isArray(capability?.outcomeEvidence) || capability.outcomeEvidence.some((item) => !validEvidenceRef(item))) {
        issues.push(`${label}/${identity} outcome evidence is invalid`);
      }
      if (!Array.isArray(capability?.p1Issues) || capability.p1Issues.some((item) => !stableId(item))) {
        issues.push(`${label}/${identity} P1 issue list is invalid`);
      }
      if (capability?.lastReviewedAt !== null && !Number.isFinite(Date.parse(String(capability.lastReviewedAt)))) {
        issues.push(`${label}/${identity} lastReviewedAt is invalid`);
      }
      if (capability?.state === 'proven') {
        if (implementationValue.release.state !== 'released') issues.push(`${label}/${identity} cannot be proven before release`);
        if (!capability.outcomeEvidence.length) issues.push(`${label}/${identity} proven state requires reviewed real-task evidence`);
        if (capability.p1Issues.length) issues.push(`${label}/${identity} proven state contradicts unresolved P1 issues`);
      }

      const capabilityId = identity.replace(/@\d+$/, '');
      const support = registry.hosts?.[implementationValue.host]?.support?.[capabilityId];
      if (capability?.state === 'retired') {
        if (support && ['native', 'devrules-adapter'].includes(support.mode)
          && support.adapter?.id === implementationValue.adapter.id) {
          issues.push(`${label}/${identity} retired adapter remains an active host owner`);
        }
      } else if (capability?.state === 'native-map') {
        if (support?.mode !== 'native') issues.push(`${label}/${identity} native-map lacks active native host support`);
      } else {
        if (support?.mode !== 'devrules-adapter' || support.adapter?.id !== implementationValue.adapter.id) {
          issues.push(`${label}/${identity} does not match the active devrules host adapter`);
        }
        if (['monitored', 'proven'].includes(capability?.state)
          && (support?.conformance?.status !== 'pass' || support?.conformance?.level !== 'E3')) {
          issues.push(`${label}/${identity} monitored/proven adapter must retain E3 conformance`);
        }
      }
    }
  }
  for (const issue of assertNoKnownSecrets(JSON.stringify(catalog))) issues.push(`capability lifecycle catalog contains prohibited private data (${issue})`);
  return issues;
}

export function capabilityLifecycleConformance(implementationId, catalog = catalogValue) {
  const implementationValue = catalog.implementations.find(({ id }) => id === implementationId);
  if (!implementationValue) throw new Error(`unknown capability implementation: ${implementationId}`);
  return resolveHostCapabilities(
    implementationValue.host,
    implementationValue.capabilities.map(({ identity }) => identity),
    { minimumEvidenceLevel: 'E3' },
  );
}
