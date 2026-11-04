import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { validLifecycleOverview } from './devrules-lib/lifecycle-overview-contract.mjs';
import { renderLifecycleOverviewResult } from './devrules-lib/lifecycle-overview-command.mjs';
import { buildLifecycleOverview } from './devrules-lib/lifecycle-overview.mjs';
import { formatActiveSnapshotWait, parseActiveSnapshotWaits, parseProjectTruthActiveSnapshot } from './devrules-lib/project-truth-active-snapshot.mjs';
import { initialProjectTruthContent } from './devrules-lib/project-truth.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(SCRIPT_DIR, 'devrules.mjs');
const GENERATED_AT = '2026-08-09T00:00:00.000Z';
const REPO = '/tmp/devrules-overview-project';

function truth(overrides = {}) {
  return {
    status: 'available',
    detail: '',
    snapshot: { currentPhase: 'P1', currentOutcome: 'Deliver the accepted core loop' },
    entries: [],
    issues: [],
    warnings: [],
    ...overrides,
  };
}

function git(overrides = {}) {
  return {
    head: 'a'.repeat(40),
    branch: 'main',
    dirty: false,
    dirtyCount: 0,
    reasons: [],
    ...overrides,
  };
}

function emptyThread() {
  return { available: true, error: '', registry: { schemaVersion: 1, updatedAt: '', initiatives: [] } };
}

function emptyHandoff() {
  return { available: true, error: '', registry: { schemaVersion: 1, updatedAt: '', handoffs: [] } };
}

function initiative(workItems = [], overrides = {}) {
  return {
    id: 'initiative-one',
    repo: REPO,
    main: { threadId: 'main-task', role: 'direction-owner-core-implementer-acceptance-owner' },
    lanes: [{ id: 'support', state: 'idle' }],
    workItems,
    ...overrides,
  };
}

function workItem(state, overrides = {}) {
  return {
    id: `work-${state}`,
    laneId: 'support',
    state,
    dependencies: [],
    receipts: [],
    ...overrides,
  };
}

function threadWith(value) {
  return { available: true, error: '', registry: { schemaVersion: 1, updatedAt: GENERATED_AT, initiatives: [value] } };
}

function handoff(state, overrides = {}) {
  return {
    id: `handoff-${state}`,
    initiativeId: 'initiative-one',
    currentTaskId: 'main-task',
    currentPhaseId: 'P1',
    nextPhaseId: 'P2',
    state,
    successorTaskId: state === 'confirmed' || state === 'entered' ? 'successor-task' : '',
    createdAt: GENERATED_AT,
    acceptance: { status: 'passed', acceptedAt: GENERATED_AT, evidence: ['focused verification passed'] },
    ...overrides,
  };
}

function handoffWith(value) {
  return { available: true, error: '', registry: { schemaVersion: 1, updatedAt: GENERATED_AT, handoffs: [value] } };
}

function build(overrides = {}) {
  return buildLifecycleOverview({
    repo: REPO,
    generatedAt: GENERATED_AT,
    truth: truth(),
    threadState: emptyThread(),
    handoffState: emptyHandoff(),
    git: git(),
    ...overrides,
  });
}

const parsedSnapshot = parseProjectTruthActiveSnapshot(`
# Project Truth

## Active Snapshot

- Current phase: P2
- Current outcome: Integrated core
  journey with verified recovery
- Intended users: developers
- Highest-priority gaps: release evidence

## Truth Ledger
`);
assert.equal(parsedSnapshot.issues.length, 0);
assert.equal(parsedSnapshot.snapshot.currentPhase, 'P2');
assert.equal(parsedSnapshot.snapshot.currentOutcome, 'Integrated core journey with verified recovery');

const singleTask = build();
assert(validLifecycleOverview(singleTask));
assert.equal(singleTask.status, 'report');
assert.equal(singleTask.currentBrief.state, 'unknown');
assert.equal(singleTask.currentBrief.phase.value, 'P1');
assert.equal(singleTask.currentBrief.responsible.status, 'unassigned');
assert.match(renderLifecycleOverviewResult(singleTask), /Completion boundary: unavailable[\s\S]*Evidence:[\s\S]*git:/i);

