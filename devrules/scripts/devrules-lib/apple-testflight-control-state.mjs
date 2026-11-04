import {
  DEFECT_STATUSES,
  DISTRIBUTION_STATUSES,
  QA_STATUSES,
  SEVERITIES,
  TEST_STATUSES,
  assertEnum,
  carryForwardTests,
  deduplicateTests,
  defaultBaselineTests,
  defaultSmokeTests,
  deriveChanges,
  deriveQaStatus,
  fingerprint,
  nonEmpty,
  normalizeChanges,
  normalizeDefects,
  normalizeTests,
  optionalString,
  positiveInteger,
  requireObject,
  slug,
  stringArray,
  validateSha256,
} from './apple-testflight-control-values.mjs';

export { canonicalJson, fingerprint } from './apple-testflight-control-values.mjs';

export const TESTFLIGHT_SCHEMA_VERSION = 1;
export const TESTFLIGHT_APPROVAL_GATES = [
  'candidate-selection',
  'materials',
  'review-submission',
  'store-release',
];

export function testFlightCandidateId(state, build, releaseVersion = build.marketingVersion) {
  const prefix = state.app.candidateIdPrefix
    ? normalizeCandidateIdPrefix(state.app.candidateIdPrefix, 'app.candidateIdPrefix')
    : slug(state.app.platform);
  return `${prefix}-${nonEmpty(releaseVersion, 'releaseVersion')}-${positiveInteger(build.buildNumber, 'buildNumber')}`;
}

export function createTestFlightState(spec, now = new Date().toISOString()) {
  requireObject(spec, 'initialization input');
  const app = requireObject(spec.app, 'app');
  const baseline = requireObject(spec.baseline, 'baseline');
  const buildNumber = positiveInteger(baseline.buildNumber, 'baseline.buildNumber');
  const marketingVersion = nonEmpty(baseline.marketingVersion, 'baseline.marketingVersion');
  const platform = nonEmpty(app.platform ?? 'iOS', 'app.platform');
  assertEnum(baseline.distributionStatus ?? 'unknown', DISTRIBUTION_STATUSES, 'baseline.distributionStatus');
  assertEnum(baseline.qaStatus ?? 'pending', QA_STATUSES, 'baseline.qaStatus');
  validateSha256(baseline.ipaSha256, 'baseline.ipaSha256', true);
  const sourceCommit = optionalString(baseline.sourceCommit);
  const comparisonCommit = nonEmpty(
    baseline.comparisonCommit ?? sourceCommit,
    'baseline.comparisonCommit',
  );
  const tests = normalizeTests(baseline.tests ?? defaultBaselineTests());
  const build = {
    buildNumber,
    marketingVersion,
    managedSequence: 1,
    adoptedBaseline: true,
    createdAt: now,
    source: {
      commit: sourceCommit,
      provenance: sourceCommit ? 'explicit-evidence' : 'legacy-unverified',
      comparisonCommit,
    },
    distribution: {
      status: baseline.distributionStatus ?? 'unknown',
      appleBuildId: optionalString(baseline.appleBuildId),
      internalGroup: nonEmpty(app.internalGroup, 'app.internalGroup'),
      externalGroupAssigned: Boolean(baseline.externalGroupAssigned),
      readbackAt: optionalString(baseline.readbackAt),
      ipaSha256: optionalString(baseline.ipaSha256),
    },
    delta: {
      kind: 'adopted-baseline',
      summary: nonEmpty(
        baseline.summary ?? '从当前 TestFlight 状态开始受管；更早 Build 不回填。',
        'baseline.summary',
      ),
      changes: normalizeChanges(baseline.changes ?? []),
    },
    qa: {
      status: baseline.qaStatus ?? 'pending',
      tests,
      lastUpdatedAt: now,
    },
    defects: normalizeDefects(baseline.defects ?? []),
    knownIssues: stringArray(baseline.knownIssues ?? [], 'baseline.knownIssues'),
  };
  const state = {
    schemaVersion: TESTFLIGHT_SCHEMA_VERSION,
    recordType: 'apple-testflight-release-control',
    app: {
      name: nonEmpty(app.name, 'app.name'),
      platform,
      candidateIdPrefix: normalizeCandidateIdPrefix(
        app.candidateIdPrefix ?? slug(platform),
        'app.candidateIdPrefix',
      ),
      bundleId: nonEmpty(app.bundleId, 'app.bundleId'),
      appStoreConnectAppId: optionalString(app.appStoreConnectAppId),
      teamId: optionalString(app.teamId),
      internalGroup: nonEmpty(app.internalGroup, 'app.internalGroup'),
      externalGroup: optionalString(app.externalGroup),
    },
    policy: {
      historyPolicy: 'adopt-current',
      firstManagedBuild: buildNumber,
      buildNumberStrategy: 'global-monotonic-never-reuse',
      marketingVersionIndependentFromBuildSequence: true,
      oneUploadApprovalPerBuild: true,
      formalReleaseRequiresExplicitUserApproval: true,
      formalReleaseGates: [...TESTFLIGHT_APPROVAL_GATES],
    },
    baseline: {
      initializedAt: now,
      initializedFromBuild: buildNumber,
      ignoredHistoryBeforeBuild: buildNumber,
      rationale: nonEmpty(
        spec.rationale ?? '以当前已提交的 TestFlight Build 为第一条受管记录，不追溯未知历史。',
        'rationale',
      ),
    },
    builds: [build],
    releaseCandidates: [],
    updatedAt: now,
  };
  assertValidTestFlightState(state);
  return state;
}

