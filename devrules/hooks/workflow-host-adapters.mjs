import {
  HOST_ADAPTER_EVENTS,
  LEGACY_WORKFLOW_CAPABILITY_MAP,
  hostCapabilityRegistry,
  legacyWorkflowHostProfile,
  resolveHostCapabilities,
  validateHostCapabilityRegistry,
} from './host-capability-registry.mjs';

export const WORKFLOW_HOST_ADAPTER_METHODS = HOST_ADAPTER_EVENTS;

const canonicalCapabilities = hostCapabilityRegistry().capabilities;

export const WORKFLOW_CAPABILITY_CONTRACTS = Object.freeze(Object.fromEntries(
  Object.entries(LEGACY_WORKFLOW_CAPABILITY_MAP).map(([legacyId, capabilityId]) => [
    legacyId,
    { anyEvent: [...(canonicalCapabilities[capabilityId]?.anyEvent || [])] },
  ]),
));

export function workflowHostProfile(host = 'generic', options = {}) {
  try {
    const profile = legacyWorkflowHostProfile(host);
    const resolution = resolveHostCapabilities(host, Object.keys(canonicalCapabilities), options);
    const capabilityModes = Object.fromEntries(resolution.capabilities.map(({ capability, mode }) => [capability.id, mode]));
    return {
      ...profile,
      evidenceScope: resolution.evidenceScope,
      ...(options.sessionObservation === undefined ? {} : {
        sessionEvidenceDigest: resolution.sliceDigest,
        sessionCapabilityModes: capabilityModes,
        capabilities: profile.capabilities.filter((id) => ['native', 'devrules-adapter'].includes(capabilityModes[LEGACY_WORKFLOW_CAPABILITY_MAP[id]])),
        events: profile.events.filter((event) => options.sessionObservation.events.includes(event)),
      }),
    };
  } catch (error) {
    if (/unsupported capability host/.test(String(error?.message || error))) {
      throw new Error(`unsupported workflow host: ${host}`);
    }
    throw error;
  }
}

export function workflowHostProfiles() {
  return Object.keys(hostCapabilityRegistry().hosts).map((id) => workflowHostProfile(id));
}

export function validateWorkflowHostProfile(profile) {
  const issues = [];
  const methodSet = new Set(WORKFLOW_HOST_ADAPTER_METHODS);
  if (!['reference', 'integrated', 'entry-only'].includes(profile.adapterStatus)) {
    issues.push(`${profile.id} has an invalid adapterStatus`);
  }
  if (!Array.isArray(profile.limitations)) issues.push(`${profile.id} must declare limitations`);
  for (const event of profile.events || []) {
    if (!methodSet.has(event)) issues.push(`${profile.id} declares unsupported adapter event ${event}`);
  }
  for (const capability of profile.capabilities || []) {
    const contract = WORKFLOW_CAPABILITY_CONTRACTS[capability];
    if (!contract) {
      issues.push(`${profile.id} declares unknown capability ${capability}`);
      continue;
    }
    if (contract.anyEvent.length && !contract.anyEvent.some((event) => profile.events?.includes(event))) {
      issues.push(`${profile.id} capability ${capability} lacks one of its required events: ${contract.anyEvent.join(', ')}`);
    }
  }
  if (profile.capabilities?.includes('completion-gate')
    && profile.limitations?.includes('no-completion-gate')) {
    issues.push(`${profile.id} contradicts its completion-gate capability`);
  }
  return issues;
}

export function validateWorkflowHostProfiles(supportedHosts = []) {
  const issues = [...validateHostCapabilityRegistry()];
  const profiles = new Map(workflowHostProfiles().map((profile) => [profile.id, profile]));
  for (const host of supportedHosts) {
    if (!profiles.has(host)) issues.push(`supported host has no workflow capability profile: ${host}`);
  }
  for (const profile of profiles.values()) issues.push(...validateWorkflowHostProfile(profile));
  return issues;
}
