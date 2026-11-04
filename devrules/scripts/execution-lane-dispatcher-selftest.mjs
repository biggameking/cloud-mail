#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';

import { dispatchReadyCandidates } from './devrules-lib/execution-lane-dispatcher.mjs';
import { readExecutionLaneRegistry, runExecutionLaneCommand } from './devrules-lib/execution-lane-registry.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'execution-lane-dispatcher-'));
const filePath = path.join(root, 'execution-lanes.json');
const priorityFile = path.join(root, 'project-priorities.json');
const cwd = path.join(root, 'project');
const codexPath = path.join(root, 'bin', 'codex');
const trustFile = path.join(root, 'execution-lane-trust.json');
await fs.mkdir(cwd, { recursive: true });
await fs.mkdir(path.dirname(codexPath), { recursive: true });
await fs.writeFile(codexPath, '#!/bin/sh\nexit 0\n', { mode: 0o755 });

const at = (minute) => new Date(`2026-08-08T08:${String(minute).padStart(2, '0')}:00.000Z`);
const owner = { lane: 'ios-heavy', projectId: 'owner', taskId: 'owner-task', attemptKey: 'owner:a', capacity: 1 };
const waiter = {
  lane: 'ios-heavy', projectId: 'waiter', taskId: 'waiter-task', attemptKey: 'waiter:a',
  wakeSessionId: '019fe078-bfdb-7b42-9765-84e42e921a75', wakeCwd: cwd, wakeCommandPath: codexPath,
};

