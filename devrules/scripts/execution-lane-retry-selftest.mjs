#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { artifactResourceDeferralReceipt, retainedResourceDeferralReceipt, officialArtifactRun } from './devrules-lib/execution-resource-deferral.mjs';

import {
  emptyExecutionLaneRegistry,
  planExecutionLaneMutation,
  runExecutionLaneCommand,
} from './devrules-lib/execution-lane-registry.mjs';

function timestamp(sequence) {
  return new Date(Date.UTC(2026, 6, 30, 8, sequence));
}

function identity(projectId, taskId, attemptKey, capacity) {
  const value = { lane: 'ios-heavy', projectId, taskId, attemptKey };
  if (capacity !== undefined) value.capacity = capacity;
  return value;
}

function mutate(registry, command, input, sequence) {
  return planExecutionLaneMutation(registry, command, input, timestamp(sequence));
}

function terminalAttempts(outcome, owner, retryScope = '') {
  let registry = emptyExecutionLaneRegistry();
  for (let index = 1; index <= 3; index += 1) {
    const attemptKey = `${outcome}:${index}`;
    const scopedIdentity = {
      ...identity(owner, 'retry-task', attemptKey, 1),
      ...(retryScope ? { retryScope } : {}),
    };
    registry = mutate(registry, 'lane-claim', scopedIdentity, index * 2).registry;
    registry = mutate(registry, 'lane-release', {
      ...scopedIdentity, outcome,
    }, (index * 2) + 1).registry;
  }
  return registry;
}

{
  const registry = terminalAttempts('cancelled', 'cancelled-owner');
  const result = mutate(registry, 'lane-claim', identity(
    'cancelled-owner', 'retry-task', 'cancelled:retry',
  ), 9);
  assert.equal(result.state, 'active');
  assert.equal(result.startAllowed, true, 'queued cancellations must not consume the bounded failure retry budget');
}

{
  const registry = terminalAttempts('failed', 'failed-owner');
  const result = mutate(registry, 'lane-claim', identity(
    'failed-owner', 'retry-task', 'failed:retry',
  ), 9);
  assert.equal(result.state, 'blocked');
  assert.match(result.reason, /bounded retry limit reached/);
}

{
  const registry = terminalAttempts('failed', 'scoped-owner');
  const result = mutate(registry, 'lane-claim', {
    ...identity('scoped-owner', 'retry-task', 'different-stage:retry'),
    retryScope: 'different-stage',
  }, 9);
  assert.equal(result.state, 'active', 'independent execution scopes must not inherit another stage\'s retry budget');
}

