import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { adapterFixture } from './design-hub-adapter-fixtures.mjs';
import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import { compileProjectImplementationPlan } from './devrules-lib/design-hub/project-compilation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function treeDigest(directory) {
  const hash = crypto.createHash('sha256');
  async function visit(current, relative = '') {
    const entries = await fs.readdir(current, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const nextRelative = relative ? `${relative}/${entry.name}` : entry.name;
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) {
        hash.update(`d\0${nextRelative}\0`);
        await visit(target, nextRelative);
      } else if (entry.isFile()) {
        const bytes = await fs.readFile(target);
        hash.update(`f\0${nextRelative}\0${bytes.length}\0`);
        hash.update(bytes);
      } else if (entry.isSymbolicLink()) {
        hash.update(`l\0${nextRelative}\0${await fs.readlink(target)}\0`);
      }
    }
  }
  await visit(directory);
  return `sha256:${hash.digest('hex')}`;
}

function compileArgs(fixture, overrides = {}) {
  const values = {...fixture, ...overrides};
  return {
    templateRoot: root,
    repoPath: values.repo,
    request: values.request,
    candidateSet: values.candidateSet,
    decisionProof: {critiqueBundle: values.critiqueBundle, pairwiseRequest: values.pairwiseRequest, blindBoard: values.blindBoard},
    decisionReceipt: values.decisionReceipt,
  };
}

const fixture = await adapterFixture();
try {
  const beforeTree = await treeDigest(fixture.repo);
  const inputDigests = {
    request: designHubDigest(fixture.request),
    candidateSet: designHubDigest(fixture.candidateSet),
    critique: designHubDigest(fixture.critiqueBundle),
    pairwiseRequest: designHubDigest(fixture.pairwiseRequest),
    board: designHubDigest(fixture.blindBoard),
    decision: designHubDigest(fixture.decisionReceipt),
  };

  const first = await compileProjectImplementationPlan(compileArgs(fixture));
  const second = await compileProjectImplementationPlan(compileArgs(fixture));
  assert.deepEqual(second, first);
  assert.equal(first.command, 'design-hub adapter plan');
  assert.equal(first.decisionProof.critiqueBundleDigest, inputDigests.critique);
  assert.equal(first.decisionProof.pairwiseRequestDigest, inputDigests.pairwiseRequest);
  assert.equal(first.decisionProof.blindBoardDigest, inputDigests.board);
  assert.equal(first.decisionProof.decisionReceiptDigest, inputDigests.decision);
  assert.equal(first.plan.selectedCandidateId, fixture.request.selectedCandidateId);
  assert.ok(first.receipt.limitations.includes('phase-4-decision-chain-replayed'));
  assert.ok(first.receipt.limitations.includes('structural-replay-does-not-authenticate-actor-or-authorize-project-writes'));
  assert.deepEqual(first.plan.generatedFilePlan, []);
  for (const value of Object.values(first.plan.writeBoundary)) assert.equal(value, 0);
  assert.equal(await treeDigest(fixture.repo), beforeTree);
  assert.deepEqual({
    request: designHubDigest(fixture.request),
    candidateSet: designHubDigest(fixture.candidateSet),
    critique: designHubDigest(fixture.critiqueBundle),
    pairwiseRequest: designHubDigest(fixture.pairwiseRequest),
    board: designHubDigest(fixture.blindBoard),
    decision: designHubDigest(fixture.decisionReceipt),
  }, inputDigests);
  assert.ok(!JSON.stringify(first).includes(fixture.repo));

  const tamperedCritique = structuredClone(fixture.critiqueBundle);
  tamperedCritique.candidateCritiques[0].limitations.push('tampered-after-review');
  await assert.rejects(
    () => compileProjectImplementationPlan(compileArgs(fixture, {
      critiqueBundle: tamperedCritique,
    })),
    /phase-4|pairwise|critique|board/i,
  );

  const tamperedPairwiseRequest = structuredClone(fixture.pairwiseRequest);
  tamperedPairwiseRequest.selectionOwner = tamperedPairwiseRequest.selectionOwner === 'user'
    ? 'project'
    : 'user';
  await assert.rejects(
    () => compileProjectImplementationPlan(compileArgs(fixture, {
      pairwiseRequest: tamperedPairwiseRequest,
    })),
    /phase-4|pairwise|board|request/i,
  );

  const tamperedBoard = structuredClone(fixture.blindBoard);
  tamperedBoard.presentationOrder.reverse();
  await assert.rejects(
    () => compileProjectImplementationPlan(compileArgs(fixture, {
      blindBoard: tamperedBoard,
    })),
    /phase-4|blind|board|order/i,
  );

  const tamperedDecision = structuredClone(fixture.decisionReceipt);
  tamperedDecision.selectedCandidateId = fixture.candidateSet.candidates.find(candidate => candidate.id !== fixture.decisionReceipt.selectedCandidateId).id;
  const tamperedDecisionRequest = structuredClone(fixture.request);
  tamperedDecisionRequest.decisionReceiptDigest = designHubDigest(tamperedDecision);
  await assert.rejects(
    () => compileProjectImplementationPlan(compileArgs(fixture, {
      request: tamperedDecisionRequest,
      decisionReceipt: tamperedDecision,
    })),
    /decision-outcome-mismatch/,
  );

  const authorityMismatch = structuredClone(fixture.request);
  authorityMismatch.authority.designAuthorityDigest = `sha256:${'f'.repeat(64)}`;
  await assert.rejects(
    () => compileProjectImplementationPlan(compileArgs(fixture, {
      request: authorityMismatch,
    })),
    /project-authority-binding/,
  );
} finally {
  await fixture.cleanup();
}

const external = await adapterFixture({ requestedAdapterIds: ['project-native', 'storybook'] });
try {
  const result = await compileProjectImplementationPlan(compileArgs(external));
  const storybook = result.plan.adapterDecisions.find(({ adapterId }) => adapterId === 'storybook');
  assert.ok(storybook);
  assert.equal(storybook.disposition, 'candidate-only');
  assert.equal(storybook.adoptionRequired, true);
  assert.equal(storybook.runtimeEvidenceRequired, true);
  assert.equal(storybook.installAllowed, false);
  assert.equal(storybook.executionAllowed, false);
  assert.equal(storybook.networkAllowed, false);
  assert.equal(storybook.projectWriteAllowed, false);
  assert.ok(result.plan.unresolved.some(({ adapterId }) => adapterId === 'storybook'));
  assert.equal(result.status, 'ready-with-unresolved');
  console.log('design-hub project compilation chain selftest: PASS');
} finally {
  await external.cleanup();
}
