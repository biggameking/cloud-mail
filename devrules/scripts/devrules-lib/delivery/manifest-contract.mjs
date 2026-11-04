import path from 'node:path';
import { normalizeDeferredValidationGate } from './validation-lanes-contract.mjs';
import { readDeliveryText } from './bundle-files.mjs';
import { clean, issue, object, requireEnum, requireKnownFields, requireText } from './field-validation.mjs';
import { validateExperienceDeclaration } from './experience-contract.mjs';

export { clean };

export const DELIVERY_SCHEMA_VERSION = 3;
export const SUPPORTED_DELIVERY_SCHEMA_VERSIONS = Object.freeze([1, 2, 3]);
export const DELIVERY_ROOT = 'delivery/changes';
export const DELIVERY_STATUSES = Object.freeze(['draft', 'cloud-validated', 'local-validation-required', 'locally-accepted']);
export const ACCEPTANCE_STATUSES = Object.freeze(['verified', 'deferred', 'failed']);
export const VALIDATION_RESULTS = Object.freeze(['pass', 'fail', 'blocked']);
export const LOCAL_ACCEPTANCE_STATUSES = Object.freeze(['pending', 'pass', 'fail', 'not-required']);
export const SOURCE_MODES = Object.freeze(['cloud', 'local', 'mixed']);
export const CHANGE_TYPES = Object.freeze(['feature', 'fix', 'refactor', 'docs', 'infra', 'security', 'governance']);
export const PROHIBITED_CHANGED_PATH_PREFIXES = Object.freeze(['.github/workflows/']);
// Schema v3 makes the experience outcome a required, validated field of the
// delivery gate. The gate itself lives in ./experience-contract.mjs.
//
// It is attached to this machine-validated contract rather than declared in
// rule prose because `hooks/gate-registry.json` is a compiled projection of
// rule frontmatter and `rules/self-iteration-delivery.md` is already
// `mode: enforce` — so this is a gate that already runs on every packet, not
// another declaration that nothing evaluates. An audit of the same period
// found 105 of 108 documents claiming a machine-enforced gate were text-only.

const REPORT_HEADINGS = Object.freeze([
  '## Objective', '## Scope', '## Implementation Details', '## Acceptance Criteria',
  '## Validation Executed', '## Validation Deferred', '## Local Acceptance Procedure',
  '## Risks and Limitations', '## Rollback', '## Merge and Post-merge',
]);
const LINEAGE_REPORT_HEADING = '## Requirement and Decision Lineage';
const ID = /^[A-Z][A-Z0-9_-]{1,79}$/;
const CRITERION_ID = /^AC-[A-Z0-9][A-Z0-9_-]{0,77}$/;
const DECISION_ID = /^DEC-[A-Z0-9][A-Z0-9_-]{0,75}$/;
const REQUIREMENT_ID = /^REQ-[A-Z0-9][A-Z0-9_-]{0,75}$/;
export const CHANGE_ID = /^[a-z0-9][a-z0-9._-]{2,79}$/;
export const COMMIT = /^[a-f0-9]{7,64}$/;
const SHA256 = /^(?:sha256:)?[a-f0-9]{64}$/;
const LINEAGE_ORIGIN_KINDS = Object.freeze([
  'direct-user-request', 'issue', 'prd', 'incident', 'research', 'maintenance', 'follow-up',
]);
const LINEAGE_STAGES = Object.freeze([
  'intake', 'framing', 'architecture', 'implementation', 'validation', 'handoff',
]);
const LINEAGE_DISPOSITIONS = Object.freeze(['implemented', 'deferred', 'excluded', 'unchanged']);

const unique = (values) => new Set(values).size === values.length;

/**
 * Requirement-and-decision lineage is mandatory from schema v2 onward.
 *
 * Expressed as "at least 2", never "exactly 2": when this was written as an
 * equality test against 2, raising the schema version to 3 silently switched
 * the entire lineage gate off — v3 packets validated clean with no origin,
 * decisions, requirement mappings, or lineage report heading. A version
 * predicate must describe from which version a rule is in force, so that
 * adding a version can only ever add requirements.
 */
const requiresLineage = (manifest) => Number(manifest.schemaVersion) >= 2;

