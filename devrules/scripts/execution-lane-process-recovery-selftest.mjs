#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { inspectBuildProcessInventory } from './devrules-lib/active-build-process-inventory.mjs';
import { provenExitedLaneAttempts } from './devrules-lib/execution-lane-process-recovery.mjs';
import { emptyExecutionLaneRegistry, planExecutionLaneMutation, runExecutionLaneCommand, readExecutionLaneRegistry } from './devrules-lib/execution-lane-registry.mjs';

const active = {
  lane: 'ios-heavy', projectId: 'fixture', taskId: 'build', attemptKey: 'fixture:a',
  state: 'active', sequence: 1, requestedAt: '2026-08-13T00:00:00.000Z', activatedAt: '2026-08-13T00:00:01.000Z',
  readyAt: '', lastHeartbeatAt: '2026-08-13T00:00:02.000Z', resourceWeight: 2, workloadKind: 'xcode-archive',
  processIdentity: { pid: 43210, processGroupId: 43210, executable: '/usr/bin/xcodebuild', boundAt: '2026-08-13T00:00:01.000Z' },
};

assert.deepEqual(provenExitedLaneAttempts([active], { available: false, processes: [] }), [], 'unavailable inventory must never reclaim');
const incompleteInventory = await inspectBuildProcessInventory({
  platform: 'darwin',
  runCapture: async () => ({ ok: true, stdout: 'unparseable synthetic ps row\n' }),
});
assert.equal(incompleteInventory.available, false, 'a successful ps command with an unparseable row is not a complete inventory');
assert.deepEqual(provenExitedLaneAttempts([active], incompleteInventory), [], 'an incomplete process inventory must never authorize lease recovery');
const incompleteCandidateInventory = await inspectBuildProcessInventory({
  platform: 'darwin', candidateFamiliesOnly: true,
  runCapture: async () => ({ ok: true, stdout: 'unparseable synthetic ps row\n' }),
});
assert.equal(incompleteCandidateInventory.available, false, 'candidate-family compaction must not hide an unparseable source row');
const emptyInventory = await inspectBuildProcessInventory({
  platform: 'darwin', runCapture: async () => ({ ok: true, stdout: '' }),
});
assert.equal(emptyInventory.available, false, 'an empty successful ps response is not a complete process inventory');
assert.deepEqual(provenExitedLaneAttempts([active], { available: true, processes: [{ pid: 43210, name: 'xcodebuild' }] }), [], 'matching live PID must remain owned');
assert.deepEqual(provenExitedLaneAttempts([active], { available: true, processes: [{
  pid: 43210, name: '/Applications/Xc', args: '/usr/bin/xcodebuild test-without-building',
}] }), [], 'macOS truncated ps comm must not reclaim a live xcodebuild process with matching argv0');
assert.deepEqual(provenExitedLaneAttempts([active], { available: true, processes: [{ pid: 43211, pgid: 43210, name: 'swift-frontend' }] }), [], 'a live bound process group must remain owned when the launcher PID is transiently absent');
assert.deepEqual(provenExitedLaneAttempts([active], { available: true, processes: [{ pid: 43210, pgid: 43210, name: 'python3' }, { pid: 43211, pgid: 43210, name: 'xcodebuild' }] }), [], 'an expected executable still alive in the bound process group must defeat a misleading PID-name mismatch');
assert.equal(provenExitedLaneAttempts([active], { available: true, processes: [] }).length, 1, 'absent PID in a complete inventory is exact exit evidence');
assert.match(provenExitedLaneAttempts([active], { available: true, processes: [{ pid: 43210, name: 'python3' }] })[0].reason, /not xcodebuild/, 'PID reuse with a different executable is exact exit evidence');

