import { sha256 } from './retrospective-privacy.mjs';

const RECORD_TYPE = 'devrules-conversation-review';
const REPORT_TYPE = 'devrules-conversation-review-report';
const OWNER_COVERAGE = new Set(['complete', 'partial', 'missing', 'duplicated', 'mis-scoped', 'obsolete']);
const OWNER_DISPOSITIONS = new Set(['strengthen', 'merge', 'reroute', 'no-change', 'new-owner', 'retire', 'defer']);
const CAUSAL_STATES = new Set(['confirmed', 'probable', 'unresolved', 'refuted', 'not-applicable']);
const FINDING_CLASSES = new Set(['problem', 'effective-pattern']);
const FINDING_CATEGORIES = new Set([
  'avoidable-blocker',
  'repeated-retry',
  'direction-drift',
  'scope-boundary',
  'version-drift',
  'quality-gap',
  'verification-gap',
  'automation-opportunity',
  'user-correction',
  'effective-pattern',
  'context-continuity',
]);
const TIMELINE_KINDS = new Set([
  'user-direction',
  'user-correction',
  'user-authority',
  'user-question',
  'delegated-direction',
  'assistant-direction',
  'blocker',
  'retry-cluster',
  'boundary-transition',
  'outcome',
  'goal-revision',
  'effective-pattern',
]);
const GOAL_STATES = new Set(['active', 'superseded', 'completed', 'abandoned']);
const METRIC_KEYS = new Set([
  'taskTurns',
  'userInterventions',
  'contextCompactions',
  'assistantMessages',
  'assistantCommentaryMessages',
  'assistantFinalMessages',
  'fileChangeEvents',
  'toolCalls',
  'failedToolCalls',
  'durationHours',
  'distinctMacroPhases',
  'repeatedOwnerTouchTurns',
]);
const REF_PATTERN = /^[a-z0-9][a-z0-9._:-]{0,95}$/;

