import crypto from 'node:crypto';

import {
  assertDesignHubPublicSafe,
  canonicalDesignHubValue,
  designHubDigest,
} from './contract.mjs';
import { validateDesignDirectionContract } from './direction-contract.mjs';
import {
  DESIGN_PAIRWISE_CAPABILITY,
  DesignReviewContractError,
  validateDesignReviewContract,
} from './critique-contract.mjs';

function fail(code, contractPath = '$') {
  throw new DesignReviewContractError(code, contractPath);
}

function semanticVeto(value) {
  return canonicalDesignHubValue({
    candidateId: value.candidateId,
    class: value.class,
    role: value.role,
    findingId: value.findingId,
    evidenceRefs: [...value.evidenceRefs].sort(),
    reason: value.reason,
    overrideAllowed: value.overrideAllowed,
  });
}

function expectedCriticalVetoes(critiqueBundle) {
  const vetoes = [];
  for (const observation of critiqueBundle.candidateCritiques || []) {
    for (const finding of observation.findings || []) {
      if (finding.status !== 'observed' || !finding.vetoClass) continue;
      vetoes.push(semanticVeto({
        candidateId: observation.candidateId,
        class: finding.vetoClass,
        role: observation.role,
        findingId: finding.id,
        evidenceRefs: finding.evidenceRefs,
        reason: finding.finding,
        overrideAllowed: false,
      }));
    }
  }
  return vetoes.sort((left, right) => (
    `${left.candidateId}:${left.role}:${left.findingId}`
      .localeCompare(`${right.candidateId}:${right.role}:${right.findingId}`)
  ));
}

function assertCriticalVetoConsistency(critiqueBundle) {
  const expected = expectedCriticalVetoes(critiqueBundle);
  const actual = (critiqueBundle.criticalVetoes || [])
    .map(semanticVeto)
    .sort((left, right) => (
      `${left.candidateId}:${left.role}:${left.findingId}`
        .localeCompare(`${right.candidateId}:${right.role}:${right.findingId}`)
    ));
  if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    fail('critique-veto-inconsistent', '$critiqueBundle.criticalVetoes');
  }
  return expected;
}

function assertRoleCoverageConsistency(critiqueBundle) {
  const coverage = critiqueBundle.roleCoverage;
  const candidates = new Set(critiqueBundle.candidateEligibility.map(({ candidateId }) => candidateId));
  const roles = new Set(Object.values(coverage).flat());
  const observations = new Map();
  for (const observation of critiqueBundle.candidateCritiques) {
    if (!candidates.has(observation.candidateId)) {
      fail('critique-role-coverage-inconsistent', '$critiqueBundle.candidateCritiques');
    }
    roles.add(observation.role);
    observations.set(`${observation.role}:${observation.candidateId}`, observation);
  }
  const expected = { observedRoles: [], notObservedRoles: [], missingRoles: [] };
  for (const role of roles) {
    const entries = [...candidates].map(candidateId => observations.get(`${role}:${candidateId}`));
    if (entries.some(entry => !entry)) expected.missingRoles.push(role);
    else if (entries.some(({ verdict }) => verdict === 'not-observed')) expected.notObservedRoles.push(role);
    else expected.observedRoles.push(role);
  }
  for (const [key, values] of Object.entries(expected)) {
    if (JSON.stringify(values.sort()) !== JSON.stringify([...coverage[key]].sort())) {
      fail('critique-role-coverage-inconsistent', `$critiqueBundle.roleCoverage.${key}`);
    }
  }
}

function expectedEligibilityReasons(critiqueBundle) {
  assertRoleCoverageConsistency(critiqueBundle);
  const reasons = new Map(critiqueBundle.candidateEligibility.map(({ candidateId }) => [
    candidateId,
    [],
  ]));
  for (const veto of assertCriticalVetoConsistency(critiqueBundle)) {
    const current = reasons.get(veto.candidateId);
    if (!current) fail('critical-veto-candidate-unknown', '$critiqueBundle.criticalVetoes');
    current.push(`critical-veto:${veto.class}`);
  }
  if (critiqueBundle.roleCoverage?.missingRoles?.length) {
    for (const current of reasons.values()) {
      current.push('required-critic-coverage-missing');
    }
  }
  return new Map([...reasons.entries()].map(([candidateId, values]) => [
    candidateId,
    [...new Set(values)].sort(),
  ]));
}

