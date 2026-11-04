import {
  assertDecisionPacket,
  intelligenceDigest,
} from './contract.mjs';

const SAFE_NON_IMPLEMENTATION = new Set([
  'NO_ACTION', 'CLARIFY_OR_REFRAME', 'REJECT_LOW_VALUE', 'DEFER_MISSING_EVIDENCE',
]);

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function option(id, type, summary, owner, extra = {}) {
  return {
    id,
    type,
    summary,
    advantages: extra.advantages || [],
    disadvantages: extra.disadvantages || [],
    complexity: extra.complexity || 'low',
    reversibility: extra.reversibility || 'immediate',
    expectedOutcomes: extra.expectedOutcomes || [],
    ...(owner ? { owner } : {}),
  };
}

function gate(id, status, reason, evidenceRefs = []) {
  return { id, status, reason, evidenceRefs: unique(evidenceRefs) };
}

function strongestMatch(snapshot, types) {
  return snapshot.relevantCapabilities.find((entry) => types.includes(entry.match)) || null;
}

function hasFreshEvidence(proposal, kinds = null) {
  return proposal.evidence.some((entry) => entry.freshness === 'fresh' && (!kinds || kinds.includes(entry.kind)));
}

function chooseWorkflow(type) {
  if (['CREATE_NEW_CAPABILITY', 'SYSTEMIC_UPGRADE'].includes(type)) return 'workflows/architecture-change-review.md';
  if (type === 'RUN_EXPERIMENT') return 'workflows/code-change.md';
  if (['REUSE_EXISTING', 'MERGE_INTO_EXISTING', 'EXTEND_EXISTING'].includes(type)) return 'workflows/code-change.md';
  return '';
}

export function requiresSecurityCostReview(proposal) {
  const text = [proposal.request, proposal.intent, proposal.problem, ...proposal.constraints].join(' ').toLowerCase();
  return /(production|financial|payment|credential|secret|security|release|deploy|生产|财务|支付|凭据|密钥|安全|发布|部署)/u.test(text);
}

