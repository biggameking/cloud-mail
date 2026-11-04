#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  emptyExecutionLaneRegistry,
  planExecutionLaneMutation,
} from './devrules-lib/execution-lane-registry.mjs';

function at(minute) {
  return new Date(`2026-07-30T08:${String(minute).padStart(2, '0')}:00.000Z`);
}

function identity(projectId, taskId, attemptKey, capacity) {
  const result = { lane: 'ios-heavy', projectId, taskId, attemptKey };
  if (capacity !== undefined) result.capacity = capacity;
  return result;
}

function mutate(registry, command, input, minute) {
  return planExecutionLaneMutation(registry, command, input, at(minute));
}

let registry = emptyExecutionLaneRegistry();
let result = mutate(registry, 'lane-claim', {
  ...identity('fixturerealm', 'a2-task', 'a2:parked', 3),
  resourceWeight: 2.4,
  workloadKind: 'xcode-ui-test',
  waitMode: 'local',
}, 0);
registry = {
  ...result.registry,
  entries: [{
    ...result.registry.entries[0],
    state: 'parked',
    parkedReason: 'local waiter process is absent; a natural retry must create a new attempt',
  }],
};

result = mutate(registry, 'lane-claim', {
  ...identity('fixturerealm', 'a2-task', 'a2:fresh', 3),
  resourceWeight: 2.4,
  workloadKind: 'xcode-ui-test',
  waitMode: 'local',
  resourceAdmission: { capacity: 3, startAllowed: true },
}, 1);

assert.equal(result.state, 'active', 'a new attempt may replace its own unreachable parked attempt');
assert.equal(result.startAllowed, true);
assert.equal(result.registry.entries.length, 1);
assert.equal(result.registry.entries[0].attemptKey, 'a2:fresh');
assert.equal(result.registry.terminalAttempts.length, 1);
assert.equal(result.registry.terminalAttempts[0].attemptKey, 'a2:parked');
assert.equal(result.registry.terminalAttempts[0].outcome, 'cancelled');
assert.equal(result.registry.terminalAttempts[0].supersededByAttemptId, result.entry.attemptId);

process.stdout.write('execution lane parked retry selftest: PASS\n');