const controllerOwned = {
  ...active,
  processIdentity: {
    ...active.processIdentity,
    controllerPid: 43100,
    controllerExecutable: '/usr/bin/node',
  },
};
const truncatedArchiveAndController = [
  { pid: 43210, pgid: 43210, name: '/Applications/Xc',
    args: '/Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild -project /tmp/fixture.xcodeproj archive' },
  { pid: 43100, name: '/opt/homebrew/Ce',
    args: '/opt/homebrew/Cellar/node/26.7.0/bin/node /tmp/idle-resource-maintenance.mjs artifact-run' },
];
assert.deepEqual(provenExitedLaneAttempts([controllerOwned], {
  available: true, processes: truncatedArchiveAndController,
}), [], 'a truncated archive child and controller must retain the live lease');
assert.deepEqual(provenExitedLaneAttempts([active], {
  available: true,
  processes: [
    { pid: 43210, pgid: 43210, name: '/private/t', args: '/usr/bin/python3 -m unrelated' },
    { pid: 43211, pgid: 43210, name: '/Applications/Xc',
      args: '/Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild archive' },
  ],
}), [], 'an exact child in the process group defeats a misleading reused launcher PID');
assert.match(provenExitedLaneAttempts([active], {
  available: true,
  processes: [{ pid: 43210, name: '/private/t', args: '/usr/bin/python3 -m unrelated' }],
})[0].reason, /not xcodebuild/, 'a different argv0 still proves PID reuse despite a truncated comm');
assert.deepEqual(
  provenExitedLaneAttempts([controllerOwned], {
    available: true,
    processes: [{ pid: 43100, name: 'node' }],
  }),
  [],
  'a live exact controller must receive time to record the real child outcome after the child exits',
);
assert.deepEqual(
  provenExitedLaneAttempts([controllerOwned], {
    available: true,
    processes: [{
      pid: 43100,
      name: '/opt/homebrew/Ce',
      args: '/opt/homebrew/Cellar/node/26.7.0/bin/node /Users/example/devrules/scripts/idle-resource-maintenance.mjs heavy-run',
    }],
  }),
  [],
  'a live controller remains exact when macOS truncates comm but retains its full argv',
);
const truncatedControllerOwned = {
  ...controllerOwned,
  processIdentity: {
    ...controllerOwned.processIdentity,
    controllerExecutable: '/Applications/ChatGPT.app/Contents/Resources/codex',
  },
};
assert.deepEqual(
  provenExitedLaneAttempts([truncatedControllerOwned], {
    available: true,
    processes: [{
      pid: 43100,
      name: '/Applications/Ch',
      args: '/Applications/ChatGPT.app/Contents/Resources/codex idle heavy-run --task fixture --attempt fixture:a',
    }],
  }),
  [],
  'macOS truncated comm must not make a live managed controller look exited when argv identifies its executable',
);
assert.deepEqual(provenExitedLaneAttempts([controllerOwned], { available: true, processes: [{
  pid: 43100, name: '/Users/jojonax/.', args: '/usr/bin/node /path/to/idle-resource-maintenance.mjs heavy-run',
}] }), [], 'macOS truncated ps comm must not hide a live matching controller');
assert.equal(
  provenExitedLaneAttempts([controllerOwned], { available: true, processes: [] }).length,
  1,
  'watchdog recovery may reclaim only after both the child and its exact controller are absent',
);

const registry = { ...emptyExecutionLaneRegistry(), nextSequence: 2, capacities: { 'ios-heavy': 2 }, entries: [active] };
const reaped = planExecutionLaneMutation(registry, 'lane-reap', {
  lane: 'ios-heavy', readyReservationMinutes: 3,
  resourceAdmission: { capacity: 2, startAllowed: true },
  reapAttempts: provenExitedLaneAttempts([active], { available: true, processes: [] }),
}, new Date('2026-08-13T00:10:00.000Z'));
assert.equal(reaped.registry.entries.length, 0);
assert.equal(reaped.registry.terminalAttempts[0].outcome, 'cancelled');
assert.equal(reaped.reapedAttempts.length, 1);

const exitEvidence = provenExitedLaneAttempts([active], { available: true, processes: [] });
const reap = (entry, attempts = exitEvidence) => planExecutionLaneMutation(
  { ...registry, entries: [entry] }, 'lane-reap', {
    lane: active.lane, reapAttempts: attempts,
    resourceAdmission: { capacity: 2, startAllowed: true },
  }, new Date('2026-08-13T00:10:00.000Z'),
);
for (const change of [
  { boundAt: '2026-08-13T00:09:00.000Z' },
  { executable: '/usr/bin/node' },
  { processGroupId: 43211 },
  { controllerPid: 43100, controllerExecutable: '/usr/bin/node' },
]) {
  const current = { ...active, processIdentity: { ...active.processIdentity, ...change } };
  assert.equal(reap(current).mutates, false, `stale exit evidence must preserve a rebound lease: ${JSON.stringify(change)}`);
}
assert.equal(reap(active, [{ ...exitEvidence[0], lane: 'other' }]).mutates, false, 'another lane cannot supply exit authority');
assert.equal(reap(active, [{ lane: active.lane, projectId: active.projectId, taskId: active.taskId,
  attemptKey: active.attemptKey, pid: active.processIdentity.pid }]).mutates, false, 'legacy PID-only evidence cannot prove the current binding');
