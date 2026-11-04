#!/usr/bin/env node
// Candidate flow (audit G15): a fully covered pattern that keeps recurring asks
// for an escalate-or-reject decision instead of more proof, and one decision
// can cover a whole category:owner group while keeping per-candidate authority.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { decideRetrospectiveCandidate } from './devrules-lib/retrospective-command.mjs';
import { emptyRetrospectiveState, retrospectivePaths } from './devrules-lib/retrospective-storage.mjs';
import { COVERED_RECURRENCE_THRESHOLD, reconcileRetrospectiveSystemCoverage } from './devrules-lib/retrospective-system-coverage.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const covered = (observationCount) => reconcileRetrospectiveSystemCoverage([{
  candidateId: `candidate-covered-${observationCount}`,
  category: 'repeated-manual-work',
  theme: 'automation',
  observationCount,
}], templateRoot)[0];
assert.equal(covered(1).systemCoverage.status, 'existing-owner');
assert.equal(covered(1).absorption.reasonCode, 'existing-owner-needs-behavior-proof');
const recurring = covered(COVERED_RECURRENCE_THRESHOLD);
assert.equal(recurring.absorption.action, 'decide');
assert.equal(recurring.absorption.reasonCode, 'covered-owner-recurring');

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-candidate-flow-'));
try {
  const dataRoot = path.join(root, 'data');
  const configRoot = path.join(root, 'config');
  const paths = retrospectivePaths({ homeDir: root, dataRoot, configRoot });
  const candidate = (id, extra = {}) => ({
    candidateId: id, category: 'verification-gap', owner: 'script-workflow-or-template',
    theme: 'verification', lifecycle: 'observed', observationCount: 1, projectCount: 1, familyCount: 1, ...extra,
  });
  const state = {
    ...emptyRetrospectiveState(),
    candidates: [
      candidate('candidate-a'),
      candidate('candidate-b', { lifecycle: 'corroborated' }),
      candidate('candidate-decided', { lifecycle: 'reviewed' }),
      candidate('candidate-other-owner', { owner: 'change-health' }),
    ],
  };
  await fs.mkdir(path.dirname(paths.statePath), { recursive: true });
  await fs.writeFile(paths.statePath, `${JSON.stringify(state, null, 2)}\n`);
  const base = { homeDir: root, dataRoot, configRoot, now: '2026-09-28T00:00:00.000Z' };

  const planned = await decideRetrospectiveCandidate({ ...base, group: 'verification-gap:script-workflow-or-template',
    decision: 'rejected', actor: 'agent', reason: 'Covered by the work-receipt gate; no shared change needed.' });
  assert.equal(planned.status, 'dry-run');
  assert.deepEqual(planned.candidates.map(({ candidateId }) => candidateId), ['candidate-a', 'candidate-b']);

  const applied = await decideRetrospectiveCandidate({ ...base, group: 'verification-gap:script-workflow-or-template',
    decision: 'rejected', actor: 'agent', reason: 'Covered by the work-receipt gate; no shared change needed.', apply: true });
  const stored = JSON.parse(await fs.readFile(paths.statePath, 'utf8')).candidates;
  const byId = Object.fromEntries(stored.map((entry) => [entry.candidateId, entry]));
  assert.equal(byId['candidate-a'].lifecycle, 'rejected');
  assert.equal(byId['candidate-b'].groupDecisionId, applied.groupDecisionId);
  assert.equal(byId['candidate-decided'].lifecycle, 'reviewed', 'decided candidates are not reopened');
  assert.equal(byId['candidate-other-owner'].lifecycle, 'observed', 'other owners are not swept in');

  // A group holding a user-authority candidate cannot be decided by the Agent.
  const important = { ...state, candidates: [candidate('candidate-c'), candidate('candidate-d', { category: 'verification-gap', projectCount: 2 })] };
  await fs.writeFile(paths.statePath, `${JSON.stringify(important, null, 2)}\n`);
  await assert.rejects(decideRetrospectiveCandidate({ ...base, group: 'verification-gap:script-workflow-or-template',
    decision: 'reviewed', actor: 'agent', reason: 'A group decision the Agent may not make.', apply: true }), /requires a user decision/);
  assert.equal(JSON.parse(await fs.readFile(paths.statePath, 'utf8')).candidates[0].lifecycle, 'observed', 'nothing is written when one member fails');

  await assert.rejects(decideRetrospectiveCandidate({ ...base, candidate: 'candidate-c', group: 'verification-gap:x',
    decision: 'reviewed', reason: 'both selectors' }), /exactly one of/);
  console.log('retrospective-candidate-flow-selftest: ok');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
