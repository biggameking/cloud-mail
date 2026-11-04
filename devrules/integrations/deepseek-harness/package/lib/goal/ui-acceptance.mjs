import crypto from 'node:crypto';

import {
  isRecord,
  nonNegativeInteger,
  requiredGoalText,
} from './contract.mjs';

export const UI_ACCEPTANCE_SCHEMA_VERSION = 1;
export const UI_EVIDENCE_KINDS = Object.freeze(['visual', 'interaction']);

const SPEC_KEYS = Object.freeze(['project', 'revision', 'candidate', 'environment', 'contractAt', 'cases']);
const CASE_KEYS = Object.freeze(['caseId', 'screenId', 'stateId', 'target', 'setup', 'viewport', 'reference', 'dependencies', 'interactions']);
const TARGET_KEYS = Object.freeze(['kind', 'locator']);
const VIEWPORT_KEYS = Object.freeze(['width', 'height', 'dpr']);
const REFERENCE_KEYS = Object.freeze(['locator', 'digest']);
const INTERACTION_KEYS = Object.freeze(['interactionId', 'description', 'steps', 'assertions']);
const ACTION_KEYS = Object.freeze(['action', 'target', 'value']);
const ASSERTION_KEYS = Object.freeze(['assertion', 'target', 'expected']);
const VISUAL_EVIDENCE_KEYS = Object.freeze([
  'schemaVersion', 'evidenceId', 'criterionId', 'kind', 'caseId', 'screenId', 'stateId', 'viewport',
  'runtime', 'reference', 'current', 'diff', 'criticalDifferences', 'producer', 'capturedAt',
]);
const INTERACTION_EVIDENCE_KEYS = Object.freeze([
  'schemaVersion', 'evidenceId', 'criterionId', 'kind', 'caseId', 'screenId', 'stateId', 'viewport',
  'interactionId', 'runtime', 'transcript', 'readback', 'outcome', 'producer', 'capturedAt',
]);
const RUNTIME_KEYS = Object.freeze(['kind', 'project', 'revision', 'candidate', 'environment']);
const ARTIFACT_KEYS = Object.freeze(['kind', 'locator', 'digest']);
const DIFF_KEYS = Object.freeze(['kind', 'locator', 'digest', 'status', 'metric']);
const METRIC_KEYS = Object.freeze(['name', 'value', 'threshold']);
const CRITICAL_DIFFERENCE_KEYS = Object.freeze(['zone', 'status', 'summary']);
const PRODUCER_KEYS = Object.freeze(['role', 'actorId', 'contextId']);

function assertExactKeys(value, allowed, label) {
  if (!isRecord(value)) throw new Error(`${label} must be an object`);
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new Error(`${label} contains unsupported field(s): ${unknown.sort().join(', ')}`);
}

function sha256(value, label) {
  const digest = requiredGoalText(value, label, 100).toLowerCase();
  if (!/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error(`${label} must be one sha256 digest`);
  return digest;
}

function positiveNumber(value, label, { integer = false, maximum = 100_000 } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > maximum || (integer && !Number.isInteger(value))) {
    throw new Error(`${label} must be a positive ${integer ? 'integer' : 'number'} <= ${maximum}`);
  }
  return value;
}

function normalizeViewport(value, label) {
  assertExactKeys(value, VIEWPORT_KEYS, label);
  return {
    width: positiveNumber(value.width, `${label}.width`, { integer: true }),
    height: positiveNumber(value.height, `${label}.height`, { integer: true }),
    dpr: positiveNumber(value.dpr, `${label}.dpr`, { maximum: 16 }),
  };
}

function normalizeReference(value, label) {
  assertExactKeys(value, REFERENCE_KEYS, label);
  return {
    locator: requiredGoalText(value.locator, `${label}.locator`, 2000),
    digest: sha256(value.digest, `${label}.digest`),
  };
}

function normalizeTarget(value, label) {
  assertExactKeys(value, TARGET_KEYS, label);
  if (!['url', 'app-route'].includes(value.kind)) throw new Error(`${label}.kind is unsupported`);
  return {
    kind: value.kind,
    locator: requiredGoalText(value.locator, `${label}.locator`, 2000),
  };
}

