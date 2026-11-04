#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { runAgentBridgeCliCommand } from './devrules-lib/agent-bridge-command.mjs';
import { readAgentBridgeState } from './devrules-lib/agent-bridge-orchestration.mjs';
import { syncAgentBridgeReport, syncAgentThreadDispatch, syncAgentThreadReview } from './devrules-lib/agent-thread-bridge.mjs';
import { readAgentThreadRegistry, runAgentThreadCommand } from './devrules-lib/agent-thread-orchestration.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-agent-bridge-local-e2e-'));
const threadStateFile = path.join(root, 'thread-state.json');
const bridgeStateFile = path.join(root, 'bridge', 'state.json');
const handleFile = path.join(root, 'bridge', 'handles', 'cursor-helper.json');
const repo = path.join(root, 'product');
const worktree = path.join(root, 'cursor-worktree');
const registrationInput = path.join(root, 'registration.json');
const baseSha = 'c'.repeat(40);
const when = new Date('2026-08-02T00:00:00.000Z');
await fs.mkdir(repo);
await fs.mkdir(worktree);

function main(extra = {}) {
  return { initiativeId: 'local-e2e', actorRole: 'main', actorThreadId: 'codex-main', ...extra };
}

async function thread(command, input, now = when) {
  const result = await runAgentThreadCommand({ command, input, filePath: threadStateFile, apply: true, now });
  assert.notEqual(result.status, 'fail', result.error);
  return result;
}

try {
  await fs.writeFile(registrationInput, `${JSON.stringify({
    agentId: 'cursor-helper',
    surface: 'cursor',
    semanticRole: 'bounded-executor',
    repo,
    worktree,
    baseSha,
    threadRef: 'cursor-local-e2e',
    capabilities: { pull: true, push: false, acknowledge: true, report: true, heartbeat: true },
  }, null, 2)}\n`);
  const registered = await runAgentBridgeCliCommand('register', {
    input: registrationInput,
    'bridge-state': bridgeStateFile,
    'handle-file': handleFile,
    apply: true,
  });
  assert.equal(registered.status, 'pass');

  await thread('init', {
    initiativeId: 'local-e2e', actorRole: 'main', repo, mainThreadId: 'codex-main', mainHost: 'codex',
    mainCoreResponsibilities: ['Own product direction, core implementation, integration, and acceptance'],
    maxExecutors: 1, anchorRevision: 'anchor-1', planRevision: 'plan-1',
  });
  await thread('register', main({
    laneId: 'product-detail', theme: 'bounded product detail polish', host: 'agent-bridge', threadId: 'cursor-local-e2e',
    modelRole: 'bounded-executor', bridgeAgentId: 'cursor-helper', worktree,
    hostCapabilities: { create: false, resume: false, send: false, wait: false, inspect: false, interrupt: false },
    modelBinding: { provider: 'cursor', model: 'device-observed', effort: 'host-default', observedAt: when.toISOString(), fallbackPolicy: 'explicit-only' },
  }));
  await thread('enqueue', main({
    laneId: 'product-detail', workItemId: 'polish-1', goal: 'Polish one bounded product detail',
    inScope: ['Update the detail surface'], nonGoals: ['Do not change core architecture'],
    ownedPaths: ['src/detail'], forbiddenPaths: ['src/core'], dependencies: [],
    doneCriteria: ['Focused behavior remains observable'], verification: ['focused local check'],
    anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha, maxEffect: 'task-scoped-local-write',
    stopConditions: ['Stop on stale base or scope expansion'],
  }));
  const dispatch = await thread('dispatch', main({
    laneId: 'product-detail', workItemId: 'polish-1', anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha,
  }));
  assert.equal(dispatch.hostAction.kind, 'sync-agent-bridge-delivery');
  const syncInput = { initiativeId: 'local-e2e', laneId: 'product-detail', workItemId: 'polish-1', threadStateFile, bridgeStateFile };
  assert.equal((await syncAgentThreadDispatch({ ...syncInput, apply: true, now: when })).status, 'pass');

  const child = spawn(process.execPath, [path.join(process.cwd(), 'scripts', 'agent-bridge-mcp.mjs')], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DEVRULES_AGENT_ID: 'cursor-helper',
      DEVRULES_AGENT_HANDLE_FILE: handleFile,
      DEVRULES_AGENT_BRIDGE_STATE: bridgeStateFile,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  const protocolLines = [];
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  readline.createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', (line) => {
    protocolLines.push(line);
    let message;
    try { message = JSON.parse(line); } catch (error) {
      for (const waiter of pending.values()) waiter.reject(error);
      return;
    }
    const waiter = pending.get(message.id);
    if (waiter) {
      pending.delete(message.id);
      waiter.resolve(message);
    }
  });
  let nextId = 1;
  const request = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, { resolve, reject });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });

  const initialized = await request('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'devrules-e2e', version: '1' } });
  assert.equal(initialized.result.serverInfo.name, 'devrules-agent-bridge');
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  const claimed = await request('tools/call', { name: 'agent_bridge_claim', arguments: {} });
  const actionId = claimed.result.structuredContent.actionId;
  assert.equal(claimed.result.structuredContent.delivery.payload.goal, 'Polish one bounded product detail');
  const acked = await request('tools/call', { name: 'agent_bridge_ack', arguments: { actionId } });
  assert.equal(acked.result.structuredContent.delivery.state, 'acked');
  const reported = await request('tools/call', { name: 'agent_bridge_report', arguments: {
    actionId,
    reportId: 'cursor-e2e-report',
    reportStatus: 'completed',
    summary: 'Bounded detail polish completed',
    changedPaths: ['src/detail/view.ts'],
    actualEffects: ['local-write'],
    evidence: ['focused local check passed'],
    risks: [],
  } });
  assert.equal(reported.result.structuredContent.delivery.state, 'reported');
  child.stdin.end();
  assert.equal(await new Promise((resolve) => child.once('exit', resolve)), 0);
  assert.equal(stderr, '');
  assert.ok(protocolLines.every((line) => JSON.parse(line).jsonrpc === '2.0'));

  const reportSync = await syncAgentBridgeReport({ ...syncInput, apply: true, now: new Date('2026-08-02T00:01:00.000Z') });
  assert.equal(reportSync.state, 'completed-pending-review');
  await thread('accept', main({
    laneId: 'product-detail', workItemId: 'polish-1', anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha,
    review: 'Codex main reviewed the bounded result and reran the focused gate', evidence: ['main focused gate passed'],
  }), new Date('2026-08-02T00:02:00.000Z'));
  const reviewSync = await syncAgentThreadReview({ ...syncInput, apply: true, now: new Date('2026-08-02T00:02:01.000Z') });
  assert.equal(reviewSync.delivery.state, 'accepted');
  assert.equal((await readAgentBridgeState({ filePath: bridgeStateFile })).state.deliveries[0].state, 'accepted');
  assert.equal((await readAgentThreadRegistry({ filePath: threadStateFile })).registry.initiatives[0].workItems[0].state, 'accepted');

  console.log('agent bridge local E2E selftest: pass');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
