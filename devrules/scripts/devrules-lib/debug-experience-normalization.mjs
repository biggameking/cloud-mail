import path from 'node:path';

import {
  assertNoKnownSecrets,
  redactRetrospectiveText,
  stableRef,
} from './retrospective-privacy.mjs';

export const DEBUG_SCHEMA_VERSION = 2;
export const DEBUG_SUPPORTED_SCHEMA_VERSIONS = new Set([1, DEBUG_SCHEMA_VERSION]);
export const DEBUG_CASE_STATES = new Set(['open', 'investigating', 'resolved', 'superseded']);
export const DEBUG_CAUSAL_STATES = new Set(['unresolved', 'probable', 'confirmed', 'refuted']);
export const DEBUG_ATTEMPT_OUTCOMES = new Set(['failed', 'partial', 'succeeded', 'inconclusive']);
export const DEBUG_CAUSAL_DISPOSITIONS = new Set(['supports', 'refutes', 'inconclusive']);
export const DEBUG_SCOPE_CLASSIFICATIONS = new Set(['local', 'structural', 'undetermined']);
export const DEBUG_BASELINE_STATUSES = new Set(['reproduced', 'not-reproduced', 'blocked', 'inconclusive']);
export const DEBUG_RESOLUTION_DISPOSITIONS = new Set(['unresolved', 'fixed', 'contained', 'workaround']);
export const DEBUG_VERIFICATION_OUTCOMES = new Set(['not-run', 'pass', 'fail', 'inconclusive']);
export const DEBUG_ORACLE_KINDS = new Set(['test', 'command', 'interaction', 'observation']);
export const DEBUG_DIAGNOSTIC_STAGES = new Set(['D1', 'D2']);
export const DEBUG_DIAGNOSTIC_OUTCOMES = new Set(['supported', 'refuted', 'inconclusive']);
export const DEBUG_DIAGNOSTIC_REQUIRED_EXCLUSIONS = Object.freeze([
  'parent-transcript',
  'prior-hypotheses',
  'failed-patch-history',
  'debug-cases',
  'ambient-extensions',
  'prior-stage-conclusions',
]);

const CASE_ID = /^DBG-\d{8}-[A-Z0-9]{6,12}$/;
const PROBLEM_FINGERPRINT = /^problem-[a-f0-9]{12,64}$/;
const ORACLE_ID = /^oracle-[a-f0-9]{12,64}$/;
const DIAGNOSTIC_RUN_ID = /^CDR-(?:D1|D2)-[A-Z0-9]{3,12}$/;
const SHA256_REF = /^sha256-[a-f0-9]{64}$/;
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

function text(value, label, { required = false, max = 1200 } = {}) {
  const normalized = String(value ?? '').replaceAll('\0', '').trim();
  if (required && !normalized) throw new Error(`${label} is required`);
  if (normalized.length > max) throw new Error(`${label} must be at most ${max} characters`);
  return normalized;
}
function stringArray(value, label, { maxItems = 40, maxChars = 600 } = {}) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  if (value.length > maxItems) throw new Error(`${label} must contain at most ${maxItems} items`);
  return [...new Set(value.map((item, index) => text(item, `${label}[${index}]`, { required: true, max: maxChars })))];
}

function iso(value, label, fallback = '') {
  const normalized = text(value || fallback, label, { required: true, max: 40 });
  if (!ISO_DATE_TIME.test(normalized) || !Number.isFinite(Date.parse(normalized))) {
    throw new Error(`${label} must be an ISO UTC timestamp`);
  }
  return normalized;
}

function relativeRef(value, label) {
  const normalized = text(value, label, { required: true, max: 500 }).replaceAll('\\', '/');
  if (path.posix.isAbsolute(normalized) || /^[A-Za-z]:\//.test(normalized)) {
    throw new Error(`${label} must be repository-relative or opaque`);
  }
  if (normalized.split('/').includes('..')) throw new Error(`${label} must not escape the repository`);
  return normalized;
}