function safePath(value, wildcard = false) {
  if (typeof value !== 'string' || /[\x00-\x1f\x7f]/.test(value)) return false;
  let result = value.replaceAll('\\', '/').replace(/^\.\/+/, '');
  if (wildcard && result.endsWith('/**')) result = `${result.slice(0, -3)}/placeholder`;
  return Boolean(result && !result.startsWith('/') && !/^[A-Za-z]:/.test(result)
    && !result.split('/').some((part) => !part || part === '.' || part === '..'));
}

function requireArray(errors, value, field, { nonEmpty = false, paths = false } = {}) {
  if (!Array.isArray(value)) {
    issue(errors, field, 'must be an array');
    return [];
  }
  if (nonEmpty && value.length === 0) issue(errors, field, 'must not be empty');
  const result = value.map((item, index) => {
    const text = requireText(errors, item, `${field}[${index}]`, { max: 2000 });
    if (paths && text && !safePath(item, true)) issue(errors, `${field}[${index}]`, 'must be a safe repository-relative path or path/** claim');
    return paths && typeof item === 'string' ? item : text;
  }).filter(Boolean);
  if (!unique(result)) issue(errors, field, 'must not contain duplicates');
  return result;
}

function requirePatternArray(errors, value, field, pattern, options = {}) {
  const result = requireArray(errors, value, field, options);
  for (const [index, item] of result.entries()) {
    if (!pattern.test(item)) issue(errors, `${field}[${index}]`, 'has an invalid format');
  }
  return result;
}

export function readJson(file) {
  try { return { value: JSON.parse(readDeliveryText(file)), error: null }; }
  catch (error) { return { value: null, error: error instanceof Error ? error.message : String(error) }; }
}

function validateValidations(manifest, errors) {
  const executed = Array.isArray(manifest.validation?.executed) ? manifest.validation.executed : [];
  const deferred = Array.isArray(manifest.validation?.deferred) ? manifest.validation.deferred : [];
  if (!object(manifest.validation)) issue(errors, 'validation', 'must be an object');
  if (!Array.isArray(manifest.validation?.executed)) issue(errors, 'validation.executed', 'must be an array');
  if (!Array.isArray(manifest.validation?.deferred)) issue(errors, 'validation.deferred', 'must be an array');
  const byId = new Map();

  for (const [index, item] of executed.entries()) {
    const field = `validation.executed[${index}]`;
    if (!object(item)) { issue(errors, field, 'must be an object'); continue; }
    const id = requireText(errors, item.id, `${field}.id`, { pattern: ID });
    requireText(errors, item.command, `${field}.command`);
    requireText(errors, item.environment, `${field}.environment`, { max: 1000 });
    requireEnum(errors, item.result, `${field}.result`, VALIDATION_RESULTS);
    requireArray(errors, item.evidenceRefs, `${field}.evidenceRefs`);
    if (item.notes !== undefined) requireText(errors, item.notes, `${field}.notes`);
    if (id && byId.has(id)) issue(errors, `${field}.id`, `duplicates validation id ${id}`);
    else if (id) byId.set(id, { lane: 'executed', result: item.result, item });
  }
  for (const [index, item] of deferred.entries()) {
    const field = `validation.deferred[${index}]`;
    if (!object(item)) { issue(errors, field, 'must be an object'); continue; }
    const id = requireText(errors, item.id, `${field}.id`, { pattern: ID });
    requireText(errors, item.reason, `${field}.reason`);
    requireText(errors, item.localCommand, `${field}.localCommand`);
    requireText(errors, item.expected, `${field}.expected`);
    if (typeof item.blocking !== 'boolean') issue(errors, `${field}.blocking`, 'must be a boolean');
    try { normalizeDeferredValidationGate(item); } catch (error) { issue(errors, field, error.message); }
    requireText(errors, item.owner, `${field}.owner`, { max: 200 });
    if (id && byId.has(id)) issue(errors, `${field}.id`, `duplicates validation id ${id}`);
    else if (id) byId.set(id, { lane: 'deferred', blocking: item.blocking, item });
  }
  return { executed: executed.filter(object), deferred: deferred.filter(object), byId };
}

