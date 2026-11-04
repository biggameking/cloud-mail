import { SAFEGUARD_DOMAINS, SAFEGUARD_STAGES } from './safeguard-policy.mjs';

const ADAPTERS = Object.freeze([
  Object.freeze({
    id: 'policy-evaluation',
    stages: Object.freeze(['architecture', 'build-test', 'review', 'deployment']),
    surfaces: Object.freeze(['config', 'iac', 'policy']),
    domains: Object.freeze(['production-change', 'identity-access']),
    requiredStages: Object.freeze([]),
    network: 'none', credentials: 'none', timeoutMs: 60_000,
    rawRetention: 'forbidden', unavailable: 'defer', inspirations: Object.freeze(['opa', 'conftest']),
  }),
  Object.freeze({
    id: 'secret-scanning',
    stages: Object.freeze(['implementation', 'build-test', 'review', 'release']),
    surfaces: Object.freeze(['source', 'config', 'credential', 'package']),
    domains: Object.freeze(['secret-output', 'persistence']),
    requiredStages: Object.freeze(['release']),
    network: 'none', credentials: 'none', timeoutMs: 120_000,
    rawRetention: 'forbidden', unavailable: 'block-required-stage', inspirations: Object.freeze(['gitleaks', 'detect-secrets', 'trivy']),
  }),
  Object.freeze({
    id: 'sast-and-taint',
    stages: Object.freeze(['implementation', 'build-test', 'review']),
    surfaces: Object.freeze(['source', 'agent', 'api', 'database']),
    domains: Object.freeze(['untrusted-input', 'data-egress', 'privacy-data']),
    requiredStages: Object.freeze([]),
    network: 'none', credentials: 'none', timeoutMs: 180_000,
    rawRetention: 'bounded-findings', unavailable: 'defer', inspirations: Object.freeze(['semgrep']),
  }),
  Object.freeze({
    id: 'dependency-vulnerability',
    stages: Object.freeze(['dependency', 'build-test', 'review', 'release']),
    surfaces: Object.freeze(['dependency', 'package', 'container']),
    domains: Object.freeze(['supply-chain']),
    requiredStages: Object.freeze(['release']),
    network: 'declared-database-refresh', credentials: 'none', timeoutMs: 180_000,
    rawRetention: 'bounded-findings', unavailable: 'block-required-stage', inspirations: Object.freeze(['osv-scanner', 'trivy', 'grype']),
  }),
  Object.freeze({
    id: 'sbom',
    stages: Object.freeze(['build-test', 'release']),
    surfaces: Object.freeze(['dependency', 'package', 'container']),
    domains: Object.freeze(['supply-chain', 'release-integrity']),
    requiredStages: Object.freeze([]),
    network: 'none', credentials: 'none', timeoutMs: 120_000,
    rawRetention: 'artifact-owned', unavailable: 'defer', inspirations: Object.freeze(['syft']),
  }),
  Object.freeze({
    id: 'iac-and-container',
    stages: Object.freeze(['architecture', 'build-test', 'review', 'deployment']),
    surfaces: Object.freeze(['iac', 'container']),
    domains: Object.freeze(['production-change', 'identity-access', 'device-boundary']),
    requiredStages: Object.freeze(['deployment']),
    network: 'none', credentials: 'none', timeoutMs: 180_000,
    rawRetention: 'bounded-findings', unavailable: 'block-required-stage', inspirations: Object.freeze(['trivy', 'checkov']),
  }),
  Object.freeze({
    id: 'provenance-and-attestation',
    stages: Object.freeze(['release', 'deployment']),
    surfaces: Object.freeze(['release', 'package', 'container']),
    domains: Object.freeze(['release-integrity', 'supply-chain']),
    requiredStages: Object.freeze([]),
    network: 'declared-provider', credentials: 'reference-only', timeoutMs: 120_000,
    rawRetention: 'artifact-owned', unavailable: 'defer', inspirations: Object.freeze(['slsa', 'in-toto', 'cosign']),
  }),
  Object.freeze({
    id: 'agent-security-evaluation',
    stages: Object.freeze(['build-test', 'review']),
    surfaces: Object.freeze(['agent']),
    domains: Object.freeze(['untrusted-input', 'secret-output', 'data-egress']),
    requiredStages: Object.freeze([]),
    network: 'none-or-explicit-provider', credentials: 'reference-only', timeoutMs: 300_000,
    rawRetention: 'synthetic-case-results-only', unavailable: 'defer', inspirations: Object.freeze(['promptfoo', 'garak', 'nemo-guardrails']),
  }),
  Object.freeze({
    id: 'privacy-data-review',
    stages: Object.freeze(['requirements', 'architecture', 'review', 'release']),
    surfaces: Object.freeze(['privacy', 'database', 'telemetry']),
    domains: Object.freeze(['privacy-data', 'data-egress', 'observability']),
    requiredStages: Object.freeze([]),
    network: 'none', credentials: 'none', timeoutMs: 60_000,
    rawRetention: 'content-free-obligations', unavailable: 'defer', inspirations: Object.freeze([]),
  }),
  Object.freeze({
    id: 'runtime-observation',
    stages: Object.freeze(['operations']),
    surfaces: Object.freeze(['operations', 'container', 'cloud']),
    domains: Object.freeze(['observability', 'identity-access', 'device-boundary']),
    requiredStages: Object.freeze([]),
    network: 'declared-local-or-provider', credentials: 'reference-only', timeoutMs: 120_000,
    rawRetention: 'content-free-indicators', unavailable: 'defer', inspirations: Object.freeze(['falco']),
  }),
]);

