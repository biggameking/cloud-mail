import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import { runDesignHubReviewCli } from './design-hub-review.mjs';
import { pairwiseRequest, reviewFixture } from './design-hub-review-fixtures.mjs';

async function invoke(args) {
  let stdout = '';
  let stderr = '';
  const result = await runDesignHubReviewCli(args, {
    stdout: (value) => { stdout += value; },
    stderr: (value) => { stderr += value; },
  });
  return { ...result, stdout, stderr };
}
async function writeJson(root, name, value) {
  const target = path.join(root, name);
  await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`);
  return target;
}

const fixture = await reviewFixture();
const temp = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'design-hub-review-cli-'));
try {
  const candidateSet = await writeJson(temp, 'candidate-set.json', fixture.candidateSet);
  const evidence = await writeJson(temp, 'evidence.json', fixture.evidenceBundle);
  const verification = await writeJson(
    temp,
    'verification.json',
    fixture.evidenceVerification,
  );
  const registry = await writeJson(temp, 'registry.json', fixture.criticRegistry);
  const request = await writeJson(temp, 'request.json', fixture.request);
  const observations = await writeJson(temp, 'observations.json', fixture.observationSet);

  let run = await invoke([
    'validate', '--kind', 'critic-registry', '--input', registry, '--json',
  ]);
  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).status, 'valid');

  run = await invoke([
    'evidence', 'verify',
    '--evidence', evidence,
    '--evidence-root', fixture.evidenceRoot,
    '--json',
  ]);
  assert.equal(run.exitCode, 0, run.stderr);
  const verificationResult = JSON.parse(run.stdout);
  assert.equal(verificationResult.status, 'verified');
  assert.equal(
    verificationResult.verificationDigest,
    designHubDigest(fixture.evidenceVerification),
  );
  assert(!run.stdout.includes(fixture.evidenceRoot));

  run = await invoke([
    'critique', 'compile',
    '--candidate-set', candidateSet,
    '--evidence', evidence,
    '--verification', verification,
    '--evidence-root', fixture.evidenceRoot,
    '--registry', registry,
    '--request', request,
    '--observations', observations,
    '--json',
  ]);
  assert.equal(run.exitCode, 0, run.stderr);
  const critiqueResult = JSON.parse(run.stdout);
  assert.equal(critiqueResult.status, 'complete');
  assert.equal(
    critiqueResult.evidenceVerificationDigest,
    designHubDigest(fixture.evidenceVerification),
  );
  const critique = await writeJson(temp, 'critique.json', critiqueResult.critiqueBundle);

  const pairRequestValue = pairwiseRequest(
    fixture.candidateSet,
    critiqueResult.critiqueBundle,
  );
  const pairRequest = await writeJson(temp, 'pair-request.json', pairRequestValue);
  run = await invoke([
    'pairwise', 'board',
    '--candidate-set', candidateSet,
    '--critique', critique,
    '--request', pairRequest,
    '--json',
  ]);
  assert.equal(run.exitCode, 0, run.stderr);
  const boardResult = JSON.parse(run.stdout);
  const board = await writeJson(temp, 'board.json', boardResult.board);

  const decisionValue = {
    schemaVersion: 1,
    decisionId: 'cli-tie-decision',
    boardDigest: designHubDigest(boardResult.board),
    choice: 'tie',
    reasons: ['Both candidates remain credible under one blind comparison.'],
    rejectedTraits: [],
    selectionOwner: 'user',
    observedAt: '2026-08-28T13:00:00Z',
  };
  const decision = await writeJson(temp, 'decision.json', decisionValue);

  for (const incompleteArgs of [
    ['pairwise', 'decide', '--board', board, '--input', decision, '--json'],
    [
      'pairwise', 'decide',
      '--board', board,
      '--critique', critique,
      '--input', decision,
      '--json',
    ],
  ]) {
    const incomplete = await invoke(incompleteArgs);
    assert.equal(incomplete.exitCode, 1);
    assert.match(
      incomplete.stderr,
      /pairwise decide requires board, critique, pairwise request and decision input/,
    );
    assert.ok(!incomplete.stderr.includes(temp));
  }

  run = await invoke([
    'pairwise', 'decide',
    '--board', board,
    '--critique', critique,
    '--request', pairRequest,
    '--input', decision,
    '--json',
  ]);
  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(
    JSON.parse(run.stdout).receipt.preferencePersistence,
    'forbidden-phase-4',
  );

  const privateRoot = path.join(temp, 'private', 'design-hub', 'reviews');
  await fs.mkdir(path.dirname(privateRoot), { recursive: true });
  const workspaceArgs = [
    '--workspace-root', privateRoot,
    '--workspace-id', 'cli-review',
    '--candidate-set', candidateSet,
    '--evidence', evidence,
    '--verification', verification,
    '--critique', critique,
    '--board', board,
    '--created-at', '2026-08-28T13:00:00Z',
    '--json',
  ];
  run = await invoke(['workspace', 'plan', ...workspaceArgs]);
  assert.equal(run.exitCode, 0, run.stderr);
  const plan = JSON.parse(run.stdout);
  run = await invoke([
    'workspace', 'apply',
    ...workspaceArgs,
    '--expected-plan-digest', plan.planDigest,
  ]);
  assert.equal(run.exitCode, 0, run.stderr);
  const applied = JSON.parse(run.stdout);
  assert.equal(applied.projectWriteCount, 0);
  assert.equal(applied.preferenceWriteCount, 0);
  run = await invoke([
    'workspace', 'clean',
    '--workspace-root', privateRoot,
    '--workspace-id', 'cli-review',
    '--expected-candidate-set-digest', applied.candidateSetDigest,
    '--expected-critique-bundle-digest', applied.critiqueBundleDigest,
    '--json',
  ]);
  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).status, 'cleaned');
  assert.ok(!run.stdout.includes(temp));

  console.log('design-hub review cli selftest: PASS');
} finally {
  await fixture.cleanup();
  await fs.rm(temp, { recursive: true, force: true });
}
