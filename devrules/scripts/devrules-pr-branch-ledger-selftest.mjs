#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ledgerPath = path.join(root, 'registry/devrules-pr-branch-ledger.json');
const viewPath = path.join(root, 'docs/devrules-pr-branch-ledger.md');
const ledger = JSON.parse(await fs.readFile(ledgerPath, 'utf8'));
const view = await fs.readFile(viewPath, 'utf8');

assert.equal(ledger.schemaVersion, 1);
assert.equal(ledger.repository, 'biggameking/devrules');
assert.equal(ledger.policy.normalPullRequestState, 'merged');
assert.equal(ledger.policy.closedWithoutMergeIsNormal, false);
assert.equal(ledger.versionRecord?.templateVersion, '5.48.0');
assert.equal(ledger.versionRecord?.templateRevision, 266);
assert.equal(ledger.versionRecord?.releaseTag, 'v5.48.0');
assert.equal(ledger.versionRecord?.state, 'unreleased-maintenance-checkpoint');
assert.match(ledger.statistics.scope, /historical-pr-capture/);

const maintenance = ledger.maintenance;
assert.equal(maintenance?.schemaVersion, 1);
assert.ok(maintenance?.policy, 'maintenance policy is required');
assert.equal(maintenance.policy.fingerprintAlgorithm, 'sha256');
assert.equal(maintenance.policy.unchangedAction, 'skip-routine-review-and-preserve-disposition');
assert.equal(maintenance.policy.changedAction, 'revalidate-only-new-changed-or-missing-entries-and-append-checkpoint');
assert.equal(maintenance.policy.newEntryAction, 'inspect-before-merge');
assert.match(maintenance.policy.missingEntryAction, /never infer-deletion-or-merge/);
assert.match(maintenance.policy.remoteDeletion, /explicit user authorization/);
assert.match(maintenance.policy.history, /append-only/);
assert.ok(Array.isArray(maintenance.checkpoints) && maintenance.checkpoints.length > 0, 'maintenance checkpoints are required');
// Inventory checkpoints carry the fingerprint that lets routine review skip an
// unchanged inventory; decision-only review notes live in reviewRecords.
for (const checkpoint of maintenance.checkpoints) {
  assert.match(checkpoint.id, /^\d{4}-\d{2}-\d{2}-origin-main-[a-f0-9]{8}$/, `checkpoint ${checkpoint.id} must be an inventory checkpoint`);
  assert.ok(checkpoint.inventoryFingerprint, `checkpoint ${checkpoint.id} needs an inventory fingerprint`);
}
for (const record of maintenance.reviewRecords || []) {
  assert.ok(record.id && record.observedAt && Array.isArray(record.decisions) && record.decisions.length > 0, `review record ${record.id} needs a date and decisions`);
}
const latestCheckpoint = maintenance.checkpoints.at(-1);
assert.equal(maintenance.latestCheckpointId, latestCheckpoint.id);
assert.match(latestCheckpoint.id, /^\d{4}-\d{2}-\d{2}-origin-main-[a-f0-9]{8}$/);
assert.match(latestCheckpoint.versionIdentity.templateVersion, /^\d+\.\d+\.\d+$/);
assert.ok(Number.isInteger(latestCheckpoint.versionIdentity.templateRevision));
assert.equal(latestCheckpoint.versionIdentity.releaseTag, `v${latestCheckpoint.versionIdentity.templateVersion}`);
assert.match(latestCheckpoint.versionIdentity.releaseCommit, /^[a-f0-9]{40}$/);
assert.match(latestCheckpoint.versionIdentity.sourceMainCommit, /^[a-f0-9]{40}$/);
assert.equal(latestCheckpoint.remote.defaultBranch, 'main');
assert.equal(latestCheckpoint.remote.defaultBranchSha, latestCheckpoint.versionIdentity.sourceMainCommit);
assert.equal(latestCheckpoint.remote.nonMainBranchCount, latestCheckpoint.remoteBranches.length);
assert.equal(
  latestCheckpoint.remote.nonAncestorBranchCount + latestCheckpoint.remote.mergedHeadAncestorCount,
  latestCheckpoint.remote.nonMainBranchCount,
);
assert.equal(
  new Set(latestCheckpoint.remoteBranches.map((entry) => entry.name)).size,
  latestCheckpoint.remote.nonMainBranchCount,
  'remote maintenance branch names must be unique',
);
assert.equal(
  latestCheckpoint.remoteBranches.filter((entry) => entry.classification === 'merged-head-ancestor').length,
  latestCheckpoint.remote.mergedHeadAncestorCount,
);
assert.ok(Array.isArray(latestCheckpoint.currentPullRequests) && latestCheckpoint.currentPullRequests.length > 0, 'latest current PR review is required');
const currentNumbers = latestCheckpoint.currentPullRequests.map((entry) => entry.number);
assert.equal(new Set(currentNumbers).size, currentNumbers.length, 'current PR review numbers must be unique');
assert.deepEqual(currentNumbers, [...currentNumbers].sort((left, right) => left - right), 'current PR review must remain ordered');
assert.equal(Math.max(...currentNumbers), latestCheckpoint.remote.pullRequestsKnownThrough);
assert.equal(
  latestCheckpoint.currentPullRequests.filter((entry) => entry.state === 'open').length,
  latestCheckpoint.remote.openPullRequestCount,
);
for (const entry of latestCheckpoint.currentPullRequests) {
  assert.ok(entry.summary?.trim() && entry.decision?.trim() && entry.localContinuation?.trim(), `current PR #${entry.number} needs purpose, decision, and continuation`);
  assert.match(view, new RegExp(`\\| #${entry.number} \\|`), `current PR #${entry.number} missing from Markdown view`);
  if (entry.state === 'merged') assert.match(entry.mergeCommit, /^[a-f0-9]{40}$/, `current merged PR #${entry.number} needs merge identity`);
  else assert.equal(entry.mergeCommit, null, `current unmerged PR #${entry.number} cannot carry a merge identity`);
}
assert.ok(Array.isArray(latestCheckpoint.localBranches), 'local branch inventory is required');
assert.equal(
  new Set(latestCheckpoint.localBranches.map((entry) => entry.name)).size,
  latestCheckpoint.localBranches.length,
  'local maintenance branch names must be unique',
);
for (const localBranch of latestCheckpoint.localBranches) {
  assert.ok(localBranch.name?.trim() && localBranch.classification?.trim(), 'local branch identity and classification are required');
  assert.ok(localBranch.decision?.trim(), `${localBranch.name} needs a maintenance decision`);
}
for (let index = 0; index < maintenance.checkpoints.length; index += 1) {
  const checkpoint = maintenance.checkpoints[index];
  if (index > 0) assert.ok(maintenance.checkpoints[index - 1].checkedAt < checkpoint.checkedAt, 'maintenance checkpoints must be chronological');
  assert.equal(checkpoint.remote.nonMainBranchCount, checkpoint.remoteBranches.length);
  assert.equal(new Set(checkpoint.remoteBranches.map((entry) => entry.name)).size, checkpoint.remoteBranches.length, 'checkpoint branch names must be unique');
  const fingerprintPayload = {
    defaultBranch: checkpoint.remote.defaultBranch,
    defaultBranchSha: checkpoint.remote.defaultBranchSha,
    remoteBranches: checkpoint.remoteBranches.map(({ name, head }) => ({ name, head })),
    openPullRequestCount: checkpoint.remote.openPullRequestCount,
    closedUnmergedPullRequests: checkpoint.stateChangesSincePreviousCheckpoint.closedUnmergedPullRequests,
  };
  const fingerprint = `sha256:${crypto.createHash('sha256').update(JSON.stringify(fingerprintPayload)).digest('hex')}`;
  assert.equal(checkpoint.inventoryFingerprint.algorithm, 'sha256');
  assert.equal(checkpoint.inventoryFingerprint.value, fingerprint);
  assert.deepEqual(checkpoint.inventoryFingerprint.canonicalInputs, maintenance.policy.fingerprintInputs);
  for (const branch of checkpoint.remoteBranches) {
    const disposition = maintenance.policy.dispositions[branch.classification];
    assert.ok(disposition, `unknown maintenance classification for ${branch.name}`);
    assert.equal(branch.routineAction, disposition.routineAction, `${branch.name} action must match its classification`);
    assert.ok(branch.revalidateWhen?.length, `${branch.name} needs revalidation triggers`);
    assert.ok(branch.decision?.trim(), `${branch.name} needs a maintenance decision`);
  }
}