function eligibilityMap(critiqueBundle) {
  const expected = expectedEligibilityReasons(critiqueBundle);
  const result = new Map();
  for (const entry of critiqueBundle.candidateEligibility) {
    const expectedReasons = expected.get(entry.candidateId);
    if (!expectedReasons) fail('candidate-eligibility-unknown', '$critiqueBundle.candidateEligibility');
    const expectedEligible = expectedReasons.length === 0;
    const actualReasons = [...entry.reasons].sort();
    if (entry.eligible !== expectedEligible
      || JSON.stringify(actualReasons) !== JSON.stringify(expectedReasons)) {
      fail('critique-eligibility-inconsistent', `$critiqueBundle.candidateEligibility.${entry.candidateId}`);
    }
    result.set(entry.candidateId, canonicalDesignHubValue(entry));
  }
  if (result.size !== expected.size) {
    fail('candidate-eligibility-coverage', '$critiqueBundle.candidateEligibility');
  }
  return result;
}

function randomizedOrder({
  leftCandidateId,
  rightCandidateId,
  candidateSetDigest,
  critiqueBundleDigest,
  contextDigest,
}) {
  const candidateIds = [leftCandidateId, rightCandidateId]
    .sort((left, right) => left.localeCompare(right));
  const seed = [
    'design-hub-blind-order-v1',
    candidateSetDigest,
    critiqueBundleDigest,
    contextDigest,
    ...candidateIds,
  ].join('\0');
  const value = crypto.createHash('sha256').update(seed).digest();
  const order = value[0] % 2 === 0
    ? candidateIds
    : [...candidateIds].reverse();
  return [
    { label: 'A', candidateId: order[0] },
    { label: 'B', candidateId: order[1] },
  ];
}

function assertBoardOrder(board) {
  const candidateIds = board.presentationOrder.map(({ candidateId }) => candidateId);
  const expected = randomizedOrder({
    leftCandidateId: candidateIds[0],
    rightCandidateId: candidateIds[1],
    candidateSetDigest: board.candidateSetDigest,
    critiqueBundleDigest: board.critiqueBundleDigest,
    contextDigest: board.contextDigest,
  });
  if (designHubDigest(expected) !== designHubDigest(board.presentationOrder)) {
    fail('blind-order-integrity', '$board.presentationOrder');
  }
}

function assertBoardCritiqueBinding(board, critiqueBundle) {
  validateDesignReviewContract('evidence-bound-critique-bundle', critiqueBundle);
  const critiqueBundleDigest = designHubDigest(critiqueBundle);
  if (board.critiqueBundleDigest !== critiqueBundleDigest
    || board.candidateSetDigest !== critiqueBundle.candidateSetDigest) {
    fail('board-critique-binding', '$board');
  }
  const expectedEligibility = eligibilityMap(critiqueBundle);
  for (const entry of board.eligibility) {
    const expected = expectedEligibility.get(entry.candidateId);
    if (!expected
      || JSON.stringify(canonicalDesignHubValue(entry))
        !== JSON.stringify(canonicalDesignHubValue(expected))) {
      fail('board-eligibility-binding', `$board.eligibility.${entry.candidateId}`);
    }
  }
}

function assertBoardRequestBinding(board, request) {
  validateDesignReviewContract('pairwise-comparison-request', request);
  if (board.requestDigest !== designHubDigest(request)
    || board.candidateSetDigest !== request.candidateSetDigest
    || board.critiqueBundleDigest !== request.critiqueBundleDigest
    || board.contextDigest !== request.contextDigest
    || JSON.stringify(canonicalDesignHubValue(board.policies))
      !== JSON.stringify(canonicalDesignHubValue(request.policies))) {
    fail('board-request-binding', '$request');
  }
  const boardCandidates = board.presentationOrder.map(({ candidateId }) => candidateId).sort();
  const requestCandidates = [request.leftCandidateId, request.rightCandidateId].sort();
  if (JSON.stringify(boardCandidates) !== JSON.stringify(requestCandidates)) {
    fail('board-request-candidates', '$request');
  }
}