function normalizeAction(value, label) {
  assertExactKeys(value, ACTION_KEYS, label);
  if (!['click', 'type', 'press', 'select', 'hover', 'scroll', 'wait'].includes(value.action)) {
    throw new Error(`${label}.action is unsupported`);
  }
  const target = value.target === null || value.target === undefined
    ? null
    : requiredGoalText(value.target, `${label}.target`, 1000);
  const actionValue = value.value === null || value.value === undefined
    ? null
    : requiredGoalText(value.value, `${label}.value`, 2000);
  if (['click', 'type', 'select', 'hover', 'scroll'].includes(value.action) && !target) {
    throw new Error(`${label}.target is required for ${value.action}`);
  }
  if (['type', 'press', 'select', 'scroll', 'wait'].includes(value.action) && !actionValue) {
    throw new Error(`${label}.value is required for ${value.action}`);
  }
  return { action: value.action, target, value: actionValue };
}

function normalizeAssertion(value, label) {
  assertExactKeys(value, ASSERTION_KEYS, label);
  if (!['visible', 'hidden', 'text', 'value', 'url', 'checked', 'unchecked'].includes(value.assertion)) {
    throw new Error(`${label}.assertion is unsupported`);
  }
  const target = value.target === null || value.target === undefined
    ? null
    : requiredGoalText(value.target, `${label}.target`, 1000);
  const expected = value.expected === null || value.expected === undefined
    ? null
    : requiredGoalText(value.expected, `${label}.expected`, 2000);
  if (!['url'].includes(value.assertion) && !target) throw new Error(`${label}.target is required`);
  if (['text', 'value', 'url'].includes(value.assertion) && !expected) throw new Error(`${label}.expected is required`);
  return { assertion: value.assertion, target, expected };
}

function normalizeActions(value, label, { allowEmpty = true } = {}) {
  if (!Array.isArray(value) || value.length > 32 || (!allowEmpty && !value.length)) {
    throw new Error(`${label} must contain ${allowEmpty ? '0-' : '1-'}32 executable actions`);
  }
  return value.map((action, index) => normalizeAction(action, `${label}[${index}]`));
}

function normalizeAssertions(value, label) {
  if (!Array.isArray(value) || !value.length || value.length > 32) {
    throw new Error(`${label} must contain 1-32 executable assertions`);
  }
  return value.map((assertion, index) => normalizeAssertion(assertion, `${label}[${index}]`));
}

function normalizeArtifact(value, label) {
  assertExactKeys(value, ARTIFACT_KEYS, label);
  return {
    kind: requiredGoalText(value.kind, `${label}.kind`, 100),
    locator: requiredGoalText(value.locator, `${label}.locator`, 2000),
    digest: sha256(value.digest, `${label}.digest`),
  };
}

function normalizeRuntime(value, label) {
  assertExactKeys(value, RUNTIME_KEYS, label);
  if (!['real-runtime', 'deterministic-capture-runtime'].includes(value.kind)) throw new Error(`${label}.kind must identify a real runtime`);
  return {
    kind: value.kind,
    project: requiredGoalText(value.project, `${label}.project`, 500),
    revision: requiredGoalText(value.revision, `${label}.revision`, 500),
    candidate: requiredGoalText(value.candidate, `${label}.candidate`, 500),
    environment: requiredGoalText(value.environment, `${label}.environment`, 500),
  };
}

function normalizeProducer(value, label) {
  assertExactKeys(value, PRODUCER_KEYS, label);
  if (value.role !== 'producer') throw new Error(`${label}.role must be producer`);
  return {
    role: 'producer',
    actorId: requiredGoalText(value.actorId, `${label}.actorId`, 300),
    contextId: requiredGoalText(value.contextId, `${label}.contextId`, 300),
  };
}

function sameViewport(left, right) {
  return left.width === right.width && left.height === right.height && left.dpr === right.dpr;
}

