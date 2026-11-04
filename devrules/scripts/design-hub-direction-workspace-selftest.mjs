import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  applyDirectionCandidateWorkspace,
  cleanDirectionCandidateWorkspace,
  directionWorkspacePlanDigest,
  planDirectionCandidateWorkspace,
} from './devrules-lib/design-hub/candidate-workspace.mjs';
import { compileDirectionCandidates } from './devrules-lib/design-hub/directions.mjs';
import { syntheticIntent, syntheticKnowledge, syntheticRequest } from './design-hub-direction-fixtures.mjs';

const intent = syntheticIntent();
const knowledge = syntheticKnowledge(intent);
const request = await syntheticRequest(intent, knowledge);
const compiled = compileDirectionCandidates({ request, intent, knowledgeReceipt: knowledge });
const candidateSet = compiled.candidateSet;
const createdAt = '2026-08-28T12:00:00Z';
const canonicalTempRoot = await fs.realpath(os.tmpdir());
const temp = await fs.mkdtemp(path.join(canonicalTempRoot, 'design-hub-direction-workspace-'));
const workspaceRoot = path.join(temp, 'design-hub', 'candidates');
await fs.mkdir(path.dirname(workspaceRoot), { recursive: true });
try {
  const plan = await planDirectionCandidateWorkspace({ workspaceRoot, candidateSet, createdAt });
  assert.equal(plan.status, 'planned');
  assert.match(plan.workspaceRootDigest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(plan.receipt.workspaceRootDigest, plan.workspaceRootDigest);
  assert.equal(plan.actions.length, 3);
  assert(plan.actions.every(({ action }) => action === 'would-create'));
  assert(!JSON.stringify(plan).includes(temp));
  const planDigest = directionWorkspacePlanDigest(plan, createdAt);
  const applied = await applyDirectionCandidateWorkspace({
    workspaceRoot,
    candidateSet,
    createdAt,
    expectedPlanDigest: planDigest,
  });
  assert.equal(applied.status, 'applied');
  assert.equal(applied.projectWriteCount, 0);
  const workspace = path.join(workspaceRoot, candidateSet.candidateSetId);
  const names = (await fs.readdir(workspace)).sort();
  assert.deepEqual(names, ['README.md', 'candidate-set.json', 'review-board.html', 'workspace-receipt.json']);
  const html = await fs.readFile(path.join(workspace, 'review-board.html'), 'utf8');
  assert.match(html, /non-selecting offline board/);
  assert.doesNotMatch(html, /https?:\/\//);
  if (process.platform !== 'win32') {
    for (const name of names) {
      const stat = await fs.stat(path.join(workspace, name));
      assert.equal(stat.mode & 0o777, 0o600);
    }
  }
  const current = await planDirectionCandidateWorkspace({ workspaceRoot, candidateSet, createdAt });
  assert.equal(current.status, 'current');
  assert.equal(current.workspaceRootDigest, plan.workspaceRootDigest);
  const readmePath = path.join(workspace, 'README.md');
  const originalReadme = await fs.readFile(readmePath, 'utf8');
  await fs.appendFile(readmePath, '\ntampered\n');
  await assert.rejects(
    cleanDirectionCandidateWorkspace({
      workspaceRoot,
      workspaceId: candidateSet.candidateSetId,
      expectedCandidateSetDigest: compiled.candidateSetDigest,
    }),
    /workspace-clean-content-drift/,
  );
  await fs.writeFile(readmePath, originalReadme, { mode: 0o600 });
  const cleaned = await cleanDirectionCandidateWorkspace({
    workspaceRoot,
    workspaceId: candidateSet.candidateSetId,
    expectedCandidateSetDigest: compiled.candidateSetDigest,
  });
  assert.equal(cleaned.status, 'cleaned');
  assert.equal(await fs.access(workspace).then(() => true, () => false), false);
  const absent = await cleanDirectionCandidateWorkspace({
    workspaceRoot,
    workspaceId: candidateSet.candidateSetId,
    expectedCandidateSetDigest: compiled.candidateSetDigest,
  });
  assert.equal(absent.status, 'absent');
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}

if (process.platform !== 'win32') {
  const tempRoot = await fs.mkdtemp(path.join(canonicalTempRoot, 'design-hub-direction-symlink-'));
  const outside = await fs.mkdtemp(path.join(canonicalTempRoot, 'design-hub-direction-outside-'));
  try {
    await fs.mkdir(path.join(tempRoot, 'design-hub'), { recursive: true });
    await fs.symlink(outside, path.join(tempRoot, 'design-hub', 'candidates'));
    await assert.rejects(
      planDirectionCandidateWorkspace({
        workspaceRoot: path.join(tempRoot, 'design-hub', 'candidates'),
        candidateSet,
        createdAt,
      }),
      /workspace-symlink-forbidden/,
    );
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  }
}
console.log('design-hub direction workspace selftest: PASS');