function validateCriteria(manifest, validations, errors) {
  const criteria = Array.isArray(manifest.acceptanceCriteria) ? manifest.acceptanceCriteria : [];
  if (!Array.isArray(manifest.acceptanceCriteria)) issue(errors, 'acceptanceCriteria', 'must be an array');
  if (criteria.length === 0) issue(errors, 'acceptanceCriteria', 'must contain at least one criterion');
  const ids = [];
  for (const [index, item] of criteria.entries()) {
    const field = `acceptanceCriteria[${index}]`;
    if (!object(item)) { issue(errors, field, 'must be an object'); continue; }
    const id = requireText(errors, item.id, `${field}.id`, { pattern: CRITERION_ID });
    if (id) ids.push(id);
    requireText(errors, item.description, `${field}.description`);
    requireText(errors, item.verification, `${field}.verification`);
    requireEnum(errors, item.status, `${field}.status`, ACCEPTANCE_STATUSES);
    const validationIds = requireArray(errors, item.validationIds, `${field}.validationIds`);
    const evidenceRefs = requireArray(errors, item.evidenceRefs, `${field}.evidenceRefs`);
    if (!validationIds.length && !evidenceRefs.length) issue(errors, field, 'must cite at least one validation id or evidence reference');
    const cited = validationIds.map((validationId) => {
      const record = validations.byId.get(validationId);
      if (!record) issue(errors, `${field}.validationIds`, `references unknown validation id ${validationId}`);
      return record;
    }).filter(Boolean);
    if (item.status === 'verified' && cited.some((record) => record.lane !== 'executed' || record.result !== 'pass')) {
      issue(errors, field, 'verified criterion may cite only passing executed validations');
    }
    if (item.status === 'deferred' && !cited.some((record) => record.lane === 'deferred')) {
      issue(errors, field, 'deferred criterion must cite a deferred validation');
    }
    if (item.status === 'failed' && !cited.some((record) => record.lane === 'executed' && ['fail', 'blocked'].includes(record.result))) {
      issue(errors, field, 'failed criterion must cite a failed or blocked executed validation');
    }
  }
  if (!unique(ids)) issue(errors, 'acceptanceCriteria', 'criterion ids must be unique');
  return criteria.filter(object);
}