function externalState(entry) {
  return `ui:${entry.reference.digest}:${entry.screenId}:${entry.stateId}:${entry.viewport.width}x${entry.viewport.height}@${entry.viewport.dpr}`;
}

export function compileUiAcceptanceMatrix(value) {
  assertExactKeys(value, SPEC_KEYS, 'UI acceptance specification');
  const project = requiredGoalText(value.project, 'UI acceptance specification.project', 500);
  const revision = requiredGoalText(value.revision, 'UI acceptance specification.revision', 500);
  const candidate = requiredGoalText(value.candidate, 'UI acceptance specification.candidate', 500);
  const environment = requiredGoalText(value.environment, 'UI acceptance specification.environment', 500);
  const contractAt = nonNegativeInteger(value.contractAt, 'UI acceptance specification.contractAt');
  if (!Array.isArray(value.cases) || !value.cases.length || value.cases.length > 32) {
    throw new Error('UI acceptance specification.cases must contain 1-32 cases');
  }
  const cases = value.cases.map((caseValue, caseIndex) => {
    const label = `UI acceptance specification.cases[${caseIndex}]`;
    assertExactKeys(caseValue, CASE_KEYS, label);
    if (!Array.isArray(caseValue.dependencies) || !caseValue.dependencies.length) throw new Error(`${label}.dependencies must not be empty`);
    if (!Array.isArray(caseValue.interactions) || caseValue.interactions.length > 16) throw new Error(`${label}.interactions must be an array of at most 16 items`);
    const interactions = caseValue.interactions.map((interaction, interactionIndex) => {
      const interactionLabel = `${label}.interactions[${interactionIndex}]`;
      assertExactKeys(interaction, INTERACTION_KEYS, interactionLabel);
      return {
        interactionId: requiredGoalText(interaction.interactionId, `${interactionLabel}.interactionId`, 100),
        description: requiredGoalText(interaction.description, `${interactionLabel}.description`, 1000),
        steps: normalizeActions(interaction.steps, `${interactionLabel}.steps`, { allowEmpty: false }),
        assertions: normalizeAssertions(interaction.assertions, `${interactionLabel}.assertions`),
      };
    });
    if (new Set(interactions.map(({ interactionId }) => interactionId)).size !== interactions.length) throw new Error(`${label}.interactions must not repeat IDs`);
    return {
      caseId: requiredGoalText(caseValue.caseId, `${label}.caseId`, 100),
      screenId: requiredGoalText(caseValue.screenId, `${label}.screenId`, 100),
      stateId: requiredGoalText(caseValue.stateId, `${label}.stateId`, 100),
      target: normalizeTarget(caseValue.target, `${label}.target`),
      setup: normalizeActions(caseValue.setup, `${label}.setup`),
      viewport: normalizeViewport(caseValue.viewport, `${label}.viewport`),
      reference: normalizeReference(caseValue.reference, `${label}.reference`),
      dependencies: structuredClone(caseValue.dependencies),
      interactions,
    };
  });
  if (new Set(cases.map(({ caseId }) => caseId)).size !== cases.length) throw new Error('UI acceptance cases must not repeat caseId');
  const entries = [];
  const acceptanceCriteria = [];
  const strictClaims = [];
  function append(kind, uiCase, interaction = null) {
    if (entries.length >= 32) throw new Error('compiled UI acceptance matrix exceeds the Goal criterion limit of 32');
    const criterionId = `criterion-${entries.length + 1}`;
    const viewportLabel = `${uiCase.viewport.width}x${uiCase.viewport.height}@${uiCase.viewport.dpr}`;
    const statement = kind === 'visual'
      ? `${uiCase.screenId}/${uiCase.stateId} matches the bound reference at ${viewportLabel} with no critical visual difference`
      : `${uiCase.screenId}/${uiCase.stateId} interaction ${interaction.interactionId} succeeds at ${viewportLabel}`;
    const entry = {
      criterionId,
      kind,
      caseId: uiCase.caseId,
      screenId: uiCase.screenId,
      stateId: uiCase.stateId,
      target: structuredClone(uiCase.target),
      setup: structuredClone(uiCase.setup),
      viewport: structuredClone(uiCase.viewport),
      reference: structuredClone(uiCase.reference),
      interaction: interaction ? structuredClone(interaction) : null,
    };
    entries.push(entry);
    acceptanceCriteria.push(statement);
    strictClaims.push({
      criterionId,
      statement,
      criticality: 'critical',
      requiredModalities: kind === 'visual' ? ['capture', 'visual-diff'] : ['interaction', 'runtime-observation'],
      dependencies: structuredClone(uiCase.dependencies),
      bindings: {
        project,
        revision,
        candidate,
        environment,
        externalState: externalState(entry),
      },
      freshness: { mode: 'revision-bound', maxAgeSeconds: null },
    });
  }
  for (const uiCase of cases) {
    append('visual', uiCase);
    for (const interaction of uiCase.interactions) append('interaction', uiCase, interaction);
  }
  return Object.freeze({
    schemaVersion: UI_ACCEPTANCE_SCHEMA_VERSION,
    contractAt,
    identity: { project, revision, candidate, environment },
    specification: Object.freeze({
      project,
      revision,
      candidate,
      environment,
      contractAt,
      cases: Object.freeze(cases),
    }),
    entries: Object.freeze(entries),
    acceptanceCriteria: Object.freeze(acceptanceCriteria),
    strictClaims: Object.freeze(strictClaims),
  });
}