const pullRequests = ledger.pullRequests;
const numbers = pullRequests.map((entry) => entry.number);
assert.equal(new Set(numbers).size, numbers.length, 'PR numbers must be unique');
assert.equal(pullRequests.length, ledger.statistics.pullRequestCount);
assert.equal(pullRequests.filter((entry) => entry.state === 'merged').length, ledger.statistics.mergedNormalCount);
assert.equal(pullRequests.filter((entry) => entry.state === 'closed-unmerged').length, ledger.statistics.closedUnmergedCount);
assert.equal(pullRequests.filter((entry) => entry.state === 'open').length, ledger.statistics.openCount);
assert.deepEqual(numbers, [...numbers].sort((left, right) => left - right), 'PRs must remain ordered');

for (const entry of pullRequests) {
  assert.equal(entry.normal, entry.state === 'merged', `PR #${entry.number} normal iff merged`);
  assert.ok(entry.summary?.trim(), `PR #${entry.number} needs a summary`);
  assert.match(view, new RegExp(`\\| #${entry.number} \\|`), `PR #${entry.number} missing from Markdown view`);
  if (entry.state === 'merged') {
    assert.match(entry.mergeCommit, /^[a-f0-9]{40}$/, `PR #${entry.number} needs an exact merge commit`);
  } else {
    assert.equal(entry.mergeCommit, null);
    assert.ok(ledger.policy.requiredAbnormalDisposition.includes(entry.disposition), `PR #${entry.number} needs an allowed abnormal disposition`);
    assert.ok(entry.decision?.trim(), `PR #${entry.number} needs a closure decision`);
  }
}

