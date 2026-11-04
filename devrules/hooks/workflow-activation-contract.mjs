import crypto from 'node:crypto';

export const WORKFLOW_ACTIVATION_SCHEMA_VERSION = 1;
export const WORKFLOW_REQUIRED_AT = Object.freeze(['activation', 'before_completion', 'pre_release']);
export const WORKFLOW_PROOF_KINDS = Object.freeze([
  'workflow-read', 'skill-receipt', 'artifact', 'command-receipt',
  'observation', 'test-receipt', 'decision', 'host-event',
]);
export const WORKFLOW_REQUIRED_AT_RANK = new Map(WORKFLOW_REQUIRED_AT.map((value, index) => [value, index]));
export const WORKFLOW_REQUIREMENTS = new Set(['required', 'recommended']);
export const WORKFLOW_PROOF_KIND_SET = new Set(WORKFLOW_PROOF_KINDS);
export const WORKFLOW_DEFAULT_PROOFS = Object.freeze({
  read: ['workflow-read'],
  skill: ['skill-receipt'],
  action: ['command-receipt', 'observation'],
  artifact: ['artifact'],
  evidence: ['artifact', 'command-receipt', 'observation', 'test-receipt'],
  decision: ['decision'],
});

const CONTRACT_KEYS = new Set([
  'schemaVersion', 'requiredSkills', 'requiredCapabilities', 'requiredActions',
  'requiredArtifacts', 'requiredEvidence', 'decisions',
]);
const COMMON_ITEM_KEYS = new Set([
  'id', 'description', 'reason', 'requirement', 'requiredAt', 'proofKinds', 'allowedSkipReasons',
]);
const ITEM_KEYS = Object.freeze({
  requiredSkills: new Set([...COMMON_ITEM_KEYS, 'alternatives']),
  requiredCapabilities: new Set([...COMMON_ITEM_KEYS, 'version', 'minimumEvidenceLevel']),
  requiredActions: COMMON_ITEM_KEYS,
  requiredArtifacts: new Set([...COMMON_ITEM_KEYS, 'target']),
  // Evidence that proves a code or runtime result; not due for a request whose
  // write scope is limited to the named scopes (for example documents_only).
  requiredEvidence: new Set([...COMMON_ITEM_KEYS, 'skipForWriteScopes']),
  decisions: new Set([...COMMON_ITEM_KEYS, 'fact', 'allowedOutcomes', 'activateRoute']),
});

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonicalValue(value[key])]]
  )));
}