// Presentation and workspace consumers must enforce the same evidence-derived
// veto/eligibility and immutable ordering rules as the decision recorder.
export function assertBlindPairwiseBoardEvidence(board, critiqueBundle) {
  validateDesignReviewContract('blind-pairwise-board', board);
  assertBoardCritiqueBinding(board, critiqueBundle);
  assertBoardOrder(board);
  return board;
}

export function createBlindPairwiseBoard({ candidateSet, critiqueBundle, request }) {
  validateDesignDirectionContract('direction-candidate-set', candidateSet);
  validateDesignReviewContract('evidence-bound-critique-bundle', critiqueBundle);
  validateDesignReviewContract('pairwise-comparison-request', request);

  const candidateSetDigest = designHubDigest(candidateSet);
  const critiqueBundleDigest = designHubDigest(critiqueBundle);
  if (request.candidateSetDigest !== candidateSetDigest
    || request.critiqueBundleDigest !== critiqueBundleDigest) {
    fail('pairwise-request-binding', '$request');
  }
  if (critiqueBundle.candidateSetDigest !== candidateSetDigest
    || critiqueBundle.candidateSetId !== candidateSet.candidateSetId) {
    fail('critique-candidate-set-binding', '$critiqueBundle');
  }
  if (request.contextDigest !== candidateSet.contentLockDigest) {
    fail('pairwise-context-binding', '$request.contextDigest');
  }

  const candidates = new Set(candidateSet.candidates.map(({ id }) => id));
  if (!candidates.has(request.leftCandidateId)
    || !candidates.has(request.rightCandidateId)) {
    fail('pairwise-candidate-unknown', '$request');
  }
  const eligibility = eligibilityMap(critiqueBundle);
  if (!eligibility.has(request.leftCandidateId)
    || !eligibility.has(request.rightCandidateId)) {
    fail('pairwise-eligibility-missing', '$critiqueBundle.candidateEligibility');
  }

  const presentationOrder = randomizedOrder({
    leftCandidateId: request.leftCandidateId,
    rightCandidateId: request.rightCandidateId,
    candidateSetDigest,
    critiqueBundleDigest,
    contextDigest: request.contextDigest,
  });
  const board = {
    schemaVersion: 1,
    boardId: `board-${request.requestId}`.slice(0, 120),
    requestDigest: designHubDigest(request),
    candidateSetDigest,
    critiqueBundleDigest,
    contextDigest: candidateSet.contentLockDigest,
    presentationOrder,
    orderDigest: designHubDigest(presentationOrder),
    eligibility: presentationOrder.map(({ candidateId }) => eligibility.get(candidateId)),
    policies: canonicalDesignHubValue(request.policies),
    status: 'ready',
  };
  validateDesignReviewContract('blind-pairwise-board', board);
  assertBoardOrder(board);
  assertBoardRequestBinding(board, request);
  assertDesignHubPublicSafe(board);
  return {
    schemaVersion: 1,
    command: 'design-hub review pairwise board',
    status: 'ready',
    board,
    boardDigest: designHubDigest(board),
    publicPresentation: {
      boardId: board.boardId,
      contextDigest: board.contextDigest,
      labels: ['A', 'B'],
      candidateIdentityHiddenUntilDecision: true,
      orderDerivedFromImmutableReviewDigests: true,
      allowTie: true,
      allowRejectBoth: true,
    },
  };
}

function choiceCandidate(board, choice) {
  return board.presentationOrder.find(({ label }) => label === choice)?.candidateId || '';
}

