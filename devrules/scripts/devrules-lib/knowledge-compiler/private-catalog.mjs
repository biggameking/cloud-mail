import {
  CONFIDENTIALITY_CLASSES,
  EGRESS_POLICIES,
  FORMATION_OUTCOMES,
  RIGHTS_CLASSES,
  assertSourceSet,
  digestObject,
  portableReferenceIssue,
  stableClone,
  stableJson,
} from './contract.mjs';
import { validatePrivateCandidateBundle } from './candidate-renderer.mjs';

export const PRIVATE_CATALOG_ENTRY_SCHEMA_VERSION = 1;
export const PRIVATE_CATALOG_ENTRY_RECORD_TYPE = 'devrules-private-knowledge-entry';
export const PRIVATE_CATALOG_SCHEMA_VERSION = 1;
export const PRIVATE_CATALOG_RECORD_TYPE = 'devrules-private-knowledge-catalog';

export const PRIVATE_CLASSIFICATIONS = Object.freeze([
  'private',
  'confidential',
  'restricted',
]);

export const PRIVATE_ENTRY_STATES = Object.freeze([
  'observed',
  'compiled',
  'candidate-reviewed',
  'eligible-for-promotion-review',
  'private-only',
  'deprecated',
  'revoked',
]);

const ENTRY_FIELDS = new Set([
  'schemaVersion',
  'recordType',
  'entryId',
  'revision',
  'title',
  'classification',
  'sourceSetId',
  'sourceDigests',
  'sourcePolicies',
  'acquisitionRecordDigests',
  'knowledgeIrId',
  'candidateId',
  'candidateBundleId',
  'evaluationId',
  'formationOutcome',
  'state',
  'contentLocator',
  'targetTasks',
  'tags',
  'generalizationReview',
  'evidenceRefs',
  'authority',
  'recordDigest',
]);
const SOURCE_POLICY_FIELDS = new Set([
  'sourceId',
  'rightsClass',
  'confidentialityClass',
  'egressPolicy',
]);
const REVIEW_FIELDS = new Set([
  'state',
  'reviewedAt',
  'reviewedBy',
  'provenanceExposure',
  'rightsCleared',
  'privateDataScan',
  'evidenceRefs',
]);
const CATALOG_FIELDS = new Set([
  'schemaVersion',
  'recordType',
  'catalogId',
  'revision',
  'observedAt',
  'entries',
  'authority',
  'catalogDigest',
]);
const AUTHORITY_FIELDS = new Set([
  'readRawContent',
  'persistRawContent',
  'writeCandidate',
  'updateExistingSkill',
  'mutateMaintainedAuthority',
  'installSkill',
  'promote',
  'project',
  'publish',
  'network',
  'credentials',
  'globalMutation',
  'productionWrite',
]);

