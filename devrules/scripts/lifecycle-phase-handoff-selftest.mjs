#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  readLifecyclePhaseHandoffRegistry,
  runLifecyclePhaseHandoffCommand,
} from './devrules-lib/lifecycle-phase-handoff-orchestration.mjs';

const execFileAsync = promisify(execFile);
const WHEN = new Date('2026-08-02T00:00:00.000Z');
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const CLI = path.join(SCRIPT_DIR, 'devrules.mjs');

function entryIdentity(overrides = {}) {
  return {
    repository: 'project:widgets',
    git: 'sha256:git-phase-a',
    devrulesRuntime: 'devrules:4.50.0/revision-450',
    projectTruth: 'project-truth:revision-8',
    phaseGoal: 'phase-goal:revision-3',
    continuationArtifact: 'sha256:continuation-a',
    ...overrides,
  };
}

function pendingAttempts(overrides = {}) {
  const values = {
    providerReadback: {
      actionId: 'provider-readback',
      attemptKey: 'provider-readback:target-a:state-unavailable',
      blocker: 'external-state',
      runnableIndependentWork: false,
    },
    localExport: {
      actionId: 'local-export',
      attemptKey: 'local-export:source-a:failure-a',
      blocker: 'none',
      runnableIndependentWork: false,
    },
    deviceLane: {
      actionId: 'device-lane',
      attemptKey: 'device-lane:profile-a:queued',
      blocker: 'resource',
      runnableIndependentWork: false,
    },
    ...overrides,
  };
  return Object.values(values);
}

function dispatchInput(overrides = {}) {
  return {
    schemaVersion: 1,
    handoffId: 'handoff-a-b',
    initiativeId: 'initiative-1',
    continuationIntent: 'cross_phase',
    actorRole: 'main',
    actorTaskId: 'task-phase-a',
    currentPhaseId: 'phase-a',
    nextPhaseId: 'phase-b',
    acceptance: {
      status: 'passed',
      acceptedAt: WHEN.toISOString(),
      evidence: ['phase-a focused gate passed', 'phase-a acceptance matrix reviewed'],
    },
    entryIdentity: entryIdentity(),
    successor: {
      host: 'portable-host',
      targetRef: 'current-project-default-worktree',
      title: 'Widgets phase B',
      goal: 'Deliver the accepted phase B outcome',
      prompt: 'Resume from the compact phase handoff. Revalidate entry identity before mutation.',
    },
    hostCapabilities: {
      createTask: true,
      returnTaskIdentity: true,
    },
    pendingAttempts: pendingAttempts(),
    ...overrides,
  };
}

async function apply(filePath, command, input) {
  return runLifecyclePhaseHandoffCommand({ command, input, apply: true, filePath, now: WHEN });
}

function syntheticHost() {
  const calls = [];
  return {
    calls,
    execute(action) {
      assert.equal(action.kind, 'create-successor-task');
      assert.equal(action.interrupt, false);
      calls.push(action);
      return {
        successorTaskId: `successor-${calls.length}`,
        successorGoal: action.goal,
      };
    },
  };
}

function confirmInput(dispatchResult, hostResult, actorTaskId = 'task-phase-a') {
  return {
    schemaVersion: 1,
    handoffId: dispatchResult.handoffId,
    actorRole: 'main',
    actorTaskId,
    dispatchAttemptKey: dispatchResult.hostAction?.dispatchAttemptKey
      || dispatchResult.handoffs.find((handoff) => handoff.id === dispatchResult.handoffId).dispatchAttemptKey,
    ...hostResult,
  };
}

function enterInput({
  handoffId = 'handoff-a-b',
  actorTaskId = 'successor-1',
  observedGoal = 'Deliver the accepted phase B outcome',
  observedEntryIdentity = entryIdentity(),
  observedPendingAttempts = pendingAttempts(),
  revalidationEvidence = [],
} = {}) {
  return {
    schemaVersion: 1,
    handoffId,
    actorRole: 'successor',
    actorTaskId,
    observedGoal,
    observedEntryIdentity,
    observedPendingAttempts,
    revalidationEvidence,
  };
}