function normalizeEnvironment(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('environment must be an object');
  const versions = value.versions ?? {};
  if (!versions || typeof versions !== 'object' || Array.isArray(versions)) throw new Error('environment.versions must be an object');
  const normalizedVersions = {};
  for (const [key, item] of Object.entries(versions)) {
    normalizedVersions[text(key, 'environment version key', { required: true, max: 80 })]
      = text(item, `environment.versions.${key}`, { required: true, max: 160 });
  }
  return {
    platform: text(value.platform, 'environment.platform', { max: 80 }),
    stack: stringArray(value.stack, 'environment.stack', { maxItems: 20, maxChars: 80 }),
    tools: stringArray(value.tools, 'environment.tools', { maxItems: 20, maxChars: 80 }),
    versions: normalizedVersions,
    tags: stringArray(value.tags, 'environment.tags', { maxItems: 30, maxChars: 80 }),
  };
}

function normalizeReproduction(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('reproduction must be an object');
  return {
    steps: stringArray(value.steps, 'reproduction.steps', { maxItems: 30, maxChars: 600 }),
    command: text(value.command, 'reproduction.command', { max: 800 }),
    result: text(value.result, 'reproduction.result', { max: 1000 }),
  };
}

function normalizeProblemOracle(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('problemOracle must be an object');
  const kind = text(value.kind, 'problemOracle.kind', { required: true, max: 30 });
  if (!DEBUG_ORACLE_KINDS.has(kind)) throw new Error('problemOracle.kind is invalid');
  const result = {
    kind,
    procedure: text(value.procedure, 'problemOracle.procedure', { required: true, max: 1200 }),
    failureSignal: text(value.failureSignal, 'problemOracle.failureSignal', { required: true, max: 1000 }),
    passSignal: text(value.passSignal, 'problemOracle.passSignal', { required: true, max: 1000 }),
    environmentBinding: stringArray(value.environmentBinding, 'problemOracle.environmentBinding', { maxItems: 30, maxChars: 600 }),
  };
  const expectedId = stableRef('oracle', JSON.stringify(result));
  const id = text(value.id || expectedId, 'problemOracle.id', { required: true, max: 80 });
  if (!ORACLE_ID.test(id)) throw new Error('problemOracle.id must be a stable oracle-* reference');
  if (id !== expectedId) throw new Error('problemOracle.id must match the oracle procedure, signals, and environment binding');
  return { id, ...result };
}

function normalizeBaseline(value = {}, oracleId) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('baseline must be an object');
  const status = text(value.status, 'baseline.status', { required: true, max: 30 });
  if (!DEBUG_BASELINE_STATUSES.has(status)) throw new Error('baseline.status is invalid');
  const boundOracleId = text(value.oracleId || oracleId, 'baseline.oracleId', { required: true, max: 80 });
  if (boundOracleId !== oracleId) throw new Error('baseline.oracleId must match problemOracle.id');
  return {
    status,
    observedAt: iso(value.observedAt, 'baseline.observedAt'),
    oracleId: boundOracleId,
    observation: text(value.observation, 'baseline.observation', { required: true, max: 1200 }),
    evidenceRefs: stringArray(value.evidenceRefs, 'baseline.evidenceRefs').map((item, index) => relativeRef(item, `baseline.evidenceRefs[${index}]`)),
  };
}

function normalizeScopeAssessment(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('scopeAssessment must be an object');
  const classification = text(value.classification, 'scopeAssessment.classification', { required: true, max: 30 });
  if (!DEBUG_SCOPE_CLASSIFICATIONS.has(classification)) throw new Error('scopeAssessment.classification is invalid');
  return {
    classification,
    owner: text(value.owner, 'scopeAssessment.owner', { required: true, max: 240 }),
    rationale: text(value.rationale, 'scopeAssessment.rationale', { required: true, max: 1200 }),
    signals: stringArray(value.signals, 'scopeAssessment.signals', { maxItems: 30, maxChars: 600 }),
  };
}

