import crypto from 'node:crypto';
import path from 'node:path';

export const ORCHESTRATION_SCHEMA_VERSION = 1;
export const ORCHESTRATION_NODE_KINDS = Object.freeze(['agent', 'synthesize', 'verify', 'checkpoint']);
export const ORCHESTRATION_EFFECTS = Object.freeze(['read-only', 'workspace-write']);
export const ORCHESTRATION_RUN_STATUSES = Object.freeze([
  'queued', 'running', 'aborting', 'succeeded', 'failed', 'aborted', 'budget-exceeded',
]);
export const ORCHESTRATION_TERMINAL_STATUSES = Object.freeze([
  'succeeded', 'failed', 'aborted', 'budget-exceeded',
]);

export class OrchestrationError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'OrchestrationError';
    this.code = String(code || 'ORCH_ERROR');
    this.details = structuredClone(details);
  }
}

export function orchestrationCanonical(value) {
  if (Array.isArray(value)) return value.map(orchestrationCanonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, orchestrationCanonical(value[key])]]
  )));
}

export function orchestrationDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(orchestrationCanonical(value))).digest('hex')}`;
}

export function orchestrationRunId(seed = `${Date.now()}\0${crypto.randomUUID()}`) {
  return `orch-run-${orchestrationDigest(seed).slice('sha256:'.length, 'sha256:'.length + 24)}`;
}

export function safeOrchestrationId(value, label = 'identifier') {
  const id = String(value || '');
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id)) {
    throw new OrchestrationError('ORCH_ID_INVALID', `${label} is not a safe stable identifier`);
  }
  return id;
}

export function safeRunId(value) {
  const id = String(value || '');
  if (!/^orch-run-[0-9a-f]{24}$/.test(id)) {
    throw new OrchestrationError('ORCH_RUN_ID_INVALID', 'orchestration run ID is invalid');
  }
  return id;
}

export function assertPlainObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new OrchestrationError('ORCH_CONTRACT_INVALID', `${label} must be one object`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new OrchestrationError('ORCH_CONTRACT_INVALID', `${label} must use a plain object prototype`);
  }
  return value;
}

export function assertExactKeys(value, allowed, label) {
  assertPlainObject(value, label);
  const allowedSet = new Set(allowed);
  const unknown = Object.keys(value).filter((key) => !allowedSet.has(key));
  if (unknown.length) {
    throw new OrchestrationError(
      'ORCH_CONTRACT_UNKNOWN_FIELD',
      `${label} contains unsupported field(s): ${unknown.sort().join(', ')}`,
      { fields: unknown.sort() },
    );
  }
}

export function assertJsonValue(value, label = 'value', options = {}) {
  const maxDepth = Number(options.maxDepth || 24);
  const maxBytes = Number(options.maxBytes || 256 * 1024);
  const seen = new Set();
  function visit(current, depth, currentLabel) {
    if (depth > maxDepth) throw new OrchestrationError('ORCH_JSON_TOO_DEEP', `${label} exceeds the maximum JSON depth`);
    if (current === null || typeof current === 'string' || typeof current === 'boolean') return;
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) throw new OrchestrationError('ORCH_JSON_INVALID', `${currentLabel} must be a finite JSON number`);
      return;
    }
    if (typeof current !== 'object') {
      throw new OrchestrationError('ORCH_JSON_INVALID', `${currentLabel} contains a non-JSON value`);
    }
    if (seen.has(current)) throw new OrchestrationError('ORCH_JSON_CYCLE', `${label} contains a cycle`);
    seen.add(current);
    if (Array.isArray(current)) {
      for (let index = 0; index < current.length; index += 1) visit(current[index], depth + 1, `${currentLabel}[${index}]`);
    } else {
      const prototype = Object.getPrototypeOf(current);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new OrchestrationError('ORCH_JSON_INVALID', `${currentLabel} must use a plain object prototype`);
      }
      for (const [key, child] of Object.entries(current)) {
        if (['__proto__', 'prototype', 'constructor'].includes(key)) {
          throw new OrchestrationError('ORCH_JSON_UNSAFE_KEY', `${currentLabel} contains unsafe key ${key}`);
        }
        visit(child, depth + 1, `${currentLabel}.${key}`);
      }
    }
    seen.delete(current);
  }
  visit(value, 0, label);
  const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
  if (bytes > maxBytes) {
    throw new OrchestrationError('ORCH_JSON_TOO_LARGE', `${label} exceeds ${maxBytes} bytes`, { bytes, maxBytes });
  }
  return value;
}

export function normalizeAllowedPath(value) {
  const text = String(value || '').replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, '');
  if (!text || text === '.' || text.startsWith('/') || /^[A-Za-z]:\//.test(text)) {
    throw new OrchestrationError('ORCH_PATH_INVALID', 'allowed paths must be non-root repository-relative paths');
  }
  const normalized = path.posix.normalize(text);
  if (normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) {
    throw new OrchestrationError('ORCH_PATH_ESCAPE', `allowed path escapes the workspace: ${text}`);
  }
  if (normalized.includes('\0')) throw new OrchestrationError('ORCH_PATH_INVALID', 'allowed path contains NUL');
  return normalized;
}

export function outputReceipt(run) {
  const terminalNodes = (run.graphSummary?.order || []).filter((nodeId) => (
    !(run.graphSummary.nodes || []).some((node) => node.dependsOn.includes(nodeId))
  ));
  const outputs = terminalNodes.flatMap((nodeId) => {
    const receipt = run.nodes?.[nodeId];
    return receipt?.status === 'succeeded' ? [{ nodeId, outputDigest: receipt.outputDigest }] : [];
  });
  const receipt = {
    schemaVersion: ORCHESTRATION_SCHEMA_VERSION,
    receiptType: 'devrules-governed-orchestration',
    runId: run.runId,
    revision: run.revision,
    status: run.status,
    graphId: run.graphId,
    graphDigest: run.graphDigest,
    taskIdentity: run.taskIdentity,
    sessionIdentityDigest: run.sessionIdentityDigest,
    repositoryIdentityDigest: run.repositoryIdentityDigest,
    outputs,
    budget: run.budget,
    usage: run.usage,
    cleanup: run.cleanup,
    acceptance: {
      owner: run.acceptanceOwner,
      state: run.status === 'succeeded' ? 'pending-owner-verification' : 'not-eligible',
      automaticAcceptance: false,
    },
    limitations: [...(run.limitations || [])],
  };
  return Object.freeze({ ...receipt, digest: orchestrationDigest(receipt) });
}

export function orchestrationErrorArtifact(error, context = {}) {
  const code = error instanceof OrchestrationError ? error.code : 'ORCH_INTERNAL_ERROR';
  const message = error instanceof Error ? error.message : String(error);
  return Object.freeze({
    schemaVersion: ORCHESTRATION_SCHEMA_VERSION,
    status: 'error',
    error: { code, message, details: error instanceof OrchestrationError ? error.details : {} },
    context: structuredClone(context),
  });
}
