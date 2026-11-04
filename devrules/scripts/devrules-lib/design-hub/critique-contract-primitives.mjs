import { canonicalDesignHubValue } from './contract.mjs';

export const DESIGN_CRITIQUE_CAPABILITY = 'design.critique@1';
export const DESIGN_PAIRWISE_CAPABILITY = 'design.pairwise-preference@1';
export const DESIGN_REVIEW_CONTRACT_KINDS = Object.freeze([
  'critic-registry',
  'candidate-evidence-bundle',
  'candidate-evidence-verification',
  'critique-request',
  'critic-observation-set',
  'evidence-bound-critique-bundle',
  'pairwise-comparison-request',
  'blind-pairwise-board',
  'pairwise-decision-input',
  'pairwise-decision-receipt',
  'repair-cycle-plan',
  'review-workspace-receipt',
]);

export const CRITIC_ROLE_IDS = Object.freeze([
  'product-ia', 'art-direction', 'typography', 'color-material', 'interaction',
  'platform', 'accessibility', 'product-specificity', 'anti-template',
  'asset-rights', 'engineering', 'evidence-auditor',
]);
export const CRITIQUE_DIMENSIONS = Object.freeze([
  'product-fit', 'information-hierarchy', 'composition', 'typography',
  'color-material', 'interaction', 'platform-conformance', 'accessibility',
  'product-specificity', 'anti-template', 'asset-rights',
  'engineering-feasibility', 'evidence-integrity',
]);
export const CRITICAL_VETO_CLASSES = Object.freeze([
  'product-truth-conflict', 'content-lock-mismatch',
  'unreachable-critical-state', 'accessibility-blocker',
  'rights-or-privacy-blocker', 'evidence-integrity-failure',
  'platform-safety-blocker', 'fabricated-content-or-metric',
]);

export const SAFE_ID = /^[a-z0-9][a-z0-9._-]{0,119}$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
export const VIEWPORT = /^\d{2,5}x\d{2,5}$/;
export const BLIND_LABEL = /^[A-Z]$/;
export const EVIDENCE_KINDS = Object.freeze([
  'screenshot', 'interaction-trace', 'accessibility-snapshot', 'performance-report',
  'content-state', 'asset-rights', 'platform-layout',
]);

export class DesignReviewContractError extends Error {
  constructor(code, contractPath = '$') {
    super(`Design Hub review contract failed (${code}) at ${contractPath}`);
    this.name = 'DesignReviewContractError';
    this.code = code;
    this.contractPath = contractPath;
  }
}
export function fail(code, contractPath = '$') {
  throw new DesignReviewContractError(code, contractPath);
}
function object(value, contractPath) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail('object-required', contractPath);
  }
  return value;
}
export function exact(value, allowed, required, contractPath) {
  object(value, contractPath);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail('unknown-field', `${contractPath}.${key}`);
  }
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      fail('missing-field', `${contractPath}.${key}`);
    }
  }
  return value;
}
export function string(value, contractPath, {
  min = 1,
  max = 2000,
  pattern = null,
  allowEmpty = false,
} = {}) {
  if (typeof value !== 'string') fail('string-required', contractPath);
  if (!allowEmpty && value.length < min) fail('string-too-short', contractPath);
  if (value.length > max) fail('string-too-long', contractPath);
  if (pattern && !pattern.test(value)) fail('string-pattern', contractPath);
  return value;
}
export function booleanValue(value, contractPath) {
  if (typeof value !== 'boolean') fail('boolean-required', contractPath);
  return value;
}
export function numberValue(value, contractPath, {
  min = -Infinity,
  max = Infinity,
  integer = false,
} = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail('number-required', contractPath);
  }
  if (integer && !Number.isSafeInteger(value)) fail('integer-required', contractPath);
  if (value < min || value > max) fail('number-range', contractPath);
  return value;
}
export function enumValue(value, allowed, contractPath) {
  if (!allowed.includes(value)) fail('enum-value', contractPath);
  return value;
}
export function array(value, contractPath, {
  min = 0,
  max = 256,
  unique = false,
} = {}) {
  if (!Array.isArray(value)) fail('array-required', contractPath);
  if (value.length < min || value.length > max) fail('array-size', contractPath);
  if (unique) {
    const seen = new Set();
    for (const entry of value) {
      const identity = JSON.stringify(canonicalDesignHubValue(entry));
      if (seen.has(identity)) fail('array-duplicate', contractPath);
      seen.add(identity);
    }
  }
  return value;
}
export function stringArray(value, contractPath, options = {}) {
  const values = array(value, contractPath, options);
  values.forEach((entry, index) => string(entry, `${contractPath}[${index}]`, {
    min: options.itemMin ?? 1,
    max: options.itemMax ?? 500,
    pattern: options.pattern ?? null,
    allowEmpty: options.allowEmpty ?? false,
  }));
  return values;
}
export function safeId(value, contractPath) {
  return string(value, contractPath, { pattern: SAFE_ID, max: 120 });
}
export function digest(value, contractPath, { allowEmpty = false } = {}) {
  if (allowEmpty && value === '') return value;
  return string(value, contractPath, { pattern: DIGEST, max: 71 });
}
export function datetime(value, contractPath) {
  string(value, contractPath, { pattern: DATETIME, max: 24 });
  if (Number.isNaN(Date.parse(value))) fail('invalid-datetime', contractPath);
  return value;
}