function normalizeAttempt(value, index, schemaVersion) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`attempts[${index}] must be an object`);
  const outcome = text(value.outcome, `attempts[${index}].outcome`, { required: true, max: 30 });
  if (!DEBUG_ATTEMPT_OUTCOMES.has(outcome)) throw new Error(`attempts[${index}].outcome is invalid`);
  const result = {
    id: text(value.id || `ATT-${String(index + 1).padStart(3, '0')}`, `attempts[${index}].id`, { required: true, max: 40 }),
    at: iso(value.at, `attempts[${index}].at`),
    hypothesis: text(value.hypothesis, `attempts[${index}].hypothesis`, { required: true, max: 800 }),
    action: text(value.action, `attempts[${index}].action`, { required: true, max: 1000 }),
    outcome,
    observation: text(value.observation, `attempts[${index}].observation`, { required: true, max: 1200 }),
    evidenceRefs: stringArray(value.evidenceRefs, `attempts[${index}].evidenceRefs`).map((item, itemIndex) => relativeRef(item, `attempts[${index}].evidenceRefs[${itemIndex}]`)),
  };
  if (schemaVersion >= 2) {
    const causalDisposition = text(value.causalDisposition, `attempts[${index}].causalDisposition`, { required: true, max: 30 });
    if (!DEBUG_CAUSAL_DISPOSITIONS.has(causalDisposition)) throw new Error(`attempts[${index}].causalDisposition is invalid`);
    result.prediction = text(value.prediction, `attempts[${index}].prediction`, { required: true, max: 1000 });
    result.controlledVariable = text(value.controlledVariable, `attempts[${index}].controlledVariable`, { required: true, max: 800 });
    result.causalDisposition = causalDisposition;
  }
  return result;
}

function normalizeDigest(value, label) {
  const normalized = text(value, label, { required: true, max: 80 });
  if (!SHA256_REF.test(normalized)) throw new Error(`${label} must be a sha256-* digest`);
  return normalized;
}