const active = build({
  threadState: threadWith(initiative([workItem('active')])),
});
assert.equal(active.currentBrief.state, 'active');
assert.equal(active.currentBrief.responsible.taskId, 'main-task');
assert.equal(active.currentBrief.work.active, 1);
assert(active.currentBrief.nextActions.some(({ kind }) => kind === 'continue-active-work'));

const awaitingReview = build({
  threadState: threadWith(initiative([workItem('completed-pending-review', { receipts: [{ status: 'completed' }] })])),
});
assert.equal(awaitingReview.currentBrief.state, 'waiting');
assert(awaitingReview.currentBrief.waiting.some(({ kind }) => kind === 'review'));
assert(awaitingReview.currentBrief.nextActions.some(({ kind }) => kind === 'review-work-item'));

// A wait admitted in an earlier session stays visible to the next session.
const recordedWaitInput = [{
  status: 'awaiting-user', host: 'claude-code', sessionRef: 'a1b2c3d4e5f6a7b8c9d0e1f2',
  reasonId: 'pricing-decision', authorityClass: 'material-product', resumeId: 'user-pricing-choice',
  ownerId: 'product-owner', criterionId: 'requested-outcome', since: GENERATED_AT,
}];
const recordedWait = build({ livenessWaits: recordedWaitInput });
assert.equal(recordedWait.currentBrief.state, 'waiting');
assert(recordedWait.currentBrief.waiting.some(({ kind, detail, target }) => (
  kind === 'user-decision' && detail === 'material-product:pricing-decision' && target === 'user-pricing-choice')));
assert(recordedWait.currentBrief.nextActions.some(({ kind }) => kind === 'ask-recorded-user-decision'));

// A wait recorded in the Git-tracked Active Snapshot is visible on any device
// that has the repository, deduplicated against this device's own waits; a
// local wait that is not yet recorded yields the exact line to record.
const snapshotLine = 'awaiting-user material-product/pricing-decision until user-pricing-choice (owner product-owner, since 2026-08-08)';
const snapshotWithWaits = parseProjectTruthActiveSnapshot(`## Active Snapshot\n\n- Current phase: P1\n- Open waits: ${snapshotLine}\n`);
assert.equal(snapshotWithWaits.snapshot.openWaits, snapshotLine);
assert.deepEqual(parseActiveSnapshotWaits(`${snapshotLine}; not a wait line`), [{
  status: 'awaiting-user', authorityClass: 'material-product', reasonId: 'pricing-decision',
  resumeId: 'user-pricing-choice', ownerId: 'product-owner', since: '2026-08-08',
}]);
const otherDeviceWait = build({ truth: truth({ snapshot: { currentPhase: 'P1', currentOutcome: 'Deliver the accepted core loop', openWaits: snapshotLine } }) });
assert.equal(otherDeviceWait.currentBrief.state, 'waiting');
assert(otherDeviceWait.currentBrief.waiting.some(({ kind, target, source }) => (
  kind === 'user-decision' && target === 'user-pricing-choice' && source === 'project-truth:active-snapshot')));
assert(otherDeviceWait.currentBrief.nextActions.some(({ kind }) => kind === 'ask-recorded-user-decision'));
const localAndRecorded = build({
  truth: truth({ snapshot: { currentPhase: 'P1', currentOutcome: 'Deliver the accepted core loop', openWaits: snapshotLine } }),
  livenessWaits: recordedWaitInput,
});
assert.equal(localAndRecorded.currentBrief.waiting.filter(({ target }) => target === 'user-pricing-choice').length, 1);
assert.equal(localAndRecorded.currentBrief.nextActions.some(({ kind }) => kind === 'record-wait-in-active-snapshot'), false);
const recordAction = recordedWait.currentBrief.nextActions.find(({ kind }) => kind === 'record-wait-in-active-snapshot');
assert.equal(recordAction?.target, formatActiveSnapshotWait(recordedWaitInput[0]));
assert.deepEqual(parseActiveSnapshotWaits(recordAction.target).map(({ resumeId }) => resumeId), ['user-pricing-choice']);