function fail(message) {
  throw new Error(`invalid conversation review: ${message}`);
}

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object`);
  return value;
}

function array(value, label, minimum = 0) {
  if (!Array.isArray(value) || value.length < minimum) fail(`${label} must contain at least ${minimum} item(s)`);
  return value;
}

function text(value, label, options = {}) {
  const normalized = String(value ?? '').replace(/\s+/g, ' ').trim();
  const minimum = options.minimum ?? 1;
  const maximum = options.maximum ?? 600;
  if (normalized.length < minimum || normalized.length > maximum) {
    fail(`${label} must contain ${minimum}-${maximum} characters`);
  }
  return normalized;
}

function optionalText(value, label, maximum = 600) {
  if (value === undefined || value === null || value === '') return undefined;
  return text(value, label, { maximum });
}

function reference(value, label) {
  const normalized = text(value, label, { maximum: 96 });
  if (!REF_PATTERN.test(normalized)) fail(`${label} must be an opaque lowercase reference`);
  return normalized;
}

function boolean(value, label) {
  if (value !== true && value !== false) fail(`${label} must be boolean`);
  return value;
}

function integer(value, label, minimum = 0) {
  if (!Number.isInteger(value) || value < minimum) fail(`${label} must be an integer >= ${minimum}`);
  return value;
}

function finiteNumber(value, label, minimum = 0) {
  if (!Number.isFinite(value) || value < minimum) fail(`${label} must be a number >= ${minimum}`);
  return value;
}

function isoDate(value, label) {
  const normalized = text(value, label, { maximum: 40 });
  if (Number.isNaN(Date.parse(normalized))) fail(`${label} must be an ISO-compatible date`);
  return new Date(normalized).toISOString();
}

function enumValue(value, label, allowed) {
  const normalized = text(value, label, { maximum: 80 });
  if (!allowed.has(normalized)) fail(`${label} has unsupported value: ${normalized}`);
  return normalized;
}

function relativeOwner(value, label) {
  const normalized = text(value, label, { maximum: 180 }).replaceAll('\\', '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized) || normalized.split('/').includes('..')) {
    fail(`${label} must be a repository-relative owner path`);
  }
  return normalized;
}

function unique(values, label) {
  if (new Set(values).size !== values.length) fail(`${label} must not contain duplicates`);
  return values;
}

function textList(value, label, minimum = 0, maximum = 20) {
  const values = array(value, label, minimum);
  if (values.length > maximum) fail(`${label} must contain at most ${maximum} items`);
  return unique(values.map((entry, index) => text(entry, `${label}[${index}]`, { maximum: 360 })), label);
}

function referenceList(value, label, minimum = 0, maximum = 80) {
  const values = array(value, label, minimum);
  if (values.length > maximum) fail(`${label} must contain at most ${maximum} items`);
  return unique(values.map((entry, index) => reference(entry, `${label}[${index}]`)), label);
}

function normalizeSource(raw) {
  const source = object(raw, 'source');
  const startedAt = optionalText(source.startedAt, 'source.startedAt', 40);
  const endedAt = optionalText(source.endedAt, 'source.endedAt', 40);
  return {
    adapter: reference(source.adapter, 'source.adapter'),
    conversationRef: reference(source.conversationRef, 'source.conversationRef'),
    title: text(source.title, 'source.title', { maximum: 160 }),
    projectRef: reference(source.projectRef, 'source.projectRef'),
    projectLabel: text(source.projectLabel, 'source.projectLabel', { maximum: 80 }),
    ...(startedAt ? { startedAt: isoDate(startedAt, 'source.startedAt') } : {}),
    ...(endedAt ? { endedAt: isoDate(endedAt, 'source.endedAt') } : {}),
  };
}

function normalizeCoverage(raw) {
  const coverage = object(raw, 'coverage');
  const status = enumValue(coverage.status, 'coverage.status', new Set(['complete', 'partial']));
  const normalized = {
    status,
    scope: enumValue(coverage.scope, 'coverage.scope', new Set(['full-conversation', 'bounded-selection'])),
    paginationComplete: boolean(coverage.paginationComplete, 'coverage.paginationComplete'),
    chronological: boolean(coverage.chronological, 'coverage.chronological'),
    exactEventOrderPreserved: boolean(coverage.exactEventOrderPreserved, 'coverage.exactEventOrderPreserved'),
    totalTurns: integer(coverage.totalTurns, 'coverage.totalTurns', 1),
    reviewedTurns: integer(coverage.reviewedTurns, 'coverage.reviewedTurns', 1),
    userInterventionCount: integer(coverage.userInterventionCount, 'coverage.userInterventionCount'),
    mappedUserInterventionCount: integer(coverage.mappedUserInterventionCount, 'coverage.mappedUserInterventionCount'),
    limitations: textList(coverage.limitations || [], 'coverage.limitations', 0, 20),
  };
  if (normalized.reviewedTurns > normalized.totalTurns) fail('coverage.reviewedTurns exceeds totalTurns');
  if (normalized.mappedUserInterventionCount > normalized.userInterventionCount) {
    fail('coverage.mappedUserInterventionCount exceeds userInterventionCount');
  }
  if (status === 'complete' && (
    normalized.scope !== 'full-conversation'
    || !normalized.paginationComplete
    || !normalized.chronological
    || !normalized.exactEventOrderPreserved
    || normalized.reviewedTurns !== normalized.totalTurns
    || normalized.mappedUserInterventionCount !== normalized.userInterventionCount
    || normalized.limitations.length > 0
  )) fail('complete coverage requires full pagination, exact chronology, all turns, all user interventions, and zero limitations');
  return normalized;
}

function normalizeMetrics(raw) {
  const metrics = object(raw, 'metrics');
  if (metrics.countsAreDiagnosticOnly !== true) fail('metrics.countsAreDiagnosticOnly must be true');
  const normalized = { countsAreDiagnosticOnly: true };
  for (const [key, value] of Object.entries(metrics)) {
    if (key === 'countsAreDiagnosticOnly') continue;
    if (!METRIC_KEYS.has(key)) fail(`metrics contains unsupported key: ${key}`);
    normalized[key] = finiteNumber(value, `metrics.${key}`);
  }
  if (normalized.taskTurns === undefined || normalized.userInterventions === undefined) {
    fail('metrics requires taskTurns and userInterventions');
  }
  return normalized;
}

function normalizeTimeline(raw) {
  const timeline = array(raw, 'steeringTimeline', 1).map((entry, index) => {
    const item = object(entry, `steeringTimeline[${index}]`);
    const mappedFindingIds = referenceList(item.mappedFindingIds || [], `steeringTimeline[${index}].mappedFindingIds`);
    return {
      sequence: integer(item.sequence, `steeringTimeline[${index}].sequence`, 1),
      eventRef: reference(item.eventRef, `steeringTimeline[${index}].eventRef`),
      kind: enumValue(item.kind, `steeringTimeline[${index}].kind`, TIMELINE_KINDS),
      summary: text(item.summary, `steeringTimeline[${index}].summary`, { maximum: 500 }),
      effect: text(item.effect, `steeringTimeline[${index}].effect`, { maximum: 500 }),
      mappedFindingIds,
    };
  });
  timeline.forEach((entry, index) => {
    if (entry.sequence !== index + 1) fail('steeringTimeline.sequence must be contiguous and chronological');
  });
  unique(timeline.map((entry) => entry.eventRef), 'steeringTimeline.eventRef');
  return timeline;
}

function normalizeGoals(raw, evidenceRefs) {
  const goals = array(raw, 'goalRevisions', 1).map((entry, index) => {
    const item = object(entry, `goalRevisions[${index}]`);
    const normalized = {
      revisionId: reference(item.revisionId, `goalRevisions[${index}].revisionId`),
      sequence: integer(item.sequence, `goalRevisions[${index}].sequence`, 1),
      status: enumValue(item.status, `goalRevisions[${index}].status`, GOAL_STATES),
      summary: text(item.summary, `goalRevisions[${index}].summary`, { maximum: 500 }),
      reason: text(item.reason, `goalRevisions[${index}].reason`, { maximum: 500 }),
      evidenceRefs: referenceList(item.evidenceRefs, `goalRevisions[${index}].evidenceRefs`, 1),
      ...(item.supersedes ? { supersedes: reference(item.supersedes, `goalRevisions[${index}].supersedes`) } : {}),
    };
    for (const ref of normalized.evidenceRefs) if (!evidenceRefs.has(ref)) fail(`goal revision references unknown evidence: ${ref}`);
    return normalized;
  });
  unique(goals.map((entry) => entry.revisionId), 'goalRevisions.revisionId');
  for (let index = 1; index < goals.length; index += 1) {
    if (goals[index].sequence <= goals[index - 1].sequence) fail('goalRevisions must be chronological');
  }
  const goalIds = new Set(goals.map((entry) => entry.revisionId));
  for (const goal of goals) if (goal.supersedes && !goalIds.has(goal.supersedes)) fail(`goal revision supersedes unknown revision: ${goal.supersedes}`);
  return goals;
}

function normalizeOwnerAudit(raw, label) {
  const audit = object(raw, label);
  const inspectedOwners = unique(array(audit.inspectedOwners, `${label}.inspectedOwners`, 1)
    .map((entry, index) => relativeOwner(entry, `${label}.inspectedOwners[${index}]`)), `${label}.inspectedOwners`);
  const disposition = enumValue(audit.disposition, `${label}.disposition`, OWNER_DISPOSITIONS);
  const canonicalOwner = relativeOwner(audit.canonicalOwner, `${label}.canonicalOwner`);
  const normalized = {
    inspectedOwners,
    coverage: enumValue(audit.coverage, `${label}.coverage`, OWNER_COVERAGE),
    disposition,
    canonicalOwner,
    rationale: text(audit.rationale, `${label}.rationale`, { maximum: 600 }),
  };
  // no-change means an existing owner already satisfies the outcome; an owner
  // with partial, missing or mis-scoped coverage needs a repair disposition.
  if (disposition === 'no-change' && normalized.coverage !== 'complete') {
    fail(`${label}.disposition no-change requires complete owner coverage; ${normalized.coverage} coverage needs strengthen, merge, reroute, new-owner, retire or defer`);
  }
  if (disposition === 'new-owner') {
    const contract = object(audit.independentContract, `${label}.independentContract`);
    normalized.independentContract = {
      trigger: text(contract.trigger, `${label}.independentContract.trigger`, { maximum: 360 }),
      state: text(contract.state, `${label}.independentContract.state`, { maximum: 360 }),
      verification: text(contract.verification, `${label}.independentContract.verification`, { maximum: 360 }),
      reuse: text(contract.reuse, `${label}.independentContract.reuse`, { maximum: 360 }),
    };
  } else if (!inspectedOwners.includes(canonicalOwner)) {
    fail(`${label}.canonicalOwner must be one of inspectedOwners unless disposition is new-owner`);
  }
  return normalized;
}

function normalizeFindings(raw, evidenceRefs) {
  const findings = array(raw, 'findings').map((entry, index) => {
    const item = object(entry, `findings[${index}]`);
    const causalStatus = enumValue(item.causalStatus, `findings[${index}].causalStatus`, CAUSAL_STATES);
    const rootCause = optionalText(item.rootCause, `findings[${index}].rootCause`, 600);
    if (rootCause && causalStatus !== 'confirmed') fail(`findings[${index}].rootCause requires causalStatus=confirmed`);
    const refs = referenceList(item.evidenceRefs, `findings[${index}].evidenceRefs`, 1);
    for (const ref of refs) if (!evidenceRefs.has(ref)) fail(`finding references unknown evidence: ${ref}`);
    const recommendation = object(item.recommendation, `findings[${index}].recommendation`);
    return {
      findingId: reference(item.findingId, `findings[${index}].findingId`),
      classification: enumValue(item.classification, `findings[${index}].classification`, FINDING_CLASSES),
      category: enumValue(item.category, `findings[${index}].category`, FINDING_CATEGORIES),
      summary: text(item.summary, `findings[${index}].summary`, { maximum: 600 }),
      impact: text(item.impact, `findings[${index}].impact`, { maximum: 600 }),
      evidenceRefs: refs,
      causalStatus,
      ...(rootCause ? { rootCause } : {}),
      confidence: enumValue(item.confidence, `findings[${index}].confidence`, new Set(['high', 'medium', 'low'])),
      existingOwnerAudit: normalizeOwnerAudit(item.existingOwnerAudit, `findings[${index}].existingOwnerAudit`),
      recommendation: {
        summary: text(recommendation.summary, `findings[${index}].recommendation.summary`, { maximum: 600 }),
        acceptanceChecks: textList(recommendation.acceptanceChecks, `findings[${index}].recommendation.acceptanceChecks`, 1, 12),
      },
    };
  });
  unique(findings.map((entry) => entry.findingId), 'findings.findingId');
  return findings;
}

function normalizeImprovements(raw, findingIds) {
  const coveredFindings = new Set();
  const improvementInputs = array(raw, 'improvements');
  if (improvementInputs.length > 5) fail('improvements must contain at most 5 integrated actions');
  const improvements = improvementInputs.map((entry, index) => {
    const item = object(entry, `improvements[${index}]`);
    const mapped = referenceList(item.findingIds, `improvements[${index}].findingIds`, 1);
    for (const findingId of mapped) {
      if (!findingIds.has(findingId)) fail(`improvement references unknown finding: ${findingId}`);
      coveredFindings.add(findingId);
    }
    return {
      improvementId: reference(item.improvementId, `improvements[${index}].improvementId`),
      action: enumValue(item.action, `improvements[${index}].action`, OWNER_DISPOSITIONS),
      summary: text(item.summary, `improvements[${index}].summary`, { maximum: 600 }),
      findingIds: mapped,
      canonicalOwners: unique(array(item.canonicalOwners, `improvements[${index}].canonicalOwners`, 1)
        .map((owner, ownerIndex) => relativeOwner(owner, `improvements[${index}].canonicalOwners[${ownerIndex}]`)), `improvements[${index}].canonicalOwners`),
      displacedGuidance: textList(item.displacedGuidance || [], `improvements[${index}].displacedGuidance`, 0, 12),
      acceptanceChecks: textList(item.acceptanceChecks, `improvements[${index}].acceptanceChecks`, 1, 16),
    };
  });
  unique(improvements.map((entry) => entry.improvementId), 'improvements.improvementId');
  for (const findingId of findingIds) if (!coveredFindings.has(findingId)) fail(`finding is not mapped to an improvement: ${findingId}`);
  return improvements;
}

function normalizePrivacy(raw) {
  const privacy = object(raw, 'privacy');
  const normalized = {
    redacted: boolean(privacy.redacted, 'privacy.redacted'),
    rawTranscriptStored: boolean(privacy.rawTranscriptStored, 'privacy.rawTranscriptStored'),
    secretsPresent: boolean(privacy.secretsPresent, 'privacy.secretsPresent'),
    privatePathsPresent: boolean(privacy.privatePathsPresent, 'privacy.privatePathsPresent'),
    evidenceRefsContainRawText: boolean(privacy.evidenceRefsContainRawText, 'privacy.evidenceRefsContainRawText'),
  };
  if (!normalized.redacted || normalized.rawTranscriptStored || normalized.secretsPresent
    || normalized.privatePathsPresent || normalized.evidenceRefsContainRawText) {
    fail('privacy boundary requires redaction and forbids raw transcripts, secrets, private paths, and raw-text evidence refs');
  }
  return normalized;
}

function normalizeProcessing(raw, findings, improvements, coverage) {
  if (raw === undefined) return undefined; // Legacy reports have unknown processing coverage.
  const p = object(raw, 'processing');
  const eventCount = integer(p.eventCount, 'processing.eventCount', 1);
  if (coverage.totalTurns !== eventCount) {
    fail('adapter-event processing requires coverage.totalTurns to equal processing.eventCount');
  }
  const ranges = (value, label) => {
    let previousEnd = 0;
    return array(value, label).map((r) => {
      const start = integer(r.start, `${label}.start`, 1);
      const end = integer(r.end, `${label}.end`, start);
      if (start <= previousEnd || end > eventCount) fail(`${label} must be ordered, disjoint, and within eventCount`);
      previousEnd = end;
      return { start, end };
    });
  };
  const readRanges = ranges(p.readRanges, 'processing.readRanges');
  const reflectedRanges = ranges(p.reflectedRanges, 'processing.reflectedRanges');
  for (const r of reflectedRanges) {
    if (!readRanges.some((read) => read.start <= r.start && read.end >= r.end)) {
      fail('reflected range must be contained in a read range');
    }
  }
  const status = enumValue(p.status, 'processing.status', new Set(['partial', 'complete']));
  if (status === 'complete' && (coverage.status !== 'complete' || reflectedRanges.length !== 1
    || reflectedRanges[0].start !== 1 || reflectedRanges[0].end !== eventCount)) {
    fail('complete processing requires complete evidence and full reflected range');
  }
  const sourceFingerprint = text(p.sourceFingerprint, 'processing.sourceFingerprint');
  if (!/^sha256:[a-f0-9]{64}$/.test(sourceFingerprint)) fail('processing.sourceFingerprint must be a SHA-256 fingerprint');
  const findingIds = new Set(findings.map((f) => f.findingId));
  const experienceLinks = array(p.experienceLinks, 'processing.experienceLinks').map((link) => ({
    findingId: reference(link.findingId, 'experienceLinks.findingId'),
    candidateId: reference(link.candidateId, 'experienceLinks.candidateId'),
    implementationStatus: enumValue(link.implementationStatus, 'experienceLinks.implementationStatus',
      new Set(['proposal-only', 'no-change', 'implemented-unverified', 'verified-local'])),
    effectiveness: enumValue(link.effectiveness, 'experienceLinks.effectiveness', new Set(['not-established', 'observed-once'])),
  }));
  const unlinkedFindings = array(p.unlinkedFindings || [], 'processing.unlinkedFindings').map((rawItem, index) => {
    const item = object(rawItem, `processing.unlinkedFindings[${index}]`);
    const findingId = reference(item.findingId, `processing.unlinkedFindings[${index}].findingId`);
    const finding = findings.find((entry) => entry.findingId === findingId);
    if (!finding) fail(`unlinkedFindings references unknown finding: ${findingId}`);
    if (finding.existingOwnerAudit.disposition !== 'no-change'
      || improvements.filter((entry) => entry.findingIds.includes(findingId))
        .some((entry) => entry.action !== 'no-change')) {
      fail(`unlinked finding requires no-change owner and improvement: ${findingId}`);
    }
    return { findingId, reason: text(item.reason, `processing.unlinkedFindings[${index}].reason`, { maximum: 360 }) };
  });
  unique(unlinkedFindings.map((item) => item.findingId), 'processing.unlinkedFindings.findingId');
  if (experienceLinks.some((link) => !findingIds.has(link.findingId))
    || findings.some((f) => !experienceLinks.some((link) => link.findingId === f.findingId)
      && !unlinkedFindings.some((item) => item.findingId === f.findingId))
    || unlinkedFindings.some((item) => experienceLinks.some((link) => link.findingId === item.findingId))) {
    fail('each finding must have an existing experience candidate or an explicit no-change unlinked disposition');
  }
  return {
    unitRef: reference(p.unitRef, 'processing.unitRef'), sourceFingerprint, eventCount,
    ...(p.pipelineSchemaVersion === undefined ? {} : {
      pipelineSchemaVersion: integer(p.pipelineSchemaVersion, 'processing.pipelineSchemaVersion', 1),
    }),
    sourceRecordCount: integer(p.sourceRecordCount, 'processing.sourceRecordCount', 1),
    coordinateSystem: enumValue(p.coordinateSystem, 'processing.coordinateSystem', new Set(['adapter-event-v1'])),
    evidenceScope: text(p.evidenceScope, 'processing.evidenceScope', { maximum: 300 }),
    status, readRanges, reflectedRanges, experienceLinks,
    ...(unlinkedFindings.length ? { unlinkedFindings } : {}),
    reason: text(p.reason, 'processing.reason', { maximum: 600 }),
  };
}

export function buildConversationReviewRecord(raw) {
  const input = object(raw, 'input');
  if (input.schemaVersion !== 1) fail(`unsupported schemaVersion: ${input.schemaVersion}`);
  if (input.recordType !== RECORD_TYPE) fail(`recordType must be ${RECORD_TYPE}`);
  const steeringTimeline = normalizeTimeline(input.steeringTimeline);
  const evidenceRefs = new Set(steeringTimeline.map((entry) => entry.eventRef));
  const coverage = normalizeCoverage(input.coverage);
  const metrics = normalizeMetrics(input.metrics);
  if (metrics.taskTurns !== coverage.totalTurns || metrics.userInterventions !== coverage.userInterventionCount) {
    fail('metrics taskTurns and userInterventions must match coverage counts');
  }
  const userEvents = steeringTimeline.filter((entry) => entry.kind.startsWith('user-'));
  const mappedUserEvents = userEvents.filter((entry) => entry.mappedFindingIds.length > 0);
  if (userEvents.length !== coverage.userInterventionCount || mappedUserEvents.length !== coverage.mappedUserInterventionCount) {
    fail('coverage user-intervention counts must match steeringTimeline');
  }
  const findings = normalizeFindings(input.findings, evidenceRefs);
  const findingIds = new Set(findings.map((entry) => entry.findingId));
  for (const event of steeringTimeline) {
    for (const findingId of event.mappedFindingIds) if (!findingIds.has(findingId)) fail(`timeline references unknown finding: ${findingId}`);
  }
  const generatedAt = isoDate(input.generatedAt, 'generatedAt');
  const improvements = normalizeImprovements(input.improvements, findingIds);
  const normalized = {
    schemaVersion: 1,
    recordType: REPORT_TYPE,
    generatedAt,
    analysisMode: enumValue(input.analysisMode, 'analysisMode', new Set(['host-assisted-redacted-structured-review', 'deterministic-local'])),
    source: normalizeSource(input.source),
    coverage,
    metrics,
    steeringTimeline,
    goalRevisions: normalizeGoals(input.goalRevisions, evidenceRefs),
    findings,
    improvements,
    privacy: normalizePrivacy(input.privacy),
    limitations: textList(input.limitations || [], 'limitations', 0, 20),
    ...(input.processing === undefined ? {} : { processing: normalizeProcessing(input.processing, findings, improvements, coverage) }),
  };
  const semantic = { ...normalized };
  delete semantic.generatedAt;
  const digest = sha256(JSON.stringify(semantic));
  return {
    ...normalized,
    reviewId: `conversation-review-${digest.slice(0, 20)}`,
    contentDigest: digest,
  };
}
