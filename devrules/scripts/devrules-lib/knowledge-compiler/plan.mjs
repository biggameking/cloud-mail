import {
  assertIntake,
  assertPlannerOutput,
  canonicalizeIntake,
  digestObject,
  forbiddenDestinationReason,
  privateRightsClass,
  publicRightsClass,
} from './contract.mjs';

const CANDIDATE_OUTCOMES = new Set([
  'UPDATE_EXISTING',
  'PRIVATE_SOURCE_BOUND_CANDIDATE',
  'GENERALIZED_OPERATIONAL_CANDIDATE',
  'HYBRID_CANDIDATE',
]);

const COMPARATIVE_METRICS = Object.freeze([
  'routing',
  'evidence-discovery',
  'correctness',
  'provenance',
  'unsupported-claims',
  'completeness',
  'irrelevant-opens',
  'context-cost',
  'operational-value',
  'update-locality',
  'security',
  'rights',
  'model-cost',
]);

const STANDARD_DENIED_DESTINATIONS = Object.freeze([
  'core-skills/',
  '.claude/skills/',
  '.agents/skills/',
  '.codex/skills/',
  '.cursor/skills/',
  'generated Skill manifests',
  'maintained default branches',
  'public publication endpoints',
]);

function gate(id, state, reason) {
  return { id, state, reason };
}

function blocker(code, reason, recovery) {
  return recovery ? { code, reason, recovery } : { code, reason };
}

function sourceSummary(prefix, sources, describe) {
  const detail = `${prefix}${sources.map(describe).join(', ')}`;
  return detail.length <= 2000
    ? detail
    : `${prefix}${sources.length} records (see intake.sources for exact identities and status).`;
}

function destinationSummary(findings) {
  const detail = findings.map((entry) => `${entry.field}=${entry.value} is forbidden: ${entry.reason}.`).join(' ');
  // Exact references remain in deniedDestinations; only diagnostic prose is bounded.
  return detail.length <= 2000
    ? detail
    : findings.map((entry) => `${entry.field} is forbidden: ${entry.reason}. See deniedDestinations for the exact reference.`).join(' ');
}

function operationalSignalCount(operationality) {
  return [
    operationality.procedures,
    operationality.decisionRules,
    operationality.validations,
    operationality.stableTriggers,
  ].filter(Boolean).length;
}

function candidateClass(outcome) {
  if (outcome === 'PRIVATE_SOURCE_BOUND_CANDIDATE') return 'source-bound-reference';
  if (outcome === 'GENERALIZED_OPERATIONAL_CANDIDATE') return 'operational-procedure';
  if (outcome === 'HYBRID_CANDIDATE') return 'hybrid';
  if (outcome === 'UPDATE_EXISTING') return 'hybrid';
  return 'none';
}

function requiredStages(intake, outcome) {
  const stages = ['intake', 'rights-confidentiality'];

  if (intake.scope === 'research-first') stages.push('acquisition');
  if (outcome !== 'ANALYZE_ONLY') {
    stages.push('extraction', 'knowledge-ir');
  }
  if (['multi-source-synthesis', 'research-first'].includes(intake.scope)) {
    stages.push('research-conflict');
  }
  if (CANDIDATE_OUTCOMES.has(outcome)) {
    stages.push(
      'operationalization',
      'candidate-rendering',
      'validation-evaluation',
    );
    if (
      outcome === 'UPDATE_EXISTING'
      || outcome === 'GENERALIZED_OPERATIONAL_CANDIDATE'
    ) {
      stages.push('promotion-review');
    }
  }
  return [...new Set(stages)];
}

function persistentStateReady(intake) {
  return intake.permissions.allowPersistentState
    && intake.stateOwner.kind !== 'none'
    && intake.stateOwner.writable === true;
}

function requestedDestinationFindings(intake) {
  const findings = [];
  for (const [field, value] of Object.entries(intake.destinations)) {
    const reason = forbiddenDestinationReason(value, field);
    if (reason) findings.push({ field, value, reason });
  }
  return findings;
}

function publicationRightsBlocked(intake) {
  const publicationRequested = intake.permissions.allowPublication
    || Boolean(intake.destinations.publicationTarget);
  if (!publicationRequested) return false;

  return intake.sources.some(
    (source) => !publicRightsClass(source.rightsClass)
      || source.confidentialityClass !== 'public',
  );
}