function normalizeDiagnosticRun(value, index, oracleId) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`diagnosticRuns[${index}] must be an object`);
  }
  const stage = text(value.stage, `diagnosticRuns[${index}].stage`, { required: true, max: 10 });
  if (!DEBUG_DIAGNOSTIC_STAGES.has(stage)) throw new Error(`diagnosticRuns[${index}].stage is invalid`);
  const id = text(value.id, `diagnosticRuns[${index}].id`, { required: true, max: 40 });
  if (!DIAGNOSTIC_RUN_ID.test(id) || !id.startsWith(`CDR-${stage}-`)) {
    throw new Error(`diagnosticRuns[${index}].id must match its D1 or D2 stage`);
  }
  const contextPolicy = text(value.contextPolicy, `diagnosticRuns[${index}].contextPolicy`, { required: true, max: 30 });
  if (contextPolicy !== 'clean-room') throw new Error(`diagnosticRuns[${index}] requires contextPolicy=clean-room`);
  if (value.freshContext !== true) throw new Error(`diagnosticRuns[${index}] requires explicit freshContext=true`);
  if (value.readOnly !== true) throw new Error(`diagnosticRuns[${index}] requires readOnly=true`);
  const acceptanceOwner = text(value.acceptanceOwner, `diagnosticRuns[${index}].acceptanceOwner`, { required: true, max: 40 });
  if (acceptanceOwner !== 'primary-agent') throw new Error(`diagnosticRuns[${index}] acceptanceOwner must be primary-agent`);
  const boundOracleId = text(value.oracleId || oracleId, `diagnosticRuns[${index}].oracleId`, { required: true, max: 80 });
  if (boundOracleId !== oracleId) throw new Error(`diagnosticRuns[${index}].oracleId must match problemOracle.id`);
  const excludedContext = stringArray(value.excludedContext, `diagnosticRuns[${index}].excludedContext`, { maxItems: 12, maxChars: 80 });
  const missingExclusions = DEBUG_DIAGNOSTIC_REQUIRED_EXCLUSIONS.filter((item) => !excludedContext.includes(item));
  if (missingExclusions.length) {
    throw new Error(`diagnosticRuns[${index}] is missing excluded context: ${missingExclusions.join(', ')}`);
  }
  const hypothesisRefs = stringArray(value.hypothesisRefs, `diagnosticRuns[${index}].hypothesisRefs`, { maxItems: 30, maxChars: 80 });
  if (hypothesisRefs.length === 0) throw new Error(`diagnosticRuns[${index}] requires hypothesisRefs`);
  const outcome = text(value.outcome, `diagnosticRuns[${index}].outcome`, { required: true, max: 30 });
  if (!DEBUG_DIAGNOSTIC_OUTCOMES.has(outcome)) throw new Error(`diagnosticRuns[${index}].outcome is invalid`);
  return {
    id,
    stage,
    at: iso(value.at, `diagnosticRuns[${index}].at`),
    role: text(value.role, `diagnosticRuns[${index}].role`, { required: true, max: 120 }),
    contextPolicy,
    freshContext: true,
    readOnly: true,
    acceptanceOwner,
    oracleId: boundOracleId,
    inputDigest: normalizeDigest(value.inputDigest, `diagnosticRuns[${index}].inputDigest`),
    baselineDigest: normalizeDigest(value.baselineDigest, `diagnosticRuns[${index}].baselineDigest`),
    outputDigest: normalizeDigest(value.outputDigest, `diagnosticRuns[${index}].outputDigest`),
    excludedContext,
    evidenceDeltaRefs: stringArray(value.evidenceDeltaRefs, `diagnosticRuns[${index}].evidenceDeltaRefs`).map((item, itemIndex) => relativeRef(item, `diagnosticRuns[${index}].evidenceDeltaRefs[${itemIndex}]`)),
    hypothesisRefs,
    selectedTest: text(value.selectedTest, `diagnosticRuns[${index}].selectedTest`, { required: true, max: 1200 }),
    outcome,
  };
}

function normalizeDiagnosticRuns(value, oracleId) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error('diagnosticRuns must be an array');
  if (value.length > 4) throw new Error('diagnosticRuns supports at most three D1 scouts and one D2 adjudicator');
  const runs = value.map((item, index) => normalizeDiagnosticRun(item, index, oracleId));
  const ids = new Set();
  let d1Count = 0;
  let d2Seen = false;
  let baselineDigest = '';
  for (const run of runs) {
    if (ids.has(run.id)) throw new Error(`duplicate diagnostic run id ${run.id}`);
    ids.add(run.id);
    if (!baselineDigest) baselineDigest = run.baselineDigest;
    if (run.baselineDigest !== baselineDigest) throw new Error('all diagnosticRuns must bind the same frozen baseline digest');
    if (run.stage === 'D1') {
      if (d2Seen) throw new Error('D2 is terminal; no diagnostic run may follow it');
      d1Count += 1;
      if (d1Count > 3) throw new Error('diagnosticRuns supports at most three D1 scouts');
    } else {
      if (d2Seen) throw new Error('diagnosticRuns supports at most one D2 adjudicator');
      if (d1Count === 0) throw new Error('D2 requires at least one preceding D1 diagnostic run');
      d2Seen = true;
    }
  }
  return runs;
}

