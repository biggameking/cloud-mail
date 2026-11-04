import path from 'node:path';

import { stableJson } from './support.mjs';
import {
  hasUiClassificationInput,
  isClassifiedUiContract,
} from './work-product.mjs';

export const HIGH_MATURITY = new Set(['release_candidate', 'production']);
export const EXTERNAL_EXPOSURE = new Set(['restricted_external', 'public']);
export const TRUSTED_BASIS = new Set(['explicit', 'inherited']);
export const SEMANTIC_METHOD = 'semantic_runtime_review';
export const PERFORMANCE_METHOD = 'performance_run';
export const STRUCTURED_ARTIFACT = /\.(?:json|jsonl|ndjson|txt|log|md|csv|xml|ya?ml)$/i;
export const MEDIA_ARTIFACT = /\.(?:png|jpe?g|webp|avif|gif|mp4|mov|webm|m4v)$/i;
export const PROTOTYPE_INTENT = /\b(?:prototype|proof[ -]of[ -]concept|poc|spike|mockup|wireframe)\b|\b(?:build|create|make|design|validate|test)\b.{0,80}\bdemo\b|(?:技术原型|产品原型|技术验证|概念验证|制作.{0,20}演示|创建.{0,20}演示|验证.{0,20}演示)/i;
export const PROTOTYPE_TRANSITION = /\b(?:promote|convert|graduate|productionize|formalize|upgrade)\b.{0,100}\b(?:prototype|poc|demo|mockup|wireframe)\b|\b(?:remove|delete|retire)\b.{0,60}\b(?:prototype|demo|mockup|wireframe)\b.{0,40}\b(?:label|marker|copy|flag|route)\b|(?:将|把|从).{0,30}(?:原型|演示).{0,40}(?:转为|升级为|产品化|正式化|替换为|上线)|(?:移除|删除|下线).{0,30}(?:原型|演示).{0,20}(?:标记|标签|文案|入口)/i;
export const RUNTIME_BOUND_DIMENSIONS = new Set([
  'visual',
  'interaction',
  'semantic',
  'motion',
  'accessibility',
  'performance',
]);
export const OBSERVATION_CONTEXT_FIELDS = [
  'platform',
  'state',
  'viewportOrDevice',
  'appearance',
  'locale',
];
export const RUNTIME_FIELDS = [
  'target',
  'sourceRevision',
  'artifactIdentity',
  'processIdentity',
  'instanceIdentity',
  'launchState',
  'captureSource',
  'staleInstanceCheck',
  'restartCheck',
];
export const REVIEW_FIELDS = [
  'producerId',
  'evaluatorId',
  'gateId',
  'largestResidual',
  'nextRepairHypothesis',
];

const PASSING_FRESHNESS_RESULTS = new Set(['ok', 'pass', 'passed', 'verified']);
const EXPOSURE_RANK = new Map([
  ['local_only', 0],
  ['internal', 1],
  ['restricted_external', 2],
  ['public', 3],
]);
const UNRESOLVED_VALUE = /^(?:replace(?:d)?[- _]?with(?:[- _:].*)?|(?:todo|tbd|placeholder)(?:[- _:].*)?|<[^>]+>)$/i;
const UNRESOLVED_PATH_SEGMENT = /^(?:replace(?:d)?[- _]?with(?:[- _:].*)?|(?:todo|tbd|placeholder)(?:[- _:].*)?|<[^>]+>)$/i;
const GENERIC_CLAIM_RATIONALE = /^request only the strongest claim justified by\b/i;
const GENERIC_REVIEW_TEXT = /^(?:state|describe) (?:the )?(?:largest remaining|next repair)\b/i;

export function isClassifiedBoundary(value) {
  return isClassifiedUiContract(value) || hasUiClassificationInput(value);
}

export function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function exposureRank(value) {
  return EXPOSURE_RANK.get(String(value || '')) ?? -1;
}

export function resolvedText(value) {
  const text = String(value ?? '').trim();
  return Boolean(text) && !UNRESOLVED_VALUE.test(text);
}

export function resolvedValue(value) {
  if (Array.isArray(value)) return value.length > 0 && value.every(resolvedValue);
  if (isRecord(value)) {
    const entries = Object.entries(value);
    return entries.length > 0 && entries.every(([, item]) => resolvedValue(item));
  }
  return resolvedText(value);
}