function normalizeVisualEvidence(value, label) {
  assertExactKeys(value, VISUAL_EVIDENCE_KEYS, label);
  assertExactKeys(value.diff, DIFF_KEYS, `${label}.diff`);
  assertExactKeys(value.diff.metric, METRIC_KEYS, `${label}.diff.metric`);
  if (!['pass', 'fail'].includes(value.diff.status)) throw new Error(`${label}.diff.status is unsupported`);
  if (typeof value.diff.metric.value !== 'number' || !Number.isFinite(value.diff.metric.value)
    || typeof value.diff.metric.threshold !== 'number' || !Number.isFinite(value.diff.metric.threshold)) {
    throw new Error(`${label}.diff.metric values must be finite numbers`);
  }
  if (!Array.isArray(value.criticalDifferences) || value.criticalDifferences.length > 64) throw new Error(`${label}.criticalDifferences is invalid`);
  const criticalDifferences = value.criticalDifferences.map((difference, index) => {
    const differenceLabel = `${label}.criticalDifferences[${index}]`;
    assertExactKeys(difference, CRITICAL_DIFFERENCE_KEYS, differenceLabel);
    if (!['pass', 'fail'].includes(difference.status)) throw new Error(`${differenceLabel}.status is unsupported`);
    return {
      zone: requiredGoalText(difference.zone, `${differenceLabel}.zone`, 200),
      status: difference.status,
      summary: requiredGoalText(difference.summary, `${differenceLabel}.summary`, 1000),
    };
  });
  return {
    schemaVersion: value.schemaVersion,
    evidenceId: requiredGoalText(value.evidenceId, `${label}.evidenceId`, 200),
    criterionId: requiredGoalText(value.criterionId, `${label}.criterionId`, 100),
    kind: 'visual',
    caseId: requiredGoalText(value.caseId, `${label}.caseId`, 100),
    screenId: requiredGoalText(value.screenId, `${label}.screenId`, 100),
    stateId: requiredGoalText(value.stateId, `${label}.stateId`, 100),
    viewport: normalizeViewport(value.viewport, `${label}.viewport`),
    runtime: normalizeRuntime(value.runtime, `${label}.runtime`),
    reference: normalizeArtifact(value.reference, `${label}.reference`),
    current: normalizeArtifact(value.current, `${label}.current`),
    diff: {
      kind: requiredGoalText(value.diff.kind, `${label}.diff.kind`, 100),
      locator: requiredGoalText(value.diff.locator, `${label}.diff.locator`, 2000),
      digest: sha256(value.diff.digest, `${label}.diff.digest`),
      status: value.diff.status,
      metric: {
        name: requiredGoalText(value.diff.metric.name, `${label}.diff.metric.name`, 100),
        value: value.diff.metric.value,
        threshold: value.diff.metric.threshold,
      },
    },
    criticalDifferences,
    producer: normalizeProducer(value.producer, `${label}.producer`),
    capturedAt: nonNegativeInteger(value.capturedAt, `${label}.capturedAt`),
  };
}

