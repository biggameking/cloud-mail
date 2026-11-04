#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { validateJsonSchema } from './devrules-lib/json-schema-subset.mjs';
import { validateSeoPaidReadAction } from './devrules-lib/seo-paid-read-audit.mjs';
import { validateSeoSubmissionActions } from './devrules-lib/seo-submission-audit.mjs';

const SEO_EXECUTION_SCHEMA = JSON.parse(readFileSync(
  new URL('../templates/seo/seo-execution-record.schema.json', import.meta.url),
  'utf8',
));
const RECORD_STATUSES = new Set(['planned', 'running', 'partial', 'complete', 'blocked']);
const RUN_STATES = new Set(['queued', 'running', 'completed', 'partial', 'failed', 'blocked', 'not_applicable']);
const EFFECTS = new Set(['read', 'local_write', 'external_mutation']);
const PLACEHOLDER = /^(?:todo|tbd|pending|unknown|fill[ -]?me|<.+>)$/i;

function parseArgs(argv) {
  const options = { json: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--record') options.record = argv[++index];
    else if (arg.startsWith('--record=')) options.record = arg.slice('--record='.length);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value) {
  return typeof value === 'string' && value.trim().length > 0 && !PLACEHOLDER.test(value.trim());
}

function timestamp(value) {
  return text(value) && Number.isFinite(Date.parse(value));
}

function issue(code, field, message) {
  return { code, field, message };
}

function requireText(value, field, errors) {
  if (!text(value)) errors.push(issue('REQUIRED_TEXT', field, `${field} must contain a concrete value.`));
}

function requireArray(value, field, errors, { nonEmpty = false } = {}) {
  if (!Array.isArray(value) || nonEmpty && value.length === 0) {
    errors.push(issue('REQUIRED_ARRAY', field, `${field} must be ${nonEmpty ? 'a non-empty' : 'an'} array.`));
    return false;
  }
  return true;
}

function requireTextArray(value, field, errors, options = {}) {
  if (!requireArray(value, field, errors, options)) return false;
  if (value.some((entry) => !text(entry))) {
    errors.push(issue('TEXT_ARRAY', field, `${field} must contain concrete text values.`));
    return false;
  }
  return true;
}

function uniqueIds(items, field, errors) {
  const seen = new Set();
  for (let index = 0; index < items.length; index += 1) {
    const id = items[index]?.id;
    requireText(id, `${field}[${index}].id`, errors);
    if (!text(id)) continue;
    if (seen.has(id)) errors.push(issue('DUPLICATE_ID', `${field}[${index}].id`, `${field} IDs must be unique.`));
    seen.add(id);
  }
  return seen;
}

function validateProject(record, errors) {
  if (!isObject(record.project)) {
    errors.push(issue('PROJECT_OBJECT', 'project', 'project must be an object.'));
    return;
  }
  for (const field of ['id', 'candidateId']) requireText(record.project[field], `project.${field}`, errors);
  for (const field of ['origins', 'markets', 'languages', 'pageFamilies']) {
    requireTextArray(record.project[field], `project.${field}`, errors, { nonEmpty: true });
  }
}

function validateCapabilities(record, errors) {
  if (!requireArray(record.capabilities, 'capabilities', errors, { nonEmpty: true })) return new Map();
  uniqueIds(record.capabilities, 'capabilities', errors);
  const capabilities = new Map();
  record.capabilities.forEach((capability, index) => {
    const field = `capabilities[${index}]`;
    if (text(capability?.id)) capabilities.set(capability.id, capability);
    requireText(capability?.provider, `${field}.provider`, errors);
    if (!['crawl_render', 'engine_inspection', 'query_rank_backlink', 'product_analytics', 'generative_observation', 'other'].includes(capability?.kind)) {
      errors.push(issue('CAPABILITY_KIND', `${field}.kind`, 'capability kind is invalid.'));
    }
    if (!EFFECTS.has(capability?.effect)) errors.push(issue('CAPABILITY_EFFECT', `${field}.effect`, 'effect must be read, local_write, or external_mutation.'));
    if (!isObject(capability?.annotations)) {
      errors.push(issue('CAPABILITY_ANNOTATIONS', `${field}.annotations`, 'annotations must declare readOnly, destructive, openWorld, and paid.'));
    } else {
      for (const key of ['readOnly', 'destructive', 'openWorld', 'paid']) {
        if (typeof capability.annotations[key] !== 'boolean') errors.push(issue('CAPABILITY_ANNOTATION', `${field}.annotations.${key}`, `${key} must be true or false.`));
      }
      if (capability.effect === 'read' && capability.annotations.readOnly !== true) errors.push(issue('CAPABILITY_READ_ONLY', field, 'A read capability must declare readOnly=true.'));
      if (capability.effect !== 'read' && capability.annotations.readOnly === true) errors.push(issue('CAPABILITY_READ_ONLY', field, 'A writing capability cannot declare readOnly=true.'));
      if (capability.annotations.destructive === true && capability.effect !== 'external_mutation') errors.push(issue('CAPABILITY_DESTRUCTIVE', field, 'A destructive capability must declare external_mutation effect.'));
    }
    if (!['unchecked', 'available', 'unavailable', 'not_applicable'].includes(capability?.connectionStatus)) {
      errors.push(issue('CONNECTION_STATUS', `${field}.connectionStatus`, 'connectionStatus is invalid.'));
    }
    if (!requireTextArray(capability?.outputModes, `${field}.outputModes`, errors, { nonEmpty: true })
      || !capability.outputModes.includes('structured')
      || !capability.outputModes.includes('human')) {
      errors.push(issue('CAPABILITY_OUTPUT', `${field}.outputModes`, 'Every selected capability must provide structured and human output modes; deep_link is optional.'));
    }
    if (capability?.outputModes?.some((mode) => !['structured', 'human', 'deep_link'].includes(mode))) {
      errors.push(issue('CAPABILITY_OUTPUT', `${field}.outputModes`, 'outputModes contains an unsupported mode.'));
    }
    requireTextArray(capability?.limitations, `${field}.limitations`, errors);
  });
  return capabilities;
}

function validateEvidence(record, errors, warnings) {
  if (!requireArray(record.evidence, 'evidence', errors)) return new Map();
  uniqueIds(record.evidence, 'evidence', errors);
  const evidenceById = new Map();
  record.evidence.forEach((evidence, index) => {
    const field = `evidence[${index}]`;
    if (text(evidence?.id)) evidenceById.set(evidence.id, evidence);
    if (!Number.isInteger(evidence?.tier) || evidence.tier < 1 || evidence.tier > 5) {
      errors.push(issue('EVIDENCE_TIER', `${field}.tier`, 'tier must be an integer from 1 through 5.'));
    }
    if (!['fact', 'inference', 'estimate', 'unavailable'].includes(evidence?.kind)) {
      errors.push(issue('EVIDENCE_KIND', `${field}.kind`, 'kind is invalid.'));
    }
    for (const key of ['source', 'surface', 'market', 'language', 'window', 'artifactRef', 'observation', 'coverage']) {
      requireText(evidence?.[key], `${field}.${key}`, errors);
    }
    if (!timestamp(evidence?.checkedAt)) errors.push(issue('TIMESTAMP', `${field}.checkedAt`, 'checkedAt must be an ISO-compatible timestamp.'));
    requireTextArray(evidence?.limitations, `${field}.limitations`, errors);
    if ((evidence?.tier >= 4 || evidence?.kind !== 'fact') && evidence?.limitations?.length === 0) {
      errors.push(issue('EVIDENCE_LIMITATION', `${field}.limitations`, 'Estimates, inferences, unavailable evidence, and tiers 4-5 require a limitation.'));
    }
  });
  if (['running', 'partial', 'complete'].includes(record.status)
    && Array.isArray(record.evidence)
    && !record.evidence.some(({ tier }) => tier <= 3)) {
    warnings.push(issue('FIRST_PARTY_EVIDENCE', 'evidence', 'No tier 1-3 engine, product, or repository evidence is recorded.'));
  }
  return evidenceById;
}

function validateThresholds(record, errors) {
  if (!requireArray(record.thresholds, 'thresholds', errors)) return;
  uniqueIds(record.thresholds, 'thresholds', errors);
  record.thresholds.forEach((threshold, index) => {
    const field = `thresholds[${index}]`;
    requireText(threshold?.metric, `${field}.metric`, errors);
    if (threshold?.value === null || !['string', 'number', 'boolean'].includes(typeof threshold?.value)) {
      errors.push(issue('THRESHOLD_VALUE', `${field}.value`, 'value must be a concrete string, number, or boolean.'));
    }
    requireText(threshold?.sourceRef, `${field}.sourceRef`, errors);
    if (!timestamp(threshold?.checkedAt)) errors.push(issue('TIMESTAMP', `${field}.checkedAt`, 'checkedAt must be an ISO-compatible timestamp.'));
    if (!['official_requirement', 'project_budget', 'provider_default'].includes(threshold?.sourceType)) {
      errors.push(issue('THRESHOLD_SOURCE', `${field}.sourceType`, 'sourceType is invalid.'));
    }
    if (!['diagnostic', 'gate'].includes(threshold?.enforcement)) {
      errors.push(issue('THRESHOLD_ENFORCEMENT', `${field}.enforcement`, 'enforcement must be diagnostic or gate.'));
    }
    if (threshold?.sourceType === 'provider_default' && threshold?.enforcement === 'gate') {
      errors.push(issue('PROVIDER_DEFAULT_GATE', field, 'A provider default cannot be promoted to a universal gate.'));
    }
  });
}

function validateRuns(record, capabilities, errors) {
  if (!requireArray(record.auditRuns, 'auditRuns', errors)) return new Map();
  uniqueIds(record.auditRuns, 'auditRuns', errors);
  const runs = new Map();
  record.auditRuns.forEach((run, index) => {
    const field = `auditRuns[${index}]`;
    if (text(run?.id)) runs.set(run.id, run);
    const capability = capabilities.get(run?.capabilityId);
    if (!capability) errors.push(issue('UNKNOWN_CAPABILITY', `${field}.capabilityId`, 'capabilityId must reference capabilities.'));
    requireText(run?.reconciliationKey, `${field}.reconciliationKey`, errors);
    if (!['resume_local', 'manual_review', 'no_replay'].includes(run?.retryPolicy)) errors.push(issue('RETRY_POLICY', `${field}.retryPolicy`, 'retryPolicy must be resume_local, manual_review, or no_replay.'));
    if ((capability?.annotations?.paid === true || capability?.effect === 'external_mutation') && run?.retryPolicy === 'resume_local') {
      errors.push(issue('PAID_REPLAY', `${field}.retryPolicy`, 'Paid or externally mutating capabilities cannot use automatic local resume; reconcile then use manual_review or no_replay.'));
    }
    if (!RUN_STATES.has(run?.state)) errors.push(issue('RUN_STATE', `${field}.state`, 'audit run state is invalid.'));
    for (const key of ['origin', 'scope']) requireText(run?.[key], `${field}.${key}`, errors);
    if (!Number.isInteger(run?.pageBudget) || run.pageBudget < 1) errors.push(issue('PAGE_BUDGET', `${field}.pageBudget`, 'pageBudget must be a positive integer.'));
    requireArray(run?.phases, `${field}.phases`, errors);
    requireTextArray(run?.limitations, `${field}.limitations`, errors);
    const completed = run?.phases?.filter(({ state }) => state === 'completed') || [];
    if (completed.some(({ artifactRef }) => !text(artifactRef))) {
      errors.push(issue('PHASE_ARTIFACT', `${field}.phases`, 'Every completed phase must preserve an artifactRef.'));
    }
    if (run?.state === 'partial') {
      if (completed.length === 0) errors.push(issue('PARTIAL_RESULTS', field, 'A partial run must preserve at least one completed phase.'));
      if (run?.limitations?.length === 0 || !text(run?.resumeDecision)) errors.push(issue('PARTIAL_RECOVERY', field, 'A partial run requires limitations and a resumeDecision.'));
    }
    const startedAt = timestamp(run?.startedAt) ? Date.parse(run.startedAt) : null;
    const endedAt = timestamp(run?.endedAt) ? Date.parse(run.endedAt) : null;
    if (run?.state === 'queued') {
      if (run?.startedAt || run?.endedAt) errors.push(issue('RUN_TIMELINE', field, 'A queued run cannot have start or end timestamps.'));
    } else if (run?.state === 'running') {
      if (startedAt === null || run?.endedAt) errors.push(issue('RUN_TIMELINE', field, 'A running run requires startedAt and no endedAt.'));
    } else if (run?.state !== 'not_applicable') {
      if (startedAt === null || endedAt === null || endedAt < startedAt) errors.push(issue('RUN_TIMELINE', field, 'A terminal run requires ordered startedAt and endedAt timestamps.'));
    }
    if (['failed', 'blocked'].includes(run?.state) && !isObject(run?.failure)) {
      errors.push(issue('RUN_FAILURE', `${field}.failure`, 'Failed or blocked runs require a classified failure.'));
    }
    if (run?.state === 'completed' && run?.failure !== null) errors.push(issue('COMPLETED_RUN_FAILURE', `${field}.failure`, 'A completed run cannot retain a failure classification.'));
    if (run?.state === 'partial' && run?.phases?.some(({ state }) => ['failed', 'blocked'].includes(state)) && !isObject(run?.failure)) {
      errors.push(issue('PARTIAL_FAILURE', `${field}.failure`, 'A partial run with a failed or blocked phase requires a classified failure.'));
    }
    if (run?.state === 'completed' && run?.phases?.some(({ state }) => ['queued', 'running', 'failed', 'blocked'].includes(state))) {
      errors.push(issue('COMPLETED_RUN_PHASE', `${field}.phases`, 'A completed run cannot contain unfinished or failed phases.'));
    }
  });
  return runs;
}

function validateIssues(record, runs, evidenceById, errors) {
  if (!requireArray(record.issues, 'issues', errors)) return;
  uniqueIds(record.issues, 'issues', errors);
  record.issues.forEach((finding, index) => {
    const field = `issues[${index}]`;
    const run = runs.get(finding?.runId);
    if (!run) errors.push(issue('UNKNOWN_RUN', `${field}.runId`, 'runId must reference auditRuns.'));
    if (!['open', 'fixed', 'unverified', 'not_applicable'].includes(finding?.status)) errors.push(issue('ISSUE_STATUS', `${field}.status`, 'issue status is invalid.'));
    for (const key of ['assessment', 'action', 'owner']) requireText(finding?.[key], `${field}.${key}`, errors);
    requireTextArray(finding?.affectedUrls, `${field}.affectedUrls`, errors, { nonEmpty: true });
    if (requireTextArray(finding?.evidenceRefs, `${field}.evidenceRefs`, errors, { nonEmpty: true })) {
      for (const reference of finding.evidenceRefs) {
        if (!evidenceById.has(reference)) errors.push(issue('UNKNOWN_EVIDENCE', `${field}.evidenceRefs`, `Unknown evidence reference: ${reference}.`));
      }
    }
    if (run && ['failed', 'blocked'].includes(run.state) && finding?.status !== 'unverified') {
      errors.push(issue('ACCESS_IS_NOT_FINDING', field, 'An issue from a failed or blocked run must remain unverified.'));
    }
  });
}

function validateGeo(record, evidenceById, errors) {
  if (!requireArray(record.geoObservations, 'geoObservations', errors)) return;
  uniqueIds(record.geoObservations, 'geoObservations', errors);
  record.geoObservations.forEach((observation, index) => {
    const field = `geoObservations[${index}]`;
    for (const key of ['promptId', 'userJob', 'prompt', 'market', 'language', 'surface', 'model', 'modelVersion']) {
      requireText(observation?.[key], `${field}.${key}`, errors);
    }
    if (!timestamp(observation?.checkedAt)) errors.push(issue('TIMESTAMP', `${field}.checkedAt`, 'checkedAt must be an ISO-compatible timestamp.'));
    if (typeof observation?.brandMention !== 'boolean') errors.push(issue('BRAND_MENTION', `${field}.brandMention`, 'brandMention must be true or false.'));
    for (const key of ['citations', 'supportedFacts', 'unsupportedFacts', 'limitations']) requireTextArray(observation?.[key], `${field}.${key}`, errors);
    if (!evidenceById.has(observation?.evidenceRef)) errors.push(issue('UNKNOWN_EVIDENCE', `${field}.evidenceRef`, 'evidenceRef must reference evidence.'));
    if (!text(observation?.comparisonKey)) errors.push(issue('COMPARISON_KEY', `${field}.comparisonKey`, 'comparisonKey must bind stable prompt/model/surface/market/language inputs.'));
  });
}

function validateOpportunityJoins(record, evidenceById, errors) {
  if (!requireArray(record.opportunityJoins, 'opportunityJoins', errors)) return;
  uniqueIds(record.opportunityJoins, 'opportunityJoins', errors);
  record.opportunityJoins.forEach((join, index) => {
    const field = `opportunityJoins[${index}]`;
    for (const key of ['canonicalNormalization', 'timezone', 'attribution']) requireText(join?.[key], `${field}.${key}`, errors);
    for (const key of ['searchEvidenceRefs', 'productEvidenceRefs']) {
      if (requireTextArray(join?.[key], `${field}.${key}`, errors, { nonEmpty: true })) {
        for (const reference of join[key]) {
          if (!evidenceById.has(reference)) errors.push(issue('UNKNOWN_EVIDENCE', `${field}.${key}`, `Unknown evidence reference: ${reference}.`));
        }
      }
    }
    if (join?.searchEvidenceRefs?.length > 0 && !join.searchEvidenceRefs.some((reference) => evidenceById.get(reference)?.tier === 1)) {
      errors.push(issue('JOIN_SEARCH_TIER', `${field}.searchEvidenceRefs`, 'A first-party opportunity join requires at least one tier 1 official engine/property source.'));
    }
    if (join?.productEvidenceRefs?.length > 0 && !join.productEvidenceRefs.some((reference) => evidenceById.get(reference)?.tier === 2)) {
      errors.push(issue('JOIN_PRODUCT_TIER', `${field}.productEvidenceRefs`, 'A first-party opportunity join requires at least one tier 2 product-owned analytics source.'));
    }
    for (const key of ['matchedRows', 'unmatchedRows']) {
      if (!Number.isInteger(join?.[key]) || join[key] < 0) errors.push(issue('JOIN_ROW_COUNT', `${field}.${key}`, `${key} must be a non-negative integer.`));
    }
    requireTextArray(join?.limitations, `${field}.limitations`, errors);
    if (join?.unmatchedRows > 0 && join?.limitations?.length === 0) {
      errors.push(issue('UNMATCHED_JOIN_LIMITATION', `${field}.limitations`, 'Unmatched rows require a coverage or normalization limitation.'));
    }
  });
}

function validateActions(record, capabilities, evidenceById, errors) {
  if (!requireArray(record.externalActions, 'externalActions', errors)) return;
  uniqueIds(record.externalActions, 'externalActions', errors);
  record.externalActions.forEach((action, index) => {
    const field = `externalActions[${index}]`;
    const capability = capabilities.get(action?.capabilityId);
    if (!capability) errors.push(issue('UNKNOWN_CAPABILITY', `${field}.capabilityId`, 'capabilityId must reference capabilities.'));
    requireText(action?.target, `${field}.target`, errors);
    if (!['paid_read', 'submission', 'provider_write', 'product_mutation'].includes(action?.effect)) errors.push(issue('ACTION_EFFECT', `${field}.effect`, 'action effect is invalid.'));
    if (!['planned', 'approved', 'executed', 'failed', 'cancelled'].includes(action?.status)) errors.push(issue('ACTION_STATUS', `${field}.status`, 'action status is invalid.'));
    if (!['not_required', 'pending', 'approved', 'denied'].includes(action?.authorityStatus)) errors.push(issue('ACTION_AUTHORITY_STATUS', `${field}.authorityStatus`, 'authorityStatus is invalid.'));
    if (typeof action?.estimatedCost !== 'number' || action.estimatedCost < 0) errors.push(issue('ACTION_COST', `${field}.estimatedCost`, 'estimatedCost must be a non-negative number.'));
    if (action?.estimatedCost > 0) requireText(action?.currency, `${field}.currency`, errors);
    if ((action?.approvedCostCeiling > 0 || action?.actualCost > 0)) requireText(action?.currency, `${field}.currency`, errors);
    if (action?.status === 'executed' && action?.effect !== 'paid_read') {
      if (action.authorityStatus !== 'approved') errors.push(issue('ACTION_AUTHORITY', `${field}.authorityStatus`, 'Executed external or paid actions require approved authority.'));
      requireText(action?.idempotencyKey, `${field}.idempotencyKey`, errors);
      if (!evidenceById.has(action?.evidenceRef)) errors.push(issue('UNKNOWN_EVIDENCE', `${field}.evidenceRef`, 'Executed actions require an evidence reference.'));
    }
    if (action?.status === 'approved' && action?.effect !== 'paid_read' && action?.authorityStatus !== 'approved') errors.push(issue('ACTION_AUTHORITY', `${field}.authorityStatus`, 'An approved action requires approved authority.'));
    if (action?.effect === 'paid_read' && capability?.annotations?.paid !== true) errors.push(issue('ACTION_CAPABILITY', field, 'A paid_read action must reference a paid capability.'));
    if (['submission', 'provider_write', 'product_mutation'].includes(action?.effect) && capability?.effect !== 'external_mutation') errors.push(issue('ACTION_CAPABILITY', field, 'A mutating action must reference an external_mutation capability.'));
    errors.push(...validateSeoPaidReadAction(action, { field, evidenceById }));
  });
  errors.push(...validateSeoSubmissionActions(record.externalActions, evidenceById));
}

function validateAcceptance(record, evidenceById, errors) {
  if (!requireArray(record.acceptance, 'acceptance', errors)) return;
  uniqueIds(record.acceptance, 'acceptance', errors);
  record.acceptance.forEach((check, index) => {
    const field = `acceptance[${index}]`;
    if (!['pass', 'fail', 'blocked', 'not_applicable'].includes(check?.status)) errors.push(issue('ACCEPTANCE_STATUS', `${field}.status`, 'acceptance status is invalid.'));
    if (requireTextArray(check?.evidenceRefs, `${field}.evidenceRefs`, errors)) {
      for (const reference of check.evidenceRefs) {
        if (!evidenceById.has(reference)) errors.push(issue('UNKNOWN_EVIDENCE', `${field}.evidenceRefs`, `Unknown evidence reference: ${reference}.`));
      }
    }
    if (check?.status === 'pass' && check?.evidenceRefs?.length === 0) errors.push(issue('ACCEPTANCE_EVIDENCE', `${field}.evidenceRefs`, 'A passing acceptance check requires evidence.'));
    if (['blocked', 'not_applicable'].includes(check?.status)) requireText(check?.limitation, `${field}.limitation`, errors);
  });
}

export function validateSeoExecutionRecord(record) {
  const errors = [];
  const warnings = [];
  if (!isObject(record)) return { valid: false, errors: [issue('RECORD_OBJECT', '$', 'The record must be a JSON object.')], warnings };
  errors.push(...validateJsonSchema(record, SEO_EXECUTION_SCHEMA));
  if (record.schemaVersion !== 1) errors.push(issue('SCHEMA_VERSION', 'schemaVersion', 'schemaVersion must be 1.'));
  if (record.recordType !== 'seo-execution-record') errors.push(issue('RECORD_TYPE', 'recordType', 'recordType must be seo-execution-record.'));
  requireText(record.recordId, 'recordId', errors);
  if (!RECORD_STATUSES.has(record.status)) errors.push(issue('RECORD_STATUS', 'status', 'record status is invalid.'));
  if (!timestamp(record.updatedAt)) errors.push(issue('TIMESTAMP', 'updatedAt', 'updatedAt must be an ISO-compatible timestamp.'));
  requireTextArray(record.limitations, 'limitations', errors);
  validateProject(record, errors);
  const capabilities = validateCapabilities(record, errors);
  const evidenceById = validateEvidence(record, errors, warnings);
  validateThresholds(record, errors);
  const runs = validateRuns(record, capabilities, errors);
  validateIssues(record, runs, evidenceById, errors);
  validateOpportunityJoins(record, evidenceById, errors);
  validateGeo(record, evidenceById, errors);
  validateActions(record, capabilities, evidenceById, errors);
  validateAcceptance(record, evidenceById, errors);
  const updatedAt = timestamp(record.updatedAt) ? Date.parse(record.updatedAt) : null;
  const observedTimes = [
    ...(Array.isArray(record.evidence) ? record.evidence : []).map(({ checkedAt }) => checkedAt),
    ...(Array.isArray(record.geoObservations) ? record.geoObservations : []).map(({ checkedAt }) => checkedAt),
    ...(Array.isArray(record.auditRuns) ? record.auditRuns : []).flatMap(({ startedAt, endedAt }) => [startedAt, endedAt]),
    ...(Array.isArray(record.externalActions) ? record.externalActions : []).flatMap((action) => [
      action?.performedAt,
      action?.costEstimateCheckedAt,
      action?.costReconciledAt,
      action?.placementQuality?.checkedAt,
      action?.publicPlacement?.checkedAt,
      ...(Array.isArray(action?.reconciliation?.checks) ? action.reconciliation.checks.map(({ checkedAt }) => checkedAt) : []),
    ]),
  ].filter(timestamp).map(Date.parse);
  if (updatedAt !== null && observedTimes.some((value) => value > updatedAt)) errors.push(issue('UPDATED_AT_ORDER', 'updatedAt', 'updatedAt cannot precede recorded evidence, observations, or run timestamps.'));
  if (record.status === 'partial' && !record.auditRuns?.some?.(({ state }) => state === 'partial')) errors.push(issue('PARTIAL_RECORD', 'status', 'A partial record requires at least one partial audit run.'));
  if (record.status === 'blocked' && !record.auditRuns?.some?.(({ state }) => state === 'blocked')) errors.push(issue('BLOCKED_RECORD', 'status', 'A blocked record requires at least one blocked audit run.'));
  if (record.status === 'complete') {
    if (record.auditRuns?.some?.(({ state }) => !['completed', 'not_applicable'].includes(state))) errors.push(issue('COMPLETE_WITH_INCOMPLETE_RUN', 'auditRuns', 'A complete record can contain only completed or not_applicable runs.'));
    if (!Array.isArray(record.acceptance) || record.acceptance.length === 0 || record.acceptance.some(({ status }) => !['pass', 'not_applicable'].includes(status))) errors.push(issue('COMPLETE_ACCEPTANCE', 'acceptance', 'A complete record requires passing or justified N/A acceptance checks.'));
    if (!record.evidence?.some?.(({ tier }) => tier <= 3)) errors.push(issue('FIRST_PARTY_REQUIRED', 'evidence', 'A complete record requires tier 1-3 engine, product, or repository evidence.'));
    if (record.externalActions?.some?.(({ effect, outcomeStatus }) => effect === 'submission' && ['pending_verification', 'outcome_unknown'].includes(outcomeStatus))) {
      errors.push(issue('COMPLETE_WITH_UNRESOLVED_ACTION', 'externalActions', 'A complete record cannot retain a pending-verification or unknown submission outcome.'));
    }
    if (record.externalActions?.some?.(({ effect, status, costReconciliation }) => (
      effect === 'paid_read' && ['executed', 'failed'].includes(status) && ['pending', 'unavailable'].includes(costReconciliation)
    ))) {
      errors.push(issue('COMPLETE_WITH_UNRECONCILED_COST', 'externalActions', 'A complete record cannot retain an unresolved paid-read cost.'));
    }
  }
  return {
    valid: errors.length === 0,
    status: record.status || null,
    counts: {
      capabilities: Array.isArray(record.capabilities) ? record.capabilities.length : 0,
      evidence: Array.isArray(record.evidence) ? record.evidence.length : 0,
      auditRuns: Array.isArray(record.auditRuns) ? record.auditRuns.length : 0,
      issues: Array.isArray(record.issues) ? record.issues.length : 0,
      geoObservations: Array.isArray(record.geoObservations) ? record.geoObservations.length : 0,
      externalActions: Array.isArray(record.externalActions) ? record.externalActions.length : 0,
    },
    errors,
    warnings,
  };
}

function printHelp() {
  console.log(`SEO/AEO/GEO execution record audit (read-only)

Usage:
  node devrules/scripts/seo-execution-audit.mjs --record <record.json> [--json]

The command validates provider-neutral execution state, evidence references,
partial-result preservation, threshold authority, external-action authority,
paid-read estimate/ceiling/charge reconciliation, and quality-gated submission
outcomes and reconciliation.
It never crawls a site, calls a provider, spends credits, or writes files.

Exit codes:
  0  Record passes.
  1  Record is valid JSON but has audit findings.
  2  CLI, file, or JSON parsing error.`);
}

function printHuman(result, recordPath) {
  console.log(`[seo-execution-audit] ${result.valid ? 'PASS' : 'FAIL'} record=${recordPath} status=${result.status || 'invalid'}`);
  for (const warning of result.warnings) console.log(`WARN ${warning.code} ${warning.field}: ${warning.message}`);
  for (const error of result.errors) console.log(`ERROR ${error.code} ${error.field}: ${error.message}`);
  console.log(`summary errors=${result.errors.length} warnings=${result.warnings.length}`);
}

async function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) return printHelp();
    if (!options.record) throw new Error('--record is required.');
    const recordPath = path.resolve(options.record);
    let record;
    try {
      record = JSON.parse(await fs.readFile(recordPath, 'utf8'));
    } catch (error) {
      throw new Error(`Cannot read valid JSON from ${recordPath}: ${error.message}`);
    }
    const result = validateSeoExecutionRecord(record);
    if (options.json) console.log(JSON.stringify({ record: recordPath, ...result }, null, 2));
    else printHuman(result, recordPath);
    if (!result.valid) process.exitCode = 1;
  } catch (error) {
    console.error(`[seo-execution-audit] ${error.message}`);
    process.exitCode = 2;
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (invokedPath === import.meta.url) await main();
