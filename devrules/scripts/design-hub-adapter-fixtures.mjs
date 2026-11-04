import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import { compileEvidenceBoundCritique } from './devrules-lib/design-hub/critique.mjs';
import {
  createBlindPairwiseBoard,
  recordPairwiseDecision,
} from './devrules-lib/design-hub/pairwise.mjs';
import { discoverProjectAdapterSnapshot } from './devrules-lib/design-hub/project-native-adapter.mjs';
import { verifyCandidateEvidenceArtifacts } from './devrules-lib/design-hub/review-evidence.mjs';
import {
  decisionInput,
  pairwiseRequest,
  reviewFixture,
} from './design-hub-review-fixtures.mjs';

async function createProject() {
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'design-hub-adapter-project-'));
  await fs.mkdir(path.join(repo, 'docs', 'design-materials'), { recursive: true });
  await fs.mkdir(path.join(repo, 'src', 'components'), { recursive: true });
  await fs.mkdir(path.join(repo, 'src', 'theme'), { recursive: true });
  await fs.mkdir(path.join(repo, 'src', 'assets'), { recursive: true });
  await fs.mkdir(path.join(repo, '.storybook'), { recursive: true });
  await fs.mkdir(path.join(repo, 'node_modules', 'ignored-package'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'PRD.md'),
    '# Product\n\nA focused project-native workflow with explicit states and owners.\n',
  );
  await fs.writeFile(
    path.join(repo, 'docs', 'design-materials', 'README.md'),
    '# Design authority\n\nProject-native structure, typography, color, motion, and component ownership.\n',
  );
  await fs.writeFile(
    path.join(repo, 'src', 'components', 'PrimaryView.tsx'),
    'export const PrimaryView = () => null;\n',
  );
  await fs.writeFile(
    path.join(repo, 'src', 'theme', 'tokens.ts'),
    'export const spacing = { compact: 8, regular: 16 };\n',
  );
  await fs.writeFile(
    path.join(repo, 'src', 'assets', 'icon.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"></svg>\n',
  );
  await fs.writeFile(
    path.join(repo, '.storybook', 'main.ts'),
    'export default { stories: ["../src/**/*.stories.tsx"] };\n',
  );
  await fs.writeFile(
    path.join(repo, 'package.json'),
    `${JSON.stringify({ name: 'design-hub-adapter-fixture', private: true }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(repo, 'node_modules', 'ignored-package', 'index.js'),
    'throw new Error("excluded dependency");\n',
  );
  return repo;
}

function projectCompilationRequest(snapshot, candidateSet, decisionReceipt, requestedAdapterIds) {
  return {
    schemaVersion: 1,
    requestId: `phase-5-project-plan-${requestedAdapterIds.join('-')}`.slice(0, 120),
    capability: 'design.project-compilation@1',
    projectRef: snapshot.projectRef,
    authority: structuredClone(snapshot.authority),
    intentDigest: candidateSet.intentDigest,
    candidateSetDigest: designHubDigest(candidateSet),
    decisionReceiptDigest: designHubDigest(decisionReceipt),
    selectedCandidateId: decisionReceipt.selectedCandidateId,
    targetSurfaceIds: [...candidateSet.contentLock.surfaceIds],
    requestedAdapterIds: [...requestedAdapterIds],
    outputMode: 'plan-only',
    projectStackPolicy: 'preserve',
    permissions: {
      install: false,
      externalExecution: false,
      network: false,
      projectWrite: false,
      authorityPromotion: false,
    },
    policies: {
      structuredBeforePixels: true,
      externalAdoption: 'explicit',
      healthyStackMigration: 'forbidden',
      generatedFiles: 'owner-and-regeneration-required',
      reducedMotion: 'required-for-motion',
      performanceEvidence: 'required-before-runtime-adoption',
    },
  };
}

export async function adapterFixture({ requestedAdapterIds = ['project-native'] } = {}) {
  const repo = await createProject();
  const review = await reviewFixture();
  try {
    const snapshot = await discoverProjectAdapterSnapshot(repo);
    review.candidateSet.projectRef = snapshot.projectRef;
    review.candidateSet.authority = structuredClone(snapshot.authority);
    review.evidenceBundle.candidateSetId = review.candidateSet.candidateSetId;
    review.evidenceBundle.candidateSetDigest = designHubDigest(review.candidateSet);
    const verified = await verifyCandidateEvidenceArtifacts({
      evidenceRoot: review.evidenceRoot,
      evidenceBundle: review.evidenceBundle,
    });
    review.evidenceVerification = verified.verification;
    review.request.candidateSetDigest = designHubDigest(review.candidateSet);
    review.request.evidenceBundleDigest = designHubDigest(review.evidenceBundle);
    review.request.evidenceVerificationDigest = verified.verificationDigest;
    review.observationSet.requestDigest = designHubDigest(review.request);
    review.observationSet.candidateSetDigest = designHubDigest(review.candidateSet);
    review.observationSet.evidenceBundleDigest = designHubDigest(review.evidenceBundle);

    const critique = compileEvidenceBoundCritique({
      candidateSet: review.candidateSet,
      evidenceBundle: review.evidenceBundle,
      evidenceVerification: review.evidenceVerification,
      criticRegistry: review.criticRegistry,
      request: review.request,
      observationSet: review.observationSet,
    });
    const pairRequest = pairwiseRequest(review.candidateSet, critique.critiqueBundle, {
      requestId: 'phase-5-selection-request',
    });
    const board = createBlindPairwiseBoard({
      candidateSet: review.candidateSet,
      critiqueBundle: critique.critiqueBundle,
      request: pairRequest,
    });
    const focusedLabel = board.board.presentationOrder
      .find(({ candidateId }) => candidateId === 'focused-stage')?.label;
    if (!focusedLabel) throw new Error('Design Hub adapter fixture candidate is unavailable');
    const input = decisionInput(board.board, focusedLabel);
    input.decisionId = 'phase-5-focused-stage-selection';
    const decision = recordPairwiseDecision({
      board: board.board,
      critiqueBundle: critique.critiqueBundle,
      request: pairRequest,
      input,
    });
    const request = projectCompilationRequest(
      snapshot,
      review.candidateSet,
      decision.receipt,
      requestedAdapterIds,
    );
    const decisionProof = {
      critiqueBundle: critique.critiqueBundle,
      pairwiseRequest: pairRequest,
      blindBoard: board.board,
    };
    return {
      repo,
      snapshot,
      candidateSet: review.candidateSet,
      critiqueBundle: critique.critiqueBundle,
      pairwiseRequest: pairRequest,
      blindBoard: board.board,
      decisionProof,
      decisionReceipt: decision.receipt,
      request,
      async cleanup() {
        await review.cleanup();
        await fs.rm(repo, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await review.cleanup();
    await fs.rm(repo, { recursive: true, force: true });
    throw error;
  }
}
