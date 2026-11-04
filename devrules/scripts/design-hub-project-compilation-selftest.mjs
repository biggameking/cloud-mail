import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { adapterFixture } from './design-hub-adapter-fixtures.mjs';
import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import { compileProjectImplementationPlan } from './devrules-lib/design-hub/project-compilation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const fixture = await adapterFixture({ requestedAdapterIds: ['project-native', 'storybook'] });
try {
  const before = await fs.readdir(fixture.repo, { recursive: true });
  const requestDigest = designHubDigest(fixture.request);
  const candidateSetDigest = designHubDigest(fixture.candidateSet);
  const decisionProofDigest = designHubDigest(fixture.decisionProof);
  const decisionDigest = designHubDigest(fixture.decisionReceipt);
  const first = await compileProjectImplementationPlan({
    templateRoot: root,
    repoPath: fixture.repo,
    request: fixture.request,
    candidateSet: fixture.candidateSet,
    decisionProof: fixture.decisionProof,
    decisionReceipt: fixture.decisionReceipt,
  });
  const second = await compileProjectImplementationPlan({
    templateRoot: root,
    repoPath: fixture.repo,
    request: fixture.request,
    candidateSet: fixture.candidateSet,
    decisionProof: fixture.decisionProof,
    decisionReceipt: fixture.decisionReceipt,
  });
  assert.deepEqual(first, second);
  assert.equal(designHubDigest(fixture.request), requestDigest);
  assert.equal(designHubDigest(fixture.candidateSet), candidateSetDigest);
  assert.equal(designHubDigest(fixture.decisionProof), decisionProofDigest);
  assert.equal(designHubDigest(fixture.decisionReceipt), decisionDigest);
  assert.equal(first.plan.mode, 'plan-only');
  assert.equal(first.plan.selectedCandidateId, fixture.decisionReceipt.selectedCandidateId);
  assert.equal(first.plan.sourcePriority.at(-1), 'pixel-reference-last');
  assert.equal(first.plan.adapterDecisions[0].adapterId, 'project-native');
  assert.equal(first.plan.adapterDecisions[0].disposition, 'selected-plan-only');
  const storybook = first.plan.adapterDecisions.find(({ adapterId }) => adapterId === 'storybook');
  assert.ok(storybook);
  assert.equal(storybook.disposition, 'candidate-only');
  assert.equal(storybook.adoptionRequired, true);
  assert.ok(first.plan.unresolved.some(({ kind }) => kind === 'adapter-adoption'));
  assert.equal(first.plan.generatedFilePlan.length, 0);
  assert.deepEqual(first.plan.writeBoundary, {
    projectWrites: 0,
    productionUiWrites: 0,
    authorityPromotions: 0,
    dependencyInstalls: 0,
    externalExecutions: 0,
    networkRequests: 0,
  });
  assert.equal(first.receipt.localValidation, 'deferred');
  assert.ok(first.receipt.limitations.includes('phase-4-decision-chain-replayed'));
  assert.equal(first.receipt.projectWrites, 0);
  assert.equal(first.receipt.productionUiWrites, 0);
  assert.equal(first.receipt.dependencyInstalls, 0);
  assert.equal(first.receipt.externalExecutions, 0);
  assert.equal(first.receipt.networkRequests, 0);
  assert.match(first.decisionProof.critiqueBundleDigest, /^sha256:/);
  assert.match(first.decisionProof.pairwiseRequestDigest, /^sha256:/);
  assert.match(first.decisionProof.blindBoardDigest, /^sha256:/);
  assert.deepEqual(await fs.readdir(fixture.repo, { recursive: true }), before);

  await assert.rejects(
    () => compileProjectImplementationPlan({
      templateRoot: root,
      repoPath: fixture.repo,
      request: fixture.request,
      candidateSet: fixture.candidateSet,
      decisionReceipt: fixture.decisionReceipt,
    }),
    /phase4-decision-proof-required/,
  );

  const staleReceipt = structuredClone(fixture.decisionReceipt);
  staleReceipt.boardDigest = `sha256:${'7'.repeat(64)}`;
  const staleRequest = structuredClone(fixture.request);
  staleRequest.decisionReceiptDigest = designHubDigest(staleReceipt);
  await assert.rejects(
    () => compileProjectImplementationPlan({
      templateRoot: root,
      repoPath: fixture.repo,
      request: staleRequest,
      candidateSet: fixture.candidateSet,
      decisionProof: fixture.decisionProof,
      decisionReceipt: staleReceipt,
    }),
    /pairwise-board-binding|phase4-decision-proof-mismatch/,
  );

  const staleBoardProof = structuredClone(fixture.decisionProof);
  staleBoardProof.blindBoard.requestDigest = `sha256:${'8'.repeat(64)}`;
  staleBoardProof.blindBoard.orderDigest = designHubDigest(
    staleBoardProof.blindBoard.presentationOrder,
  );
  await assert.rejects(
    () => compileProjectImplementationPlan({
      templateRoot: root,
      repoPath: fixture.repo,
      request: fixture.request,
      candidateSet: fixture.candidateSet,
      decisionProof: staleBoardProof,
      decisionReceipt: fixture.decisionReceipt,
    }),
    /phase4-board-proof-mismatch|board-request-binding/,
  );

  const tieReceipt = structuredClone(fixture.decisionReceipt);
  tieReceipt.choice = 'tie';
  tieReceipt.outcome = 'tie';
  tieReceipt.selectedCandidateId = '';
  tieReceipt.status = 'recorded';
  const tieRequest = structuredClone(fixture.request);
  tieRequest.decisionReceiptDigest = designHubDigest(tieReceipt);
  await assert.rejects(
    () => compileProjectImplementationPlan({
      templateRoot: root,
      repoPath: fixture.repo,
      request: tieRequest,
      candidateSet: fixture.candidateSet,
      decisionProof: fixture.decisionProof,
      decisionReceipt: tieReceipt,
    }),
    /selected-candidate-decision-required|phase4-decision-proof-mismatch/,
  );

  const forgedAuthority = structuredClone(fixture.request);
  forgedAuthority.authority.designAuthorityDigest = `sha256:${'9'.repeat(64)}`;
  await assert.rejects(
    () => compileProjectImplementationPlan({
      templateRoot: root,
      repoPath: fixture.repo,
      request: forgedAuthority,
      candidateSet: fixture.candidateSet,
      decisionProof: fixture.decisionProof,
      decisionReceipt: fixture.decisionReceipt,
    }),
    /project-authority-binding/,
  );

  const forgedCandidate = structuredClone(fixture.candidateSet);
  forgedCandidate.candidates[0].thesis = 'A forged direction cannot reuse an accepted decision receipt or authority binding.';
  const forgedRequest = structuredClone(fixture.request);
  forgedRequest.candidateSetDigest = designHubDigest(forgedCandidate);
  await assert.rejects(
    () => compileProjectImplementationPlan({
      templateRoot: root,
      repoPath: fixture.repo,
      request: forgedRequest,
      candidateSet: forgedCandidate,
      decisionProof: fixture.decisionProof,
      decisionReceipt: fixture.decisionReceipt,
    }),
    /pairwise-request-binding|candidate-set-binding|candidate-digest-mismatch/,
  );

  console.log('design-hub project compilation selftest: PASS');
} finally {
  await fixture.cleanup();
}
