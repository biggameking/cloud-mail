#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { probeAgentBridgeAdapters } from './devrules-lib/agent-bridge-adapters.mjs';
import { runAgentBridgeCliCommand } from './devrules-lib/agent-bridge-command.mjs';
import { callAgentBridgeMcpTool, handleAgentBridgeMcpMessage } from './devrules-lib/agent-bridge-mcp-server.mjs';
import { runAgentBridgeCommand } from './devrules-lib/agent-bridge-orchestration.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-agent-bridge-mcp-'));
const stateFile = path.join(root, 'state.json');
const handleFile = path.join(root, 'private', 'helper.json');
const repo = path.join(root, 'repo');
const worktree = path.join(root, 'worktree');
const inputFile = path.join(root, 'register.json');
const baseSha = 'a'.repeat(40);
await fs.mkdir(repo);
await fs.mkdir(worktree);
const probeBin = path.join(root, 'probe-bin');
const probeApps = path.join(root, 'Applications');
await fs.mkdir(probeBin);
await fs.mkdir(path.join(probeApps, 'Codex.app'), { recursive: true });
await fs.writeFile(path.join(probeBin, 'cursor'), 'test');
await fs.chmod(path.join(probeBin, 'cursor'), 0o700);
await fs.writeFile(inputFile, `${JSON.stringify({
  agentId: 'cursor-helper',
  surface: 'cursor',
  semanticRole: 'bounded-executor',
  repo,
  worktree,
  baseSha,
  threadRef: 'cursor-local-helper',
  capabilities: { pull: true, push: false, acknowledge: true, report: true, heartbeat: true },
}, null, 2)}\n`);

try {
  const adapterProbe = await probeAgentBridgeAdapters({ homeDir: path.join(root, 'probe-home'), pathValue: probeBin, applicationsDir: probeApps });
  const codexProbe = adapterProbe.adapters.find(({ surface }) => surface === 'codex');
  const cursorProbe = adapterProbe.adapters.find(({ surface }) => surface === 'cursor');
  const claudeProbe = adapterProbe.adapters.find(({ surface }) => surface === 'claude-code');
  assert.equal(codexProbe.installed, true);
  assert.equal(codexProbe.capabilities.manualCli, false);
  assert.equal(codexProbe.capabilities.pullDelivery, false);
  assert.equal(cursorProbe.capabilities.manualCli, true);
  assert.equal(cursorProbe.capabilities.nativePushDelivery, false);
  assert.equal(cursorProbe.capabilities.mcpClientConfigured, false);
  assert.equal(claudeProbe.installed, false);

  const registration = await runAgentBridgeCliCommand('register', {
    input: inputFile,
    'bridge-state': stateFile,
    'handle-file': handleFile,
    apply: true,
  });
  assert.equal(registration.status, 'pass');
  assert.equal(registration.credentialStored, true);
  assert.equal('issuedAgentHandle' in registration, false);
  if (process.platform !== 'win32') assert.equal((await fs.stat(handleFile)).mode & 0o777, 0o600);

  const enqueue = await runAgentBridgeCommand({
    command: 'enqueue',
    filePath: stateFile,
    governanceAuthorized: true,
    apply: true,
    input: {
      actionId: 'action-1',
      attemptKey: 'attempt-1',
      initiativeId: 'initiative-1',
      laneId: 'lane-1',
      workItemId: 'work-1',
      targetAgentId: 'cursor-helper',
      repo,
      worktree,
      baseSha,
      maxEffect: 'task-scoped-local-write',
      ownedPaths: ['src'],
      forbiddenPaths: ['src/secrets'],
      payload: { goal: 'bounded polish' },
    },
  });
  assert.equal(enqueue.status, 'pass');
  const other = await runAgentBridgeCommand({
    command: 'register',
    filePath: stateFile,
    apply: true,
    input: {
      agentId: 'claude-other',
      surface: 'claude-code',
      semanticRole: 'bounded-executor',
      repo,
      worktree,
      baseSha,
      threadRef: 'claude-other-thread',
      capabilities: { pull: true, push: false, acknowledge: true, report: true, heartbeat: true },
    },
  });
  assert.equal(other.status, 'pass');

  const environment = {
    DEVRULES_AGENT_ID: 'cursor-helper',
    DEVRULES_AGENT_HANDLE_FILE: handleFile,
    DEVRULES_AGENT_BRIDGE_STATE: stateFile,
  };
  const initialized = await handleAgentBridgeMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { environment });
  assert.equal(initialized.result.serverInfo.name, 'devrules-agent-bridge');
  const listed = await handleAgentBridgeMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, { environment });
  assert.deepEqual(listed.result.tools.map(({ name }) => name), [
    'agent_bridge_status',
    'agent_bridge_claim',
    'agent_bridge_ack',
    'agent_bridge_report',
    'agent_bridge_heartbeat',
  ]);

  const status = await callAgentBridgeMcpTool('agent_bridge_status', {}, { environment });
  assert.equal(status.agent.id, 'cursor-helper');
  assert.equal(status.deliveries.length, 1);
  assert.equal('payload' in status.deliveries[0], false);
  const claimed = await callAgentBridgeMcpTool('agent_bridge_claim', {}, { environment });
  assert.equal(claimed.delivery.payload.goal, 'bounded polish');
  assert.equal(claimed.delivery.state, 'claimed');
  assert.equal(claimed.bridge.agent.id, 'cursor-helper');
  assert.equal(claimed.bridge.deliveries.length, 1);
  const acked = await callAgentBridgeMcpTool('agent_bridge_ack', { actionId: 'action-1' }, { environment });
  assert.equal(acked.delivery.state, 'acked');
  const reported = await callAgentBridgeMcpTool('agent_bridge_report', {
    actionId: 'action-1',
    reportId: 'report-1',
    reportStatus: 'completed',
    summary: 'Polish complete',
    changedPaths: ['src/detail.ts'],
    actualEffects: ['local-write'],
    evidence: ['focused check passed'],
    risks: [],
  }, { environment });
  assert.equal(reported.delivery.state, 'reported');

  const wrongIdentity = await handleAgentBridgeMcpMessage({
    jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'agent_bridge_status', arguments: {} },
  }, { environment: { ...environment, DEVRULES_AGENT_ID: 'other-agent' } });
  assert.equal(wrongIdentity.result.isError, true);
  assert.match(wrongIdentity.result.structuredContent.error, /different agent/u);

  const forgedFile = path.join(root, 'private', 'forged.json');
  await fs.writeFile(forgedFile, `${JSON.stringify({ schemaVersion: 1, agentId: 'cursor-helper', agentHandle: 'forged-handle' })}\n`, { mode: 0o600 });
  const forgedStatus = await handleAgentBridgeMcpMessage({
    jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'agent_bridge_status', arguments: {} },
  }, { environment: { ...environment, DEVRULES_AGENT_HANDLE_FILE: forgedFile } });
  assert.equal(forgedStatus.result.isError, true);
  assert.match(forgedStatus.result.structuredContent.error, /handle is invalid/u);

  console.log('agent bridge MCP selftest: pass');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