{
  let registry = terminalAttempts('failed', 'diagnosed-owner');
  const diagnosis = 'owner diagnosed prior failures as transient UI automation/device state; revalidate current evidence';
  let result = mutate(registry, 'lane-claim', {
    ...identity('diagnosed-owner', 'retry-task', 'diagnosed:retry'),
    retryReason: diagnosis,
  }, 9);
  assert.equal(result.state, 'active', 'one explicit diagnosis may authorize a fresh bounded attempt');
  assert.equal(result.entry.retryReason, diagnosis);
  registry = mutate(result.registry, 'lane-release', {
    ...identity('diagnosed-owner', 'retry-task', 'diagnosed:retry'), outcome: 'failed',
  }, 10).registry;
  result = mutate(registry, 'lane-claim', {
    ...identity('diagnosed-owner', 'retry-task', 'diagnosed:retry-2'),
    retryReason: 'a second diagnosis must not create an unbounded retry loop',
  }, 11);
  assert.equal(result.state, 'blocked');
  assert.match(result.reason, /diagnosed retry limit reached/);
}

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lane-resource-proof-'));
  try {
    let registry = terminalAttempts('failed', 'resource-owner');
    const original = structuredClone(registry.terminalAttempts);
    for (const entry of [...registry.terminalAttempts]) {
      const logPath = path.join(dir, entry.attemptKey.replace(':', '-') + '.log');
      const artifactPath = path.join(dir, 'build');
      fs.writeFileSync(logPath, `Task artifact artifact-run: FAIL\nRegistry: n/a\nExecuted: no\nArtifact: ${artifactPath}\nError: artifact root lacks the declared build budget plus recovery reserve; hold the new material lane and run a triggered read-only audit\nHeavy run: FAILED\nStarted: yes\nExit code: 1\nResource weight: 1.8\nLane release: pass\n`);
      fs.utimesSync(logPath, new Date(entry.finishedAt), new Date(entry.finishedAt));
      const digest = `sha256:${crypto.createHash('sha256').update(fs.readFileSync(logPath)).digest('hex')}`;
      assert.throws(() => retainedResourceDeferralReceipt(entry, { logPath, artifactPath, digest: 'sha256:' + '0'.repeat(64) }), /digest mismatch/);
      const proof = retainedResourceDeferralReceipt(entry, { logPath, digest, artifactPath });
      assert.throws(() => mutate(registry, 'lane-release', { ...entry, resourceDeferralReceipt: {} }, 10), /verified owner evidence/);
      registry = mutate(registry, 'lane-release', { ...entry, resourceDeferralReceipt: proof }, 10).registry;
    }
    assert.deepEqual(registry.terminalAttempts.map(({ resourceDeferral, ...entry }) => entry), original, 'correction preserves every original terminal field');
    assert.equal(mutate(registry, 'lane-claim', identity('resource-owner', 'retry-task', 'after-recovery', 1), 11).startAllowed, true);
    const real = terminalAttempts('failed', 'resource-owner');
    const laterDeferral = { ...registry.terminalAttempts.at(-1), attemptKey: 'later-deferral' };
    const mixed = { ...real, terminalAttempts: [...real.terminalAttempts, laterDeferral] };
    assert.match(mutate(mixed, 'lane-claim', identity('resource-owner', 'retry-task', 'cannot-hide-real-failures', 1), 11).reason, /bounded retry limit/);
    const diagnosed = mutate(real, 'lane-claim', { ...identity('resource-owner', 'retry-task', 'diagnosed-real', 1), retryReason: 'diagnosed actual compiler failure; one bounded execution retry' }, 10);
    const exhausted = mutate(diagnosed.registry, 'lane-release', { ...identity('resource-owner', 'retry-task', 'diagnosed-real'), outcome: 'failed' }, 11).registry;
    exhausted.terminalAttempts.push(laterDeferral);
    assert.match(mutate(exhausted, 'lane-claim', { ...identity('resource-owner', 'retry-task', 'still-exhausted', 1), retryReason: 'cannot hide an exhausted real execution retry behind a resource refusal' }, 12).reason, /diagnosed retry limit/);
    const filePath = path.join(dir, 'registry.json');
    fs.writeFileSync(filePath, JSON.stringify(real));
    const entry = real.terminalAttempts[0];
    const logPath = path.join(dir, entry.attemptKey.replace(':', '-') + '.log');
    const receipt = retainedResourceDeferralReceipt(entry, { logPath, artifactPath: path.join(dir, 'build'), digest: `sha256:${crypto.createHash('sha256').update(fs.readFileSync(logPath)).digest('hex')}` });
    const input = { ...entry, command: 'lane-release', filePath, priorityFile: path.join(dir, 'priorities.json'), resourceDeferralReceipt: receipt, now: timestamp(13) };
    const dry = await runExecutionLaneCommand(input);
    assert.equal(dry.applied, false);
    assert.equal(JSON.parse(fs.readFileSync(filePath)).terminalAttempts[0].resourceDeferral, undefined);
    const applied = await runExecutionLaneCommand({ ...input, apply: true });
    assert.equal(applied.applied, true, 'receipt survives the locked fresh-plan boundary');
    assert.equal(JSON.parse(fs.readFileSync(filePath)).terminalAttempts[0].resourceDeferral.executed, false);
    assert.equal((await runExecutionLaneCommand({ ...input, apply: true })).applied, false, 'exact correction is idempotent');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
{
  const input = identity('official-owner', 'official-task', 'deferred', 1);
  const cli = fileURLToPath(new URL('./devrules.mjs', import.meta.url));
  const command = [process.execPath, cli, 'idle', 'artifact-run', '--apply', '--project-id', input.projectId, '--task-id', input.taskId, '--', 'compiler'];
  assert.equal(await officialArtifactRun(command, input), true);
  assert.equal(await officialArtifactRun([...command, '--config-path', '/tmp/alternate-runtime'], input), false);
  assert.equal(await officialArtifactRun([...command, '--config-path=/tmp/alternate-runtime'], input), false);
  assert.equal(await officialArtifactRun([process.execPath, '-e', 'process.exit(75)'], input), false);
  assert.equal(await officialArtifactRun([...command.slice(0, -2), '--project-id', 'another-owner', '--', 'compiler'], input), false);
  let registry = mutate(emptyExecutionLaneRegistry(), 'lane-claim', input, 1).registry;
  registry = mutate(registry, 'lane-release', { ...input, outcome: 'failed', resourceDeferralReceipt: await artifactResourceDeferralReceipt(command, input) }, 2).registry;
  assert.equal(registry.terminalAttempts[0].resourceDeferral.executed, false);
  assert.equal(mutate(registry, 'lane-claim', { ...input, attemptKey: 'recovered' }, 3).startAllowed, true);
}
process.stdout.write('execution lane retry selftest: PASS\n');