export function prepareTestFlightBuild(state, spec, evidence, now = new Date().toISOString()) {
  assertValidTestFlightState(state);
  requireObject(spec, 'prepare input');
  requireObject(evidence, 'build evidence');
  const previous = latestBuild(state);
  const buildNumber = positiveInteger(spec.buildNumber, 'buildNumber');
  if (state.builds.some((build) => build.buildNumber === buildNumber)) {
    throw new Error(`Build ${buildNumber} already exists`);
  }
  if (buildNumber <= previous.buildNumber) {
    throw new Error(`Build number must be greater than ${previous.buildNumber}`);
  }
  const changes = normalizeChanges(spec.changes ?? deriveChanges(evidence));
  if (changes.length === 0) throw new Error('A new Build requires at least one reviewed change');
  const tests = deduplicateTests([
    ...(spec.tests ?? []),
    ...carryForwardTests(state, previous),
    ...defaultSmokeTests(),
  ]);
  const build = {
    buildNumber,
    marketingVersion: nonEmpty(spec.marketingVersion, 'marketingVersion'),
    managedSequence: state.builds.length + 1,
    adoptedBaseline: false,
    createdAt: now,
    source: {
      commit: nonEmpty(evidence.toCommit, 'evidence.toCommit'),
      provenance: 'explicit-build-source',
      comparisonCommit: nonEmpty(evidence.toCommit, 'evidence.toCommit'),
    },
    distribution: {
      status: 'not-uploaded',
      appleBuildId: null,
      internalGroup: state.app.internalGroup,
      externalGroupAssigned: false,
      readbackAt: null,
      ipaSha256: null,
    },
    delta: {
      kind: 'incremental',
      previousManagedBuild: previous.buildNumber,
      summary: nonEmpty(spec.summary, 'summary'),
      changes,
      evidence,
    },
    qa: { status: 'pending', tests, lastUpdatedAt: now },
    defects: [],
    knownIssues: stringArray(spec.knownIssues ?? [], 'knownIssues'),
  };
  state.builds.push(build);
  state.updatedAt = now;
  assertValidTestFlightState(state);
  return build;
}

export function recordTestFlightDistribution(state, spec, now = new Date().toISOString()) {
  assertValidTestFlightState(state);
  const build = findBuild(state, positiveInteger(spec.buildNumber, 'buildNumber'));
  assertEnum(spec.status, DISTRIBUTION_STATUSES, 'status');
  validateSha256(spec.ipaSha256, 'ipaSha256', spec.status === 'not-uploaded');
  if (['internal-testing', 'external-testing'].includes(spec.status) && !spec.appleBuildId) {
    throw new Error('A distributed Build requires appleBuildId');
  }
  build.distribution = {
    ...build.distribution,
    status: spec.status,
    appleBuildId: optionalString(spec.appleBuildId),
    ipaSha256: optionalString(spec.ipaSha256),
    internalGroup: nonEmpty(spec.internalGroup ?? state.app.internalGroup, 'internalGroup'),
    externalGroupAssigned: Boolean(spec.externalGroupAssigned),
    readbackAt: nonEmpty(spec.readbackAt ?? now, 'readbackAt'),
  };
  state.updatedAt = now;
  return build;
}

