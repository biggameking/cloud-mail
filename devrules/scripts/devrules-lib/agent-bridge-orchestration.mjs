import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  createAgentHandle,
  emptyAgentBridgeState,
  hashAgentHandle,
  validAgentBridgeState,
} from './agent-bridge-contract.mjs';
import { planAgentBridgeMutation } from './agent-bridge-state-machine.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';

export function defaultAgentBridgeStateFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'agent-bridge', 'state.json');
}

export async function readAgentBridgeState({ filePath = defaultAgentBridgeStateFile() } = {}) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return { available: false, filePath, state: emptyAgentBridgeState(), error: 'agent bridge state must be a regular file' };
    }
    if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) {
      return { available: false, filePath, state: emptyAgentBridgeState(), error: 'agent bridge state permissions must be 0600' };
    }
    const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (!validAgentBridgeState(state)) {
      return { available: false, filePath, state: emptyAgentBridgeState(), error: 'agent bridge state schema is invalid' };
    }
    return { available: true, filePath, state, error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') return { available: true, filePath, state: emptyAgentBridgeState(), error: '' };
    return { available: false, filePath, state: emptyAgentBridgeState(), error: error.message || String(error) };
  }
}

function publicAgent(agent) {
  const { handleHash: _handleHash, ...visible } = agent;
  return visible;
}

function publicDelivery(delivery, { includePayload = false } = {}) {
  if (includePayload) return structuredClone(delivery);
  const { payload: _payload, continuations: _continuations, ...visible } = delivery;
  return visible;
}

function publicState(state) {
  return {
    schemaVersion: state.schemaVersion,
    updatedAt: state.updatedAt,
    nextSequence: state.nextSequence,
    agents: state.agents.map(publicAgent),
    deliveries: state.deliveries.map((delivery) => publicDelivery(delivery)),
  };
}

async function writeState(filePath, state) {
  const directory = path.dirname(filePath);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.chmod(directory, 0o700);
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('agent bridge state directory must be a regular directory');
  if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) {
    throw new Error('agent bridge state directory permissions must be 0700');
  }
  await atomicWriteFile(filePath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

function shape(command, filePath, planned, applied, state, extras = {}) {
  return {
    command,
    status: planned.status === 'planned' ? 'pass' : planned.status,
    applied,
    filePath,
    agentId: planned.agentId,
    actionId: planned.actionId,
    reason: planned.reason,
    recovered: planned.recovered || [],
    delivery: planned.delivery ? publicDelivery(planned.delivery, { includePayload: command === 'claim' }) : null,
    report: planned.report || null,
    bridge: publicState(state),
    ...extras,
  };
}

function plan(state, command, input, options, registrationHandle = '') {
  return planAgentBridgeMutation(state, command, input, {
    now: options.now,
    governanceAuthorized: options.governanceAuthorized,
    registrationHandleHash: command === 'register'
      ? hashAgentHandle(registrationHandle || 'dry-run-agent-bridge-handle')
      : '',
  });
}

export async function runAgentBridgeCommand({
  command,
  input = {},
  apply = false,
  filePath = defaultAgentBridgeStateFile(),
  now = new Date(),
  governanceAuthorized = false,
  registrationHandle = '',
} = {}) {
  const current = await readAgentBridgeState({ filePath });
  if (!current.available) {
    return { command, status: 'fail', applied: false, filePath, error: current.error, delivery: null, bridge: publicState(current.state) };
  }
  if (command === 'status') {
    return { command, status: 'report', applied: false, filePath, delivery: null, bridge: publicState(current.state) };
  }
  const options = { now, governanceAuthorized };
  const dryRunHandle = command === 'register' ? 'dry-run-agent-bridge-handle' : '';
  if (!apply) {
    try {
      const planned = plan(current.state, command, input, options, dryRunHandle);
      return {
        ...shape(command, filePath, planned, false, current.state),
        status: 'dry-run',
        wouldMutate: planned.mutates,
        wouldIssueAgentHandle: command === 'register' && planned.mutates,
      };
    } catch (error) {
      return { command, status: 'fail', applied: false, filePath, error: error.message || String(error), delivery: null, bridge: publicState(current.state) };
    }
  }
  try {
    return await withFileLock(`${filePath}.lock`, async () => {
      const fresh = await readAgentBridgeState({ filePath });
      if (!fresh.available) throw new Error(fresh.error);
      const issuedAgentHandle = command === 'register' ? (registrationHandle || createAgentHandle()) : '';
      const planned = plan(fresh.state, command, input, options, issuedAgentHandle);
      if (planned.mutates) await writeState(filePath, planned.state);
      return shape(command, filePath, planned, planned.mutates, planned.mutates ? planned.state : fresh.state, {
        ...(issuedAgentHandle && planned.mutates ? { issuedAgentHandle } : {}),
      });
    });
  } catch (error) {
    return { command, status: 'fail', applied: false, filePath, error: error.message || String(error), delivery: null, bridge: publicState(current.state) };
  }
}