function validateRequirementLineage(manifest, criteria, validations, errors) {
  if (!requiresLineage(manifest)) return { decisions: [], requirements: [] };
  const lineage = manifest.requirementLineage;
  if (!object(lineage)) {
    issue(errors, 'requirementLineage', 'must be an object for schema version 2 and later');
    return { decisions: [], requirements: [] };
  }

  requireKnownFields(errors, lineage, 'requirementLineage', [
    'origin', 'desiredOutcome', 'constraints', 'materialAssumptions', 'nonGoals',
    'decisions', 'requirements',
  ]);

  const origin = lineage.origin;
  if (!object(origin)) issue(errors, 'requirementLineage.origin', 'must be an object');
  else {
    requireKnownFields(errors, origin, 'requirementLineage.origin', ['kind', 'request', 'whyNow', 'sourceRefs']);
    requireEnum(errors, origin.kind, 'requirementLineage.origin.kind', LINEAGE_ORIGIN_KINDS);
    requireText(errors, origin.request, 'requirementLineage.origin.request');
    requireText(errors, origin.whyNow, 'requirementLineage.origin.whyNow');
    requireArray(errors, origin.sourceRefs, 'requirementLineage.origin.sourceRefs');
  }
  requireText(errors, lineage.desiredOutcome, 'requirementLineage.desiredOutcome');
  requireArray(errors, lineage.constraints, 'requirementLineage.constraints', { nonEmpty: true });
  requireArray(errors, lineage.materialAssumptions, 'requirementLineage.materialAssumptions');
  requireArray(errors, lineage.nonGoals, 'requirementLineage.nonGoals');

  const decisions = Array.isArray(lineage.decisions) ? lineage.decisions : [];
  if (!Array.isArray(lineage.decisions)) issue(errors, 'requirementLineage.decisions', 'must be an array');
  if (decisions.length < 2) issue(errors, 'requirementLineage.decisions', 'must contain at least two ordered decisions');
  const decisionIds = [];
  const decisionStages = [];
  for (const [index, item] of decisions.entries()) {
    const field = `requirementLineage.decisions[${index}]`;
    if (!object(item)) { issue(errors, field, 'must be an object'); continue; }
    requireKnownFields(errors, item, field, [
      'id', 'stage', 'question', 'decision', 'rationale', 'alternativesRejected', 'evidenceRefs',
    ]);
    const id = requireText(errors, item.id, `${field}.id`, { pattern: DECISION_ID });
    if (id) decisionIds.push(id);
    requireEnum(errors, item.stage, `${field}.stage`, LINEAGE_STAGES);
    if (LINEAGE_STAGES.includes(item.stage)) decisionStages.push(item.stage);
    requireText(errors, item.question, `${field}.question`);
    requireText(errors, item.decision, `${field}.decision`);
    requireText(errors, item.rationale, `${field}.rationale`);
    requireArray(errors, item.alternativesRejected, `${field}.alternativesRejected`);
    requireArray(errors, item.evidenceRefs, `${field}.evidenceRefs`);
  }
  if (!unique(decisionIds)) issue(errors, 'requirementLineage.decisions', 'decision ids must be unique');
  if (!decisionStages.some((stage) => ['intake', 'framing'].includes(stage))) {
    issue(errors, 'requirementLineage.decisions', 'must include an intake or framing decision');
  }
  if (!decisionStages.some((stage) => ['architecture', 'implementation', 'validation', 'handoff'].includes(stage))) {
    issue(errors, 'requirementLineage.decisions', 'must include a downstream architecture, implementation, validation, or handoff decision');
  }

  const requirements = Array.isArray(lineage.requirements) ? lineage.requirements : [];
  if (!Array.isArray(lineage.requirements)) issue(errors, 'requirementLineage.requirements', 'must be an array');
  if (requirements.length === 0) issue(errors, 'requirementLineage.requirements', 'must contain at least one requirement mapping');
  const requirementIds = [];
  const knownDecisionIds = new Set(decisionIds);
  const knownCriterionIds = new Set(criteria.map((item) => clean(item?.id)).filter(Boolean));
  const knownValidationIds = new Set(validations.byId.keys());
  const referencedCriterionIds = new Set();
  const referencedValidationIds = new Set();
  const implementedPaths = [];
  const declaredScopePaths = Array.isArray(manifest.scope?.changedPaths)
    ? manifest.scope.changedPaths.filter(item => typeof item === 'string' && item)
    : [];

  for (const [index, item] of requirements.entries()) {
    const field = `requirementLineage.requirements[${index}]`;
    if (!object(item)) { issue(errors, field, 'must be an object'); continue; }
    requireKnownFields(errors, item, field, [
      'id', 'statement', 'disposition', 'decisionIds', 'changedPaths',
      'acceptanceCriterionIds', 'validationIds',
    ]);
    const id = requireText(errors, item.id, `${field}.id`, { pattern: REQUIREMENT_ID });
    if (id) requirementIds.push(id);
    requireText(errors, item.statement, `${field}.statement`);
    requireEnum(errors, item.disposition, `${field}.disposition`, LINEAGE_DISPOSITIONS);
    const mappedDecisionIds = requirePatternArray(errors, item.decisionIds, `${field}.decisionIds`, DECISION_ID, { nonEmpty: true });
    const changedPaths = requireArray(errors, item.changedPaths, `${field}.changedPaths`, { paths: true });
    const acceptanceCriterionIds = requirePatternArray(errors, item.acceptanceCriterionIds, `${field}.acceptanceCriterionIds`, CRITERION_ID, { nonEmpty: true });
    const validationIds = requirePatternArray(errors, item.validationIds, `${field}.validationIds`, ID, { nonEmpty: true });

    if (item.disposition === 'implemented' && changedPaths.length === 0) {
      issue(errors, `${field}.changedPaths`, 'implemented requirement must map at least one changed path');
    }
    for (const decisionId of mappedDecisionIds) {
      if (!knownDecisionIds.has(decisionId)) issue(errors, `${field}.decisionIds`, `references unknown decision id ${decisionId}`);
    }
    for (const criterionId of acceptanceCriterionIds) {
      referencedCriterionIds.add(criterionId);
      if (!knownCriterionIds.has(criterionId)) issue(errors, `${field}.acceptanceCriterionIds`, `references unknown acceptance criterion ${criterionId}`);
    }
    for (const validationId of validationIds) {
      referencedValidationIds.add(validationId);
      if (!knownValidationIds.has(validationId)) issue(errors, `${field}.validationIds`, `references unknown validation id ${validationId}`);
    }
    for (const changedPath of changedPaths) {
      if (item.disposition === 'implemented') implementedPaths.push(changedPath);
      if (!declaredScopePaths.some((scopePath) => pathClaimCovers(scopePath, changedPath) || pathClaimCovers(changedPath, scopePath))) {
        issue(errors, `${field}.changedPaths`, `path is not declared by scope.changedPaths: ${changedPath}`);
      }
    }
  }

  if (!unique(requirementIds)) issue(errors, 'requirementLineage.requirements', 'requirement ids must be unique');
  for (const scopePath of declaredScopePaths) {
    if (!implementedPaths.some((mappedPath) => pathClaimCovers(mappedPath, scopePath) || pathClaimCovers(scopePath, mappedPath))) {
      issue(errors, 'requirementLineage.requirements', `does not explain declared changed path ${scopePath}`);
    }
  }
  for (const criterionId of knownCriterionIds) {
    if (!referencedCriterionIds.has(criterionId)) {
      issue(errors, 'requirementLineage.requirements', `does not map acceptance criterion ${criterionId}`);
    }
  }
  for (const validationId of knownValidationIds) {
    if (!referencedValidationIds.has(validationId)) {
      issue(errors, 'requirementLineage.requirements', `does not map validation ${validationId}`);
    }
  }

  return { decisions: decisions.filter(object), requirements: requirements.filter(object) };
}

