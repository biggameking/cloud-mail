import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { emptyAgentThreadRegistry, isText, validAgentThreadRegistry } from './agent-thread-contract.mjs';
import { planAgentThreadMutation } from './agent-thread-state-machine.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';

export function defaultAgentThreadStateFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'agent-thread-orchestration.json');
}
export async function readAgentThreadRegistry({ filePath = defaultAgentThreadStateFile() } = {}) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return { available: false, filePath, registry: emptyAgentThreadRegistry(), error: 'agent thread state must be a regular file' };
    }
    const registry = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (!validAgentThreadRegistry(registry)) {
      return { available: false, filePath, registry: emptyAgentThreadRegistry(), error: 'agent thread state schema is invalid' };
    }
    return { available: true, filePath, registry, error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { available: true, filePath, registry: emptyAgentThreadRegistry(), error: '' };
    }
    return { available: false, filePath, registry: emptyAgentThreadRegistry(), error: error.message || String(error) };
  }
}

async function writeRegistry(filePath, registry) {
  await atomicWriteFile(filePath, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600 });
}

function shapeResult(command, filePath, planned, applied, registry) {
  return {
    command,
    status: planned.status === 'planned' ? 'pass' : planned.status,
    applied,
    filePath,
    initiativeId: planned.initiativeId,
    laneId: planned.laneId,
    workItemId: planned.workItemId,
    state: planned.state,
    reason: planned.reason,
    hostAction: planned.hostAction || null,
    initiatives: registry.initiatives,
  };
}

export async function runAgentThreadCommand({
  command,
  input = {},
  apply = false,
  filePath = defaultAgentThreadStateFile(),
  now = new Date(),
} = {}) {
  const current = await readAgentThreadRegistry({ filePath });
  if (!current.available) {
    return { command, status: 'fail', applied: false, filePath, error: current.error, hostAction: null, initiatives: [] };
  }
  if (command === 'status') {
    const initiativeId = isText(input.initiativeId) ? input.initiativeId.trim() : '';
    return {
      command,
      status: 'report',
      applied: false,
      filePath,
      hostAction: null,
      initiatives: initiativeId
        ? current.registry.initiatives.filter((initiative) => initiative.id === initiativeId)
        : current.registry.initiatives,
    };
  }
  let planned;
  try {
    planned = planAgentThreadMutation(current.registry, command, input, now);
  } catch (error) {
    return { command, status: 'fail', applied: false, filePath, error: error.message || String(error), hostAction: null, initiatives: current.registry.initiatives };
  }
  if (!apply) {
    return { ...shapeResult(command, filePath, planned, false, current.registry), status: 'dry-run', wouldMutate: planned.mutates, wouldHostAction: planned.hostAction || null, hostAction: null };
  }
  if (!planned.mutates) return shapeResult(command, filePath, planned, false, current.registry);
  try {
    return await withFileLock(`${filePath}.lock`, async () => {
      const fresh = await readAgentThreadRegistry({ filePath });
      if (!fresh.available) throw new Error(fresh.error);
      const freshPlan = planAgentThreadMutation(fresh.registry, command, input, now);
      if (!freshPlan.mutates) return shapeResult(command, filePath, freshPlan, false, fresh.registry);
      await writeRegistry(filePath, freshPlan.registry);
      return shapeResult(command, filePath, freshPlan, true, freshPlan.registry);
    });
  } catch (error) {
    return { command, status: 'fail', applied: false, filePath, error: error.message || String(error), hostAction: null, initiatives: current.registry.initiatives };
  }
}