function normalizeInteractionEvidence(value, label) {
  assertExactKeys(value, INTERACTION_EVIDENCE_KEYS, label);
  if (!['pass', 'fail'].includes(value.outcome)) throw new Error(`${label}.outcome is unsupported`);
  return {
    schemaVersion: value.schemaVersion,
    evidenceId: requiredGoalText(value.evidenceId, `${label}.evidenceId`, 200),
    criterionId: requiredGoalText(value.criterionId, `${label}.criterionId`, 100),
    kind: 'interaction',
    caseId: requiredGoalText(value.caseId, `${label}.caseId`, 100),
    screenId: requiredGoalText(value.screenId, `${label}.screenId`, 100),
    stateId: requiredGoalText(value.stateId, `${label}.stateId`, 100),
    viewport: normalizeViewport(value.viewport, `${label}.viewport`),
    interactionId: requiredGoalText(value.interactionId, `${label}.interactionId`, 100),
    runtime: normalizeRuntime(value.runtime, `${label}.runtime`),
    transcript: normalizeArtifact(value.transcript, `${label}.transcript`),
    readback: normalizeArtifact(value.readback, `${label}.readback`),
    outcome: value.outcome,
    producer: normalizeProducer(value.producer, `${label}.producer`),
    capturedAt: nonNegativeInteger(value.capturedAt, `${label}.capturedAt`),
  };
}

export function normalizeUiAcceptanceEvidence(value, label = 'UI acceptance evidence') {
  if (value?.schemaVersion !== UI_ACCEPTANCE_SCHEMA_VERSION) throw new Error(`${label}.schemaVersion is unsupported`);
  if (!UI_EVIDENCE_KINDS.includes(value.kind)) throw new Error(`${label}.kind is unsupported`);
  return value.kind === 'visual' ? normalizeVisualEvidence(value, label) : normalizeInteractionEvidence(value, label);
}

function identityIssues(entry, evidence, matrix) {
  const issues = [];
  if (evidence.criterionId !== entry.criterionId) issues.push('criterion-mismatch');
  if (evidence.kind !== entry.kind) issues.push('evidence-kind-mismatch');
  if (evidence.caseId !== entry.caseId || evidence.screenId !== entry.screenId || evidence.stateId !== entry.stateId) issues.push('screen-state-mismatch');
  if (!sameViewport(evidence.viewport, entry.viewport)) issues.push('viewport-mismatch');
  for (const key of ['project', 'revision', 'candidate', 'environment']) {
    if (evidence.runtime[key] !== matrix.identity[key]) issues.push(`runtime-${key}-mismatch`);
  }
  if (evidence.capturedAt < matrix.contractAt) issues.push('capture-stale');
  return issues;
}

function strictArtifact(value) {
  return { kind: value.kind, locator: value.locator, digest: value.digest };
}

function receipt(base, suffix, modality, status, summary, artifact, claim, evidence) {
  return {
    receiptId: `${base}-${suffix}`,
    criterionId: claim.criterionId,
    status,
    modality,
    summary,
    bindings: claim.bindings,
    artifact: strictArtifact(artifact),
    producer: evidence.producer,
  };
}