function normalizeVerificationObservation(value = {}, oracleId) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('resolution.verificationObservation must be an object');
  const outcome = text(value.outcome || 'not-run', 'resolution.verificationObservation.outcome', { required: true, max: 30 });
  if (!DEBUG_VERIFICATION_OUTCOMES.has(outcome)) throw new Error('resolution.verificationObservation.outcome is invalid');
  const boundOracleId = text(value.oracleId || oracleId, 'resolution.verificationObservation.oracleId', { required: true, max: 80 });
  return {
    outcome,
    observedAt: value.observedAt ? iso(value.observedAt, 'resolution.verificationObservation.observedAt') : '',
    oracleId: boundOracleId,
    observation: text(value.observation, 'resolution.verificationObservation.observation', { max: 1200 }),
    evidenceRefs: stringArray(value.evidenceRefs, 'resolution.verificationObservation.evidenceRefs').map((item, index) => relativeRef(item, `resolution.verificationObservation.evidenceRefs[${index}]`)),
  };
}

function normalizeResolution(value = {}, schemaVersion, oracleId = '') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('resolution must be an object');
  const result = {
    summary: text(value.summary, 'resolution.summary', { max: 1600 }),
    resolvedAt: value.resolvedAt ? iso(value.resolvedAt, 'resolution.resolvedAt') : '',
    verification: stringArray(value.verification, 'resolution.verification', { maxItems: 30, maxChars: 800 }),
    limitations: stringArray(value.limitations, 'resolution.limitations', { maxItems: 20, maxChars: 600 }),
  };
  if (schemaVersion >= 2) {
    const disposition = text(value.disposition || 'unresolved', 'resolution.disposition', { required: true, max: 30 });
    if (!DEBUG_RESOLUTION_DISPOSITIONS.has(disposition)) throw new Error('resolution.disposition is invalid');
    result.disposition = disposition;
    result.verificationObservation = normalizeVerificationObservation(value.verificationObservation, oracleId);
    result.regressionVerification = stringArray(value.regressionVerification, 'resolution.regressionVerification', { maxItems: 30, maxChars: 800 });
  }
  return result;
}

function normalizeRelations(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('relations must be an object');
  const relation = (name) => stringArray(value[name], `relations.${name}`, { maxItems: 40, maxChars: 40 }).map((item) => {
    if (!CASE_ID.test(item)) throw new Error(`relations.${name} contains invalid case ID ${item}`);
    return item;
  });
  return { recurrenceOf: relation('recurrenceOf'), supersedes: relation('supersedes'), related: relation('related') };
}

function normalizeApplicability(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('applicability must be an object');
  return {
    conditions: stringArray(value.conditions, 'applicability.conditions', { maxItems: 30, maxChars: 600 }),
    invalidWhen: stringArray(value.invalidWhen, 'applicability.invalidWhen', { maxItems: 30, maxChars: 600 }),
  };
}

function normalizeAbstractions(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('abstractions must be an object');
  return {
    lesson: text(value.lesson, 'abstractions.lesson', { max: 1200 }),
    architectureSignals: stringArray(value.architectureSignals, 'abstractions.architectureSignals'),
    testSignals: stringArray(value.testSignals, 'abstractions.testSignals'),
    observabilitySignals: stringArray(value.observabilitySignals, 'abstractions.observabilitySignals'),
    automationSignals: stringArray(value.automationSignals, 'abstractions.automationSignals'),
    evolutionCandidate: text(value.evolutionCandidate, 'abstractions.evolutionCandidate', { max: 1200 }),
  };
}

function fingerprintInput(input) {
  const signature = text(input.signature || input.title, 'signature', { required: true, max: 240 }).toLocaleLowerCase();
  const boundary = text(input.boundary || input.environment?.platform || 'general', 'boundary', { required: true, max: 120 }).toLocaleLowerCase();
  return `failure:${boundary}:${signature}`;
}