function modelEgressBlocked(intake) {
  if (!intake.permissions.allowModelEgress) return false;
  return intake.sources.some(
    (source) => source.egressPolicy !== 'explicit-provider-only'
      || ['confidential', 'personal-sensitive'].includes(source.confidentialityClass),
  );
}

function automaticOutcome(intake) {
  if (['exact', 'partial'].includes(intake.overlap.relationship)) {
    return 'UPDATE_EXISTING';
  }
  if (intake.reuseEvidence.expectedRecurrence === 'one-off') {
    return 'ANALYZE_ONLY';
  }
  if (intake.reuseEvidence.ordinaryRetrievalSufficient) {
    return 'REFERENCE_PACKAGE';
  }

  const operational = operationalSignalCount(intake.operationality) >= 3
    && intake.operationality.validations
    && intake.operationality.stableTriggers;

  if (intake.operationality.sourceBoundRequired && operational) {
    return 'HYBRID_CANDIDATE';
  }
  if (intake.operationality.sourceBoundRequired) {
    return 'PRIVATE_SOURCE_BOUND_CANDIDATE';
  }
  if (intake.operationality.generalizable && operational) {
    return 'GENERALIZED_OPERATIONAL_CANDIDATE';
  }
  return 'REFERENCE_PACKAGE';
}

function explicitOutcome(intake, warnings, blockers) {
  const requested = intake.requestedOutcome;
  if (requested === 'AUTO') return automaticOutcome(intake);

  if (
    requested === 'UPDATE_EXISTING'
    && !['exact', 'partial'].includes(intake.overlap.relationship)
  ) {
    blockers.push(blocker(
      'existing-owner-not-resolved',
      'UPDATE_EXISTING requires an exact or partial current owner relationship.',
      'Resolve maintained-owner and overlap evidence, then re-plan.',
    ));
    return 'DEFER';
  }

  if (
    requested === 'GENERALIZED_OPERATIONAL_CANDIDATE'
    && (
      !intake.operationality.generalizable
      || !intake.operationality.validations
      || !intake.operationality.stableTriggers
      || !(
        intake.operationality.procedures
        || intake.operationality.decisionRules
      )
    )
  ) {
    blockers.push(blocker(
      'operationality-insufficient',
      'A generalized operational candidate requires generalizable procedures or decision rules, stable triggers, and validations.',
      'Retain a reference package or add task-level operational evidence.',
    ));
    return 'DEFER';
  }

  if (
    requested === 'PRIVATE_SOURCE_BOUND_CANDIDATE'
    && !intake.operationality.sourceBoundRequired
  ) {
    warnings.push(
      'The requested source-bound candidate lacks sourceBoundRequired evidence; review the candidate class before rendering.',
    );
  }

  if (
    requested === 'HYBRID_CANDIDATE'
    && (
      !intake.operationality.sourceBoundRequired
      || !(
        intake.operationality.procedures
        || intake.operationality.decisionRules
      )
    )
  ) {
    blockers.push(blocker(
      'hybrid-evidence-insufficient',
      'A hybrid candidate requires source-bound necessity and operational procedure or decision-rule evidence.',
      'Use a source-bound reference candidate or provide operational evidence.',
    ));
    return 'DEFER';
  }

  return requested;
}