export function recordTestFlightQa(state, spec, now = new Date().toISOString()) {
  assertValidTestFlightState(state);
  const build = findBuild(state, positiveInteger(spec.buildNumber, 'buildNumber'));
  for (const result of spec.results ?? []) {
    const test = build.qa.tests.find((entry) => entry.id === result.testId);
    if (!test) throw new Error(`Unknown test ID for Build ${build.buildNumber}: ${result.testId}`);
    assertEnum(result.status, TEST_STATUSES, `result ${result.testId}.status`);
    Object.assign(test, {
      status: result.status,
      device: optionalString(result.device),
      os: optionalString(result.os),
      evidence: optionalString(result.evidence),
      notes: optionalString(result.notes),
      updatedAt: now,
    });
  }
  for (const defect of normalizeDefects(spec.defects ?? [])) {
    const existing = build.defects.find((entry) => entry.id === defect.id);
    if (existing) Object.assign(existing, defect, { updatedAt: now });
    else build.defects.push({ ...defect, createdAt: now, updatedAt: now });
  }
  for (const defectId of spec.resolvedDefectIds ?? []) {
    const defect = state.builds.flatMap((entry) => entry.defects).find((entry) => entry.id === defectId);
    if (!defect) throw new Error(`Unknown defect ID: ${defectId}`);
    defect.status = 'resolved';
    defect.resolvedInBuild = build.buildNumber;
    defect.updatedAt = now;
  }
  build.qa.status = deriveQaStatus(build.qa.tests);
  build.qa.lastUpdatedAt = now;
  state.updatedAt = now;
  return build;
}

export function promoteTestFlightBuild(state, spec, materialEvidence, now = new Date().toISOString()) {
  assertValidTestFlightState(state);
  const build = findBuild(state, positiveInteger(spec.buildNumber, 'buildNumber'));
  const releaseVersion = nonEmpty(spec.releaseVersion, 'releaseVersion');
  if (build.marketingVersion !== releaseVersion) {
    throw new Error(`Build ${build.buildNumber} is ${build.marketingVersion}; it cannot be promoted as ${releaseVersion}`);
  }
  if (build.qa.status !== 'passed') throw new Error(`Build ${build.buildNumber} QA must be passed`);
  if (!['internal-testing', 'external-testing'].includes(build.distribution.status)) {
    throw new Error(`Build ${build.buildNumber} must be distributed through TestFlight`);
  }
  if (!build.source.commit || !build.distribution.appleBuildId || !build.distribution.ipaSha256) {
    throw new Error(`Build ${build.buildNumber} lacks exact source, Apple Build ID, or IPA hash`);
  }
  const blocking = allDefects(state).filter((item) => item.status === 'open' && ['S0', 'S1'].includes(item.severity));
  if (blocking.length) throw new Error(`Open blocking defects: ${blocking.map((item) => item.id).join(', ')}`);
  const knownLimitations = stringArray(spec.knownLimitations ?? [], 'knownLimitations');
  const unaccounted = allDefects(state)
    .filter((item) => ['open', 'accepted'].includes(item.status))
    .filter((item) => !knownLimitations.some((text) => text.includes(item.id)));
  if (unaccounted.length) {
    throw new Error(`Known limitations must reference unresolved defects: ${unaccounted.map((item) => item.id).join(', ')}`);
  }
  const authority = normalizeAuthority(spec.selectionAuthority, 'candidate selection');
  const candidateId = testFlightCandidateId(state, build, releaseVersion);
  if (spec.candidateId !== undefined && nonEmpty(spec.candidateId, 'candidateId') !== candidateId) {
    throw new Error(`candidateId must match the managed candidate identity: ${candidateId}`);
  }
  const core = {
    candidateId,
    releaseVersion,
    buildNumber: build.buildNumber,
    sourceCommit: build.source.commit,
    appleBuildId: build.distribution.appleBuildId,
    ipaSha256: build.distribution.ipaSha256,
    buildEvidenceFingerprint: fingerprint(buildReleaseEvidence(build)),
    releaseNotes: stringArray(spec.releaseNotes, 'releaseNotes', true),
    knownLimitations,
    materialRefs: stringArray(spec.materialRefs ?? [], 'materialRefs'),
    materialEvidence,
    launchPlanPath: optionalString(spec.launchPlanPath),
  };
  const materialFingerprint = fingerprint(core);
  const index = state.releaseCandidates.findIndex((item) => item.candidateId === candidateId);
  const existing = index >= 0 ? state.releaseCandidates[index] : null;
  const approvals = existing?.materialFingerprint === materialFingerprint ? existing.approvals : [];
  const candidate = {
    ...core,
    status: 'prepared',
    materialFingerprint,
    preparedAt: now,
    approvals: upsertApproval(approvals, {
      gate: 'candidate-selection',
      fingerprint: materialFingerprint,
      ...authority,
    }),
  };
  if (index >= 0) state.releaseCandidates[index] = candidate;
  else state.releaseCandidates.push(candidate);
  state.updatedAt = now;
  return candidate;
}