async function testHostDispatchAndBoundaryConvergence(root) {
  const filePath = path.join(root, 'lifecycle-handoffs.json');
  const input = dispatchInput();
  const dryRun = await runLifecyclePhaseHandoffCommand({
    command: 'dispatch', input, filePath, now: WHEN,
  });
  assert.equal(dryRun.status, 'dry-run');
  assert.equal(dryRun.hostAction, null);
  assert.equal(dryRun.wouldHostAction.kind, 'create-successor-task');
  await assert.rejects(fs.stat(filePath), /ENOENT/);

  const dispatched = await apply(filePath, 'dispatch', input);
  assert.equal(dispatched.status, 'pass');
  assert.equal(dispatched.applied, true);
  assert.equal(dispatched.state, 'awaiting-host-confirmation');
  assert.equal(dispatched.hostAction.kind, 'create-successor-task');
  assert.equal(dispatched.progress.executeBlockedAction, true);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600, 'handoff state must remain private');
  }

  const unchanged = await apply(filePath, 'dispatch', {
    ...input,
    pendingAttempts: [...input.pendingAttempts].reverse(),
  });
  assert.equal(unchanged.status, 'waiting');
  assert.equal(unchanged.applied, false);
  assert.equal(unchanged.hostAction, null, 'unchanged dispatch must emit no second host action');
  assert.equal(unchanged.currentTaskAction, 'suspend');
  assert.equal(unchanged.progress.executeBlockedAction, false);
  assert.equal(unchanged.progress.hostGoalDirective, 'suspend');

  const host = syntheticHost();
  const hostResult = host.execute(dispatched.hostAction);
  assert.equal(host.calls.length, 1);

  const wrongGoal = await apply(filePath, 'confirm', confirmInput(dispatched, {
    ...hostResult,
    successorGoal: 'A different goal',
  }));
  assert.equal(wrongGoal.status, 'fail');
  assert.match(wrongGoal.error, /does not match/);

  const confirmed = await apply(filePath, 'confirm', confirmInput(dispatched, hostResult));
  assert.equal(confirmed.status, 'pass');
  assert.equal(confirmed.state, 'confirmed');
  assert.equal(confirmed.currentTaskAction, 'complete');
  assert.equal(confirmed.hostAction, null);
  assert.equal(confirmed.progress.hostGoalDirective, 'complete-current-task');

  const duplicateConfirmation = await apply(filePath, 'confirm', confirmInput(dispatched, hostResult));
  assert.equal(duplicateConfirmation.status, 'current');
  assert.equal(duplicateConfirmation.applied, false);
  assert.equal(duplicateConfirmation.hostAction, null);

  const postConfirmationDispatch = await apply(filePath, 'dispatch', input);
  assert.equal(postConfirmationDispatch.status, 'current');
  assert.equal(postConfirmationDispatch.hostAction, null);
  assert.equal(host.calls.length, 1, 'confirmed handoff must never recreate its successor');

  const entered = await apply(filePath, 'enter', enterInput());
  assert.equal(entered.status, 'pass');
  assert.equal(entered.state, 'entered');
  assert.equal(entered.successorTaskAction, 'continue');
  assert.equal(entered.entryMismatches.length, 0);
  assert.equal(entered.attemptContinuations.length, 3);
  for (const attempt of entered.attemptContinuations) {
    assert.equal(attempt.executeBlockedAction, false, `${attempt.actionId} must not repeat across the task boundary`);
    assert.equal(attempt.hostGoalDirective, 'suspend');
  }

  const duplicateEntry = await apply(filePath, 'enter', enterInput());
  assert.equal(duplicateEntry.status, 'current');
  assert.equal(duplicateEntry.applied, false);
  const registry = await readLifecyclePhaseHandoffRegistry({ filePath });
  assert.equal(registry.registry.handoffs[0].state, 'entered');
}