const FALSE_AUTHORITY = Object.freeze(Object.fromEntries(
  [...AUTHORITY_FIELDS].map((key) => [key, false]),
));
const CLASSIFICATIONS = new Set(PRIVATE_CLASSIFICATIONS);
const STATES = new Set(PRIVATE_ENTRY_STATES);
const RIGHTS = new Set(RIGHTS_CLASSES);
const CONFIDENTIALITY = new Set(CONFIDENTIALITY_CLASSES);
const EGRESS = new Set(EGRESS_POLICIES);
const OUTCOMES = new Set(FORMATION_OUTCOMES);
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const ENTRY_ID = /^private-entry:[a-z0-9][a-z0-9._:-]{1,140}$/;
const CATALOG_ID = /^private-catalog:[a-z0-9][a-z0-9._:-]{1,140}$/;
const STABLE_ID = /^[a-z0-9][a-z0-9._:-]{1,160}$/;
const ACTOR = /^(?:person|role|system):[a-z0-9][a-z0-9._:-]{0,120}$/;
const EVIDENCE = /^(?:artifact|receipt|review|test|repo|sha256|user):[A-Za-z0-9._:/#@-]+$/;
const LOCATOR = /^(?:private-vault|private-artifact|private-candidate):[A-Za-z0-9._:/#@-]+$/;
const SECRET = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{16,}\b|\b(?:github_pat_|gh[oprsu]_)[A-Za-z0-9_]{16,}\b|\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/i;
const PRIVATE_PATH = /(^|[\s("'`=:\[])(?:\/(?:Users|home|mnt|private|var|tmp|Volumes)\/|[A-Za-z]:\\)/m;

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exact(value, fields, label, issues) {
  if (!object(value)) {
    issues.push(`${label} must be an object`);
    return false;
  }
  for (const key of Object.keys(value)) {
    if (!fields.has(key)) issues.push(`${label}.${key} is not allowed`);
  }
  return true;
}

function line(value, label, issues, { max = 500, nullable = false } = {}) {
  if (nullable && value === null) return;
  if (
    typeof value !== 'string'
    || !value.trim()
    || value.length > max
    || /[\r\n\0]/.test(value)
    || SECRET.test(value)
    || PRIVATE_PATH.test(value)
  ) issues.push(`${label} must be one bounded non-secret line`);
}

function shaDigest(value, label, issues, nullable = false) {
  if (nullable && value === null) return;
  if ((typeof value !== 'string' || !DIGEST.test(value))) issues.push(`${label} must be a sha256 digest`);
}

function instant(value, label, issues, nullable = false) {
  if (nullable && value === null) return;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    issues.push(`${label} must be ISO-compatible`);
  }
}

function stringList(value, label, issues, {
  min = 0,
  max = 64,
  itemMax = 500,
  pattern = null,
} = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    issues.push(`${label} must contain between ${min} and ${max} items`);
    return;
  }
  if (new Set(value).size !== value.length) issues.push(`${label} must not contain duplicates`);
  value.forEach((entry, index) => {
    line(entry, `${label}[${index}]`, issues, { max: itemMax });
    if (pattern && (typeof entry !== 'string' || !pattern.test(entry))) issues.push(`${label}[${index}] is invalid`);
  });
}

function semanticEntry(entry) {
  const copy = stableClone(entry);
  delete copy.recordDigest;
  return copy;
}

function semanticCatalog(catalog) {
  const copy = stableClone(catalog);
  delete copy.catalogDigest;
  return copy;
}

export function privateCatalogEntryDigest(entry) {
  return digestObject(semanticEntry(entry));
}

export function privateCatalogDigest(catalog) {
  return digestObject(semanticCatalog(catalog));
}

function validateSourcePolicies(value, issues) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 256) {
    issues.push('privateEntry.sourcePolicies must contain between 1 and 256 items');
    return;
  }
  const ids = new Set();
  value.forEach((policy, index) => {
    const label = `privateEntry.sourcePolicies[${index}]`;
    if (!exact(policy, SOURCE_POLICY_FIELDS, label, issues)) return;
    if ((typeof policy.sourceId !== 'string' || !STABLE_ID.test(policy.sourceId))) issues.push(`${label}.sourceId is invalid`);
    if (ids.has(policy.sourceId)) issues.push(`${label}.sourceId must be unique`);
    ids.add(policy.sourceId);
    if (!RIGHTS.has(policy.rightsClass)) issues.push(`${label}.rightsClass is unsupported`);
    if (!CONFIDENTIALITY.has(policy.confidentialityClass)) {
      issues.push(`${label}.confidentialityClass is unsupported`);
    }
    if (!EGRESS.has(policy.egressPolicy)) issues.push(`${label}.egressPolicy is unsupported`);
  });
}

function validateGeneralizationReview(value, issues) {
  if (!exact(value, REVIEW_FIELDS, 'privateEntry.generalizationReview', issues)) return;
  if (!['not-reviewed', 'pass', 'fail'].includes(value.state)) {
    issues.push('privateEntry.generalizationReview.state is unsupported');
  }
  instant(value.reviewedAt, 'privateEntry.generalizationReview.reviewedAt', issues, true);
  if (value.reviewedBy !== null && (typeof value.reviewedBy !== 'string' || !ACTOR.test(value.reviewedBy))) {
    issues.push('privateEntry.generalizationReview.reviewedBy is invalid');
  }
  if (!['unknown', 'none', 'bounded-cleared', 'private-only'].includes(value.provenanceExposure)) {
    issues.push('privateEntry.generalizationReview.provenanceExposure is unsupported');
  }
  if (typeof value.rightsCleared !== 'boolean' || typeof value.privateDataScan !== 'boolean') {
    issues.push('privateEntry.generalizationReview boolean gates are invalid');
  }
  stringList(value.evidenceRefs, 'privateEntry.generalizationReview.evidenceRefs', issues, {
    max: 32,
    pattern: EVIDENCE,
  });
  if (
    value.state === 'not-reviewed'
    && (
      value.reviewedAt !== null
      || value.reviewedBy !== null
      || !Array.isArray(value.evidenceRefs)
      || value.evidenceRefs.length > 0
      || value.rightsCleared
      || value.privateDataScan
      || value.provenanceExposure !== 'unknown'
    )
  ) issues.push('an unreviewed generalization cannot claim review evidence');
  if (
    value.state === 'pass'
    && (
      !value.reviewedAt
      || !value.reviewedBy
      || !Array.isArray(value.evidenceRefs)
      || value.evidenceRefs.length < 1
      || !value.rightsCleared
      || !value.privateDataScan
      || !['none', 'bounded-cleared'].includes(value.provenanceExposure)
    )
  ) issues.push('a passing generalization review requires complete identity, privacy, rights and evidence gates');
}

export function validatePrivateCatalogEntry(entry) {
  const issues = [];
  if (!exact(entry, ENTRY_FIELDS, 'privateEntry', issues)) return issues;
  if (entry.schemaVersion !== PRIVATE_CATALOG_ENTRY_SCHEMA_VERSION) {
    issues.push('privateEntry.schemaVersion is unsupported');
  }
  if (entry.recordType !== PRIVATE_CATALOG_ENTRY_RECORD_TYPE) {
    issues.push('privateEntry.recordType is unsupported');
  }
  if ((typeof entry.entryId !== 'string' || !ENTRY_ID.test(entry.entryId))) issues.push('privateEntry.entryId is invalid');
  if (!Number.isSafeInteger(entry.revision) || entry.revision < 1) {
    issues.push('privateEntry.revision must be a positive integer');
  }
  line(entry.title, 'privateEntry.title', issues, { max: 240 });
  if (!CLASSIFICATIONS.has(entry.classification)) issues.push('privateEntry.classification is unsupported');
  if ((typeof entry.sourceSetId !== 'string' || !STABLE_ID.test(entry.sourceSetId))) issues.push('privateEntry.sourceSetId is invalid');
  stringList(entry.sourceDigests, 'privateEntry.sourceDigests', issues, {
    min: 1, max: 256, itemMax: 71, pattern: DIGEST,
  });
  validateSourcePolicies(entry.sourcePolicies, issues);
  stringList(entry.acquisitionRecordDigests, 'privateEntry.acquisitionRecordDigests', issues, {
    max: 256, itemMax: 71, pattern: DIGEST,
  });
  shaDigest(entry.knowledgeIrId, 'privateEntry.knowledgeIrId', issues, true);
  shaDigest(entry.candidateId, 'privateEntry.candidateId', issues, true);
  shaDigest(entry.candidateBundleId, 'privateEntry.candidateBundleId', issues, true);
  shaDigest(entry.evaluationId, 'privateEntry.evaluationId', issues, true);
  if (!OUTCOMES.has(entry.formationOutcome)) issues.push('privateEntry.formationOutcome is unsupported');
  if (!STATES.has(entry.state)) issues.push('privateEntry.state is unsupported');
  if ((typeof entry.contentLocator !== 'string' || !LOCATOR.test(entry.contentLocator))) {
    issues.push('privateEntry.contentLocator must be an opaque private locator');
  } else if (portableReferenceIssue(entry.contentLocator)) {
    issues.push('privateEntry.contentLocator must remain portable');
  }
  stringList(entry.targetTasks, 'privateEntry.targetTasks', issues, { max: 64, itemMax: 240 });
  stringList(entry.tags, 'privateEntry.tags', issues, { max: 64, itemMax: 80 });
  validateGeneralizationReview(entry.generalizationReview, issues);
  stringList(entry.evidenceRefs, 'privateEntry.evidenceRefs', issues, {
    min: 1, max: 64, pattern: EVIDENCE,
  });
  if (!exact(entry.authority, AUTHORITY_FIELDS, 'privateEntry.authority', issues)) return issues;
  for (const key of AUTHORITY_FIELDS) {
    if (entry.authority?.[key] !== false) issues.push(`privateEntry.authority.${key} must be false`);
  }
  if (entry.candidateBundleId !== null && entry.candidateId === null) {
    issues.push('privateEntry.candidateBundleId requires candidateId');
  }
  if (entry.evaluationId !== null && entry.candidateId === null) {
    issues.push('privateEntry.evaluationId requires candidateId');
  }
  if (
    ['candidate-reviewed', 'eligible-for-promotion-review', 'private-only', 'deprecated'].includes(entry.state)
    && ['PRIVATE_SOURCE_BOUND_CANDIDATE', 'GENERALIZED_OPERATIONAL_CANDIDATE', 'HYBRID_CANDIDATE'].includes(entry.formationOutcome)
    && (entry.candidateId === null || entry.candidateBundleId === null)
  ) issues.push('a candidate lifecycle state requires candidate and bundle identity');
  if (entry.state === 'eligible-for-promotion-review' && entry.generalizationReview?.state !== 'pass') {
    issues.push('promotion-review eligibility requires a passing generalization review');
  }
  if (entry.recordDigest !== privateCatalogEntryDigest(entry)) {
    issues.push('privateEntry.recordDigest is stale or invalid');
  }
  const serialized = JSON.stringify(entry);
  for (const forbidden of ['rawContent', 'fullText', 'sourceText', 'cookie', 'credential', 'absolutePath']) {
    if (serialized.includes(`"${forbidden}"`)) issues.push(`privateEntry may not contain ${forbidden}`);
  }
  if (SECRET.test(serialized) || PRIVATE_PATH.test(serialized)) {
    issues.push('privateEntry contains prohibited secret or private path data');
  }
  return [...new Set(issues)];
}

export function createPrivateCatalogEntry(input) {
  const review = input.generalizationReview || {
    state: 'not-reviewed',
    reviewedAt: null,
    reviewedBy: null,
    provenanceExposure: 'unknown',
    rightsCleared: false,
    privateDataScan: false,
    evidenceRefs: [],
  };
  const entry = {
    schemaVersion: PRIVATE_CATALOG_ENTRY_SCHEMA_VERSION,
    recordType: PRIVATE_CATALOG_ENTRY_RECORD_TYPE,
    entryId: input.entryId,
    revision: input.revision ?? 1,
    title: input.title,
    classification: input.classification,
    sourceSetId: input.sourceSetId,
    sourceDigests: [...new Set(input.sourceDigests || [])].sort(),
    sourcePolicies: [...(input.sourcePolicies || [])]
      .map((policy) => stableClone(policy))
      .sort((left, right) => left.sourceId.localeCompare(right.sourceId)),
    acquisitionRecordDigests: [...new Set(input.acquisitionRecordDigests || [])].sort(),
    knowledgeIrId: input.knowledgeIrId ?? null,
    candidateId: input.candidateId ?? null,
    candidateBundleId: input.candidateBundleId ?? null,
    evaluationId: input.evaluationId ?? null,
    formationOutcome: input.formationOutcome,
    state: input.state,
    contentLocator: input.contentLocator,
    targetTasks: [...new Set(input.targetTasks || [])].sort(),
    tags: [...new Set(input.tags || [])].sort(),
    generalizationReview: {
      ...stableClone(review),
      evidenceRefs: [...new Set(review.evidenceRefs || [])].sort(),
    },
    evidenceRefs: [...new Set(input.evidenceRefs || [])].sort(),
    authority: { ...FALSE_AUTHORITY },
  };
  entry.recordDigest = privateCatalogEntryDigest(entry);
  const issues = validatePrivateCatalogEntry(entry);
  if (issues.length) throw new Error(`invalid private catalog entry:\n- ${issues.join('\n- ')}`);
  return Object.freeze(stableClone(entry));
}

const TRANSITIONS = Object.freeze({
  observed: new Set(['compiled', 'private-only', 'revoked']),
  compiled: new Set(['candidate-reviewed', 'private-only', 'deprecated', 'revoked']),
  'candidate-reviewed': new Set(['eligible-for-promotion-review', 'private-only', 'deprecated', 'revoked']),
  'eligible-for-promotion-review': new Set(['private-only', 'deprecated', 'revoked']),
  'private-only': new Set(['candidate-reviewed', 'deprecated', 'revoked']),
  deprecated: new Set(['candidate-reviewed', 'private-only', 'revoked']),
  revoked: new Set(),
});

export function transitionPrivateCatalogEntry(entry, change) {
  const issues = validatePrivateCatalogEntry(entry);
  if (issues.length) throw new Error(`invalid current private catalog entry:\n- ${issues.join('\n- ')}`);
  if (!object(change) || typeof change.state !== 'string') throw new Error('change.state is required');
  if (!TRANSITIONS[entry.state]?.has(change.state)) {
    throw new Error(`illegal private catalog transition ${entry.state} -> ${change.state}`);
  }
  const allowed = new Set([
    'state', 'knowledgeIrId', 'candidateId', 'candidateBundleId', 'evaluationId',
    'formationOutcome', 'contentLocator', 'generalizationReview', 'evidenceRefs',
    'targetTasks', 'tags',
  ]);
  for (const key of Object.keys(change)) {
    if (!allowed.has(key)) throw new Error(`change.${key} is not allowed`);
  }
  return createPrivateCatalogEntry({
    ...stableClone(entry),
    ...stableClone(change),
    revision: entry.revision + 1,
    evidenceRefs: [...new Set([...entry.evidenceRefs, ...(change.evidenceRefs || [])])],
  });
}

export function validatePrivateKnowledgeCatalog(catalog) {
  const issues = [];
  if (!exact(catalog, CATALOG_FIELDS, 'privateCatalog', issues)) return issues;
  if (catalog.schemaVersion !== PRIVATE_CATALOG_SCHEMA_VERSION) issues.push('privateCatalog.schemaVersion is unsupported');
  if (catalog.recordType !== PRIVATE_CATALOG_RECORD_TYPE) issues.push('privateCatalog.recordType is unsupported');
  if ((typeof catalog.catalogId !== 'string' || !CATALOG_ID.test(catalog.catalogId))) issues.push('privateCatalog.catalogId is invalid');
  if (!Number.isSafeInteger(catalog.revision) || catalog.revision < 1) issues.push('privateCatalog.revision must be a positive integer');
  instant(catalog.observedAt, 'privateCatalog.observedAt', issues);
  if (!Array.isArray(catalog.entries) || catalog.entries.length > 10_000) {
    issues.push('privateCatalog.entries must be a bounded array');
  } else {
    const ids = new Set();
    for (const [index, entry] of catalog.entries.entries()) {
      for (const issue of validatePrivateCatalogEntry(entry)) issues.push(`privateCatalog.entries[${index}]: ${issue}`);
      if (!object(entry) || typeof entry.entryId !== 'string') continue;
      if (ids.has(entry.entryId)) issues.push(`privateCatalog.entries[${index}].entryId is duplicated`);
      ids.add(entry.entryId);
    }
    if (catalog.entries.every((entry) => object(entry) && typeof entry.entryId === 'string')) {
      const sorted = [...catalog.entries].sort((left, right) => left.entryId.localeCompare(right.entryId));
      if (stableJson(sorted) !== stableJson(catalog.entries)) issues.push('privateCatalog.entries must be sorted by entryId');
    }
  }
  if (!exact(catalog.authority, AUTHORITY_FIELDS, 'privateCatalog.authority', issues)) return issues;
  for (const key of AUTHORITY_FIELDS) {
    if (catalog.authority?.[key] !== false) issues.push(`privateCatalog.authority.${key} must be false`);
  }
  if (catalog.catalogDigest !== privateCatalogDigest(catalog)) issues.push('privateCatalog.catalogDigest is stale or invalid');
  return [...new Set(issues)];
}

export function createPrivateKnowledgeCatalog({
  catalogId = 'private-catalog:knowledge-compiler',
  revision = 1,
  observedAt,
  entries,
} = {}) {
  const catalog = {
    schemaVersion: PRIVATE_CATALOG_SCHEMA_VERSION,
    recordType: PRIVATE_CATALOG_RECORD_TYPE,
    catalogId,
    revision,
    observedAt,
    entries: [...(entries || [])]
      .map((entry) => stableClone(entry))
      .sort((left, right) => left.entryId.localeCompare(right.entryId)),
    authority: { ...FALSE_AUTHORITY },
  };
  catalog.catalogDigest = privateCatalogDigest(catalog);
  const issues = validatePrivateKnowledgeCatalog(catalog);
  if (issues.length) throw new Error(`invalid private knowledge catalog:\n- ${issues.join('\n- ')}`);
  return Object.freeze(stableClone(catalog));
}

export function privateCatalogEntryFromCandidate({
  bundle,
  sourceSet,
  acquisitionRecordDigests = [],
  contentLocator,
  classification,
  evidenceRefs,
  tags = [],
  generalizationReview,
} = {}) {
  assertSourceSet(sourceSet);
  const bundleIssues = validatePrivateCandidateBundle(bundle);
  if (bundleIssues.length) throw new Error(`invalid private candidate bundle:\n- ${bundleIssues.join('\n- ')}`);
  const manifest = JSON.parse(bundle.files.find((file) => file.path === 'manifest.json').content);
  const evaluation = JSON.parse(bundle.files.find((file) => file.path === 'evaluation.json').content);
  const sourceDigests = [...new Set(sourceSet.sources.map((source) => source.contentDigest))].sort();
  const sourcePolicies = sourceSet.sources.map((source) => ({
    sourceId: source.sourceId,
    rightsClass: source.rightsClass,
    confidentialityClass: source.confidentialityClass,
    egressPolicy: source.egressPolicy,
  }));
  if (bundle.sourceSetId !== sourceSet.sourceSetId || manifest.sourceSetId !== sourceSet.sourceSetId) {
    throw new Error('candidate manifest is not bound to the supplied sourceSet');
  }
  if (stableJson(bundle.candidatePackage.sourceDigests) !== stableJson(sourceDigests)) {
    throw new Error('candidate package source digests are not bound to the supplied sourceSet');
  }
  return createPrivateCatalogEntry({
    entryId: `private-entry:${bundle.identity.skillId}`,
    title: bundle.identity.displayName,
    classification,
    sourceSetId: sourceSet.sourceSetId,
    sourceDigests,
    sourcePolicies,
    acquisitionRecordDigests,
    knowledgeIrId: bundle.knowledgeIrId,
    candidateId: bundle.candidatePackage.candidateId,
    candidateBundleId: bundle.bundleId,
    evaluationId: evaluation.evaluation?.evaluationId || null,
    formationOutcome: manifest.formationOutcome,
    state: 'candidate-reviewed',
    contentLocator,
    targetTasks: manifest.targetTasks,
    tags,
    generalizationReview,
    evidenceRefs,
  });
}
