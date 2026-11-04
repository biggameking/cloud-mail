import crypto from 'node:crypto';

import {
  SAFEGUARD_POLICY,
  SAFEGUARD_RISK_LEVELS,
  SAFEGUARD_STAGES,
} from './safeguard-policy.mjs';

const RISK_RANK = new Map(SAFEGUARD_RISK_LEVELS.map((value, index) => [value, index]));
const BLOCKING_STAGES = new Set(['review', 'release', 'deployment', 'operations', 'decommission']);
const EVIDENCE_STATES = new Set(['observed', 'verified', 'invalidated']);
const DISPOSITIONS = new Set(['unresolved', 'fixed', 'false-positive', 'accepted-risk', 'deferred']);
const SUPPRESSION_DISPOSITIONS = new Set(['false-positive', 'accepted-risk', 'deferred']);
const SUPPRESSION_REASONS = new Set([
  'confirmed-false-positive',
  'compensating-control',
  'scheduled-remediation',
  'environment-not-applicable',
]);
const FORBIDDEN_KEYS = new Set([
  'raw', 'value', 'values', 'content', 'contents', 'stdout', 'stderr', 'output',
  'command', 'arguments', 'headers', 'cookies', 'environment', 'secret', 'token',
  'password', 'prompt',
]);
const SENSITIVE_ARTIFACT = /(?:^|\/)(?:\.env(?:\.[^/]*)?|\.npmrc|\.netrc|\.pypirc|\.git-credentials|credentials?|secrets?|id_(?:rsa|dsa|ecdsa|ed25519)|[^/]*(?:private|secret)[^/]*\.(?:pem|key))(?:$|\/)/i;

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

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function safeId(value, max = 220) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= max
    && /^[A-Za-z0-9][A-Za-z0-9._:@/-]*$/.test(value);
}

function owningPolicy(id) {
  return SAFEGUARD_POLICY.policies.find((item) => item.id === id) || null;
}

function forbiddenField(value) {
  const pending = [value];
  while (pending.length) {
    const current = pending.pop();
    if (!current || typeof current !== 'object') continue;
    for (const [key, child] of Object.entries(current)) {
      if (FORBIDDEN_KEYS.has(key)) return key;
      if (child && typeof child === 'object') pending.push(child);
    }
  }
  return '';
}

function safeArtifact(value) {
  return safeId(value, 300)
    && !value.startsWith('/')
    && !/^[A-Za-z]:\//.test(value)
    && !value.split('/').includes('..')
    && !SENSITIVE_ARTIFACT.test(value);
}

function iso(value) {
  const time = Date.parse(String(value || ''));
  return Number.isFinite(time) ? new Date(time).toISOString() : '';
}

export function validateSafeguardFinding(input) {
  const issues = [];
  if (!object(input)) return ['finding-not-object'];
  if (forbiddenField(input)) issues.push('finding-forbidden-field');
  if (!owningPolicy(input.policyId)) issues.push('finding-policy-unknown');
  if (!safeId(input.reasonCode, 120)) issues.push('finding-reason-invalid');
  if (!RISK_RANK.has(input.severity)) issues.push('finding-severity-invalid');
  if (!SAFEGUARD_STAGES.includes(input.stage)) issues.push('finding-stage-invalid');
  if (!safeId(input.adapterId)) issues.push('finding-adapter-invalid');
  if (!safeArtifact(input.artifactRef)) issues.push('finding-artifact-invalid');
  if (!EVIDENCE_STATES.has(input.evidenceState)) issues.push('finding-evidence-state-invalid');
  if (!DISPOSITIONS.has(input.disposition)) issues.push('finding-disposition-invalid');
  if (input.revisionRef !== undefined && !safeId(input.revisionRef)) issues.push('finding-revision-invalid');
  if (input.disposition === 'fixed' && input.evidenceState !== 'verified') {
    issues.push('finding-fixed-evidence-required');
  }
  if (input.disposition === 'false-positive' && input.evidenceState !== 'invalidated') {
    issues.push('finding-false-positive-evidence-required');
  }
  if (['fixed', 'false-positive'].includes(input.disposition) && !safeId(input.revisionRef)) {
    issues.push('finding-resolution-revision-required');
  }
  return [...new Set(issues)];
}

export function normalizeSafeguardFinding(input) {
  const issues = validateSafeguardFinding(input);
  if (issues.length) return { status: 'invalid', issues };
  const body = {
    schemaVersion: 1,
    policyId: input.policyId,
    reasonCode: input.reasonCode,
    severity: input.severity,
    stage: input.stage,
    adapterId: input.adapterId,
    artifactRef: input.artifactRef,
    evidenceState: input.evidenceState,
    disposition: input.disposition,
    revisionRef: input.revisionRef || '',
  };
  return Object.freeze({ ...body, findingId: digest(body), status: 'valid' });
}