function validateLocal(manifest, errors) {
  const local = manifest.localAcceptance;
  if (!object(local)) { issue(errors, 'localAcceptance', 'must be an object'); return {}; }
  requireEnum(errors, local.status, 'localAcceptance.status', LOCAL_ACCEPTANCE_STATUSES);
  requireArray(errors, local.prerequisites, 'localAcceptance.prerequisites');
  for (const field of ['commands', 'successCriteria', 'mergeProcedure', 'postMergeChecks']) {
    requireArray(errors, local[field], `localAcceptance.${field}`, { nonEmpty: true });
  }
  requireArray(errors, local.evidenceRefs, 'localAcceptance.evidenceRefs');
  return local;
}

function validateScopeAndRisk(manifest, errors) {
  if (!object(manifest.scope)) issue(errors, 'scope', 'must be an object');
  else {
    requireText(errors, manifest.scope.summary, 'scope.summary');
    requireArray(errors, manifest.scope.included, 'scope.included', { nonEmpty: true });
    requireArray(errors, manifest.scope.excluded, 'scope.excluded');
    requireArray(errors, manifest.scope.changedPaths, 'scope.changedPaths', { nonEmpty: true, paths: true });
  }
  requireArray(errors, manifest.risks, 'risks');
  requireArray(errors, manifest.limitations, 'limitations');
  if (!object(manifest.rollback)) issue(errors, 'rollback', 'must be an object');
  else {
    requireText(errors, manifest.rollback.strategy, 'rollback.strategy');
    requireArray(errors, manifest.rollback.commands, 'rollback.commands', { nonEmpty: true });
  }
  if (!Array.isArray(manifest.artifacts)) issue(errors, 'artifacts', 'must be an array');
  else for (const [index, artifact] of manifest.artifacts.entries()) {
    const field = `artifacts[${index}]`;
    if (!object(artifact)) { issue(errors, field, 'must be an object'); continue; }
    const artifactPath = requireText(errors, artifact.path, `${field}.path`, { max: 1000 });
    if (artifactPath && !safePath(artifact.path)) issue(errors, `${field}.path`, 'must be repository-relative');
    requireText(errors, artifact.purpose, `${field}.purpose`, { max: 2000 });
    if (artifact.sha256 !== undefined && artifact.sha256 !== '') requireText(errors, artifact.sha256, `${field}.sha256`, { pattern: SHA256 });
  }
}