export function resolvedNarrative(value, options = {}) {
  const text = String(value || '').trim();
  if (!resolvedText(text)) return false;
  if (options.claimRationale && GENERIC_CLAIM_RATIONALE.test(text)) return false;
  if (options.reviewText && GENERIC_REVIEW_TEXT.test(text)) return false;
  return true;
}

export function canonicalEvidenceRef(value) {
  const raw = String(value || '').trim().normalize('NFC').replace(/\\/g, '/');
  if (!raw) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)
    || path.posix.isAbsolute(raw)
    || /^[A-Za-z]:\//.test(raw)
    || /[\u0000-\u001f\u007f]/.test(raw)) return '';
  let collapsed = raw.replace(/\/{2,}/g, '/');
  while (collapsed.startsWith('./')) collapsed = collapsed.slice(2);
  const parts = collapsed.split('/');
  if (!collapsed || parts.some((part) => !part || part === '.' || part === '..')) return '';
  const normalized = path.posix.normalize(collapsed);
  return normalized === '.' ? '' : normalized.replace(/^\.\//, '');
}

export function resolvedEvidenceRef(value) {
  const reference = canonicalEvidenceRef(value);
  return Boolean(reference)
    && reference.split('/').every((segment) => !UNRESOLVED_PATH_SEGMENT.test(segment));
}

export function validSha256(value) {
  return /^sha256:[a-f0-9]{64}$/.test(String(value || '').trim());
}

export function currentStructuredArtifacts(observation) {
  return [
    ['evidence', 'evidenceSha256'],
    ['currentEvidence', 'currentSha256'],
  ].flatMap(([pathField, digestField]) => {
    const rawReference = String(observation?.[pathField] || '').trim();
    const reference = canonicalEvidenceRef(rawReference);
    if (!resolvedEvidenceRef(rawReference)
      || !STRUCTURED_ARTIFACT.test(reference)
      || MEDIA_ARTIFACT.test(reference)
      || !validSha256(observation?.[digestField])) return [];
    return [{
      reference,
      digest: String(observation[digestField]).trim().toLowerCase(),
    }];
  });
}

export function artifactIdentities(artifact) {
  return [`path:${artifact.reference}`, `digest:${artifact.digest}`];
}

export function evidenceClaimScope(observation) {
  return stableJson({
    surfaceIds: unique(observation?.surfaceIds).filter(resolvedText),
    platform: String(observation?.platform || '').trim(),
    state: String(observation?.state || '').trim(),
    viewportOrDevice: observation?.viewportOrDevice ?? '',
    appearance: String(observation?.appearance || '').trim(),
    locale: String(observation?.locale || '').trim(),
  });
}

export function basisTokens(observation) {
  return String(observation?.basis || '')
    .toLowerCase()
    .split(/[^a-z0-9_-]+/)
    .filter(Boolean);
}

export function freshnessCheckPassed(value) {
  return PASSING_FRESHNESS_RESULTS.has(String(value || '').trim().toLowerCase());
}

export function unique(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(String).map((item) => item.trim()).filter(Boolean))].sort();
}

export function conservativeClaimCeiling(contract, errors) {
  const requested = typeof contract?.completionClaim?.requested === 'string'
    ? contract.completionClaim.requested.trim()
    : '';
  const boundaryIdentity = { ...contract, schemaVersion: ['number', 'string'].includes(typeof contract?.schemaVersion)
    ? contract.schemaVersion : 0 };
  return {
    schemaVersion: 1,
    mode: isClassifiedBoundary(boundaryIdentity) ? 'classified' : 'legacy_compatibility',
    requested,
    classificationMaximum: 'implementation_progress',
    evidenceMaximum: 'implementation_progress',
    maximum: 'implementation_progress',
    compatible: !requested || requested === 'implementation_progress',
    reasonCodes: unique([
      'ui-boundary-invalid',
      ...(errors || []).filter(isRecord).map(({ code }) => code),
    ]),
  };
}

export function blocker(code, message, extra = {}) {
  return {
    code,
    level: 'blocker',
    protectedClaim: 'current product-first UI completion claim',
    message,
    ...extra,
  };
}

export function dedupe(errors) {
  return [...new Map((errors || []).filter(isRecord).map((item) => [
    [
      item.code,
      stableJson(item.surfaceIds || []),
      stableJson(item.fields || []),
      stableJson(item.evidenceRefs || []),
      item.message,
    ].join('\0'),
    item,
  ])).values()].sort((left, right) => (
    String(left.code).localeCompare(String(right.code))
    || stableJson(left.surfaceIds || []).localeCompare(stableJson(right.surfaceIds || []))
  ));
}
