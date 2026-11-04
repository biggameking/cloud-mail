import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { compileEvidenceBoundCritique } from './devrules-lib/design-hub/critique.mjs';
import { createBlindPairwiseBoard } from './devrules-lib/design-hub/pairwise.mjs';
import {
  applyDesignReviewWorkspace,
  cleanDesignReviewWorkspace,
  planDesignReviewWorkspace,
} from './devrules-lib/design-hub/review-workspace.mjs';
import { pairwiseRequest, reviewFixture } from './design-hub-review-fixtures.mjs';

const fixture = await reviewFixture();
const privateRoot = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'design-review-private-'));
try {
  const critique = compileEvidenceBoundCritique({
    candidateSet: fixture.candidateSet,
    evidenceBundle: fixture.evidenceBundle,
    evidenceVerification: fixture.evidenceVerification,
    criticRegistry: fixture.criticRegistry,
    request: fixture.request,
    observationSet: fixture.observationSet,
  });
  const board = createBlindPairwiseBoard({
    candidateSet: fixture.candidateSet,
    critiqueBundle: critique.critiqueBundle,
    request: pairwiseRequest(fixture.candidateSet, critique.critiqueBundle),
  });
  const workspaceRoot = path.join(privateRoot, 'design-hub', 'reviews');
  const args = {
    workspaceRoot,
    workspaceId: 'phase-4-review-fixture',
    candidateSet: fixture.candidateSet,
    evidenceBundle: fixture.evidenceBundle,
    evidenceVerification: fixture.evidenceVerification,
    critiqueBundle: critique.critiqueBundle,
    board: board.board,
    createdAt: '2026-08-28T13:00:00Z',
  };
  await fs.mkdir(path.join(privateRoot, 'design-hub'));
  const plan = await planDesignReviewWorkspace(args);
  assert.equal(plan.status, 'planned');
  assert(plan.actions.every(({ action }) => action === 'would-create'));
  assert.equal(
    await fs.access(path.join(workspaceRoot, args.workspaceId)).then(() => true, () => false),
    false,
  );

  const applied = await applyDesignReviewWorkspace({
    ...args,
    expectedPlanDigest: plan.planDigest,
  });
  assert.equal(applied.status, 'applied');
  assert.equal(applied.projectWriteCount, 0);
  assert.equal(applied.preferenceWriteCount, 0);
  assert.equal(
    applied.evidenceVerificationDigest,
    critique.critiqueBundle.evidenceVerificationDigest,
  );
  const workspace = path.join(workspaceRoot, args.workspaceId);
  const files = await fs.readdir(workspace);
  assert(files.includes('evidence-verification.json'));
  assert(files.includes('pairwise-board.html'));
  assert(files.includes('workspace-receipt.json'));
  if (process.platform !== 'win32') {
    for (const name of files) {
      assert.equal((await fs.stat(path.join(workspace, name))).mode & 0o777, 0o600);
    }
  }

  const current = await planDesignReviewWorkspace(args);
  assert.equal(current.status, 'current');
  const repeated = await applyDesignReviewWorkspace({
    ...args,
    expectedPlanDigest: plan.planDigest,
  });
  assert.equal(repeated.status, 'current');

  const receiptPath = path.join(workspace, 'workspace-receipt.json');
  const originalReceipt = await fs.readFile(receiptPath, 'utf8');
  const mismatched = { ...JSON.parse(originalReceipt), workspaceId: 'another-workspace' };
  const mismatchedBytes = JSON.stringify(mismatched);
  await fs.writeFile(receiptPath, mismatchedBytes);
  await assert.rejects(() => cleanDesignReviewWorkspace({
    workspaceRoot, workspaceId: args.workspaceId,
    expectedCandidateSetDigest: applied.candidateSetDigest,
    expectedCritiqueBundleDigest: applied.critiqueBundleDigest,
  }), /review-workspace-clean-binding/);
  assert.equal(await fs.readFile(receiptPath, 'utf8'), mismatchedBytes, 'identity mismatch preserves the whole workspace');
  assert.deepEqual((await fs.readdir(workspace)).sort(), [...files].sort());
  await fs.writeFile(receiptPath, originalReceipt);

  await fs.appendFile(path.join(workspace, 'README.md'), '\ntampered\n');
  await assert.rejects(
    () => cleanDesignReviewWorkspace({
      workspaceRoot,
      workspaceId: args.workspaceId,
      expectedCandidateSetDigest: applied.candidateSetDigest,
      expectedCritiqueBundleDigest: applied.critiqueBundleDigest,
    }),
    /review-workspace-content-drift/,
  );
  await fs.writeFile(
    path.join(workspace, 'README.md'),
    (await fs.readFile(path.join(workspace, 'README.md'), 'utf8'))
      .replace('\ntampered\n', ''),
  );
  const cleaned = await cleanDesignReviewWorkspace({
    workspaceRoot,
    workspaceId: args.workspaceId,
    expectedCandidateSetDigest: applied.candidateSetDigest,
    expectedCritiqueBundleDigest: applied.critiqueBundleDigest,
  });
  assert.equal(cleaned.status, 'cleaned');
  assert.equal(await fs.access(workspace).then(() => true, () => false), false);

  const absent = await cleanDesignReviewWorkspace({
    workspaceRoot,
    workspaceId: args.workspaceId,
    expectedCandidateSetDigest: applied.candidateSetDigest,
    expectedCritiqueBundleDigest: applied.critiqueBundleDigest,
  });
  assert.equal(absent.status, 'absent');

  console.log('design-hub review workspace selftest: PASS');
} finally {
  await fixture.cleanup();
  await fs.rm(privateRoot, { recursive: true, force: true });
}