export function recordPairwiseDecision({ board, critiqueBundle, request, input }) {
  validateDesignReviewContract('blind-pairwise-board', board);
  validateDesignReviewContract('pairwise-decision-input', input);
  assertBoardOrder(board);
  assertBoardCritiqueBinding(board, critiqueBundle);
  assertBoardRequestBinding(board, request);
  const boardDigest = designHubDigest(board);
  if (input.boardDigest !== boardDigest) fail('pairwise-board-binding', '$input.boardDigest');
  if (input.selectionOwner !== request.selectionOwner) {
    fail('selection-owner-mismatch', '$input.selectionOwner');
  }

  const eligibility = eligibilityMap(critiqueBundle);
  const selectedCandidateId = ['A', 'B'].includes(input.choice)
    ? choiceCandidate(board, input.choice)
    : '';
  let outcome = input.choice === 'tie'
    ? 'tie'
    : input.choice === 'reject-both'
      ? 'reject-both'
      : 'candidate';
  let status = 'recorded';
  const reasons = [...input.reasons];

  const left = board.presentationOrder[0].candidateId;
  const right = board.presentationOrder[1].candidateId;
  const leftEligible = eligibility.get(left)?.eligible === true;
  const rightEligible = eligibility.get(right)?.eligible === true;

  if (outcome === 'candidate' && eligibility.get(selectedCandidateId)?.eligible !== true) {
    outcome = 'blocked';
    status = 'blocked';
    reasons.push('Selected blind candidate is blocked by a non-overridable critical veto or missing required evidence.');
  }
  if (outcome === 'tie' && (!leftEligible || !rightEligible)) {
    outcome = 'blocked';
    status = 'blocked';
    reasons.push('Tie is unavailable when either candidate is blocked.');
  }
  if (!leftEligible && !rightEligible && outcome !== 'reject-both') {
    outcome = 'blocked';
    status = 'blocked';
    reasons.push('Both candidates are blocked; reject-both is the only valid decision.');
  }

  const receipt = {
    schemaVersion: 1,
    decisionId: input.decisionId,
    capability: DESIGN_PAIRWISE_CAPABILITY,
    boardDigest,
    candidateSetDigest: board.candidateSetDigest,
    critiqueBundleDigest: board.critiqueBundleDigest,
    contextDigest: board.contextDigest,
    presentationOrder: canonicalDesignHubValue(board.presentationOrder),
    choice: input.choice,
    outcome,
    selectedCandidateId: outcome === 'candidate' ? selectedCandidateId : '',
    selectionOwner: request.selectionOwner,
    reasons: [...new Set(reasons)],
    rejectedTraits: [...input.rejectedTraits],
    eligibility: canonicalDesignHubValue(board.eligibility),
    criticalVetoPolicy: 'non-overridable',
    promotion: 'candidate-observation-only',
    preferencePersistence: 'forbidden-phase-4',
    observedAt: input.observedAt,
    status,
  };
  validateDesignReviewContract('pairwise-decision-receipt', receipt);
  assertDesignHubPublicSafe(receipt);
  return {
    schemaVersion: 1,
    command: 'design-hub review pairwise decide',
    status,
    receipt,
    receiptDigest: designHubDigest(receipt),
    retryRequired: outcome === 'reject-both',
    limitations: [
      'candidate-level-observation-only',
      'no-long-term-preference-write',
      'no-project-authority-promotion',
      'no-critical-veto-override',
    ],
  };
}

export function rejectBothRequiredChanges(critiqueBundle, decisionReceipt) {
  validateDesignReviewContract('evidence-bound-critique-bundle', critiqueBundle);
  validateDesignReviewContract('pairwise-decision-receipt', decisionReceipt);
  if (decisionReceipt.outcome !== 'reject-both') {
    fail('reject-both-required', '$decisionReceipt.outcome');
  }
  if (decisionReceipt.critiqueBundleDigest !== designHubDigest(critiqueBundle)) {
    fail('decision-critique-binding', '$decisionReceipt.critiqueBundleDigest');
  }
  const changes = [...critiqueBundle.repairHypotheses]
    .sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id))
    .map((entry) => `${entry.candidateId}:${entry.residualFamily}:${entry.hypothesis}`);
  return {
    schemaVersion: 1,
    status: 'retry-required',
    candidateSetDigest: decisionReceipt.candidateSetDigest,
    critiqueBundleDigest: decisionReceipt.critiqueBundleDigest,
    preservedContextDigest: decisionReceipt.contextDigest,
    requiredChanges: changes.length
      ? changes
      : ['Generate a new structurally distinct candidate set while preserving the same content lock.'],
    selection: 'none',
    projectWrites: 0,
  };
}