export function evaluateUiAcceptanceEvidence({ state, matrix, evidence, criterionIds = null }) {
  if (!state?.strict) throw new Error('UI acceptance evaluation requires registered strict claims');
  if (!matrix || matrix.schemaVersion !== UI_ACCEPTANCE_SCHEMA_VERSION) throw new Error('UI acceptance matrix is invalid');
  if (!Array.isArray(evidence)) throw new Error('UI acceptance evidence must be an array');
  const selectedIds = criterionIds === null ? matrix.entries.map(({ criterionId }) => criterionId) : criterionIds;
  if (!Array.isArray(selectedIds) || !selectedIds.length || new Set(selectedIds).size !== selectedIds.length) {
    throw new Error('UI acceptance evaluation requires unique selected criterion IDs');
  }
  const knownIds = new Set(matrix.entries.map(({ criterionId }) => criterionId));
  if (selectedIds.some((criterionId) => !knownIds.has(criterionId))) throw new Error('UI acceptance selected an unknown criterion');
  const selected = new Set(selectedIds);
  const normalized = evidence.map((item, index) => normalizeUiAcceptanceEvidence(item, `UI acceptance evidence[${index}]`));
  if (criterionIds !== null && normalized.some(({ criterionId }) => !selected.has(criterionId))) {
    throw new Error('UI acceptance runtime returned evidence outside the selected claim closure');
  }
  const byCriterion = new Map();
  for (const item of normalized) {
    const list = byCriterion.get(item.criterionId) || [];
    list.push(item);
    byCriterion.set(item.criterionId, list);
  }
  const observations = [];
  const verdicts = [];
  const audits = [];
  for (const entry of matrix.entries.filter(({ criterionId }) => selected.has(criterionId))) {
    const claim = state.strict.contractsByCriterion[entry.criterionId];
    if (!claim) throw new Error(`UI matrix claim is not registered: ${entry.criterionId}`);
    const candidates = byCriterion.get(entry.criterionId) || [];
    if (!candidates.length) {
      verdicts.push({
        criterionId: entry.criterionId,
        status: 'not-observed',
        summary: 'required UI runtime evidence was not observed',
        receiptIds: [],
        counterevidenceReceiptIds: [],
      });
      audits.push({ criterionId: entry.criterionId, status: 'not-observed', issues: ['evidence-missing'] });
      continue;
    }
    const item = candidates[0];
    const issues = identityIssues(entry, item, matrix);
    if (candidates.length > 1) issues.push('duplicate-evidence');
    const receipts = [];
    if (entry.kind === 'visual') {
      if (item.reference.digest !== entry.reference.digest || item.reference.locator !== entry.reference.locator) issues.push('reference-binding-mismatch');
      const captureIssues = [...issues];
      const diffIssues = [...issues];
      if (item.diff.status !== 'pass') diffIssues.push('visual-diff-failed');
      if (item.criticalDifferences.some(({ status }) => status === 'fail')) diffIssues.push('critical-visual-difference');
      const captureStatus = captureIssues.length ? 'fail' : 'pass';
      const diffStatus = diffIssues.length ? 'fail' : 'pass';
      receipts.push(receipt(
        item.evidenceId, 'capture', 'capture', captureStatus,
        captureStatus === 'pass' ? 'exact runtime capture is current' : `runtime capture rejected: ${captureIssues.join(', ')}`,
        item.current, claim, item,
      ));
      receipts.push(receipt(
        item.evidenceId, 'diff', 'visual-diff', diffStatus,
        diffStatus === 'pass' ? 'visual diff passed with no critical difference' : `visual diff rejected: ${diffIssues.join(', ')}`,
        item.diff, claim, item,
      ));
      issues.splice(0, issues.length, ...new Set([...captureIssues, ...diffIssues]));
    } else {
      if (item.interactionId !== entry.interaction.interactionId) issues.push('interaction-mismatch');
      if (item.outcome !== 'pass') issues.push('interaction-failed');
      const status = issues.length ? 'fail' : 'pass';
      receipts.push(receipt(
        item.evidenceId, 'interaction', 'interaction', status,
        status === 'pass' ? 'interaction transcript passed' : `interaction evidence rejected: ${issues.join(', ')}`,
        item.transcript, claim, item,
      ));
      receipts.push(receipt(
        item.evidenceId, 'readback', 'runtime-observation', status,
        status === 'pass' ? 'post-interaction runtime readback passed' : `runtime readback rejected: ${issues.join(', ')}`,
        item.readback, claim, item,
      ));
    }
    observations.push(...receipts);
    const passed = receipts.filter(({ status }) => status === 'pass').map(({ receiptId }) => receiptId);
    const failed = receipts.filter(({ status }) => status !== 'pass').map(({ receiptId }) => receiptId);
    verdicts.push({
      criterionId: entry.criterionId,
      status: failed.length ? 'fail' : 'pass',
      summary: failed.length ? `UI acceptance failed: ${issues.join(', ')}` : 'UI acceptance passed for the exact matrix entry',
      receiptIds: passed,
      counterevidenceReceiptIds: failed,
    });
    audits.push({
      criterionId: entry.criterionId,
      status: failed.length ? 'fail' : 'pass',
      issues: [...new Set(issues)],
      diagnosticMetric: entry.kind === 'visual' ? structuredClone(item.diff.metric) : null,
    });
  }
  return Object.freeze({ observations, verdicts, audits, ok: audits.every(({ status }) => status === 'pass') });
}