const absentNumbers = [];
for (let number = Math.min(...numbers); number <= Math.max(...numbers); number += 1) {
  if (!numbers.includes(number)) absentNumbers.push(number);
}
assert.deepEqual(absentNumbers, ledger.statistics.unassignedNumbers);

for (const branch of ledger.branches) {
  assert.ok(branch.name?.trim() && branch.summary?.trim() && branch.action?.trim());
  assert.match(view, new RegExp(branch.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `branch ${branch.name} missing from Markdown view`);
  if (!branch.normal) {
    assert.ok(branch.decision?.trim(), `abnormal branch ${branch.name} needs a decision`);
    assert.equal(branch.action, 'continue-active-delivery');
  }
}

assert.equal(ledger.branches.find((entry) => entry.name === 'main')?.status, 'canonical');
assert.match(view, /closing without merge is always an abnormal state/i);
assert.match(view, /## Latest maintenance checkpoint/);
assert.match(view, /Continuous recheck contract/);
for (const branch of latestCheckpoint.remoteBranches) {
  assert.match(view, new RegExp(branch.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `maintenance branch ${branch.name} missing from Markdown view`);
}
for (const branch of latestCheckpoint.localBranches) {
  assert.match(view, new RegExp(branch.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `local maintenance branch ${branch.name} missing from Markdown view`);
}
process.stdout.write('devrules PR/branch ledger selftest: PASS\n');