export function normalizeDebugCase(input, options = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('case input must be an object');
  if (Array.isArray(input.hypotheses)) {
    input.hypotheses.forEach((item, index) => {
      if (typeof item !== 'string') throw new Error(`hypotheses[${index}] must be a string`);
    });
  }
  const schemaVersion = input.schemaVersion === undefined ? DEBUG_SCHEMA_VERSION : Number(input.schemaVersion);
  if (!Number.isSafeInteger(schemaVersion) || !DEBUG_SUPPORTED_SCHEMA_VERSIONS.has(schemaVersion)) {
    throw new Error(`schemaVersion must be one of ${[...DEBUG_SUPPORTED_SCHEMA_VERSIONS].join(', ')}`);
  }
  const now = iso(options.now || input.updatedAt || input.createdAt || new Date().toISOString(), 'now');
  const createdAt = iso(input.createdAt || now, 'createdAt');
  const problemFingerprint = text(input.problemFingerprint || stableRef('problem', fingerprintInput(input)), 'problemFingerprint', { required: true, max: 80 });
  if (!PROBLEM_FINGERPRINT.test(problemFingerprint)) throw new Error('problemFingerprint must be a stable problem-* reference');
  const generatedId = `DBG-${createdAt.slice(0, 10).replaceAll('-', '')}-${stableRef('case', `${problemFingerprint}:${createdAt}:${input.symptom || ''}`, 10).split('-')[1].toUpperCase()}`;
  const id = text(input.id || generatedId, 'id', { required: true, max: 40 });
  if (!CASE_ID.test(id)) throw new Error('id must match DBG-YYYYMMDD-XXXXXX');
  const status = text(input.status || 'open', 'status', { required: true, max: 30 });
  const causalStatus = text(input.causalStatus || 'unresolved', 'causalStatus', { required: true, max: 30 });
  if (!DEBUG_CASE_STATES.has(status)) throw new Error(`invalid status ${status}`);
  if (!DEBUG_CAUSAL_STATES.has(causalStatus)) throw new Error(`invalid causalStatus ${causalStatus}`);
  const rootCause = text(input.rootCause, 'rootCause', { max: 1600 });
  if (rootCause && causalStatus !== 'confirmed') throw new Error('rootCause requires causalStatus=confirmed');
  if (causalStatus === 'confirmed' && !rootCause) throw new Error('causalStatus=confirmed requires rootCause');
  const problemOracle = schemaVersion >= 2 ? normalizeProblemOracle(input.problemOracle) : null;
  const result = {
    schemaVersion,
    id,
    problemFingerprint,
    title: text(input.title, 'title', { required: true, max: 240 }),
    signature: text(input.signature || input.title, 'signature', { required: true, max: 240 }),
    boundary: text(input.boundary || 'general', 'boundary', { required: true, max: 120 }),
    symptom: text(input.symptom, 'symptom', { required: true, max: 1600 }),
    expected: text(input.expected, 'expected', { required: true, max: 1200 }),
    actual: text(input.actual, 'actual', { required: true, max: 1200 }),
    status,
    causalStatus,
    rootCause,
    environment: normalizeEnvironment(input.environment),
    reproduction: normalizeReproduction(input.reproduction),
    ...(schemaVersion >= 2 ? {
      problemOracle,
      baseline: normalizeBaseline(input.baseline, problemOracle.id),
      scopeAssessment: normalizeScopeAssessment(input.scopeAssessment),
      diagnosticRuns: normalizeDiagnosticRuns(input.diagnosticRuns, problemOracle.id),
    } : {}),
    hypotheses: stringArray(input.hypotheses, 'hypotheses', { maxItems: 30, maxChars: 800 }),
    attempts: (input.attempts || []).map((value, index) => normalizeAttempt(value, index, schemaVersion)),
    resolution: normalizeResolution(input.resolution, schemaVersion, problemOracle?.id),
    betterFirstCheck: text(input.betterFirstCheck, 'betterFirstCheck', { max: 1200 }),
    counterexamples: stringArray(input.counterexamples, 'counterexamples', { maxItems: 30, maxChars: 800 }),
    applicability: normalizeApplicability(input.applicability),
    relations: normalizeRelations(input.relations),
    evidenceRefs: stringArray(input.evidenceRefs, 'evidenceRefs').map((item, index) => relativeRef(item, `evidenceRefs[${index}]`)),
    abstractions: normalizeAbstractions(input.abstractions),
    devrulesRuntime: input.devrulesRuntime && typeof input.devrulesRuntime === 'object' && !Array.isArray(input.devrulesRuntime)
      ? {
          templateId: text(input.devrulesRuntime.templateId, 'devrulesRuntime.templateId', { max: 160 }),
          version: text(input.devrulesRuntime.version, 'devrulesRuntime.version', { max: 40 }),
          revision: Number.isInteger(input.devrulesRuntime.revision) ? input.devrulesRuntime.revision : null,
        }
      : null,
    createdAt,
    updatedAt: iso(input.updatedAt || now, 'updatedAt'),
  };
  if (result.status === 'resolved') {
    if (!result.resolution.summary || !result.resolution.resolvedAt || result.resolution.verification.length === 0) {
      throw new Error('resolved cases require resolution summary, resolvedAt, and verification');
    }
  }
  if (schemaVersion >= 2) {
    const supportingAttempts = result.attempts.filter((attempt) => attempt.causalDisposition === 'supports');
    if (result.causalStatus === 'confirmed' && supportingAttempts.length === 0) {
      throw new Error('causalStatus=confirmed requires at least one causally supporting attempt');
    }
    if (result.status !== 'resolved' && result.resolution.disposition !== 'unresolved') {
      throw new Error('non-resolved cases require resolution.disposition=unresolved');
    }
    if (result.status === 'resolved' && result.resolution.disposition === 'unresolved') {
      throw new Error('resolved schemaVersion 2 cases require an explicit resolution disposition');
    }
    if (result.resolution.disposition === 'fixed') {
      const post = result.resolution.verificationObservation;
      if (result.baseline.status !== 'reproduced') {
        throw new Error('resolution.disposition=fixed requires a reproduced pre-change baseline');
      }
      if (result.causalStatus !== 'confirmed' || !result.rootCause) {
        throw new Error('resolution.disposition=fixed requires a confirmed rootCause');
      }
      if (post.outcome !== 'pass' || !post.observedAt || !post.observation) {
        throw new Error('resolution.disposition=fixed requires a passing post-change verification observation');
      }
      if (post.oracleId !== result.problemOracle.id) {
        throw new Error('fixed verification must use the same problem oracle as the baseline');
      }
      if (Date.parse(post.observedAt) <= Date.parse(result.baseline.observedAt)) {
        throw new Error('fixed verification must be observed after the pre-change baseline');
      }
      if (result.resolution.regressionVerification.length === 0) {
        throw new Error('resolution.disposition=fixed requires affected regression or boundary verification');
      }
    }
    if (['contained', 'workaround'].includes(result.resolution.disposition)
      && result.resolution.limitations.length === 0) {
      throw new Error(`${result.resolution.disposition} resolution requires explicit limitations`);
    }
  }
  if (result.relations.recurrenceOf.includes(result.id) || result.relations.supersedes.includes(result.id) || result.relations.related.includes(result.id)) {
    throw new Error('a case cannot relate to itself');
  }
  const serialized = JSON.stringify(result);
  const privacyIssues = assertNoKnownSecrets(serialized);
  const privacyProbe = redactRetrospectiveText(serialized, { maxChars: serialized.length + 1 });
  if (privacyProbe.redactionCount > 0) privacyIssues.push('personal-or-sensitive-data');
  if (privacyIssues.length) throw new Error(`case contains private or secret material: ${privacyIssues.join(', ')}`);
  return result;
}

export function validateDebugCase(input) {
  try {
    return { valid: true, case: normalizeDebugCase(input, { now: input?.updatedAt || input?.createdAt }) , issues: [] };
  } catch (error) {
    return { valid: false, case: null, issues: [error.message] };
  }
}