export function approveTestFlightCandidate(state, spec, now = new Date().toISOString()) {
  assertValidTestFlightState(state);
  const candidate = state.releaseCandidates.find((item) => item.candidateId === spec.candidateId);
  if (!candidate) throw new Error(`Unknown release candidate: ${spec.candidateId}`);
  if (!TESTFLIGHT_APPROVAL_GATES.includes(spec.gate) || spec.gate === 'candidate-selection') {
    throw new Error(`Unsupported approval gate: ${spec.gate}`);
  }
  const prerequisite = {
    materials: 'candidate-selection',
    'review-submission': 'materials',
    'store-release': 'review-submission',
  }[spec.gate];
  requireCurrentApproval(candidate, prerequisite);
  if (spec.gate === 'store-release') {
    if (spec.providerReadback?.status !== 'approved') {
      throw new Error('Store release approval requires App Store provider readback status approved');
    }
    if (Number(spec.providerReadback.buildNumber) !== candidate.buildNumber) {
      throw new Error('Provider readback Build does not match the candidate');
    }
  }
  const authority = normalizeAuthority(spec.authority, spec.gate);
  candidate.approvals = upsertApproval(candidate.approvals, {
    gate: spec.gate,
    fingerprint: candidate.materialFingerprint,
    ...authority,
    providerReadback: spec.providerReadback ?? null,
    approvedAt: authority.confirmedAt ?? now,
  });
  candidate.status = {
    materials: 'materials-approved',
    'review-submission': 'submission-authorized',
    'store-release': 'release-authorized',
  }[spec.gate];
  state.updatedAt = now;
  return candidate;
}

export function auditTestFlightState(state, materialEvidenceFor, stage = 'registry') {
  const errors = [];
  try {
    assertValidTestFlightState(state);
    if (['candidate', 'submission', 'release'].includes(stage)) {
      const candidate = state.releaseCandidates.at(-1);
      if (!candidate) throw new Error('No formal release candidate exists');
      const build = findBuild(state, candidate.buildNumber);
      if (build.qa.status !== 'passed') throw new Error(`Candidate Build ${build.buildNumber} QA is no longer passed`);
      if (fingerprint(buildReleaseEvidence(build)) !== candidate.buildEvidenceFingerprint) {
        throw new Error(`Candidate ${candidate.candidateId} Build evidence changed`);
      }
      if (fingerprint(materialEvidenceFor(candidate.materialRefs)) !== fingerprint(candidate.materialEvidence)) {
        throw new Error(`Candidate ${candidate.candidateId} materials changed`);
      }
      requireCurrentApproval(candidate, 'candidate-selection');
      if (['submission', 'release'].includes(stage)) {
        requireCurrentApproval(candidate, 'materials');
        requireCurrentApproval(candidate, 'review-submission');
      }
      if (stage === 'release') requireCurrentApproval(candidate, 'store-release');
    }
  } catch (error) {
    errors.push(error.message);
  }
  return { ok: errors.length === 0, stage, errors };
}

