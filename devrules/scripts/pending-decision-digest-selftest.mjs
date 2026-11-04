// Selftest for projects pending-decision digest and batch-resolve.
// Run: node scripts/pending-decision-digest-selftest.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { enqueueProjectPendingDecision, listProjectPendingDecisions, resolveProjectPendingDecision } from '../hooks/project-portfolio-pending-decisions.mjs';
import { runProjectPortfolioCli } from './devrules-lib/project-portfolio-command.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-digest-'));
const dataRoot = path.join(tmp, 'pending-decisions');
const NOW = '2026-09-24T00:00:00Z';

function seed() {
  const repoA = path.join(tmp, 'repo-a');
  const repoB = path.join(tmp, 'repo-b');
  const cases = [
    { repoPath: repoA, kind: 'project-registration', subjectKey: 'reg-1', question: 'Register repo-a?', recommendedAction: 'Approve registration', daysAgo: 40 },
    { repoPath: repoA, kind: 'project-registration', subjectKey: 'reg-2', question: 'Register repo-a mirror?', recommendedAction: 'Approve registration', daysAgo: 10 },
    { repoPath: repoB, kind: 'device-governance', subjectKey: 'dev-1', question: 'Adopt device policy?', recommendedAction: 'Adopt policy', daysAgo: 3 },
    { repoPath: repoB, kind: 'service-account-identity', subjectKey: 'svc-1', question: 'Map service account?', recommendedAction: 'Map manually', daysAgo: 20 },
  ];
  for (const c of cases) {
    enqueueProjectPendingDecision(c, {
      dataRoot,
      now: new Date(Date.parse(NOW) - c.daysAgo * 24 * 60 * 60 * 1000),
    });
  }
}
seed();

async function cli(args) {
  let text = '';
  const result = await runProjectPortfolioCli(args, { stdout: (t) => { text += t; } });
  return { text, ...result };
}
const base = ['pending-decision', '--decision-root', dataRoot, '--now', NOW];

// --- digest aggregates by kind, repo, age, and marks batch eligibility ---
const digest = await cli([...base, 'digest', '--json']);
assert.equal(digest.exitCode, 0);
const parsed = JSON.parse(digest.text);
assert.equal(parsed.command, 'pending-decision-digest');
assert.equal(parsed.pendingCount, 4);
assert.equal(parsed.byKind['project-registration'].count, 2);
assert.equal(parsed.byKind['project-registration'].batchEligible, true);
assert.equal(parsed.byKind['project-registration'].ageBuckets.over30d, 1);
assert.equal(parsed.byKind['project-registration'].ageBuckets.between7and30d, 1);
assert.equal(parsed.byKind['project-registration'].dominantRecommendedAction, 'Approve registration');
assert.equal(parsed.byKind['device-governance'].batchEligible, true);
assert.equal(parsed.byKind['service-account-identity'].batchEligible, false);
assert.equal(parsed.topRepos[0].count, 2);
assert.equal(parsed.oldestPending.kind, 'project-registration');

// --- digest text rendering works ---
const digestText = await cli([...base, 'digest']);
assert.match(digestText.text, /digest: 4 pending/);
assert.match(digestText.text, /batch-eligible/);
assert.match(digestText.text, /individual review only/);

// --- batch-resolve dry-run matches but writes nothing ---
const dry = await cli([...base, 'batch-resolve', '--kind', 'project-registration', '--disposition', 'accepted', '--json']);
const dryParsed = JSON.parse(dry.text);
assert.equal(dryParsed.status, 'dry-run');
assert.equal(dryParsed.applied, false);
assert.equal(dryParsed.matched, 2);
assert.equal(dryParsed.resolved, 0);
assert.equal(dryParsed.preview.length, 2);
assert.equal(dryParsed.batchDigest.length, 64);
assert.equal(listProjectPendingDecisions({ dataRoot, status: 'pending' }).length, 4, 'dry-run must not write');

// --- the preview is an exact candidate snapshot, not kind-wide approval ---
await assert.rejects(
  cli([...base, 'batch-resolve', '--kind', 'project-registration', '--disposition', 'accepted', '--apply']),
  /batch changed or was not reviewed/,
);
const original = listProjectPendingDecisions({ dataRoot, status: 'pending' })[0];
enqueueProjectPendingDecision({
  repoPath: original.repoPath,
  kind: original.kind,
  subjectKey: original.subjectKey,
  question: original.question,
  recommendedAction: original.recommendedAction,
}, { dataRoot, now: new Date(NOW) });
await assert.rejects(
  cli([...base, 'batch-resolve', '--kind', 'project-registration', '--disposition', 'accepted', '--apply', '--expected-batch-digest', dryParsed.batchDigest]),
  /batch changed or was not reviewed/,
);
assert.throws(
  () => resolveProjectPendingDecision(original.decisionId, 'accepted', { dataRoot, apply: true, expectedRecord: original }),
  /changed after batch preview/,
);

// --- batch-resolve rejects non-eligible kinds ---
await assert.rejects(
  cli([...base, 'batch-resolve', '--kind', 'service-account-identity', '--disposition', 'accepted']),
  /not batch-eligible: service-account-identity/,
);

// --- batch-resolve rejects completed disposition ---
await assert.rejects(
  cli([...base, 'batch-resolve', '--kind', 'project-registration', '--disposition', 'completed']),
  /batch disposition must use/,
);

// --- batch-resolve --apply resolves matched records with locks and validation ---
const reviewed = JSON.parse((await cli([...base, 'batch-resolve', '--kind', 'project-registration', '--disposition', 'accepted', '--json'])).text);
const applied = await cli([...base, 'batch-resolve', '--kind', 'project-registration', '--disposition', 'accepted', '--apply', '--expected-batch-digest', reviewed.batchDigest, '--json']);
const appliedParsed = JSON.parse(applied.text);
assert.equal(appliedParsed.status, 'resolved');
assert.equal(appliedParsed.matched, 2);
assert.equal(appliedParsed.resolved, 2);
assert.equal(appliedParsed.failed, 0);
const remaining = listProjectPendingDecisions({ dataRoot, status: 'pending' });
assert.equal(remaining.length, 2);
assert.ok(remaining.every((d) => d.kind !== 'project-registration'));
const resolved = listProjectPendingDecisions({ dataRoot, status: 'resolved' });
assert.equal(resolved.length, 2);
assert.ok(resolved.every((d) => d.resolution.disposition === 'accepted'));

// --- batch-resolve with zero matches is a clean no-op ---
const none = await cli([...base, 'batch-resolve', '--kind', 'project-registration', '--disposition', 'accepted', '--apply', '--json']);
const noneParsed = JSON.parse(none.text);
assert.equal(noneParsed.matched, 0);
assert.equal(noneParsed.status, 'resolved');
assert.equal(none.exitCode, 0);

// --- repo filter scopes the batch ---
const scoped = await cli([...base, 'batch-resolve', '--kind', 'device-governance', '--disposition', 'declined', '--repo', path.join(tmp, 'repo-b'), '--json']);
assert.equal(JSON.parse(scoped.text).matched, 1);
const scopedOther = await cli([...base, 'batch-resolve', '--kind', 'device-governance', '--disposition', 'declined', '--repo', path.join(tmp, 'repo-a'), '--json']);
assert.equal(JSON.parse(scopedOther.text).matched, 0);

fs.rmSync(tmp, { recursive: true, force: true });
console.log('pending-decision-digest-selftest: all assertions passed');