export function deliberateFeatureProposal(proposal, snapshot, activation, options = {}) {
  const now = options.now || snapshot.createdAt;
  const exact = unique(snapshot.relevantCapabilities.filter((entry) => entry.match === 'exact').map((entry) => entry.id));
  const partial = unique(snapshot.relevantCapabilities.filter((entry) => entry.match === 'partial').map((entry) => entry.id));
  const adjacent = unique(snapshot.relevantCapabilities.filter((entry) => entry.match === 'adjacent').map((entry) => entry.id));
  const ownerConflicts = [...snapshot.conflicts];
  const capabilityGap = exact.length === 0 && partial.length === 0 && adjacent.length === 0;
  const bestExisting = strongestMatch(snapshot, ['exact', 'partial', 'adjacent']);
  const userEvidence = hasFreshEvidence(proposal, ['user-stated', 'runtime-observation', 'validated-history']);
  const repositoryEvidence = snapshot.evidence.some((entry) => entry.kind === 'repository-authority' && entry.freshness === 'fresh');
  const evidenceSufficient = userEvidence && repositoryEvidence;
  const blockingUnknowns = snapshot.unknowns.filter((entry) => entry.blocking);
  const explicitStableGap = proposal.metadata?.stableCapabilityGap === true;
  const explicitNewOwner = proposal.metadata?.newOwner === true;
  const strategic = activation.level === 'L3';
  const policyVersion = options.policyVersion || '3';
  const specialistRequired = requiresSecurityCostReview(proposal);
  // Legacy packets retain their replay semantics. Current assessment routes the
  // review; only activation can validate a review bound to the resulting packet.
  const routedSpecialist = policyVersion === '3' && specialistRequired;

  const hardGates = [
    gate('problem-evidence', evidenceSufficient ? 'pass' : 'unknown', evidenceSufficient
      ? 'Fresh user or observed problem evidence is bound to fresh repository authority.'
      : 'The problem or repository authority is not sufficiently evidenced.', proposal.evidence.map((entry) => entry.id)),
    gate('owner-uniqueness', ownerConflicts.length ? 'fail' : 'pass', ownerConflicts.length
      ? ownerConflicts.join('; ')
      : 'No duplicate canonical capability owner was detected in the repository snapshot.', snapshot.evidence.map((entry) => entry.id)),
    gate('owner-availability', snapshot.unknowns.some((entry)=>entry.id.startsWith('owner-unavailable-')) ? 'fail' : 'pass', 'Relevant canonical owner paths must exist in the current authority snapshot.', snapshot.evidence.map((entry)=>entry.id)),
    gate('authority-provenance', blockingUnknowns.some((entry) => entry.id.startsWith('repository-')) ? 'unknown' : 'pass',
      blockingUnknowns.some((entry) => entry.id.startsWith('repository-'))
        ? 'The observed authority cannot be verified against a clean exact commit.'
        : 'The snapshot is content-addressed and bound to repository authority.', snapshot.evidence.map((entry) => entry.id)),
    gate('outcome-observability', proposal.expectedOutcomes.length ? 'pass' : 'fail',
      proposal.expectedOutcomes.length ? 'Expected outcomes are declared.' : 'No expected outcome is declared.'),
    gate('rollback-boundedness', proposal.rollback ? 'pass' : 'fail',
      proposal.rollback ? 'A rollback or no-mutation boundary is declared.' : 'Rollback is missing.'),
    gate('security-and-cost', specialistRequired ? (routedSpecialist ? 'pass' : 'unknown') : 'not-applicable', routedSpecialist
      ? 'Specialist review is routed to security-governance; activation requires its exact packet/action-bound receipt. This is not a safety approval.'
      : specialistRequired
        ? 'The proposal may cross a specialist security, production, financial, credential, or release boundary; specialist evidence is required before execution.'
        : 'No specialist security or cost boundary was inferred from the proposal.'),
    gate('unknowns-and-conflicts', ownerConflicts.length ? 'fail' : blockingUnknowns.length ? 'unknown' : 'pass',
      ownerConflicts.length ? 'Repository authority contains owner conflicts.'
        : blockingUnknowns.length ? `Blocking unknowns remain: ${blockingUnknowns.map((entry) => entry.id).join(', ')}`
          : 'No blocking conflict or unknown remains.'),
  ];

  const optionsList = [];
  optionsList.push(option('no-action', 'NO_ACTION', 'Do not add or change a capability until a material problem is demonstrated.', '', {
    advantages: ['Avoids speculative complexity.'],
    disadvantages: ['Leaves the reported problem unchanged.'],
    complexity: 'none',
    expectedOutcomes: ['No new owner or maintenance burden is introduced.'],
  }));
  if (bestExisting) {
    optionsList.push(option('reuse-existing', 'REUSE_EXISTING', `Use the existing ${bestExisting.moduleId} owner without creating a parallel capability.`, bestExisting.owner, {
      advantages: ['Preserves one owner.', 'Minimizes system complexity.'],
      disadvantages: ['May require discovery or documentation improvement.'],
      expectedOutcomes: proposal.expectedOutcomes,
    }));
    optionsList.push(option('extend-existing', 'EXTEND_EXISTING', `Extend ${bestExisting.moduleId} within its existing protocol boundary.`, bestExisting.owner, {
      advantages: ['Keeps related behavior together.', 'Avoids duplicate ownership.'],
      disadvantages: ['Requires proof that the owner boundary remains coherent.'],
      complexity: 'medium',
      reversibility: 'bounded',
      expectedOutcomes: proposal.expectedOutcomes,
    }));
  } else {
    optionsList.push(option('run-bounded-experiment', 'RUN_EXPERIMENT', 'Validate the suspected capability gap with a reversible, non-normative experiment.', 'architecture-governance', {
      advantages: ['Converts uncertainty into observed evidence.', 'Avoids premature permanent ownership.'],
      disadvantages: ['Adds an intermediate validation step.'],
      complexity: 'medium',
      reversibility: 'immediate',
      expectedOutcomes: proposal.expectedOutcomes,
    }));
    if (explicitStableGap && explicitNewOwner) {
      optionsList.push(option('create-capability', 'CREATE_NEW_CAPABILITY', 'Create a separately owned capability after the stable gap and owner boundary are explicitly established.', 'architecture-governance', {
        advantages: ['Provides a dedicated long-term protocol owner.'],
        disadvantages: ['Adds permanent architecture and maintenance cost.'],
        complexity: 'high',
        reversibility: 'migration-required',
        expectedOutcomes: proposal.expectedOutcomes,
      }));
    }
  }
  if (strategic) {
    optionsList.push(option('systemic-upgrade', 'SYSTEMIC_UPGRADE', 'Upgrade the shared DevRules control plane under strategic review.', 'architecture-governance', {
      advantages: ['Can address a cross-cutting root cause.'],
      disadvantages: ['Highest coupling, migration, and validation burden.'],
      complexity: 'systemic',
      reversibility: 'migration-required',
      expectedOutcomes: proposal.expectedOutcomes,
    }));
  }

  const blockingGate = hardGates.some((entry) => entry.status === 'fail'
    || (entry.status === 'unknown' && ['L2', 'L3'].includes(activation.level)));
  let selectedType;
  let selectedOptionId;
  let rationale;
  let confidence;
  if (blockingGate) {
    selectedType = 'DEFER_MISSING_EVIDENCE';
    selectedOptionId = 'defer-missing-evidence';
    optionsList.push(option(selectedOptionId, selectedType, 'Defer implementation until blocking evidence, authority identity, or specialist gates are resolved.', '', {
      advantages: ['Prevents unsupported systemic change.'],
      disadvantages: ['Delays implementation.'],
      complexity: 'none',
      expectedOutcomes: ['Blocking evidence and ownership questions are resolved before mutation.'],
    }));
    rationale = 'At least one deterministic hard gate blocks L2/L3 implementation.';
    confidence = 0.95;
  } else if (bestExisting?.match === 'exact') {
    selectedType = 'REUSE_EXISTING';
    selectedOptionId = 'reuse-existing';
    rationale = 'An exact repository-owned capability already covers the requested boundary.';
    confidence = Math.max(0.82, bestExisting.score);
  } else if (bestExisting) {
    selectedType = 'EXTEND_EXISTING';
    selectedOptionId = 'extend-existing';
    rationale = 'A partial or adjacent owner exists; bounded extension is less costly than a new owner.';
    confidence = Math.max(0.62, bestExisting.score);
  } else if (explicitStableGap && explicitNewOwner) {
    selectedType = 'CREATE_NEW_CAPABILITY';
    selectedOptionId = 'create-capability';
    rationale = 'The proposal explicitly declares a stable capability gap and a new-owner boundary, and no repository overlap was found.';
    confidence = 0.72;
  } else {
    selectedType = 'RUN_EXPERIMENT';
    selectedOptionId = 'run-bounded-experiment';
    rationale = 'No meaningful owner match was found, but absence of a lexical match alone is insufficient proof for permanent capability creation.';
    confidence = 0.7;
  }

  if (!optionsList.some((entry) => entry.id === selectedOptionId && entry.type === selectedType)) {
    throw new Error(`Selected intelligence option is unavailable: ${selectedOptionId}`);
  }
  const selected = optionsList.find((entry) => entry.id === selectedOptionId);
  const implementationDecision = !SAFE_NON_IMPLEMENTATION.has(selectedType);
  const successIndicators = proposal.expectedOutcomes.map((outcome) => `Observed evidence confirms: ${outcome}`);
  const failureThresholds = [
    'A duplicate capability owner is introduced.',
    'The selected option cannot be tied to an observable outcome.',
    'A blocking hard gate is bypassed.',
  ];
  const packet = {
    schemaVersion: 1,
    decisionId: `decision-${intelligenceDigest({ proposalId: proposal.proposalId, snapshotId: snapshot.snapshotId, policy: policyVersion }).slice(7, 23)}`,
    createdAt: now,
    engineVersion: options.engineVersion || '0.2.0-read-only',
    policyVersion,
    activationLevel: activation.level,
    autonomyMode: 'advisory',
    proposal,
    systemSnapshot: snapshot,
    problemAssessment: {
      realProblem: userEvidence,
      rootCause: bestExisting
        ? `The requested behavior overlaps ${bestExisting.moduleId}; the likely issue is discovery, fit, or a bounded capability gap rather than a wholly absent system.`
        : 'No relevant canonical owner was discovered; this is a suspected capability gap pending scenario evidence.',
      frequency: proposal.metadata?.frequency || 'unknown',
      impact: proposal.metadata?.impact || (activation.level === 'L3' ? 'critical' : activation.level === 'L2' ? 'high' : 'medium'),
      evidenceSufficient,
      rationale: evidenceSufficient
        ? 'Fresh user-stated or observed evidence is bound to a fresh repository authority snapshot.'
        : 'At least one required evidence source is missing or stale.',
    },
    overlapAnalysis: {
      exactMatches: exact,
      partialMatches: partial,
      adjacentMatches: adjacent,
      ownerConflicts,
      capabilityGap,
    },
    options: optionsList,
    hardGates,
    decision: {
      type: selectedType,
      selectedOptionId,
      rationale,
      confidence: Number(Math.min(0.99, confidence).toFixed(4)),
      dissentingView: bestExisting
        ? 'A separate capability might isolate release cadence, but current evidence does not justify permanent duplicate ownership.'
        : 'A hidden adjacent owner may exist under different terminology; review low-score modules before declaring a permanent gap.',
      reopenConditions: blockingGate
        ? hardGates.filter((entry) => entry.status === 'fail' || entry.status === 'unknown').map((entry) => `${entry.id} becomes pass or not-applicable`)
        : ['Repository authority changes materially.', 'Observed outcomes contradict the selected option.'],
      humanOverrideRequired: selectedType === 'CREATE_NEW_CAPABILITY' || selectedType === 'SYSTEMIC_UPGRADE',
    },
    routing: {
      owner: implementationDecision
        ? (selected.owner || 'architecture-governance')
        : selectedType === 'NO_ACTION' ? '' : 'scripts/devrules-lib/intelligence-kernel',
      workflow: chooseWorkflow(selectedType),
      domainExperts: routedSpecialist ? ['security-governance'] : [],
      prerequisites: hardGates.filter((entry) => entry.status === 'unknown').map((entry) => `Resolve gate ${entry.id}: ${entry.reason}`),
    },
    validationContract: {
      expectedOutcomes: proposal.expectedOutcomes,
      successIndicators,
      failureThresholds,
      observationWindow: proposal.metadata?.observationWindow || 'Until the affected feature has one completed real-use cycle and focused regression evidence.',
      observationOwner: implementationDecision ? (selected.owner || 'project') : 'project',
      rollbackPlan: proposal.rollback || 'Revert the selected implementation without changing normative authorities.',
    },
    opportunityLift: bestExisting
      ? {
          status: 'optional',
          recommendation: `Improve discovery or add an overlap regression fixture for ${bestExisting.moduleId}.`,
          additionalValue: 'Reduces future duplicate-feature proposals.',
          addedScope: 'One focused discovery or owner-overlap improvement.',
          addedCost: 'Low.',
          risk: 'Low.',
        }
      : {
          status: 'recommended',
          recommendation: 'Record the terminology used by this proposal and compare it with adjacent module summaries before creating a permanent owner.',
          additionalValue: 'Improves DevRules self-knowledge and future matching.',
          addedScope: 'Read-only evidence and one fixture.',
          addedCost: 'Low.',
          risk: 'Low.',
        },
    learningHooks: {
      experienceEpisodeExpected: implementationDecision,
      retrospectiveTriggers: ['selected option is reverted', 'user corrects the decision', 'same problem recurs', 'actual outcome differs from expectation'],
      promotionCandidate: false,
    },
    unknowns: snapshot.unknowns,
  };
  packet.packetDigest = intelligenceDigest(packet);
  assertDecisionPacket(packet);
  return packet;
}
