import crypto from 'node:crypto';
import path from 'node:path';

export const AGENT_BRIDGE_SCHEMA_VERSION = 1;
export const AGENT_BRIDGE_LEASE_MS = 24 * 60 * 60 * 1000;
export const AGENT_BRIDGE_CLAIM_LEASE_MS = 5 * 60 * 1000;

const IDENTIFIER = /^[a-z0-9][a-z0-9._:-]{0,127}$/;
const HASH = /^[a-f0-9]{64}$/;
const GIT_SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const AGENT_STATES = new Set(['active', 'retired']);
const DELIVERY_STATES = new Set(['pending', 'claimed', 'acked', 'reported', 'accepted', 'rejected']);
const SEMANTIC_ROLES = new Set(['direction-owner', 'core-implementer', 'bounded-executor', 'read-only-verifier']);
const MAX_EFFECTS = new Set(['local-read', 'task-scoped-local-write', 'provider-read']);
const ACTUAL_EFFECTS = new Set(['local-read', 'local-write', 'provider-read']);
const REPORT_STATUSES = new Set(['completed', 'blocked', 'needs-decision']);

export function emptyAgentBridgeState() {
  return {
    schemaVersion: AGENT_BRIDGE_SCHEMA_VERSION,
    updatedAt: '',
    nextSequence: 1,
    agents: [],
    deliveries: [],
    history: [],
  };
}