function validateReport(manifest, manifestPath, { criteria, validations, lineage }, errors) {
  const report = requireText(errors, manifest.report, 'report', { max: 300 });
  if (!report) return;
  if (!safePath(manifest.report) || /[/\\]/.test(report)) { issue(errors, 'report', 'must name a file in the same delivery bundle directory'); return; }
  const reportPath = path.join(path.dirname(manifestPath), report);
  let body;
  try { body = readDeliveryText(reportPath); }
  catch (error) { issue(errors, 'report', `cannot read report: ${error.message}`); return; }
  const headings = requiresLineage(manifest)
    ? [LINEAGE_REPORT_HEADING, ...REPORT_HEADINGS]
    : REPORT_HEADINGS;
  for (const heading of headings) if (!body.includes(heading)) issue(errors, 'report', `missing required heading: ${heading}`);
  if (requiresLineage(manifest)) {
    for (const item of lineage.decisions) {
      if (clean(item?.id) && !body.includes(item.id)) issue(errors, 'report', `does not mention decision ${item.id}`);
    }
    for (const item of lineage.requirements) {
      if (clean(item?.id) && !body.includes(item.id)) issue(errors, 'report', `does not mention requirement ${item.id}`);
    }
  }
  for (const item of criteria) if (clean(item?.id) && !body.includes(item.id)) issue(errors, 'report', `does not mention acceptance criterion ${item.id}`);
  for (const item of [...validations.executed, ...validations.deferred]) {
    if (clean(item?.id) && !body.includes(item.id)) issue(errors, 'report', `does not mention validation ${item.id}`);
  }
}

function deferredBeyondSourceAcceptance(criterion, validations) {
  if (criterion?.status !== 'deferred' || !criterion.validationIds?.length) return false;
  const records = criterion.validationIds.map((id) => validations.byId.get(id));
  return records.some((record) => record?.lane === 'deferred') && records.every((record) => (
    record?.lane === 'executed' ? record.result === 'pass' : (
      record?.lane === 'deferred' && record.blocking === false
      && ['stage-boundary', 'target-release', 'production-release'].includes(record.item.requiredBefore)
    )
  ));
}

function validateStatus(manifest, criteria, validations, local, errors, warnings) {
  const failing = validations.executed.filter((item) => ['fail', 'blocked'].includes(item.result));
  const blocking = validations.deferred.filter((item) => item.blocking === true);
  const laterCriteria = manifest.status === 'locally-accepted'
    ? criteria.filter((item) => deferredBeyondSourceAcceptance(item, validations)) : [];
  const unverified = criteria.filter((item) => item?.status !== 'verified' && !laterCriteria.includes(item));
  for (const item of laterCriteria) warnings.push({
    field: `acceptanceCriteria.${item.id}`,
    message: `${item.id} remains deferred to its explicit later validation gate; source acceptance does not prove runtime or product completion`,
  });
  if (['cloud-validated', 'locally-accepted'].includes(manifest.status) && failing.length) issue(errors, 'status', 'cannot claim validated or accepted while an executed validation failed or was blocked');
  if (['cloud-validated', 'locally-accepted'].includes(manifest.status) && blocking.length) issue(errors, 'status', 'cannot claim validated or accepted while blocking local validation is deferred');
  if (['cloud-validated', 'locally-accepted'].includes(manifest.status) && unverified.length) issue(errors, 'status', 'cannot claim validated or accepted while an acceptance criterion is not verified');
  if (manifest.status === 'local-validation-required' && !blocking.length && local.status !== 'pending') issue(errors, 'status', 'local-validation-required needs a blocking deferred validation or pending local acceptance');
  if (manifest.status === 'locally-accepted') {
    if (local.status !== 'pass') issue(errors, 'localAcceptance.status', 'must be pass for locally-accepted delivery');
    if (!(local.evidenceRefs || []).length) issue(errors, 'localAcceptance.evidenceRefs', 'must contain local acceptance evidence');
  }
  if (manifest.status === 'cloud-validated' && local.status === 'fail') issue(errors, 'localAcceptance.status', 'cannot be fail for cloud-validated delivery');
}