export function planKnowledgeCompilation(input) {
  assertIntake(input);
  const intake = canonicalizeIntake(input);
  const semanticDigest = digestObject(intake);

  const gates = [];
  const blockers = [];
  const warnings = [];
  const recovery = [];

  const destinationFindings = requestedDestinationFindings(intake);
  gates.push(gate(
    'destination',
    destinationFindings.length ? 'fail' : 'pass',
    destinationFindings.length
      ? destinationFindings
        .map((entry) => `${entry.field}: ${entry.reason}`)
        .join('; ')
      : 'No proposed destination is a live, generated, default-branch, source-root, or publication target.',
  ));

  const unavailableSources = intake.sources.filter(
    (source) => source.processingStatus !== 'ready',
  );
  gates.push(gate(
    'source-readiness',
    unavailableSources.length
      ? unavailableSources.some((source) => source.processingStatus === 'unknown')
        ? 'unknown'
        : 'fail'
      : 'pass',
    unavailableSources.length
      ? sourceSummary('Sources are not ready: ', unavailableSources,
        (source) => `${source.sourceId}=${source.processingStatus}`)
      : 'Every supplied source record is ready for the planned next stage.',
  ));

  const unknownRights = intake.sources.filter(
    (source) => source.rightsClass === 'unknown',
  );
  const publicationBlocked = publicationRightsBlocked(intake);
  gates.push(gate(
    'rights-publication',
    publicationBlocked
      ? 'fail'
      : unknownRights.length
        ? 'unknown'
        : 'pass',
    publicationBlocked
      ? 'The proposed publication lane is incompatible with source rights or confidentiality.'
      : unknownRights.length
        ? sourceSummary('Rights are unknown for: ', unknownRights, (source) => source.sourceId)
        : 'The planning lane preserves the declared source-rights boundary.',
  ));

  const egressBlocked = modelEgressBlocked(intake);
  gates.push(gate(
    'egress',
    egressBlocked
      ? 'fail'
      : intake.permissions.allowModelEgress
        ? 'pass'
        : 'not-applicable',
    egressBlocked
      ? 'Requested model egress conflicts with source egress or confidentiality policy.'
      : intake.permissions.allowModelEgress
        ? 'The intake declares an explicit provider-only egress lane; a later owner must still authorize it.'
        : 'No model egress is requested.',
  ));

  gates.push(gate(
    'overlap',
    intake.overlap.relationship === 'conflicting'
      ? 'fail'
      : intake.overlap.relationship === 'unknown'
        ? 'unknown'
        : 'pass',
    intake.overlap.relationship === 'none'
      ? 'No current maintained-owner overlap was supplied.'
      : `Current overlap classification: ${intake.overlap.relationship}${
        intake.overlap.ownerId ? ` with ${intake.overlap.ownerId}` : ''
      }.`,
  ));

  if (destinationFindings.length) {
    blockers.push(blocker(
      'forbidden-destination',
      destinationSummary(destinationFindings),
      'Select a private run-owned staging reference or remove the proposed live/public destination.',
    ));
  }

  if (unavailableSources.length) {
    blockers.push(blocker(
      'source-not-ready',
      'One or more source records are incomplete, blocked, unreadable, or unknown.',
      'Resolve acquisition or extraction status without treating missing evidence as success.',
    ));
  }

  if (publicationBlocked) {
    blockers.push(blocker(
      'publication-rights-blocked',
      'Private, copyrighted, confidential, personal-sensitive, or unknown-rights material cannot enter the proposed publication lane.',
      'Keep the work private or obtain and record a separate rights decision.',
    ));
  }

  if (unknownRights.length) {
    blockers.push(blocker(
      'source-rights-unknown',
      'One or more source rights declarations are unknown.',
      'Resolve and record the source rights declaration, then re-plan.',
    ));
  }

  if (egressBlocked) {
    blockers.push(blocker(
      'egress-policy-blocked',
      'The requested model egress is not allowed by every source policy.',
      'Use a local-only path or obtain a separate provider/data-class decision.',
    ));
  }

  if (intake.overlap.relationship === 'conflicting') {
    blockers.push(blocker(
      'conflicting-owner',
      'The proposed capability conflicts with a current owner.',
      'Resolve merge, update, coexistence, or rejection through the maintained owner.',
    ));
  }

  if (intake.overlap.relationship === 'unknown') {
    blockers.push(blocker(
      'overlap-unknown',
      'A persistent capability cannot be planned while current-owner overlap is unknown.',
      'Run current Skill/capability overlap discovery and re-plan.',
    ));
  }

  let selectedOutcome = destinationFindings.length || publicationBlocked
    ? 'REJECT'
    : unavailableSources.length
      || egressBlocked
      || intake.overlap.relationship === 'conflicting'
      ? 'DEFER'
      : explicitOutcome(intake, warnings, blockers);

  if (
    blockers.some((entry) => ['overlap-unknown', 'source-rights-unknown'].includes(entry.code))
    && selectedOutcome !== 'REJECT'
  ) {
    selectedOutcome = 'DEFER';
  }

  if (CANDIDATE_OUTCOMES.has(selectedOutcome)) {
    const ready = persistentStateReady(intake);
    gates.push(gate(
      'persistent-state-owner',
      ready ? 'pass' : 'fail',
      ready
        ? `Selected ${intake.stateOwner.kind} state owner is writable.`
        : 'A persistent candidate requires an explicitly selected writable device-private or project-local state owner and allowPersistentState=true.',
    ));
    if (!ready) {
      blockers.push(blocker(
        'state-owner-required',
        'Persistent candidate planning has no selected writable private state owner.',
        'Select an existing device-private or eligible project-local owner; do not infer state from source/output folders.',
      ));
      selectedOutcome = 'DEFER';
    }
  } else {
    gates.push(gate(
      'persistent-state-owner',
      'not-applicable',
      'The selected non-candidate outcome does not require persistent compiler state.',
    ));
  }

  if (
    selectedOutcome === 'UPDATE_EXISTING'
    && intake.overlap.relationship === 'partial'
  ) {
    warnings.push(
      'Partial overlap selected UPDATE_EXISTING; the authority owner must decide merge versus bounded coexistence.',
    );
  }
  if (intake.sources.some((source) => privateRightsClass(source.rightsClass))) {
    warnings.push(
      'At least one source is private, protected, or unknown-rights; no public lane is inferred.',
    );
  }
  if (intake.permissions.allowProviderExecution) {
    warnings.push(
      'Provider execution was requested but P2 does not authorize or perform it.',
    );
  }
  if (intake.permissions.allowCandidateRendering) {
    warnings.push(
      'Candidate rendering was requested but P2 does not authorize or perform it.',
    );
  }
  if (intake.permissions.allowPromotion) {
    warnings.push(
      'Promotion was requested but remains a separate maintained-authority action.',
    );
  }
  if (intake.permissions.allowPublication) {
    warnings.push(
      'Publication was requested but remains a separate external and rights-governed action.',
    );
  }

  for (const entry of blockers) {
    if (entry.recovery) recovery.push(entry.recovery);
  }
  if (selectedOutcome === 'REFERENCE_PACKAGE') {
    recovery.push(
      'Retain evidence and source-unit indexes without presenting the package as a maintained Skill.',
    );
  }
  if (selectedOutcome === 'ANALYZE_ONLY') {
    recovery.push(
      'Return the requested analysis without creating hidden persistent state.',
    );
  }

  const status = selectedOutcome === 'REJECT'
    ? 'rejected'
    : selectedOutcome === 'DEFER'
      ? 'blocked'
      : 'ready';

  const allowedDestinations = Object.entries(intake.destinations)
    .filter(([field, value]) => !forbiddenDestinationReason(value, field))
    .map(([field, value]) => `${field}:${value}`)
    .sort();

  const deniedDestinations = [...new Set([
    ...STANDARD_DENIED_DESTINATIONS,
    ...destinationFindings.map((entry) => `${entry.field}:${entry.value}`),
  ])].sort();

  const planWithoutId = {
    schemaVersion: 1,
    semanticDigest,
    requestId: intake.requestId,
    status,
    selectedOutcome,
    selectedCandidateClass: candidateClass(selectedOutcome),
    requiredStages: requiredStages(intake, selectedOutcome),
    gates,
    blockers,
    warnings: [...new Set(warnings)].sort(),
    evaluationPlan: {
      baselineRequired: CANDIDATE_OUTCOMES.has(selectedOutcome),
      taskFixturesRequired: CANDIDATE_OUTCOMES.has(selectedOutcome),
      metrics: [...COMPARATIVE_METRICS],
      unknownUntilObserved: [
        'answer correctness',
        'irrelevant evidence opens',
        'model calls and token use',
        'wall-clock performance',
        'actual task-value improvement',
      ],
    },
    stateOwner: {
      kind: intake.stateOwner.kind,
      selected: intake.stateOwner.kind !== 'none',
      writable: intake.stateOwner.writable,
      ...(intake.stateOwner.ref ? { ref: intake.stateOwner.ref } : {}),
    },
    allowedDestinations,
    deniedDestinations,
    recovery: [...new Set(recovery)].sort(),
    readOnly: true,
    providerExecutionAuthorized: false,
    candidateRenderingAuthorized: false,
    promotionAuthorized: false,
    projectionAuthorized: false,
    publicationAuthorized: false,
  };

  const output = {
    ...planWithoutId,
    planId: digestObject(planWithoutId),
  };
  assertPlannerOutput(output);
  return output;
}