async function testEntryRevalidationWithoutDirectionBlock(root) {
  const filePath = path.join(root, 'entry-revalidation.json');
  const input = dispatchInput({
    handoffId: 'handoff-b-c',
    actorTaskId: 'task-phase-b',
    currentPhaseId: 'phase-b',
    nextPhaseId: 'phase-c',
    entryIdentity: entryIdentity({
      git: 'sha256:git-phase-b',
      continuationArtifact: 'sha256:continuation-b',
    }),
    successor: {
      host: 'portable-host',
      targetRef: 'current-project-default-worktree',
      title: 'Widgets phase C',
      goal: 'Deliver the accepted phase C outcome',
      prompt: 'Resume phase C from compact accepted state.',
    },
  });
  const dispatched = await apply(filePath, 'dispatch', input);
  const host = syntheticHost();
  const hostResult = host.execute(dispatched.hostAction);
  await apply(filePath, 'confirm', confirmInput(dispatched, hostResult, 'task-phase-b'));

  const immutableMismatch = await apply(filePath, 'enter', enterInput({
    handoffId: 'handoff-b-c',
    observedGoal: 'Deliver the accepted phase C outcome',
    observedEntryIdentity: entryIdentity({
      git: 'sha256:git-phase-b',
      continuationArtifact: 'sha256:wrong-artifact',
    }),
  }));
  assert.equal(immutableMismatch.status, 'fail');
  assert.match(immutableMismatch.error, /immutable.*continuationArtifact/);

  const changedRuntime = entryIdentity({
    git: 'sha256:git-phase-b',
    devrulesRuntime: 'devrules:4.51.0/revision-451',
    continuationArtifact: 'sha256:continuation-b',
  });
  const needsRevalidation = await apply(filePath, 'enter', enterInput({
    handoffId: 'handoff-b-c',
    observedGoal: 'Deliver the accepted phase C outcome',
    observedEntryIdentity: changedRuntime,
  }));
  assert.equal(needsRevalidation.status, 'revalidation-required');
  assert.equal(needsRevalidation.applied, false);
  assert.equal(needsRevalidation.successorTaskAction, 'continue-revalidation');
  assert.deepEqual(needsRevalidation.entryMismatches.map((item) => item.field), ['devrulesRuntime']);
  assert.match(needsRevalidation.reason, /without asking for routine direction/);

  const revalidated = await apply(filePath, 'enter', enterInput({
    handoffId: 'handoff-b-c',
    observedGoal: 'Deliver the accepted phase C outcome',
    observedEntryIdentity: changedRuntime,
    observedPendingAttempts: pendingAttempts({
      deviceLane: {
        actionId: 'device-lane',
        attemptKey: 'device-lane:profile-a:queued',
        blocker: 'none',
        runnableIndependentWork: false,
        resumeEvent: 'resource-ready',
      },
    }),
    revalidationEvidence: ['location audit rerun', 'affected phase-entry gate passed'],
  }));
  assert.equal(revalidated.status, 'pass');
  assert.equal(revalidated.state, 'entered');
  assert.equal(revalidated.successorTaskAction, 'continue');
  const resourceResume = revalidated.attemptContinuations.find((item) => item.actionId === 'device-lane');
  assert.equal(resourceResume.executeBlockedAction, true);
  assert.equal(resourceResume.consumedResumeEvent, 'resource-ready');

  const repeatedRevalidatedEntry = await apply(filePath, 'enter', enterInput({
    handoffId: 'handoff-b-c',
    observedGoal: 'Deliver the accepted phase C outcome',
    observedEntryIdentity: changedRuntime,
    observedPendingAttempts: pendingAttempts({
      deviceLane: {
        actionId: 'device-lane',
        attemptKey: 'device-lane:profile-a:queued',
        blocker: 'none',
        runnableIndependentWork: false,
      },
    }),
  }));
  assert.equal(repeatedRevalidatedEntry.status, 'current');
  assert.equal(repeatedRevalidatedEntry.applied, false);
}

async function testCapabilityFallbackAndAmbiguousHostOutcome(root) {
  const fallbackFile = path.join(root, 'fallback.json');
  const fallbackInput = dispatchInput({
    handoffId: 'handoff-c-d',
    actorTaskId: 'task-phase-c',
    currentPhaseId: 'phase-c',
    nextPhaseId: 'phase-d',
    hostCapabilities: { createTask: false, returnTaskIdentity: false },
  });
  const fallback = await apply(fallbackFile, 'dispatch', fallbackInput);
  assert.equal(fallback.status, 'pass');
  assert.equal(fallback.state, 'continuation-only');
  assert.equal(fallback.currentTaskAction, 'complete');
  assert.equal(fallback.hostAction, null);
  const repeatedFallback = await apply(fallbackFile, 'dispatch', fallbackInput);
  assert.equal(repeatedFallback.status, 'current');
  assert.equal(repeatedFallback.hostAction, null);

  const deferFile = path.join(root, 'defer.json');
  const deferInput = dispatchInput({
    handoffId: 'handoff-d-e',
    actorTaskId: 'task-phase-d',
    currentPhaseId: 'phase-d',
    nextPhaseId: 'phase-e',
  });
  const dispatched = await apply(deferFile, 'dispatch', deferInput);
  const deferred = await apply(deferFile, 'defer', {
    schemaVersion: 1,
    handoffId: 'handoff-d-e',
    actorRole: 'main',
    actorTaskId: 'task-phase-d',
    dispatchAttemptKey: dispatched.hostAction.dispatchAttemptKey,
    hostOutcome: 'ambiguous',
    reason: 'host returned no task identity; do not risk duplicate creation',
  });
  assert.equal(deferred.status, 'pass');
  assert.equal(deferred.state, 'continuation-only');
  assert.equal(deferred.currentTaskAction, 'complete');
  assert.equal(deferred.hostAction, null);
  assert.equal(deferred.progress.executeBlockedAction, false);
  assert.equal(deferred.progress.hostGoalDirective, 'complete-current-task');
  const noRetry = await apply(deferFile, 'dispatch', deferInput);
  assert.equal(noRetry.status, 'current');
  assert.equal(noRetry.hostAction, null);
}

