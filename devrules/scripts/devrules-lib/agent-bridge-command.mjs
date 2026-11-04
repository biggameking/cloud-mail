import fs from 'node:fs/promises';
import path from 'node:path';

import { probeAgentBridgeAdapters } from './agent-bridge-adapters.mjs';
import { createAgentHandle } from './agent-bridge-contract.mjs';
import { defaultAgentBridgeStateFile, runAgentBridgeCommand } from './agent-bridge-orchestration.mjs';
import { defaultAgentBridgeHandleFile, readAgentBridgeHandle, writeAgentBridgeHandle } from './agent-bridge-credentials.mjs';
import {
  syncAgentBridgeReport,
  syncAgentThreadDecision,
  syncAgentThreadDispatch,
  syncAgentThreadReview,
} from './agent-thread-bridge.mjs';
import { defaultAgentThreadStateFile } from './agent-thread-orchestration.mjs';

const AGENT_COMMANDS = new Set(['heartbeat', 'claim', 'ack', 'report', 'unregister']);

async function readInput(options) {
  if (!options.input) return {};
  const parsed = JSON.parse(await fs.readFile(path.resolve(String(options.input)), 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('--input must point to one JSON object');
  return parsed;
}

function bridgeStateFile(options) {
  return path.resolve(String(options['bridge-state'] || options.state || defaultAgentBridgeStateFile()));
}

function threadStateFile(options) {
  return path.resolve(String(options['thread-state'] || defaultAgentThreadStateFile()));
}

async function authenticatedInput(input, options) {
  if (input.agentHandle) throw new Error('agentHandle must come from --handle-file, not command input');
  const agentId = String(input.agentId || '');
  const handleFile = path.resolve(String(options['handle-file'] || defaultAgentBridgeHandleFile(agentId)));
  const credential = await readAgentBridgeHandle({ filePath: handleFile, expectedAgentId: agentId });
  return { ...input, agentId: credential.agentId, agentHandle: credential.agentHandle };
}

export async function runAgentBridgeCliCommand(command, options = {}) {
  const input = await readInput(options);
  const apply = options.apply === true;
  if (command === 'adapters') return probeAgentBridgeAdapters();
  if (['sync-dispatch', 'sync-report', 'sync-decision', 'sync-review'].includes(command)) {
    const shared = {
      ...input,
      apply,
      bridgeStateFile: bridgeStateFile(options),
      threadStateFile: threadStateFile(options),
    };
    if (command === 'sync-dispatch') return syncAgentThreadDispatch(shared);
    if (command === 'sync-report') return syncAgentBridgeReport(shared);
    if (command === 'sync-decision') return syncAgentThreadDecision(shared);
    return syncAgentThreadReview(shared);
  }
  if (command === 'register') {
    if (!apply) return runAgentBridgeCommand({ command, input, apply, filePath: bridgeStateFile(options) });
    const agentHandle = createAgentHandle();
    const handleFile = await writeAgentBridgeHandle({
      filePath: options['handle-file'] ? path.resolve(String(options['handle-file'])) : defaultAgentBridgeHandleFile(input.agentId),
      agentId: input.agentId,
      agentHandle,
    });
    const result = await runAgentBridgeCommand({
      command,
      input,
      apply,
      filePath: bridgeStateFile(options),
      registrationHandle: agentHandle,
    });
    if (result.status === 'fail') {
      await fs.rm(handleFile, { force: true });
      return result;
    }
    const { issuedAgentHandle: _secret, ...redacted } = result;
    return { ...redacted, handleFile, credentialStored: true };
  }
  const commandInput = AGENT_COMMANDS.has(command) ? await authenticatedInput(input, options) : input;
  return runAgentBridgeCommand({
    command,
    input: commandInput,
    apply,
    filePath: bridgeStateFile(options),
    governanceAuthorized: command === 'recover',
  });
}

export function renderAgentBridgeCommandResult(result) {
  const lines = [`Agent bridge ${result.command || result.operation || 'adapters'}: ${result.status}`];
  if (result.agentId) lines.push(`Agent: ${result.agentId}`);
  if (result.actionId) lines.push(`Action: ${result.actionId}`);
  if (result.reason) lines.push(`Reason: ${result.reason}`);
  if (result.error) lines.push(`Error: ${result.error}`);
  if (result.handleFile) lines.push(`Private handle: ${result.handleFile}`);
  if (result.bridge) lines.push(`Agents: ${result.bridge.agents.length}; deliveries: ${result.bridge.deliveries.length}`);
  if (result.adapters) lines.push(...result.adapters.map((adapter) => `${adapter.surface}: ${adapter.installed ? 'available' : 'unavailable'}; native push: no`));
  return lines.join('\n');
}

export function agentBridgeCommandFailed(result) {
  return result.status === 'fail';
}