for (const key of ['attemptId', 'dependencyDigest']) {
  const identified = { ...active, attemptId: `sha256:${'a'.repeat(64)}`, dependencyDigest: `sha256:${'b'.repeat(64)}` };
  const evidence = provenExitedLaneAttempts([identified], { available: true, processes: [] });
  assert.equal(reap({ ...identified, [key]: `sha256:${'c'.repeat(64)}` }, evidence).mutates, false, `changed ${key} cannot reuse old exit authority`);
  assert.equal(reap(identified, evidence).registry.entries.length, 0, 'matching explicit attempt identity remains reclaimable');
}
const mixedEvidence = [exitEvidence[0], { ...exitEvidence[0], taskId: 'unmatched' }, exitEvidence[0]];
assert.deepEqual(reap(active, mixedEvidence).reapedAttempts, exitEvidence, 'report only the evidence for leases actually reclaimed, once per lease');
assert.deepEqual(reap(active, [{ ...exitEvidence[0], processIdentity: Object.fromEntries(
  Object.entries(active.processIdentity).reverse(),
) }]).registry.entries, [], 'identity equality must not depend on JSON property order');
const mutableEntry = structuredClone(active);
const detachedEvidence = provenExitedLaneAttempts([mutableEntry], { available: true, processes: [] });
mutableEntry.processIdentity.boundAt = '2026-08-13T00:09:00.000Z';
assert.equal(reap(mutableEntry, detachedEvidence).mutates, false, 'evidence retains its observed identity when the caller updates the entry');

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'lane-controller-binding-'));
try {
  const filePath = path.join(temporary, 'lanes.json');
  const priorityFile = path.join(temporary, 'priorities.json');
  await fs.writeFile(filePath, JSON.stringify(registry));
  const bound = await runExecutionLaneCommand({ command: 'lane-bind', apply: true, filePath, priorityFile,
    lane: active.lane, projectId: active.projectId, taskId: active.taskId, attemptKey: active.attemptKey,
    pid: 43210, processGroupId: 43210, executable: '/usr/bin/xcodebuild', controllerPid: 43100, controllerExecutable: '/usr/bin/node',
  });
  assert.equal(bound.applied, true, JSON.stringify(bound));
  const persisted = (await readExecutionLaneRegistry({ filePath })).registry.entries[0];
  assert.equal(persisted.processIdentity.controllerPid, 43100, 'public command must forward controller identity through the locked write');
  assert.deepEqual(provenExitedLaneAttempts([persisted], { available: true, processes: [{ pid: 43100, name: 'node' }] }), []);
  const beforeReap = await fs.readFile(filePath, 'utf8');
  const staleReap = await runExecutionLaneCommand({ command: 'lane-reap', apply: true, filePath, priorityFile,
    lane: active.lane, reapAttempts: exitEvidence, resourceAdmission: { capacity: 2, startAllowed: true },
  });
  assert.equal(staleReap.applied, false, 'public locked writer must preserve the newer binding');
  assert.equal(await fs.readFile(filePath, 'utf8'), beforeReap, 'stale exit evidence must not rewrite the registry');
  const originalOpen = fs.open;
  let intercepted = false;
  let reboundBytes;
  fs.open = async (...args) => {
    if (!intercepted && args[0] === `${filePath}.lock` && args[1] === 'wx') {
      intercepted = true;
      const rebound = await runExecutionLaneCommand({ command: 'lane-bind', apply: true, filePath, priorityFile,
        lane: active.lane, projectId: active.projectId, taskId: active.taskId, attemptKey: active.attemptKey,
        pid: 43210, processGroupId: 43210, executable: '/usr/bin/xcodebuild',
        controllerPid: 43101, controllerExecutable: '/usr/bin/node',
      });
      assert.equal(rebound.applied, true);
      reboundBytes = await fs.readFile(filePath, 'utf8');
    }
    return originalOpen(...args);
  };
  try {
    const raced = await runExecutionLaneCommand({ command: 'lane-reap', apply: true, filePath, priorityFile,
      lane: active.lane, reapAttempts: provenExitedLaneAttempts([persisted], { available: true, processes: [] }),
      resourceAdmission: { capacity: 2, startAllowed: true },
    });
    assert.equal(intercepted, true, 'fixture must bind between planning and lock acquisition');
    assert.equal(raced.applied, false, 'locked replan must reject evidence for the previous binding');
    assert.equal(await fs.readFile(filePath, 'utf8'), reboundBytes);
  } finally { fs.open = originalOpen; }
  const reboundEntry = (await readExecutionLaneRegistry({ filePath })).registry.entries[0];
  const freshReap = await runExecutionLaneCommand({ command: 'lane-reap', apply: true, filePath, priorityFile,
    lane: active.lane, reapAttempts: provenExitedLaneAttempts([reboundEntry], { available: true, processes: [] }),
    resourceAdmission: { capacity: 2, startAllowed: true },
  });
  assert.equal(freshReap.applied, true, 'fresh exit evidence must still release the bound lease');
  assert.equal((await readExecutionLaneRegistry({ filePath })).registry.entries.length, 0);
} finally { await fs.rm(temporary, { recursive: true, force: true }); }
process.stdout.write('execution lane process recovery selftest: PASS\n');