async function testFailClosedDispatchValidation(root) {
  const cases = [
    [dispatchInput({ continuationIntent: 'current_phase' }), /continuationIntent/],
    [dispatchInput({ actorRole: 'executor' }), /actorRole must be main/],
    [dispatchInput({ nextPhaseId: 'phase-a' }), /must differ/],
    [dispatchInput({ acceptance: { status: 'failed', acceptedAt: WHEN.toISOString(), evidence: ['failed'] } }), /must be passed/],
  ];
  for (const [index, [input, pattern]] of cases.entries()) {
    const result = await apply(path.join(root, `invalid-${index}.json`), 'dispatch', input);
    assert.equal(result.status, 'fail');
    assert.match(result.error, pattern);
    assert.equal(result.hostAction, null);
  }

  const filePath = path.join(root, 'duplicate-transition.json');
  await apply(filePath, 'dispatch', dispatchInput());
  const duplicate = await apply(filePath, 'dispatch', dispatchInput({ handoffId: 'different-id' }));
  assert.equal(duplicate.status, 'fail');
  assert.match(duplicate.error, /already belongs/);
}

async function testCliWiring(root) {
  const inputPath = path.join(root, 'cli-input.json');
  const statePath = path.join(root, 'cli-state.json');
  await fs.writeFile(inputPath, `${JSON.stringify(dispatchInput({ handoffId: 'cli-handoff' }), null, 2)}\n`);
  const result = await execFileAsync(process.execPath, [
    CLI,
    'lifecycle',
    'handoff',
    'dispatch',
    '--input',
    inputPath,
    '--state',
    statePath,
    '--apply',
    '--json',
  ], {
    cwd: TEMPLATE_ROOT,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.status, 'pass');
  assert.equal(parsed.hostAction.kind, 'create-successor-task');
  assert.equal(parsed.currentTaskAction, 'continue');
}

async function testExistingOwnerDocumentation() {
  const [lifecycle, continuation, decisions, readme] = await Promise.all([
    fs.readFile(path.join(TEMPLATE_ROOT, 'workflows', 'product-development-lifecycle.md'), 'utf8'),
    fs.readFile(path.join(TEMPLATE_ROOT, 'workflows', 'error-continue.md'), 'utf8'),
    fs.readFile(path.join(TEMPLATE_ROOT, 'memory', 'decisions.md'), 'utf8'),
    fs.readFile(path.join(TEMPLATE_ROOT, 'scripts', 'README.md'), 'utf8'),
  ]);
  assert.match(lifecycle, /devrules lifecycle handoff dispatch/);
  assert.match(lifecycle, /semantic `hostAction`/i);
  assert.match(continuation, /dispatch[\s\S]*confirm[\s\S]*enter/i);
  assert.match(decisions, /executable lifecycle handoff adapter/i);
  assert.match(readme, /lifecycle phase handoff/i);
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-lifecycle-handoff-'));
try {
  await testHostDispatchAndBoundaryConvergence(root);
  await testEntryRevalidationWithoutDirectionBlock(root);
  await testCapabilityFallbackAndAmbiguousHostOutcome(root);
  await testFailClosedDispatchValidation(root);
  await testCliWiring(root);
  await testExistingOwnerDocumentation();
  process.stdout.write('lifecycle phase handoff selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