export function validateSafeguardSuppression(input) {
  const issues = [];
  if (!object(input)) return ['suppression-not-object'];
  if (forbiddenField(input)) issues.push('suppression-forbidden-field');
  if (!/^sha256:[a-f0-9]{64}$/.test(String(input.findingId || ''))) issues.push('suppression-finding-id-invalid');
  const policy = owningPolicy(input.policyId);
  if (!policy) issues.push('suppression-policy-unknown');
  if (policy?.nonDelegable) issues.push('suppression-nondelegable-policy');
  if (!SUPPRESSION_DISPOSITIONS.has(input.disposition)) issues.push('suppression-disposition-invalid');
  if (!SUPPRESSION_REASONS.has(input.reasonCode)) issues.push('suppression-reason-invalid');
  if (input.disposition === 'false-positive' && input.reasonCode !== 'confirmed-false-positive') {
    issues.push('suppression-reason-disposition-mismatch');
  }
  if (input.disposition === 'accepted-risk' && input.reasonCode !== 'compensating-control') {
    issues.push('suppression-reason-disposition-mismatch');
  }
  if (input.disposition === 'deferred' && input.reasonCode !== 'scheduled-remediation') {
    issues.push('suppression-reason-disposition-mismatch');
  }
  if (!safeId(input.ownerRef)) issues.push('suppression-owner-invalid');
  if (!safeId(input.revisionRef)) issues.push('suppression-revision-invalid');
  if (!safeId(input.targetRef)) issues.push('suppression-target-invalid');
  if (!iso(input.expiresAt)) issues.push('suppression-expiry-invalid');
  if (!Array.isArray(input.compensatingControlIds)
    || input.compensatingControlIds.some((value) => !safeId(value))) {
    issues.push('suppression-controls-invalid');
  }
  if (input.disposition === 'accepted-risk' && input.compensatingControlIds?.length === 0) {
    issues.push('suppression-controls-required');
  }
  if (!Array.isArray(input.evidenceRefs)
    || input.evidenceRefs.length === 0
    || input.evidenceRefs.some((value) => !safeArtifact(value))) {
    issues.push('suppression-evidence-required');
  }
  return [...new Set(issues)];
}

function suppressionFor(finding, suppressions, context) {
  return suppressions.find((item) => (
    item.findingId === finding.findingId
    && item.policyId === finding.policyId
    && item.revisionRef === context.revisionRef
    && item.targetRef === context.targetRef
    && Date.parse(item.expiresAt) > context.now
  ));
}

export function evaluateSafeguardFindings(input = {}) {
  const stage = SAFEGUARD_STAGES.includes(input.stage) ? input.stage : 'implementation';
  const context = {
    revisionRef: String(input.revisionRef || ''),
    targetRef: String(input.targetRef || ''),
    now: Number.isFinite(input.now) ? input.now : Date.now(),
  };
  const normalized = [];
  const invalidFindingIndexes = [];
  for (let index = 0; index < (input.findings || []).length; index += 1) {
    const next = normalizeSafeguardFinding(input.findings[index]);
    if (next.status === 'invalid') invalidFindingIndexes.push(index);
    else normalized.push(next);
  }
  const validSuppressions = [];
  const invalidSuppressionIndexes = [];
  for (let index = 0; index < (input.suppressions || []).length; index += 1) {
    const candidate = input.suppressions[index];
    const issues = validateSafeguardSuppression(candidate);
    if (issues.length) invalidSuppressionIndexes.push(index);
    else validSuppressions.push({ ...candidate, expiresAt: iso(candidate.expiresAt) });
  }

  const blocked = [];
  const deferred = [];
  const suppressed = [];
  const unresolved = [];
  for (const finding of normalized) {
    if ((finding.disposition === 'fixed' && finding.evidenceState === 'verified')
      || (finding.disposition === 'false-positive' && finding.evidenceState === 'invalidated')) continue;
    const suppression = suppressionFor(finding, validSuppressions, context);
    if (suppression) {
      suppressed.push(finding.findingId);
      if (suppression.disposition === 'deferred' && BLOCKING_STAGES.has(stage)) {
        blocked.push(finding.findingId);
      }
      continue;
    }
    unresolved.push(finding.findingId);
    const rank = RISK_RANK.get(finding.severity) ?? 0;
    if (rank >= 4 || (rank >= 3 && BLOCKING_STAGES.has(stage))) blocked.push(finding.findingId);
    else deferred.push(finding.findingId);
  }
  if (invalidFindingIndexes.length || invalidSuppressionIndexes.length) {
    blocked.push('invalid-governance-input');
  }

  return Object.freeze({
    schemaVersion: 1,
    recordType: 'devrules-safeguard-stage-gate',
    stage,
    status: blocked.length ? 'blocked' : deferred.length ? 'ready-with-deferred' : 'ready',
    counts: {
      findings: normalized.length,
      invalidFindings: invalidFindingIndexes.length,
      suppressions: validSuppressions.length,
      invalidSuppressions: invalidSuppressionIndexes.length,
      blocked: blocked.length,
      deferred: deferred.length,
      suppressed: suppressed.length,
      unresolved: unresolved.length,
    },
    blockedFindingIds: [...new Set(blocked)].sort(),
    deferredFindingIds: [...new Set(deferred)].sort(),
    suppressedFindingIds: [...new Set(suppressed)].sort(),
    reasonCodes: [
      ...(invalidFindingIndexes.length ? ['invalid-finding-input'] : []),
      ...(invalidSuppressionIndexes.length ? ['invalid-suppression-input'] : []),
      ...(blocked.length ? ['stage-gate-blocked'] : []),
      ...(!blocked.length && deferred.length ? ['nonblocking-findings-deferred'] : []),
    ],
  });
}
