#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readAgentBridgeHandle, writeAgentBridgeHandle } from './devrules-lib/agent-bridge-credentials.mjs';
import { readAgentBridgeState, runAgentBridgeCommand } from './devrules-lib/agent-bridge-orchestration.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-agent-bridge-hardening-'));
const stateFile = path.join(root, 'state', 'bridge.json');
const baseSha = 'b'.repeat(40);
const now = new Date('2026-08-02T00:00:00.000Z');

async function apply(command, input, extra = {}) {
  return runAgentBridgeCommand({ command, input, filePath: stateFile, apply: true, now: extra.now || now, governanceAuthorized: extra.governanceAuthorized === true });
}

function registration(agentId) {
  return {
    agentId,
    surface: agentId.startsWith('cursor') ? 'cursor' : 'claude-code',
    semanticRole: 'bounded-executor',
    repo: path.join(root, 'repo'),
    worktree: path.join(root, 'worktree'),
    baseSha,
    threadRef: `${agentId}-thread`,
    capabilities: { pull: true, push: false, acknowledge: true, report: true, heartbeat: true },
  };
}

try {
  const first = await apply('register', registration('cursor-helper'));
  const second = await apply('register', registration('claude-helper'));
  assert.equal(first.status, 'pass');
  assert.equal(second.status, 'pass');
  await apply('enqueue', {
    actionId: 'concurrent-action',
    attemptKey: 'attempt-1',
    initiativeId: 'initiative-1',
    laneId: 'lane-1',
    workItemId: 'work-1',
    targetAgentId: 'cursor-helper',
    repo: path.join(root, 'repo'),
    worktree: path.join(root, 'worktree'),
    baseSha,
    maxEffect: 'task-scoped-local-write',
    ownedPaths: ['src/detail'],
    forbiddenPaths: ['src/detail/private'],
    payload: { goal: 'concurrency test' },
  }, { governanceAuthorized: true });

  const claims = await Promise.all([
    apply('claim', { agentId: 'cursor-helper', agentHandle: first.issuedAgentHandle }),
    apply('claim', { agentId: 'cursor-helper', agentHandle: first.issuedAgentHandle }),
  ]);
  assert.equal(claims.filter((result) => result.delivery?.state === 'claimed').length, 1);
  const persisted = await readAgentBridgeState({ filePath: stateFile });
  assert.equal(persisted.state.deliveries[0].state, 'claimed');
  assert.equal(persisted.state.deliveries[0].deliveryAttempts, 1);

  const foreignAck = await apply('ack', { agentId: 'claude-helper', agentHandle: second.issuedAgentHandle, actionId: 'concurrent-action' });
  assert.equal(foreignAck.status, 'fail');
  assert.match(foreignAck.error, /does not own/u);
  const ownerAck = await apply('ack', { agentId: 'cursor-helper', agentHandle: first.issuedAgentHandle, actionId: 'concurrent-action' });
  assert.equal(ownerAck.status, 'pass');
  const traversal = await apply('report', {
    agentId: 'cursor-helper',
    agentHandle: first.issuedAgentHandle,
    actionId: 'concurrent-action',
    reportId: 'report-traversal',
    reportStatus: 'completed',
    summary: 'attempted traversal',
    changedPaths: ['src/detail/../../secrets'],
    actualEffects: ['local-write'],
    evidence: ['none'],
    risks: [],
  });
  assert.equal(traversal.status, 'fail');
  assert.match(traversal.error, /cannot traverse/u);

  const handleDirectory = path.join(root, 'credentials');
  const handleFile = await writeAgentBridgeHandle({ filePath: path.join(handleDirectory, 'agent.json'), agentId: 'cursor-helper', agentHandle: first.issuedAgentHandle });
  await assert.rejects(
    writeAgentBridgeHandle({ filePath: handleFile, agentId: 'cursor-helper', agentHandle: 'replacement' }),
    /already exists/u,
  );
  await fs.chmod(handleFile, 0o644);
  if (process.platform === 'win32') {
    assert.equal((await readAgentBridgeHandle({ filePath: handleFile, expectedAgentId: 'cursor-helper' })).agentId, 'cursor-helper');
  } else {
    await assert.rejects(readAgentBridgeHandle({ filePath: handleFile, expectedAgentId: 'cursor-helper' }), /0600/u);
  }
  await fs.chmod(handleFile, 0o600);
  const symlinkHandle = path.join(handleDirectory, 'symlink.json');
  await fs.symlink(handleFile, symlinkHandle);
  await assert.rejects(readAgentBridgeHandle({ filePath: symlinkHandle, expectedAgentId: 'cursor-helper' }), /regular file/u);

  const insecureState = path.join(root, 'insecure-state.json');
  await fs.copyFile(stateFile, insecureState);
  await fs.chmod(insecureState, 0o644);
  assert.equal((await readAgentBridgeState({ filePath: insecureState })).available, process.platform === 'win32');
  const symlinkState = path.join(root, 'symlink-state.json');
  await fs.symlink(stateFile, symlinkState);
  assert.equal((await readAgentBridgeState({ filePath: symlinkState })).available, false);

  console.log('agent bridge hardening selftest: pass');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