function artifactEntries(item) {
  return item.kind === 'visual'
    ? [item.reference, item.current, item.diff]
    : [item.transcript, item.readback];
}

function artifactBytes(value, locator) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === 'string') return Buffer.from(value, 'utf8');
  throw new Error(`UI runtime artifact resolver returned no bytes for ${locator}`);
}

export async function evaluateVerifiedUiAcceptanceEvidence({
  state,
  matrix,
  evidence,
  resolveArtifact,
  attestEvidence,
  producer,
  runtime,
  criterionIds = null,
}) {
  if (typeof resolveArtifact !== 'function' || typeof attestEvidence !== 'function') {
    throw new Error('verified UI acceptance requires runtime-owned artifact resolution and semantic attestation');
  }
  const trustedProducer = normalizeProducer(producer, 'verified UI producer');
  const trustedRuntime = normalizeRuntime(runtime, 'verified UI runtime');
  const normalized = evidence.map((item, index) => normalizeUiAcceptanceEvidence(item, `verified UI evidence[${index}]`));
  const verified = [];
  const artifactAudits = [];
  for (const item of normalized) {
    const artifactFacts = [];
    for (const artifact of artifactEntries(item)) {
      const bytes = artifactBytes(await resolveArtifact({
        locator: artifact.locator,
        kind: artifact.kind,
        criterionId: item.criterionId,
      }), artifact.locator);
      const observedDigest = `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
      if (observedDigest !== artifact.digest) throw new Error(`UI artifact digest mismatch: ${artifact.locator}`);
      artifactFacts.push({ locator: artifact.locator, kind: artifact.kind, digest: observedDigest, bytes: bytes.length });
    }
    const attestation = await attestEvidence({ evidence: structuredClone(item), artifacts: structuredClone(artifactFacts) });
    if (!isRecord(attestation)) throw new Error(`UI runtime attestation is missing for ${item.criterionId}`);
    let secured;
    if (item.kind === 'visual') {
      assertExactKeys(attestation, ['capturedAt', 'diffStatus', 'metric', 'criticalDifferences'], 'visual runtime attestation');
      secured = {
        ...item,
        runtime: trustedRuntime,
        producer: trustedProducer,
        capturedAt: attestation.capturedAt,
        diff: { ...item.diff, status: attestation.diffStatus, metric: attestation.metric },
        criticalDifferences: attestation.criticalDifferences,
      };
    } else {
      assertExactKeys(attestation, ['capturedAt', 'outcome'], 'interaction runtime attestation');
      secured = {
        ...item,
        runtime: trustedRuntime,
        producer: trustedProducer,
        capturedAt: attestation.capturedAt,
        outcome: attestation.outcome,
      };
    }
    verified.push(normalizeUiAcceptanceEvidence(secured, `attested UI evidence ${item.criterionId}`));
    artifactAudits.push({ criterionId: item.criterionId, artifacts: artifactFacts });
  }
  const result = evaluateUiAcceptanceEvidence({ state, matrix, evidence: verified, criterionIds });
  return Object.freeze({ ...result, artifactAudits: Object.freeze(artifactAudits) });
}