const confirmedHandoff = build({
  requestedInitiativeId: 'initiative-one',
  threadState: threadWith(initiative()),
  handoffState: handoffWith(handoff('confirmed')),
});
assert.equal(confirmedHandoff.currentBrief.state, 'waiting');
assert(confirmedHandoff.currentBrief.waiting.some(({ kind }) => kind === 'successor-entry'));
assert(confirmedHandoff.currentBrief.nextActions.some(({ kind }) => kind === 'enter-successor-task'));

const lifecycleOnly = build({
  requestedInitiativeId: 'initiative-one',
  handoffState: handoffWith(handoff('confirmed')),
});
assert.equal(lifecycleOnly.status, 'report');
assert.equal(lifecycleOnly.currentBrief.state, 'waiting');
assert.equal(lifecycleOnly.currentBrief.responsible.status, 'unassigned');

const phaseConflict = build({
  requestedInitiativeId: 'initiative-one',
  threadState: threadWith(initiative()),
  handoffState: handoffWith(handoff('entered')),
});
assert.equal(phaseConflict.status, 'indeterminate');
assert.equal(phaseConflict.currentBrief.state, 'indeterminate');
assert.equal(phaseConflict.currentBrief.phase.status, 'conflict');
assert(phaseConflict.flowSignals.some(({ kind }) => kind === 'phase-state-disagreement'));

const missingTruth = build({
  truth: truth({ status: 'missing', detail: 'project truth file is missing', snapshot: {}, entries: [] }),
});
assert.equal(missingTruth.status, 'partial');
assert.equal(missingTruth.currentBrief.phase.status, 'unknown');

const ambiguous = build({
  threadState: {
    available: true,
    error: '',
    registry: {
      schemaVersion: 1,
      updatedAt: GENERATED_AT,
      initiatives: [initiative(), initiative([], { id: 'initiative-two' })],
    },
  },
});
assert.equal(ambiguous.status, 'indeterminate');
assert.equal(ambiguous.currentBrief.responsible.status, 'ambiguous');

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-lifecycle-overview-'));
try {
  const project = path.join(tempRoot, 'project');
  const memory = path.join(project, 'devrules', 'memory');
  const threadStatePath = path.join(tempRoot, 'threads.json');
  const handoffStatePath = path.join(tempRoot, 'handoffs.json');
  await fs.mkdir(memory, { recursive: true });
  let content = initialProjectTruthContent({ date: '2026-08-09' });
  content = content
    .replace('- Current phase:', '- Current phase: P1')
    .replace('- Current outcome:', '- Current outcome: Deliver the accepted core loop');
  await fs.writeFile(path.join(memory, 'project-truth.md'), content, 'utf8');
  await fs.writeFile(threadStatePath, JSON.stringify({ schemaVersion: 1, updatedAt: '', initiatives: [] }), 'utf8');
  await fs.writeFile(handoffStatePath, JSON.stringify({ schemaVersion: 1, updatedAt: '', handoffs: [] }), 'utf8');
  await execFileAsync('git', ['init', '-q', project]);
  await execFileAsync('git', ['-C', project, 'config', 'user.name', 'devrules selftest']);
  await execFileAsync('git', ['-C', project, 'config', 'user.email', 'devrules@example.invalid']);
  await execFileAsync('git', ['-C', project, 'add', '.']);
  await execFileAsync('git', ['-C', project, 'commit', '-qm', 'fixture']);
  const { stdout } = await execFileAsync(process.execPath, [
    CLI,
    'lifecycle', 'overview',
    '--repo', project,
    '--thread-state', threadStatePath,
    '--handoff-state', handoffStatePath,
    '--json',
  ], { encoding: 'utf8' });
  const cli = JSON.parse(stdout);
  assert.equal(cli.command, 'lifecycle overview');
  assert.equal(cli.status, 'report');
  assert.equal(cli.currentBrief.phase.value, 'P1');
  assert.equal(cli.currentBrief.outcome.value, 'Deliver the accepted core loop');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}

console.log('lifecycle overview selftest: PASS');
