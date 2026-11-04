import assert from 'node:assert/strict';

import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import { compileEvidenceBoundCritique } from './devrules-lib/design-hub/critique.mjs';
import {
  assertBlindPairwiseBoardEvidence,
  createBlindPairwiseBoard,
  recordPairwiseDecision,
  rejectBothRequiredChanges,
} from './devrules-lib/design-hub/pairwise.mjs';
import {
  decisionInput,
  pairwiseRequest,
  reviewFixture,
} from './design-hub-review-fixtures.mjs';

const fixture = await reviewFixture();
try {
  const critique = compileEvidenceBoundCritique({
    candidateSet: fixture.candidateSet,
    evidenceBundle: fixture.evidenceBundle,
    evidenceVerification: fixture.evidenceVerification,
    criticRegistry: fixture.criticRegistry,
    request: fixture.request,
    observationSet: fixture.observationSet,
  });
  const request = pairwiseRequest(fixture.candidateSet, critique.critiqueBundle);
  const boardResult = createBlindPairwiseBoard({
    candidateSet: fixture.candidateSet,
    critiqueBundle: critique.critiqueBundle,
    request,
  });
  const repeated = createBlindPairwiseBoard({
    candidateSet: fixture.candidateSet,
    critiqueBundle: critique.critiqueBundle,
    request,
  });
  assert.deepEqual(boardResult, repeated);
  assert.deepEqual(boardResult.board.presentationOrder.map(({ label }) => label), ['A', 'B']);
  assert.equal(boardResult.publicPresentation.candidateIdentityHiddenUntilDecision, true);
  assert.equal(boardResult.publicPresentation.orderDerivedFromImmutableReviewDigests, true);

  const missingRoleObservations = structuredClone(fixture.observationSet);
  missingRoleObservations.observations = missingRoleObservations.observations
    .filter(({ role }) => role !== 'accessibility');
  const missingRoleBundle = compileEvidenceBoundCritique({
    ...fixture,
    observationSet: missingRoleObservations,
  }).critiqueBundle;
  assert.equal(missingRoleBundle.status, 'blocked');
  const missingRoleRequest = pairwiseRequest(fixture.candidateSet, missingRoleBundle);
  const missingRoleBoard = createBlindPairwiseBoard({
    candidateSet: fixture.candidateSet,
    critiqueBundle: missingRoleBundle,
    request: missingRoleRequest,
  }).board;
  assert.equal(recordPairwiseDecision({
    board: missingRoleBoard,
    critiqueBundle: missingRoleBundle,
    request: missingRoleRequest,
    input: decisionInput(missingRoleBoard, 'A'),
  }).status, 'blocked');

  const inconsistentCoverage = [
    bundle => {
      bundle.candidateCritiques.splice(0, 1);
    },
    bundle => {
      bundle.roleCoverage.observedRoles = bundle.roleCoverage.observedRoles
        .filter(role => role !== 'accessibility');
    },
    bundle => {
      for (const observation of bundle.candidateCritiques.filter(o => o.role === 'accessibility')) {
        observation.verdict = 'not-observed';
        observation.findings = [];
        observation.limitations = ['runtime-unavailable'];
      }
    },
    bundle => {
      Object.assign(bundle, structuredClone(missingRoleBundle));
      bundle.roleCoverage.missingRoles = [];
      bundle.candidateEligibility.forEach(entry => { entry.eligible = true; entry.reasons = []; });
      bundle.status = 'complete';
    },
  ];
  for (const mutate of inconsistentCoverage) {
    const bundle = structuredClone(critique.critiqueBundle);
    mutate(bundle);
    const before = structuredClone(bundle);
    assert.throws(() => createBlindPairwiseBoard({
      candidateSet: fixture.candidateSet,
      critiqueBundle: bundle,
      request: pairwiseRequest(fixture.candidateSet, bundle),
    }), /critique-role-coverage-inconsistent/);
    assert.throws(() => assertBlindPairwiseBoardEvidence({
      ...boardResult.board,
      critiqueBundleDigest: designHubDigest(bundle),
    }, bundle), /critique-role-coverage-inconsistent/);
    assert.deepEqual(bundle, before);
  }

  const reversedRequest = pairwiseRequest(
    fixture.candidateSet,
    critique.critiqueBundle,
    { reverse: true, requestId: 'phase-4-pairwise-request-reversed' },
  );
  const reversed = createBlindPairwiseBoard({
    candidateSet: fixture.candidateSet,
    critiqueBundle: critique.critiqueBundle,
    request: reversedRequest,
  });
  assert.deepEqual(
    reversed.board.presentationOrder,
    boardResult.board.presentationOrder,
    'caller ordering must not control the blind A/B mapping',
  );

  const tie = recordPairwiseDecision({
    board: boardResult.board,
    critiqueBundle: critique.critiqueBundle,
    request,
    input: decisionInput(boardResult.board, 'tie'),
  });
  assert.equal(tie.receipt.outcome, 'tie');
  assert.equal(tie.receipt.preferencePersistence, 'forbidden-phase-4');
  assert.equal(tie.receipt.promotion, 'candidate-observation-only');
  assert.equal(tie.receipt.selectionOwner, request.selectionOwner);

  const ownerMismatch = decisionInput(boardResult.board, 'tie');
  ownerMismatch.selectionOwner = 'project';
  assert.throws(
    () => recordPairwiseDecision({
      board: boardResult.board,
      critiqueBundle: critique.critiqueBundle,
      request,
      input: ownerMismatch,
    }),
    /selection-owner-mismatch/,
  );

  const tamperedRequest = structuredClone(request);
  tamperedRequest.selectionOwner = 'project';
  assert.throws(
    () => recordPairwiseDecision({
      board: boardResult.board,
      critiqueBundle: critique.critiqueBundle,
      request: tamperedRequest,
      input: decisionInput(boardResult.board, 'tie'),
    }),
    /board-request-binding/,
  );

  const selectA = recordPairwiseDecision({
    board: boardResult.board,
    critiqueBundle: critique.critiqueBundle,
    request,
    input: decisionInput(boardResult.board, 'A'),
  });
  assert.equal(selectA.receipt.outcome, 'candidate');
  assert.equal(
    selectA.receipt.selectedCandidateId,
    boardResult.board.presentationOrder.find(({ label }) => label === 'A').candidateId,
  );

  const reject = recordPairwiseDecision({
    board: boardResult.board,
    critiqueBundle: critique.critiqueBundle,
    request,
    input: decisionInput(boardResult.board, 'reject-both'),
  });
  assert.equal(reject.retryRequired, true);
  const changes = rejectBothRequiredChanges(critique.critiqueBundle, reject.receipt);
  assert.equal(changes.status, 'retry-required');
  assert.equal(changes.selection, 'none');

  const repairObservations = structuredClone(fixture.observationSet);
  for (const observation of repairObservations.observations.filter(o=>o.role==='product-ia')) {
    observation.verdict='partial';
    observation.largestResidualFamily=observation.findings[0].dimension;
    Object.assign(observation.findings[0], {polarity:'concern',severity:'minor',finding:'The fixture needs a clearer task hierarchy.',repairHypothesis:'Move the authentic task before supporting detail.'});
  }
  const unsortedCritique = compileEvidenceBoundCritique({
    candidateSet:fixture.candidateSet,evidenceBundle:fixture.evidenceBundle,evidenceVerification:fixture.evidenceVerification,
    criticRegistry:fixture.criticRegistry,request:fixture.request,observationSet:repairObservations,
  }).critiqueBundle;
  assert.ok(unsortedCritique.repairHypotheses.length > 1);
  unsortedCritique.repairHypotheses.sort((left, right) => (
    right.priority - left.priority || right.id.localeCompare(left.id)
  ));
  const unsortedRequest = pairwiseRequest(
    fixture.candidateSet,
    unsortedCritique,
    { requestId: 'phase-4-pairwise-request-immutability' },
  );
  const unsortedBoard = createBlindPairwiseBoard({
    candidateSet: fixture.candidateSet,
    critiqueBundle: unsortedCritique,
    request: unsortedRequest,
  });
  const unsortedReject = recordPairwiseDecision({
    board: unsortedBoard.board,
    critiqueBundle: unsortedCritique,
    request: unsortedRequest,
    input: decisionInput(unsortedBoard.board, 'reject-both'),
  });
  const critiqueDigestBeforeRequiredChanges = designHubDigest(unsortedCritique);
  const repairOrderBeforeRequiredChanges = unsortedCritique.repairHypotheses
    .map(({ id }) => id);
  rejectBothRequiredChanges(unsortedCritique, unsortedReject.receipt);
  assert.equal(
    designHubDigest(unsortedCritique),
    critiqueDigestBeforeRequiredChanges,
    'deriving reject-both required changes must not mutate the evidence-bound critique',
  );
  assert.deepEqual(
    unsortedCritique.repairHypotheses.map(({ id }) => id),
    repairOrderBeforeRequiredChanges,
    'deriving required changes must preserve caller-owned hypothesis order',
  );

  const blockedCritique = structuredClone(critique.critiqueBundle);
  const firstCandidate = blockedCritique.candidateEligibility[0].candidateId;
  const evidenceRef = `${firstCandidate}-default-390`;
  const vetoReason = 'The required primary action is unreachable through the keyboard path.';
  const accessibilityObservation = blockedCritique.candidateCritiques.find((entry) => (
    entry.candidateId === firstCandidate && entry.role === 'accessibility'
  ));
  assert.ok(accessibilityObservation);
  accessibilityObservation.verdict = 'fail';
  accessibilityObservation.largestResidualFamily = 'accessibility';
  accessibilityObservation.findings.push({
    id: 'keyboard-blocker',
    dimension: 'accessibility',
    region: 'primary action',
    polarity: 'concern',
    severity: 'critical',
    status: 'observed',
    evidenceRefs: [evidenceRef],
    finding: vetoReason,
    repairHypothesis: 'Restore a keyboard-reachable primary action and verify focus order with fresh evidence.',
    vetoClass: 'accessibility-blocker',
  });
  blockedCritique.criticalVetoes = [{
    id: 'veto-selection-block',
    candidateId: firstCandidate,
    class: 'accessibility-blocker',
    role: 'accessibility',
    findingId: 'keyboard-blocker',
    evidenceRefs: [evidenceRef],
    reason: vetoReason,
    overrideAllowed: false,
  }];
  blockedCritique.candidateEligibility[0] = {
    candidateId: firstCandidate,
    eligible: false,
    reasons: ['critical-veto:accessibility-blocker'],
  };
  blockedCritique.status = 'blocked';

  const missingVetoSummary = structuredClone(blockedCritique);
  missingVetoSummary.criticalVetoes = [];
  missingVetoSummary.status = 'complete';
  const missingVetoRequest = pairwiseRequest(
    fixture.candidateSet,
    missingVetoSummary,
    { requestId: 'phase-4-missing-veto-summary' },
  );
  assert.throws(
    () => createBlindPairwiseBoard({
      candidateSet: fixture.candidateSet,
      critiqueBundle: missingVetoSummary,
      request: missingVetoRequest,
    }),
    /critique-veto-inconsistent/,
  );

  const forgedVetoSummary = structuredClone(blockedCritique);
  forgedVetoSummary.criticalVetoes[0].findingId = 'unrelated-finding';
  const forgedVetoRequest = pairwiseRequest(
    fixture.candidateSet,
    forgedVetoSummary,
    { requestId: 'phase-4-forged-veto-summary' },
  );
  assert.throws(
    () => createBlindPairwiseBoard({
      candidateSet: fixture.candidateSet,
      critiqueBundle: forgedVetoSummary,
      request: forgedVetoRequest,
    }),
    /critique-veto-inconsistent/,
  );

  const blockedRequest = pairwiseRequest(
    fixture.candidateSet,
    blockedCritique,
    { requestId: 'phase-4-blocked-pairwise-request' },
  );
  const blockedBoard = createBlindPairwiseBoard({
    candidateSet: fixture.candidateSet,
    critiqueBundle: blockedCritique,
    request: blockedRequest,
  });
  const blockedLabel = blockedBoard.board.presentationOrder
    .find(({ candidateId }) => candidateId === firstCandidate).label;
  const blockedDecision = recordPairwiseDecision({
    board: blockedBoard.board,
    critiqueBundle: blockedCritique,
    request: blockedRequest,
    input: decisionInput(blockedBoard.board, blockedLabel),
  });
  assert.equal(blockedDecision.status, 'blocked');
  assert.equal(blockedDecision.receipt.outcome, 'blocked');
  assert.equal(blockedDecision.receipt.selectedCandidateId, '');

  const blockedTie = recordPairwiseDecision({
    board: blockedBoard.board,
    critiqueBundle: blockedCritique,
    request: blockedRequest,
    input: decisionInput(blockedBoard.board, 'tie'),
  });
  assert.equal(blockedTie.status, 'blocked');
  assert.equal(blockedTie.receipt.outcome, 'blocked');

  console.log('design-hub pairwise selftest: PASS');
} finally {
  await fixture.cleanup();
}