export function assertValidTestFlightState(state) {
  if (state?.schemaVersion !== TESTFLIGHT_SCHEMA_VERSION || state?.recordType !== 'apple-testflight-release-control') {
    throw new Error(`Unsupported TestFlight state schema: ${state?.schemaVersion}`);
  }
  if (!Array.isArray(state.builds) || state.builds.length === 0) throw new Error('State requires at least one Build');
  if (state.app?.candidateIdPrefix !== undefined) {
    normalizeCandidateIdPrefix(state.app.candidateIdPrefix, 'app.candidateIdPrefix');
  }
  let previous = 0;
  const seen = new Set();
  for (const build of state.builds) {
    positiveInteger(build.buildNumber, 'build.buildNumber');
    if (seen.has(build.buildNumber) || build.buildNumber <= previous) throw new Error('Build numbers must be unique and increasing');
    seen.add(build.buildNumber);
    previous = build.buildNumber;
    nonEmpty(build.marketingVersion, 'build.marketingVersion');
    assertEnum(build.distribution?.status, DISTRIBUTION_STATUSES, 'build.distribution.status');
    assertEnum(build.qa?.status, QA_STATUSES, 'build.qa.status');
    validateSha256(build.distribution?.ipaSha256, 'build.distribution.ipaSha256', true);
    const testIds = new Set();
    for (const test of build.qa?.tests ?? []) {
      if (testIds.has(test.id)) throw new Error(`Duplicate test ID in Build ${build.buildNumber}: ${test.id}`);
      testIds.add(nonEmpty(test.id, 'test.id'));
      assertEnum(test.status, TEST_STATUSES, `test ${test.id}.status`);
    }
    for (const defect of build.defects ?? []) {
      assertEnum(defect.status, DEFECT_STATUSES, `defect ${defect.id}.status`);
      assertEnum(defect.severity, SEVERITIES, `defect ${defect.id}.severity`);
      if (defect.status === 'accepted' && ['S0', 'S1'].includes(defect.severity)) {
        throw new Error(`Blocking defect ${defect.id} cannot be accepted`);
      }
    }
  }
  for (const candidate of state.releaseCandidates ?? []) {
    const build = findBuild(state, candidate.buildNumber);
    if (build.marketingVersion !== candidate.releaseVersion) throw new Error(`Candidate ${candidate.candidateId} version mismatch`);
    if (fingerprint(candidateCore(candidate)) !== candidate.materialFingerprint) {
      throw new Error(`Candidate ${candidate.candidateId} fingerprint is stale`);
    }
  }
  return true;
}

function buildReleaseEvidence(build) {
  return {
    buildNumber: build.buildNumber,
    marketingVersion: build.marketingVersion,
    sourceCommit: build.source.commit,
    distribution: build.distribution,
    qa: build.qa,
    defects: build.defects,
    knownIssues: build.knownIssues,
  };
}

function candidateCore(candidate) {
  return {
    candidateId: candidate.candidateId,
    releaseVersion: candidate.releaseVersion,
    buildNumber: candidate.buildNumber,
    sourceCommit: candidate.sourceCommit,
    appleBuildId: candidate.appleBuildId,
    ipaSha256: candidate.ipaSha256,
    buildEvidenceFingerprint: candidate.buildEvidenceFingerprint,
    releaseNotes: candidate.releaseNotes,
    knownLimitations: candidate.knownLimitations,
    materialRefs: candidate.materialRefs,
    materialEvidence: candidate.materialEvidence,
    launchPlanPath: candidate.launchPlanPath,
  };
}

function normalizeAuthority(authority, label) {
  requireObject(authority, `${label} authority`);
  if (authority.confirmedBy !== 'user') throw new Error(`${label} must be explicitly confirmed by the user`);
  return {
    confirmedBy: 'user',
    confirmedAt: nonEmpty(authority.confirmedAt, `${label}.confirmedAt`),
    evidenceRef: nonEmpty(authority.evidenceRef, `${label}.evidenceRef`),
  };
}

function requireCurrentApproval(candidate, gate) {
  const approval = candidate.approvals.find((item) => item.gate === gate);
  if (!approval || approval.fingerprint !== candidate.materialFingerprint) {
    throw new Error(`Candidate ${candidate.candidateId} lacks current user approval for ${gate}`);
  }
  return approval;
}

function upsertApproval(approvals, approval) {
  return [...approvals.filter((item) => item.gate !== approval.gate), approval];
}

function findBuild(state, buildNumber) {
  const build = state.builds.find((item) => item.buildNumber === buildNumber);
  if (!build) throw new Error(`Unknown Build ${buildNumber}`);
  return build;
}

function latestBuild(state) {
  return state.builds.at(-1);
}

function allDefects(state) {
  return state.builds.flatMap((build) => build.defects ?? []);
}

function normalizeCandidateIdPrefix(value, label) {
  const prefix = nonEmpty(value, label);
  if (prefix !== slug(prefix) || !/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/.test(prefix)) {
    throw new Error(`${label} must be a lowercase slug`);
  }
  return prefix;
}