try {
  await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath, priorityFile, ...owner, now: at(0) });
  await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath, priorityFile, ...waiter, now: at(1) });
  const released = await runExecutionLaneCommand({
    command: 'lane-release', apply: true, filePath, priorityFile,
    ...owner, outcome: 'passed', readyReservationMinutes: 3, now: at(2),
  });
  assert.equal(released.resumeCandidates.length, 1);

  const spawns = [];
  const dispatched = await dispatchReadyCandidates({
    filePath, priorityFile, candidates: released.resumeCandidates, now: at(3), trustFile, initializeTrust: true,
    spawnProcess(command, args, options) {
      spawns.push({ command, args, options });
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(() => child.emit('spawn'));
      return child;
    },
  });
  assert.equal(dispatched.status, 'pass');
  assert.equal(dispatched.dispatched, 1);
  assert.equal(dispatched.trustInitialization.applied, true, 'a legacy queued target must initialize device-local trust without ambient PATH');
  assert.equal(spawns.length, 1);
  assert.equal(spawns[0].command, codexPath);
  assert.deepEqual(spawns[0].args.slice(0, 3), ['exec', 'resume', waiter.wakeSessionId]);
  assert.match(spawns[0].args[3], /resource-ready reservation/);
  assert.equal(spawns[0].options.detached, true);

  let stored = await readExecutionLaneRegistry({ filePath });
  assert.equal(stored.registry.entries[0].wakeState, 'dispatched');
  const staleFailure = await runExecutionLaneCommand({
    command: 'lane-wake-failed', apply: true, filePath, priorityFile,
    lane: waiter.lane, projectId: waiter.projectId, taskId: waiter.taskId, attemptKey: waiter.attemptKey,
    reservationId: released.resumeCandidates[0].reservationId, dispatchAttemptId: dispatched.dispatches[0].dispatchAttemptId,
    wakeError: 'late stale callback', now: at(4),
  });
  assert.equal(staleFailure.applied, false, 'a stale failure callback must not undo an acknowledged dispatch');
  assert.equal(staleFailure.entry.wakeState, 'dispatched');
  const duplicate = await dispatchReadyCandidates({
    filePath, priorityFile, candidates: released.resumeCandidates, now: at(4), trustedCommandPath: codexPath,
    spawnProcess() { throw new Error('must not spawn twice'); },
  });
  assert.equal(duplicate.dispatched, 0);

  const failedWaiter = {
    lane: 'ios-heavy', projectId: 'failed-waiter', taskId: 'failed-task', attemptKey: 'failed:a',
    wakeSessionId: '119fe078-bfdb-7b42-9765-84e42e921a75', wakeCwd: cwd, wakeCommandPath: codexPath,
  };
  await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath, priorityFile, ...failedWaiter, capacity: 1, now: at(4) });

  const consumed = await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath, priorityFile, ...waiter, now: at(4) });
  assert.equal(consumed.startAllowed, true);
  assert.equal(consumed.entry.reservationId, undefined);
  stored = await readExecutionLaneRegistry({ filePath });
  assert.equal(stored.registry.entries[0].state, 'active');

  const failedReleased = await runExecutionLaneCommand({
    command: 'lane-release', apply: true, filePath, priorityFile, ...waiter, outcome: 'passed',
    resourceAdmission: { mode: 'observed', capacity: 1, startAllowed: true }, now: at(6),
  });
  assert.equal(failedReleased.resumeCandidates.length, 1, JSON.stringify(failedReleased, null, 2));
  const failedDispatch = await dispatchReadyCandidates({
    filePath, priorityFile, candidates: failedReleased.resumeCandidates, now: at(7), trustedCommandPath: codexPath,
    spawnProcess() {
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(() => child.emit('error', new Error('synthetic spawn failure')));
      return child;
    },
  });
  assert.equal(failedDispatch.status, 'partial');
  assert.equal(failedDispatch.dispatches[0].status, 'failed');
  stored = await readExecutionLaneRegistry({ filePath });
  assert.equal(stored.registry.entries[0].state, 'parked');
  assert.equal(stored.registry.entries[0].wakeState, undefined);
  assert.equal(stored.registry.entries[0].wakeTarget, undefined);
  assert.match(stored.registry.entries[0].lastWakeFailure.reason, /synthetic spawn failure/);

  const invalidFile = path.join(root, 'execution-lanes-invalid-target.json');
  const untrustedCodexPath = path.join(root, 'bin', 'untrusted-codex');
  await fs.writeFile(untrustedCodexPath, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const invalidWaiter = { ...waiter, attemptKey: 'waiter:untrusted', wakeCommandPath: untrustedCodexPath };
  await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath: invalidFile, priorityFile, ...owner, now: at(8) });
  await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath: invalidFile, priorityFile, ...invalidWaiter, now: at(9) });
  const invalidReleased = await runExecutionLaneCommand({
    command: 'lane-release', apply: true, filePath: invalidFile, priorityFile,
    ...owner, outcome: 'passed', resourceAdmission: { capacity: 1, startAllowed: true }, now: at(10),
  });
  const invalidDispatch = await dispatchReadyCandidates({
    filePath: invalidFile, priorityFile, candidates: invalidReleased.resumeCandidates,
    now: at(11), trustFile,
  });
  assert.equal(invalidDispatch.dispatches[0].status, 'not-dispatched');
  stored = await readExecutionLaneRegistry({ filePath: invalidFile });
  assert.equal(stored.registry.entries[0].state, 'parked');
  assert.equal(stored.registry.entries[0].wakeTarget, undefined);
  assert.match(stored.registry.entries[0].lastWakeFailure.reason, /not a trusted Codex executable/);

  const invalidStructureTrustFile = path.join(root, 'invalid-structure-trust.json');
  const invalidStructure = await dispatchReadyCandidates({
    filePath: invalidFile, priorityFile, now: at(11), trustFile: invalidStructureTrustFile, initializeTrust: true,
    candidates: [{
      ...invalidReleased.resumeCandidates[0],
      wakeTarget: { ...invalidReleased.resumeCandidates[0].wakeTarget, cwd: path.join(root, 'missing-cwd'), commandPath: codexPath },
    }],
  });
  assert.equal(invalidStructure.trustInitialization.status, 'missing');
  await assert.rejects(fs.access(invalidStructureTrustFile), 'an invalid legacy wake target must not initialize executable trust');

  const raceFile = path.join(root, 'execution-lanes-race.json');
  await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath: raceFile, priorityFile, ...owner, now: at(10) });
  await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath: raceFile, priorityFile, ...waiter, now: at(11) });
  const raceReleased = await runExecutionLaneCommand({
    command: 'lane-release', apply: true, filePath: raceFile, priorityFile, ...owner, outcome: 'passed', now: at(12),
  });
  const raceDispatch = await dispatchReadyCandidates({
    filePath: raceFile, priorityFile, candidates: raceReleased.resumeCandidates, now: at(13), trustedCommandPath: codexPath,
    spawnProcess() {
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(async () => {
        await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath: raceFile, priorityFile, ...waiter, now: at(13) });
        child.emit('spawn');
      });
      return child;
    },
  });
  assert.equal(raceDispatch.status, 'pass');
  assert.equal(raceDispatch.dispatched, 1, 'a fast resumed claim must count as an acknowledged dispatch');

  // Explicit attempt identity must survive the complete queue/wake round trip.
  // Existing fixtures above retain coverage for callers using derived identities.
  for (const scenario of ['success', 'consumed-during-spawn', 'spawn-failed', 'invalid-target']) {
    const explicitFile = path.join(root, `execution-lanes-explicit-${scenario}.json`);
    const explicit = {
      ...waiter,
      attemptId: `sha256:${'a'.repeat(64)}`,
      dependencyDigest: `sha256:${'b'.repeat(64)}`,
      ...(scenario === 'invalid-target' ? { wakeCwd: path.join(root, 'missing-cwd') } : {}),
    };
    await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath: explicitFile, priorityFile, ...owner, now: at(20) });
    const waiting = await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath: explicitFile, priorityFile, ...explicit, now: at(21) });
    assert.equal(waiting.state, 'queued-resource');
    const ready = await runExecutionLaneCommand({ command: 'lane-release', apply: true, filePath: explicitFile, priorityFile, ...owner, outcome: 'passed', now: at(22) });
    assert.equal(ready.resumeCandidates.length, 1);
    const candidate = ready.resumeCandidates[0];
    assert.equal(candidate.attemptId, explicit.attemptId, 'ready candidate must retain the exact attempt ID');
    assert.equal(candidate.dependencyDigest, explicit.dependencyDigest, 'ready candidate must retain the exact dependency digest');
    if (scenario === 'success') {
      for (const key of ['attemptId', 'dependencyDigest']) {
        const before = await fs.readFile(explicitFile, 'utf8');
        const wrong = await dispatchReadyCandidates({
          filePath: explicitFile, priorityFile, candidates: [{ ...candidate, [key]: `sha256:${'c'.repeat(64)}` }],
          now: at(23), trustedCommandPath: codexPath,
          spawnProcess() { assert.fail('a mismatched explicit identity must not spawn'); },
        });
        assert.equal(wrong.dispatched, 0);
        assert.equal(await fs.readFile(explicitFile, 'utf8'), before, 'a stale identity must preserve current reservation bytes');
      }
    }
    let spawnCount = 0;
    const result = await dispatchReadyCandidates({
      filePath: explicitFile, priorityFile, candidates: [candidate], now: at(23), trustedCommandPath: codexPath,
      spawnProcess(command, args) {
        spawnCount += 1;
        assert.equal(command, codexPath);
        assert.ok(args[3].includes(`--attempt-id ${explicit.attemptId}`), 'resume prompt must carry the exact attempt ID');
        assert.ok(args[3].includes(`--dependency-digest ${explicit.dependencyDigest}`), 'resume prompt must carry the exact dependency digest');
        if (scenario === 'spawn-failed') throw new Error('synthetic explicit spawn failure');
        const child = new EventEmitter();
        child.unref = () => {};
        queueMicrotask(async () => {
          try {
            if (scenario === 'consumed-during-spawn') {
              const resumed = await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath: explicitFile, priorityFile, ...explicit, now: at(23) });
              assert.equal(resumed.startAllowed, true);
            }
            child.emit('spawn');
          } catch (error) { child.emit('error', error); }
        });
        return child;
      },
    });
    const entry = (await readExecutionLaneRegistry({ filePath: explicitFile })).registry.entries[0];
    assert.equal(entry.attemptId, explicit.attemptId);
    assert.equal(entry.dependencyDigest, explicit.dependencyDigest);
    assert.equal(spawnCount, scenario === 'invalid-target' ? 0 : 1);
    if (scenario === 'success' || scenario === 'consumed-during-spawn') {
      assert.equal(result.status, 'pass', JSON.stringify(result));
      assert.equal(result.dispatched, 1);
      assert.equal(entry.state, scenario === 'success' ? 'ready' : 'active');
      assert.equal(entry.wakeState, scenario === 'success' ? 'dispatched' : undefined);
    } else {
      assert.equal(result.status, 'partial');
      assert.equal(entry.state, 'parked', 'failed explicit dispatch must release its own reservation');
      assert.equal(entry.wakeTarget, undefined);
      assert.equal(entry.reservationId, undefined);
      assert.match(entry.lastWakeFailure.reason, scenario === 'spawn-failed' ? /synthetic explicit spawn failure/ : /ENOENT/);
    }
  }

  process.stdout.write('execution lane dispatcher selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