export function validateDeliveryManifest(manifest, options = {}) {
  const errors = [];
  const warnings = [];
  const manifestPath = path.resolve(options.manifestPath || 'manifest.json');
  if (!object(manifest)) return { ok: false, errors: [{ field: '$', message: 'manifest must be an object' }], warnings };
  if (!SUPPORTED_DELIVERY_SCHEMA_VERSIONS.includes(manifest.schemaVersion)) {
    issue(errors, 'schemaVersion', `must be one of: ${SUPPORTED_DELIVERY_SCHEMA_VERSIONS.join(', ')}`);
  }
  requireText(errors, manifest.changeId, 'changeId', { pattern: CHANGE_ID });
  requireText(errors, manifest.title, 'title', { max: 300 });
  requireText(errors, manifest.objective, 'objective');
  requireEnum(errors, manifest.changeType, 'changeType', CHANGE_TYPES);
  requireEnum(errors, manifest.status, 'status', DELIVERY_STATUSES);
  if (!object(manifest.source)) issue(errors, 'source', 'must be an object');
  else {
    requireEnum(errors, manifest.source.mode, 'source.mode', SOURCE_MODES);
    requireText(errors, manifest.source.baseRef, 'source.baseRef', { max: 300 });
    requireText(errors, manifest.source.baseCommit, 'source.baseCommit', { pattern: COMMIT });
    requireText(errors, manifest.source.headRef, 'source.headRef', { max: 300 });
    if (manifest.source.headCommit !== undefined) {
      requireText(errors, manifest.source.headCommit, 'source.headCommit', { pattern: COMMIT });
    }
    if (manifest.source.acceptanceOnlyPaths !== undefined) {
      requireArray(errors, manifest.source.acceptanceOnlyPaths, 'source.acceptanceOnlyPaths', { paths: true });
      if (manifest.source.headCommit === undefined) {
        issue(errors, 'source.acceptanceOnlyPaths', 'requires source.headCommit');
      }
    }
    requireText(errors, manifest.source.environment, 'source.environment', { max: 1000 });
  }
  validateScopeAndRisk(manifest, errors);
  const validations = validateValidations(manifest, errors);
  const criteria = validateCriteria(manifest, validations, errors);
  const lineage = validateRequirementLineage(manifest, criteria, validations, errors);
  const local = validateLocal(manifest, errors);
  const experience = validateExperienceDeclaration(manifest, manifestPath);
  errors.push(...experience.errors);
  warnings.push(...experience.warnings);
  validateReport(manifest, manifestPath, { criteria, validations, lineage }, errors);
  validateStatus(manifest, criteria, validations, local, errors, warnings);
  for (const field of ['createdAt', 'updatedAt']) {
    const value = manifest[field];
    const time = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) issue(errors, field, 'must be a valid YYYY-MM-DD date');
  }
  if (clean(manifest.updatedAt) < clean(manifest.createdAt)) issue(errors, 'updatedAt', 'must not precede createdAt');
  if (manifest.source?.mode === 'cloud' && manifest.status === 'draft' && !validations.deferred.some((item) => item.blocking)) warnings.push({ field: 'status', message: 'cloud draft has no explicit blocking local-validation item' });
  return {
    ok: errors.length === 0, errors, warnings,
    summary: {
      schemaVersion: manifest.schemaVersion,
      changeId: manifest.changeId, status: manifest.status,
      decisions: lineage.decisions.length, requirements: lineage.requirements.length,
      acceptanceCriteria: criteria.length, executedValidations: validations.executed.length,
      deferredValidations: validations.deferred.length,
      blockingDeferred: validations.deferred.filter((item) => item.blocking).length,
      experienceOutcome: experience.outcome || 'undeclared',
      experienceLessons: experience.lessons,
    },
  };
}

export function validateDeliveryManifestFile(manifestPath) {
  const resolved = path.resolve(manifestPath);
  const parsed = readJson(resolved);
  if (parsed.error) return { path: resolved, ok: false, errors: [{ field: '$', message: `cannot read manifest: ${parsed.error}` }], warnings: [] };
  return { path: resolved, ...validateDeliveryManifest(parsed.value, { manifestPath: resolved }) };
}

export function pathClaimCovers(claim, changedPath, { literalActual = false } = {}) {
  const declared = (typeof claim === 'string' ? claim : '').replaceAll('\\', '/').replace(/^\.\/+/, '');
  const actual = typeof changedPath !== 'string' ? '' : literalActual ? changedPath : changedPath.replaceAll('\\', '/').replace(/^\.\/+/, '');
  return declared === actual || (declared.endsWith('/**') && actual.startsWith(declared.slice(0, -2)));
}