export function workflowStableDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonicalValue(value))).digest('hex')}`;
}

export function uniqueWorkflowValues(values) {
  return [...new Set((values || []).filter(Boolean))];
}

export function stableWorkflowId(value) {
  return /^[a-z0-9][a-z0-9._-]*$/.test(String(value || ''));
}

function itemRequirement(item) {
  return WORKFLOW_REQUIREMENTS.has(item?.requirement) ? item.requirement : 'required';
}

function itemRequiredAt(item) {
  return WORKFLOW_REQUIRED_AT_RANK.has(item?.requiredAt) ? item.requiredAt : 'before_completion';
}

function proofKinds(item, kind) {
  const declared = Array.isArray(item?.proofKinds) ? item.proofKinds : [];
  return uniqueWorkflowValues(declared.length ? declared : WORKFLOW_DEFAULT_PROOFS[kind]);
}

export function issueUnknownWorkflowKeys(value, allowed, label, issues) {
  for (const key of Object.keys(value || {})) {
    if (!allowed.has(key)) issues.push(`${label} has unsupported field ${key}`);
  }
}

function validateCommonItem(item, label, issues) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    issues.push(`${label} must be an object`);
    return false;
  }
  if (!stableWorkflowId(item.id)) issues.push(`${label}.id must be a stable lowercase id`);
  if (item.requirement !== undefined && !WORKFLOW_REQUIREMENTS.has(item.requirement)) {
    issues.push(`${label}.requirement must be required or recommended`);
  }
  if (item.requiredAt !== undefined && !WORKFLOW_REQUIRED_AT_RANK.has(item.requiredAt)) {
    issues.push(`${label}.requiredAt must be ${WORKFLOW_REQUIRED_AT.join(', ')}`);
  }
  if (item.proofKinds !== undefined) {
    if (!Array.isArray(item.proofKinds) || item.proofKinds.length === 0) {
      issues.push(`${label}.proofKinds must be a non-empty array`);
    } else {
      for (const kind of item.proofKinds) {
        if (!WORKFLOW_PROOF_KIND_SET.has(kind)) issues.push(`${label}.proofKinds contains unsupported kind ${kind}`);
      }
    }
  }
  if (item.allowedSkipReasons !== undefined && (
    !Array.isArray(item.allowedSkipReasons)
    || item.allowedSkipReasons.some((reason) => !stableWorkflowId(reason))
  )) issues.push(`${label}.allowedSkipReasons must contain stable reason ids`);
  return true;
}

export function validateActivationContract(contract, { label = 'activationContract' } = {}) {
  if (contract === undefined || contract === null) return [];
  const issues = [];
  if (!contract || typeof contract !== 'object' || Array.isArray(contract)) return [`${label} must be an object`];
  issueUnknownWorkflowKeys(contract, CONTRACT_KEYS, label, issues);
  if (contract.schemaVersion !== WORKFLOW_ACTIVATION_SCHEMA_VERSION) {
    issues.push(`${label}.schemaVersion must be ${WORKFLOW_ACTIVATION_SCHEMA_VERSION}`);
  }
  const ids = new Set();
  for (const field of ['requiredSkills', 'requiredCapabilities', 'requiredActions', 'requiredArtifacts', 'requiredEvidence', 'decisions']) {
    const entries = contract[field];
    if (entries === undefined) continue;
    if (!Array.isArray(entries)) {
      issues.push(`${label}.${field} must be an array`);
      continue;
    }
    for (const [index, item] of entries.entries()) {
      const itemLabel = `${label}.${field}[${index}]`;
      if (!validateCommonItem(item, itemLabel, issues)) continue;
      issueUnknownWorkflowKeys(item, ITEM_KEYS[field], itemLabel, issues);
      if (ids.has(item.id)) issues.push(`${label} obligation id must be unique: ${item.id}`);
      ids.add(item.id);
      if (item.skipForWriteScopes !== undefined && (
        !Array.isArray(item.skipForWriteScopes) || item.skipForWriteScopes.some((scope) => scope !== 'documents_only')
      )) issues.push(`${itemLabel}.skipForWriteScopes may only list documents_only`);
      if (field === 'requiredSkills') {
        if (item.alternatives !== undefined && (
          !Array.isArray(item.alternatives) || item.alternatives.some((entry) => !stableWorkflowId(entry))
        )) issues.push(`${itemLabel}.alternatives must contain stable skill ids`);
      } else if (field === 'requiredCapabilities') {
        if (item.version !== undefined && (!Number.isSafeInteger(item.version) || item.version < 1)) {
          issues.push(`${itemLabel}.version must be a positive integer`);
        }
        if (item.minimumEvidenceLevel !== undefined
          && !['E0', 'E1', 'E2', 'E3'].includes(item.minimumEvidenceLevel)) {
          issues.push(`${itemLabel}.minimumEvidenceLevel must be E0, E1, E2, or E3`);
        }
      } else if (field === 'requiredArtifacts' && !String(item.target || '').trim()) {
        issues.push(`${itemLabel}.target is required`);
      } else if (field === 'decisions') {
        if (!stableWorkflowId(item.fact)) issues.push(`${itemLabel}.fact must be a stable fact id`);
        if (!Array.isArray(item.allowedOutcomes) || item.allowedOutcomes.length === 0
          || item.allowedOutcomes.some((outcome) => !stableWorkflowId(outcome))) {
          issues.push(`${itemLabel}.allowedOutcomes must contain stable outcome ids`);
        }
        if (item.activateRoute !== undefined) {
          const transition = item.activateRoute;
          if (!transition || typeof transition !== 'object' || Array.isArray(transition)) {
            issues.push(`${itemLabel}.activateRoute must be an object`);
          } else {
            issueUnknownWorkflowKeys(transition, new Set(['routeId', 'domain', 'whenOutcomes']), `${itemLabel}.activateRoute`, issues);
            if (!stableWorkflowId(transition.routeId)) issues.push(`${itemLabel}.activateRoute.routeId must be a stable route id`);
            if (!stableWorkflowId(transition.domain)) issues.push(`${itemLabel}.activateRoute.domain must be a stable domain id`);
            if (!Array.isArray(transition.whenOutcomes) || transition.whenOutcomes.length === 0
              || transition.whenOutcomes.some((outcome) => !item.allowedOutcomes?.includes(outcome))) {
              issues.push(`${itemLabel}.activateRoute.whenOutcomes must be declared allowed outcomes`);
            }
          }
        }
      }
    }
  }
  return issues;
}

function normalizeItem(item, kind) {
  const normalized = {
    id: String(item.id),
    requirement: itemRequirement(item),
    requiredAt: itemRequiredAt(item),
  };
  if (kind !== 'capability') normalized.proofKinds = proofKinds(item, kind);
  for (const key of ['description', 'reason', 'target', 'fact']) {
    if (String(item[key] || '').trim()) normalized[key] = String(item[key]).trim();
  }
  for (const key of ['alternatives', 'allowedSkipReasons', 'allowedOutcomes', 'skipForWriteScopes']) {
    if (Array.isArray(item[key]) && item[key].length) normalized[key] = uniqueWorkflowValues(item[key].map(String));
  }
  if (item.activateRoute) {
    normalized.activateRoute = {
      routeId: String(item.activateRoute.routeId),
      domain: String(item.activateRoute.domain),
      whenOutcomes: uniqueWorkflowValues(item.activateRoute.whenOutcomes.map(String)),
    };
  }
  if (kind === 'capability') {
    normalized.version = Number.isSafeInteger(item.version) ? item.version : 1;
    normalized.minimumEvidenceLevel = ['E0', 'E1', 'E2', 'E3'].includes(item.minimumEvidenceLevel)
      ? item.minimumEvidenceLevel
      : 'E1';
  }
  return normalized;
}

export function normalizeActivationContract(contract) {
  if (!contract) return null;
  if (validateActivationContract(contract).length) return null;
  return {
    schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
    requiredSkills: (contract.requiredSkills || []).map((item) => normalizeItem(item, 'skill')),
    requiredCapabilities: (contract.requiredCapabilities || []).map((item) => normalizeItem(item, 'capability')),
    requiredActions: (contract.requiredActions || []).map((item) => normalizeItem(item, 'action')),
    requiredArtifacts: (contract.requiredArtifacts || []).map((item) => normalizeItem(item, 'artifact')),
    requiredEvidence: (contract.requiredEvidence || []).map((item) => normalizeItem(item, 'evidence')),
    decisions: (contract.decisions || []).map((item) => normalizeItem(item, 'decision')),
  };
}

export function activationSummary(contract) {
  const normalized = normalizeActivationContract(contract);
  if (!normalized) return null;
  return {
    schemaVersion: normalized.schemaVersion,
    requiredSkills: normalized.requiredSkills.map(({ id }) => id),
    requiredCapabilities: normalized.requiredCapabilities.map(({ id, version, minimumEvidenceLevel, requirement }) => ({
      id, version, minimumEvidenceLevel, requirement,
    })),
    requiredActions: normalized.requiredActions.map(({ id }) => id),
    requiredArtifacts: normalized.requiredArtifacts.map(({ id }) => id),
    requiredEvidence: normalized.requiredEvidence.map(({ id }) => id),
    decisions: normalized.decisions.map(({ id, fact, activateRoute }) => ({
      id,
      fact,
      activateRoute: activateRoute?.routeId || '',
    })),
  };
}
