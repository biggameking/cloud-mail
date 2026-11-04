import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  emptyLifecyclePhaseHandoffRegistry,
  isLifecycleHandoffText,
  validLifecyclePhaseHandoffRegistry,
} from './lifecycle-phase-handoff-contract.mjs';
import { planLifecyclePhaseHandoffMutation } from './lifecycle-phase-handoff-state-machine.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';
import { verifyContextHandoffSources } from './context-evaluation/segment-source-check.mjs';
import { executeContextRotationCycle } from './lifecycle-context-rotation.mjs';
export { contextRotationHostCoverage } from './lifecycle-context-rotation.mjs';

export async function runContextRotationCycle({ input, host, enabled = false, apply = false, filePath = defaultLifecyclePhaseHandoffStateFile(), repo = process.cwd(), now = new Date() } = {}) {
  return executeContextRotationCycle(input, { host, enabled, apply, repo,
    readRegistry: () => readLifecyclePhaseHandoffRegistry({ filePath }),
    runCommand: (command, commandInput) => runLifecyclePhaseHandoffCommand({ command, input: commandInput, apply: true, filePath, repo, now }),
  });
}

export function defaultLifecyclePhaseHandoffStateFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'lifecycle-phase-handoffs.json');
}

export async function readLifecyclePhaseHandoffRegistry({
  filePath = defaultLifecyclePhaseHandoffStateFile(),
} = {}) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return {
        available: false,
        filePath,
        registry: emptyLifecyclePhaseHandoffRegistry(),
        error: 'lifecycle phase handoff state must be a regular file',
      };
    }
    const registry = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (!validLifecyclePhaseHandoffRegistry(registry)) {
      return {
        available: false,
        filePath,
        registry: emptyLifecyclePhaseHandoffRegistry(),
        error: 'lifecycle phase handoff state schema is invalid',
      };
    }
    return { available: true, filePath, registry, error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { available: true, filePath, registry: emptyLifecyclePhaseHandoffRegistry(), error: '' };
    }
    return {
      available: false,
      filePath,
      registry: emptyLifecyclePhaseHandoffRegistry(),
      error: error.message || String(error),
    };
  }
}

async function writeRegistry(filePath, registry) {
  await atomicWriteFile(filePath, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600 });
}

function shapeResult(command, filePath, planned, applied, registry) {
  const samePhase = registry.handoffs.find(record => record.id === planned.handoffId)?.continuationIntent === 'same_phase';
  return {
    command,
    status: planned.status === 'planned' ? 'pass' : planned.status,
    applied,
    filePath,
    handoffId: planned.handoffId,
    state: planned.state,
    currentTaskAction: planned.currentTaskAction,
    successorTaskAction: planned.successorTaskAction,
    reason: planned.reason,
    progress: planned.progress || null,
    attemptContinuations: planned.attemptContinuations || [],
    entryMismatches: planned.entryMismatches || [],
    hostAction: planned.hostAction || null,
    handoffVerification: planned.handoffVerification || null,
    ...(samePhase ? { continuationIntent: 'same_phase', phaseAccepted: false, nativeGoalTransferred: false } : {}),
    handoffs: registry.handoffs,
  };
}

export async function runLifecyclePhaseHandoffCommand({
  command,
  input = {},
  apply = false,
  filePath = defaultLifecyclePhaseHandoffStateFile(),
  now = new Date(),
  repo = process.cwd(),
} = {}) {
  const current = await readLifecyclePhaseHandoffRegistry({ filePath });
  if (!current.available) {
    return {
      command,
      status: 'fail',
      applied: false,
      filePath,
      error: current.error,
      hostAction: null,
      handoffs: [],
    };
  }
  if (command === 'status') {
    const handoffId = isLifecycleHandoffText(input.handoffId) ? input.handoffId.trim() : '';
    return {
      command,
      status: 'report',
      applied: false,
      filePath,
      hostAction: null,
      handoffs: handoffId
        ? current.registry.handoffs.filter((handoff) => handoff.id === handoffId)
        : current.registry.handoffs,
    };
  }
  let planned;
  const verifySources = async registry => {
    const packet = ['dispatch', 'refresh'].includes(command) ? input.handoffPacket
      : command === 'enter' ? registry.handoffs.find(record => record.id === input.handoffId)?.handoffPacket : null;
    if (packet && (await verifyContextHandoffSources(packet, { repo })).status !== 'pass') throw new Error('handoff source files or workspace changed; prepare a fresh canonical snapshot before execution');
  };
  try {
    await verifySources(current.registry);
    planned = planLifecyclePhaseHandoffMutation(current.registry, command, input, now);
  } catch (error) {
    return {
      command,
      status: 'fail',
      applied: false,
      filePath,
      error: error.message || String(error),
      hostAction: null,
      handoffs: current.registry.handoffs,
    };
  }
  if (!apply) {
    return {
      ...shapeResult(command, filePath, planned, false, current.registry),
      status: 'dry-run',
      wouldMutate: planned.mutates,
      wouldHostAction: planned.hostAction || null,
      hostAction: null,
    };
  }
  if (!planned.mutates) return shapeResult(command, filePath, planned, false, current.registry);
  try {
    return await withFileLock(`${filePath}.lock`, async () => {
      const fresh = await readLifecyclePhaseHandoffRegistry({ filePath });
      if (!fresh.available) throw new Error(fresh.error);
      await verifySources(fresh.registry);
      const freshPlan = planLifecyclePhaseHandoffMutation(fresh.registry, command, input, now);
      if (!freshPlan.mutates) return shapeResult(command, filePath, freshPlan, false, fresh.registry);
      await writeRegistry(filePath, freshPlan.registry);
      return shapeResult(command, filePath, freshPlan, true, freshPlan.registry);
    });
  } catch (error) {
    return {
      command,
      status: 'fail',
      applied: false,
      filePath,
      error: error.message || String(error),
      hostAction: null,
      handoffs: current.registry.handoffs,
    };
  }
}