export function bridgeText(value, label, maxLength = 512) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${label} is required`);
  const text = value.trim();
  if (text.length > maxLength) throw new Error(`${label} must be at most ${maxLength} characters`);
  if (/[\r\n\u0000]/u.test(text)) throw new Error(`${label} must be one line`);
  return text;
}

export function bridgeIdentifier(value, label) {
  const id = bridgeText(value, label, 128).toLowerCase();
  if (!IDENTIFIER.test(id)) throw new Error(`${label} must use lowercase path-safe identifier characters`);
  return id;
}

export function bridgeAbsolutePath(value, label) {
  const resolved = path.resolve(bridgeText(value, label, 2048));
  if (!path.isAbsolute(resolved)) throw new Error(`${label} must be absolute`);
  return resolved;
}

export function bridgeGitSha(value, label = 'baseSha') {
  const sha = bridgeText(value, label, 64).toLowerCase();
  if (!GIT_SHA.test(sha)) throw new Error(`${label} must be a 40 or 64 character Git object id`);
  return sha;
}

export function bridgeStringList(values, label, { required = false, allowed = null, maxItems = 100 } = {}) {
  if (!Array.isArray(values)) throw new Error(`${label} must be an array`);
  if (required && values.length === 0) throw new Error(`${label} must contain at least one item`);
  if (values.length > maxItems) throw new Error(`${label} must contain at most ${maxItems} items`);
  return [...new Set(values.map((value, index) => {
    const text = bridgeText(value, `${label}[${index}]`, 1024);
    if (allowed && !allowed.has(text)) throw new Error(`${label} contains unsupported value: ${text}`);
    return text;
  }))];
}

export function bridgeRepoPaths(values, label, options = {}) {
  return bridgeStringList(values, label, options).map((value) => {
    const normalized = value.replaceAll('\\', '/').replace(/^\.\//u, '');
    if (path.posix.isAbsolute(normalized) || /^[A-Za-z]:\//u.test(normalized) || normalized.split('/').includes('..')) {
      throw new Error(`${label} entries must be repository-relative and cannot traverse parents`);
    }
    return normalized;
  });
}

export function bridgeSemanticRole(value) {
  const role = bridgeText(value, 'semanticRole', 80);
  if (!SEMANTIC_ROLES.has(role)) throw new Error(`unsupported semanticRole: ${role}`);
  return role;
}

export function normalizeBridgeMaxEffect(value) {
  const effect = bridgeText(value, 'maxEffect', 80);
  const normalized = effect === 'local-repository-write' ? 'task-scoped-local-write' : effect;
  if (!MAX_EFFECTS.has(normalized)) throw new Error(`unsupported bridge maxEffect: ${effect}`);
  return normalized;
}

export function bridgeActualEffects(values) {
  return bridgeStringList(values, 'actualEffects', { required: true, allowed: ACTUAL_EFFECTS });
}

export function bridgeReportStatus(value) {
  const status = bridgeText(value, 'reportStatus', 64);
  if (!REPORT_STATUSES.has(status)) throw new Error(`unsupported reportStatus: ${status}`);
  return status;
}

export function bridgeCapabilities(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('capabilities is required');
  const capabilities = {};
  for (const key of ['pull', 'push', 'acknowledge', 'report', 'heartbeat']) {
    if (typeof value[key] !== 'boolean') throw new Error(`capabilities.${key} must be boolean`);
    capabilities[key] = value[key];
  }
  if (!capabilities.pull && !capabilities.push) throw new Error('agent must expose pull or push delivery');
  if (!capabilities.acknowledge || !capabilities.report || !capabilities.heartbeat) {
    throw new Error('agent must expose acknowledge, report, and heartbeat capabilities');
  }
  return capabilities;
}

export function createAgentHandle() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashAgentHandle(handle) {
  return crypto.createHash('sha256').update(bridgeText(handle, 'agentHandle', 256)).digest('hex');
}

export function agentHandleMatches(handle, expectedHash) {
  if (!HASH.test(String(expectedHash || ''))) return false;
  const actual = Buffer.from(hashAgentHandle(handle), 'hex');
  return crypto.timingSafeEqual(actual, Buffer.from(expectedHash, 'hex'));
}

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalValue(value[key])]));
}

export function bridgeFingerprint(value) {
  return crypto.createHash('sha256').update(JSON.stringify(canonicalValue(value))).digest('hex');
}

export function deliveryIdentity(delivery) {
  return {
    actionId: delivery.actionId,
    attemptKey: delivery.attemptKey,
    initiativeId: delivery.initiativeId,
    laneId: delivery.laneId,
    workItemId: delivery.workItemId,
    targetAgentId: delivery.targetAgentId,
    repo: delivery.repo,
    worktree: delivery.worktree,
    baseSha: delivery.baseSha,
    maxEffect: delivery.maxEffect,
    ownedPaths: delivery.ownedPaths,
    forbiddenPaths: delivery.forbiddenPaths,
    payload: delivery.payload,
  };
}

function validTimestamp(value, { empty = false } = {}) {
  return (empty && value === '') || (typeof value === 'string' && !Number.isNaN(Date.parse(value)));
}

function validAgent(agent) {
  return agent
    && IDENTIFIER.test(agent.id)
    && typeof agent.surface === 'string'
    && SEMANTIC_ROLES.has(agent.semanticRole)
    && path.isAbsolute(agent.repo)
    && path.isAbsolute(agent.worktree)
    && GIT_SHA.test(agent.baseSha)
    && typeof agent.threadRef === 'string'
    && HASH.test(agent.handleHash)
    && bridgeCapabilities(agent.capabilities)
    && AGENT_STATES.has(agent.state)
    && validTimestamp(agent.registeredAt)
    && validTimestamp(agent.lastHeartbeatAt)
    && validTimestamp(agent.leaseExpiresAt);
}

function validDelivery(delivery) {
  return delivery
    && IDENTIFIER.test(delivery.actionId)
    && typeof delivery.attemptKey === 'string'
    && Number.isInteger(delivery.sequence) && delivery.sequence > 0
    && IDENTIFIER.test(delivery.initiativeId)
    && IDENTIFIER.test(delivery.laneId)
    && IDENTIFIER.test(delivery.workItemId)
    && IDENTIFIER.test(delivery.targetAgentId)
    && path.isAbsolute(delivery.repo)
    && path.isAbsolute(delivery.worktree)
    && GIT_SHA.test(delivery.baseSha)
    && MAX_EFFECTS.has(delivery.maxEffect)
    && Array.isArray(delivery.ownedPaths)
    && Array.isArray(delivery.forbiddenPaths)
    && delivery.payload && typeof delivery.payload === 'object' && !Array.isArray(delivery.payload)
    && delivery.fingerprint === bridgeFingerprint(deliveryIdentity(delivery))
    && DELIVERY_STATES.has(delivery.state)
    && Number.isInteger(delivery.deliveryAttempts) && delivery.deliveryAttempts >= 0
    && validTimestamp(delivery.createdAt)
    && validTimestamp(delivery.claimedAt, { empty: true })
    && validTimestamp(delivery.claimExpiresAt, { empty: true })
    && validTimestamp(delivery.ackedAt, { empty: true })
    && validTimestamp(delivery.reportedAt, { empty: true })
    && validTimestamp(delivery.reviewedAt, { empty: true })
    && Array.isArray(delivery.reports)
    && Array.isArray(delivery.continuations);
}

export function validAgentBridgeState(state) {
  if (state?.schemaVersion !== AGENT_BRIDGE_SCHEMA_VERSION
    || typeof state.updatedAt !== 'string'
    || !Number.isInteger(state.nextSequence) || state.nextSequence < 1
    || !Array.isArray(state.agents) || !Array.isArray(state.deliveries) || !Array.isArray(state.history)) return false;
  try {
    return state.agents.every(validAgent)
      && state.deliveries.every(validDelivery)
      && new Set(state.agents.map(({ id }) => id)).size === state.agents.length
      && new Set(state.deliveries.map(({ actionId }) => actionId)).size === state.deliveries.length
      && state.nextSequence > Math.max(0, ...state.deliveries.map(({ sequence }) => sequence));
  } catch {
    return false;
  }
}
