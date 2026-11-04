import crypto from 'node:crypto';

import {
  DOMAIN_CONTRACTS,
  DOMAIN_FALLBACKS,
  LEGACY_WORKFLOW_CAPABILITY_MAP,
  ROUTING_CONTRACTS,
} from './host-capability-definitions.mjs';

export { LEGACY_WORKFLOW_CAPABILITY_MAP } from './host-capability-definitions.mjs';

export const HOST_CAPABILITY_SCHEMA_VERSION = 1;
export const HOST_CAPABILITY_REGISTRY_REVISION = 19;
export const HOST_CAPABILITY_MODES = Object.freeze(['native', 'devrules-adapter', 'degraded', 'unavailable']);
export const HOST_CAPABILITY_EVIDENCE_LEVELS = Object.freeze(['E0', 'E1', 'E2', 'E3']);
export const HOST_ADAPTER_EVENTS = Object.freeze([
  'onSessionStart',
  'onPrompt',
  'onBeforeTool',
  'onAfterTool',
  'onTurnEnd',
  'onAgentSettled',
  'injectContext',
  'appendReceipt',
]);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

export function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}

function fallbackFor(id) {
  return DOMAIN_FALLBACKS[id.split('.')[0]] || DOMAIN_FALLBACKS.routing;
}

function capabilityDefinition(id, operations, anyEvent = []) {
  return {
    id,
    version: 1,
    identity: `${id}@1`,
    operations: [...operations],
    requiredSemantics: [...operations],
    anyEvent: [...anyEvent],
    fallback: { ...fallbackFor(id) },
  };
}

export const CAPABILITIES = Object.freeze(Object.fromEntries([
  ...Object.entries(ROUTING_CONTRACTS).map(([id, contract]) => [id, capabilityDefinition(id, contract.operations, contract.anyEvent)]),
  ...Object.entries(DOMAIN_CONTRACTS).map(([id, operations]) => [id, capabilityDefinition(id, operations)]),
]));

export function conformance(status, level, evidence = [], verifiedAt = '2026-08-20') {
  return {
    status,
    level,
    evidence: [...evidence],
    verifiedAt: status === 'pass' ? verifiedAt : null,
    registryRevision: HOST_CAPABILITY_REGISTRY_REVISION,
  };
}

export const EVIDENCE_RANK = new Map(HOST_CAPABILITY_EVIDENCE_LEVELS.map((value, index) => [value, index]));