const STAGE_SET = new Set(SAFEGUARD_STAGES);
const DOMAIN_SET = new Set(SAFEGUARD_DOMAINS);
const ADAPTER_BY_ID = new Map(ADAPTERS.map((adapter) => [adapter.id, adapter]));

function unique(values) {
  return [...new Set((values || []).map(String).filter(Boolean))].sort();
}

function intersects(left, right) {
  const rightSet = new Set(right);
  return left.some((value) => rightSet.has(value));
}

function publicAdapter(adapter, availability, required) {
  return Object.freeze({
    id: adapter.id,
    required,
    availability,
    network: adapter.network,
    credentials: adapter.credentials,
    timeoutMs: adapter.timeoutMs,
    rawRetention: adapter.rawRetention,
    unavailable: adapter.unavailable,
  });
}

export function safeguardAdapterRegistry() {
  return ADAPTERS.map((adapter) => ({ ...adapter }));
}

export function planSafeguardAdapters(input = {}) {
  const stage = STAGE_SET.has(input.stage) ? input.stage : 'implementation';
  const surfaces = unique(input.surfaces);
  const domains = unique(input.domains).filter((domain) => DOMAIN_SET.has(domain));
  const available = new Set(unique(input.availableAdapters));
  const selected = [];
  for (const adapter of ADAPTERS) {
    if (!adapter.stages.includes(stage)) continue;
    const matchedSurface = surfaces.length && intersects(adapter.surfaces, surfaces);
    const matchedDomain = domains.length && intersects(adapter.domains, domains);
    const stageDefault = !surfaces.length && !domains.length && ['secret-scanning'].includes(adapter.id)
      && ['review', 'release'].includes(stage);
    if (!matchedSurface && !matchedDomain && !stageDefault) continue;
    let required = adapter.requiredStages.includes(stage);
    if (adapter.id === 'sbom' && input.materialArtifact === true && stage === 'release') required = true;
    if (adapter.id === 'provenance-and-attestation' && input.signedRelease === true) required = true;
    selected.push(publicAdapter(adapter, available.has(adapter.id) ? 'available' : 'unavailable', required));
  }
  const missingRequired = selected.filter((adapter) => adapter.required && adapter.availability !== 'available');
  const missingOptional = selected.filter((adapter) => !adapter.required && adapter.availability !== 'available');
  const status = missingRequired.length ? 'blocked' : 'ready';
  return Object.freeze({
    schemaVersion: 1,
    stage,
    status,
    selected,
    requiredAdapterIds: selected.filter((adapter) => adapter.required).map((adapter) => adapter.id),
    missingRequiredAdapterIds: missingRequired.map((adapter) => adapter.id),
    deferredAdapterIds: missingOptional.map((adapter) => adapter.id),
    evidenceStatus: missingOptional.length ? 'optional-evidence-deferred' : 'complete',
    reasonCodes: selected.length ? ['minimum-stage-adapter-set'] : ['no-adapter-required'],
    automaticInstall: false,
    automaticExecution: false,
  });
}

export function safeguardAdapterCoverage() {
  const uncoveredStages = SAFEGUARD_STAGES.filter((stage) => !ADAPTERS.some((adapter) => adapter.stages.includes(stage)));
  const unknownDomains = ADAPTERS.flatMap((adapter) => adapter.domains).filter((domain) => !DOMAIN_SET.has(domain));
  return Object.freeze({
    schemaVersion: 1,
    adapterCount: ADAPTERS.length,
    stageCount: SAFEGUARD_STAGES.length,
    domainCount: SAFEGUARD_DOMAINS.length,
    uncoveredStages,
    unknownDomains: unique(unknownDomains),
    status: unknownDomains.length ? 'blocked' : uncoveredStages.length ? 'partial' : 'covered',
    adapterIds: [...ADAPTER_BY_ID.keys()].sort(),
  });
}
