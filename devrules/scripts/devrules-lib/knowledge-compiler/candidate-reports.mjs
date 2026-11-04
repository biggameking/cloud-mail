import {
  assertCandidatePackage,
  assertEvaluation,
  stableClone,
} from './contract.mjs';

export function extractionSummary(extractionRecord) {
  if (!extractionRecord) return null;
  return {
    extractionId: extractionRecord.extractionId,
    providerId: extractionRecord.providerId,
    providerDigest: extractionRecord.providerDigest,
    status: extractionRecord.status,
    requestedSourceIds: [...extractionRecord.requestedSourceIds],
    processedSourceIds: [...extractionRecord.processedSourceIds],
    failedSources: stableClone(extractionRecord.failedSources),
    observations: stableClone(extractionRecord.observations),
  };
}

export function buildCandidateReports({
  sourceSet,
  extractionRecord,
  knowledgeIr,
  securityDecision,
  rightsDecision,
}) {
  const provenance = {
    schemaVersion: 1,
    recordType: 'devrules-private-candidate-provenance',
    sourceSetId: sourceSet.sourceSetId,
    irId: knowledgeIr.irId,
    sources: sourceSet.sources.map((source) => ({
      sourceId: source.sourceId,
      contentDigest: source.contentDigest,
      mediaType: source.mediaType,
      acquisitionMethod: source.acquisitionMethod,
      rightsClass: source.rightsClass,
      confidentialityClass: source.confidentialityClass,
      egressPolicy: source.egressPolicy,
      status: source.status,
      ...(source.portableRef ? { portableRef: source.portableRef } : {}),
      ...(source.observedDate ? { observedDate: source.observedDate } : {}),
    })),
    claims: knowledgeIr.claims.map((claim) => ({
      claimId: claim.claimId,
      claimType: claim.claimType,
      evidenceState: claim.evidenceState,
      operationalUse: claim.operationalUse,
      supportingUnitIds: [...claim.supportingUnitIds],
      limits: [...(claim.limits || [])],
    })),
  };

  const coverage = {
    schemaVersion: 1,
    recordType: 'devrules-private-candidate-coverage',
    irId: knowledgeIr.irId,
    units: knowledgeIr.units.map((unit) => {
      const disposition = knowledgeIr.coverage.find((entry) => entry.unitId === unit.unitId);
      return {
        unitId: unit.unitId,
        sourceId: unit.sourceId,
        kind: unit.kind,
        ordinal: unit.ordinal,
        contentDigest: unit.contentDigest,
        ...(unit.parentUnitId ? { parentUnitId: unit.parentUnitId } : {}),
        ...(unit.title ? { title: unit.title } : {}),
        ...(unit.sourceLocator ? { sourceLocator: unit.sourceLocator } : {}),
        disposition: disposition?.disposition,
        reason: disposition?.reason || 'not supplied',
      };
    }),
    extraction: extractionSummary(extractionRecord),
  };

  const security = {
    schemaVersion: 1,
    recordType: 'devrules-private-candidate-security-review',
    state: securityDecision.state,
    findings: [...new Set([
      ...knowledgeIr.governance.securityFindings,
      ...securityDecision.findings,
    ])],
    generatedExecutablePresent: knowledgeIr.governance.generatedExecutablePresent,
    generatedExecutableReviewed: securityDecision.generatedExecutableReviewed,
    generatedExecutableExecuted: false,
  };
  if (
    security.state === 'pass'
    && security.generatedExecutablePresent
    && !security.generatedExecutableReviewed
  ) throw new Error('security cannot pass an unreviewed generated executable');

  const rights = {
    schemaVersion: 1,
    recordType: 'devrules-private-candidate-rights-review',
    state: rightsDecision.state,
    allowedLanes: [...rightsDecision.allowedLanes].sort(),
    findings: [...new Set([
      ...knowledgeIr.governance.rightsFindings,
      ...rightsDecision.findings,
    ])],
    sourcePolicies: sourceSet.sources.map((source) => ({
      sourceId: source.sourceId,
      rightsClass: source.rightsClass,
      confidentialityClass: source.confidentialityClass,
      egressPolicy: source.egressPolicy,
    })),
  };

  return { provenance, coverage, security, rights };
}

