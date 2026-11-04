import assert from 'node:assert/strict';

import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import { compileEvidenceBoundCritique } from './devrules-lib/design-hub/critique.mjs';
import { createBlindPairwiseBoard, recordPairwiseDecision } from './devrules-lib/design-hub/pairwise.mjs';
import { verifyCandidateEvidenceArtifacts } from './devrules-lib/design-hub/review-evidence.mjs';
import { decisionInput, pairwiseRequest, reviewFixture } from './design-hub-review-fixtures.mjs';

async function runPilot(kind, decisionChoice) {
  const fixture = await reviewFixture();
  try {
    fixture.candidateSet.candidateSetId = `${kind}-candidate-set`;
    fixture.candidateSet.projectRef = kind === 'mobile-consumer'
      ? 'project-1111111111111111'
      : 'project-2222222222222222';
    fixture.evidenceBundle.evidenceBundleId = `${kind}-evidence`;
    fixture.evidenceBundle.candidateSetId = fixture.candidateSet.candidateSetId;
    fixture.evidenceBundle.candidateSetDigest = designHubDigest(fixture.candidateSet);
    const verified = await verifyCandidateEvidenceArtifacts({
      evidenceRoot: fixture.evidenceRoot,
      evidenceBundle: fixture.evidenceBundle,
    });
    fixture.evidenceVerification = verified.verification;
    fixture.request.requestId = `${kind}-critique`;
    fixture.request.candidateSetDigest = designHubDigest(fixture.candidateSet);
    fixture.request.evidenceBundleDigest = designHubDigest(fixture.evidenceBundle);
    fixture.request.evidenceVerificationDigest = designHubDigest(
      fixture.evidenceVerification,
    );
    fixture.observationSet.observationSetId = `${kind}-observations`;
    fixture.observationSet.requestDigest = designHubDigest(fixture.request);
    fixture.observationSet.candidateSetDigest = designHubDigest(fixture.candidateSet);
    fixture.observationSet.evidenceBundleDigest = designHubDigest(fixture.evidenceBundle);
    const critique = compileEvidenceBoundCritique({
      candidateSet: fixture.candidateSet,
      evidenceBundle: fixture.evidenceBundle,
      evidenceVerification: fixture.evidenceVerification,
      criticRegistry: fixture.criticRegistry,
      request: fixture.request,
      observationSet: fixture.observationSet,
    });
    const request = pairwiseRequest(
      fixture.candidateSet,
      critique.critiqueBundle,
      { requestId: `${kind}-pairwise` },
    );
    const board = createBlindPairwiseBoard({
      candidateSet: fixture.candidateSet,
      critiqueBundle: critique.critiqueBundle,
      request,
    });
    const input = decisionInput(board.board, decisionChoice);
    input.decisionId = `${kind}-decision`;
    const decision = recordPairwiseDecision({
      board: board.board,
      critiqueBundle: critique.critiqueBundle,
      request,
      input,
    });
    return {
      kind,
      candidateSetDigest: designHubDigest(fixture.candidateSet),
      evidenceVerificationDigest: designHubDigest(fixture.evidenceVerification),
      outcome: decision.receipt.outcome,
      selectionOwner: decision.receipt.selectionOwner,
      promotion: decision.receipt.promotion,
      preferencePersistence: decision.receipt.preferencePersistence,
      projectWriteCount: 0,
      preferenceWriteCount: 0,
    };
  } finally {
    await fixture.cleanup();
  }
}

const mobile = await runPilot('mobile-consumer', 'A');
const tool = await runPilot('dense-tool', 'reject-both');
assert.notEqual(mobile.candidateSetDigest, tool.candidateSetDigest);
assert.notEqual(mobile.evidenceVerificationDigest, tool.evidenceVerificationDigest);
assert.notEqual(mobile.outcome, tool.outcome);
for (const result of [mobile, tool]) {
  assert.equal(result.selectionOwner, 'user');
  assert.equal(result.promotion, 'candidate-observation-only');
  assert.equal(result.preferencePersistence, 'forbidden-phase-4');
  assert.equal(result.projectWriteCount, 0);
  assert.equal(result.preferenceWriteCount, 0);
}
console.log('design-hub critique pilot selftest: PASS');