export function evaluationReport(candidateId, evaluation = null) {
  if (evaluation !== null) {
    assertEvaluation(evaluation);
    if (evaluation.candidateId !== candidateId) {
      throw new Error('evaluation.candidateId does not match the candidate');
    }
  }
  const unknownMetrics = evaluation
    ? [
      ...new Set([
        ...evaluation.comparison
          .filter((entry) => entry.state === 'unknown')
          .map((entry) => entry.metric),
        ...evaluation.baseline.observations
          .filter((entry) => entry.state === 'unknown')
          .map((entry) => entry.metric),
        ...evaluation.candidate.observations
          .filter((entry) => entry.state === 'unknown')
          .map((entry) => entry.metric),
      ]),
    ].sort()
    : ['comparative evaluation has not been executed'];
  return {
    schemaVersion: 1,
    recordType: 'devrules-private-candidate-evaluation-report',
    candidateId,
    state: evaluation?.overallState || 'unknown',
    baselineCompared: Boolean(evaluation),
    unknownMetrics,
    evaluation: evaluation ? stableClone(evaluation) : null,
  };
}

export function candidatePackageFrom({
  candidateId,
  sourceSet,
  skillPlan,
  knowledgeIr,
  reports,
  evaluation,
  state = 'candidate',
}) {
  const evaluationSummary = evaluationReport(candidateId, evaluation);
  const claimCount = knowledgeIr.claims.length;
  const reachableClaimCount = knowledgeIr.claims.filter((claim) => (
    claim.supportingUnitIds.length > 0
    || ['compiler-inference', 'unknown'].includes(claim.claimType)
  )).length;
  const candidatePackage = {
    schemaVersion: 1,
    candidateId,
    state,
    candidateClass: skillPlan.candidateClass,
    sourceDigests: [...new Set(sourceSet.sources.map((source) => source.contentDigest))].sort(),
    files: [...skillPlan.files],
    provenance: {
      claimCount,
      reachableClaimCount,
      inferenceCount: knowledgeIr.claims.filter((claim) => claim.claimType === 'compiler-inference').length,
    },
    coverage: {
      unitCount: knowledgeIr.units.length,
      disposedUnitCount: knowledgeIr.coverage.length,
      unresolvedUnitCount: knowledgeIr.coverage.filter((entry) => entry.disposition === 'unresolved').length,
    },
    security: {
      state: reports.security.state,
      findings: [...reports.security.findings],
      generatedExecutablePresent: reports.security.generatedExecutablePresent,
      generatedExecutableExecuted: false,
    },
    rights: {
      state: reports.rights.state,
      allowedLanes: [...reports.rights.allowedLanes],
      findings: [...reports.rights.findings],
    },
    evaluation: {
      state: evaluationSummary.state,
      baselineCompared: evaluationSummary.baselineCompared,
      unknownMetrics: [...evaluationSummary.unknownMetrics],
    },
    publicationPolicy: {
      privateUseAllowed: reports.rights.state !== 'fail',
      maintainedPrivateReviewAllowed: (
        reports.rights.state === 'pass'
        && reports.rights.allowedLanes.includes('maintained-private-review')
      ),
      publicReviewAllowed: (
        reports.rights.state === 'pass'
        && reports.rights.allowedLanes.includes('public-review-required')
      ),
      reason: reports.rights.state === 'pass'
        ? 'Use remains limited to the explicitly reviewed lanes.'
        : 'Rights remain failed or unknown; retain the candidate privately.',
    },
    maintainedAuthority: false,
    hostProjection: false,
  };
  assertCandidatePackage(candidatePackage);
  return { candidatePackage, evaluationSummary };
}

export function manifestFrom({
  identity,
  sourceSet,
  knowledgeIr,
  skillPlan,
  candidateId,
  state,
}) {
  return {
    schemaVersion: 1,
    recordType: 'devrules-private-candidate-manifest',
    candidateId,
    state,
    skillId: identity.skillId,
    displayName: identity.displayName,
    description: identity.description,
    sourceSetId: sourceSet.sourceSetId,
    irId: knowledgeIr.irId,
    planId: skillPlan.planId,
    formationOutcome: skillPlan.formationOutcome,
    candidateClass: skillPlan.candidateClass,
    sourceBound: skillPlan.sourceBound,
    targetLane: skillPlan.targetLane,
    targetTasks: [...skillPlan.targetTasks],
    triggers: [...skillPlan.triggers],
    maintainedAuthority: false,
    hostProjection: false,
    publicationAuthorized: false,
  };
}
