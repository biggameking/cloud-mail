import path from 'node:path';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import { readExecutionLaneRegistry } from './execution-lane-storage.mjs';
import { readAgentThreadRegistry } from './agent-thread-orchestration.mjs';
import { readAgentBridgeState } from './agent-bridge-orchestration.mjs';
import { readSimulatorLeaseRegistry } from './simulator-lease-registry.mjs';
import { readManagedProcessRegistry } from './managed-process-registry.mjs';
import { readTaskArtifactRegistry } from './task-artifact-registry.mjs';
import {
  readProjectPriorityRegistry,
} from './project-priority-registry.mjs';
import { readLifecyclePhaseHandoffRegistry } from './lifecycle-phase-handoff-orchestration.mjs';
import { readExecutionLaneTrust } from './execution-lane-trust.mjs';

async function withObservedFile(filePath, read) {
  const observed = await fs.lstat(filePath, { bigint: true });
  if (!observed.isFile()) throw new Error('must be a regular file');
  const same = current => current.isFile()
    && ['dev', 'ino', 'mode', 'size', 'mtimeNs', 'ctimeNs'].every(key => current[key] === observed[key]);
  const handle = await fs.open(filePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    if (!same(await handle.stat({ bigint: true })) || !same(await fs.lstat(filePath, { bigint: true }))) {
      throw new Error('dashboard source changed before read');
    }
    const result = await read(handle, Number(observed.size));
    if (!same(await handle.stat({ bigint: true })) || !same(await fs.lstat(filePath, { bigint: true }))) {
      throw new Error('dashboard source changed during read');
    }
    return result;
  } finally {
    await handle.close();
  }
}

async function readJsonFile(filePath) {
  try {
    const value = await withObservedFile(filePath, async handle => JSON.parse(await handle.readFile('utf8')));
    return { available: true, filePath, value, error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') return { available: false, filePath, value: null, error: 'missing' };
    return { available: false, filePath, value: null, error: error.message || String(error) };
  }
}

async function probeLogFile(filePath) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return { available: false, filePath, mtimeMs: 0, error: 'must be a regular file' };
    }
    return { available: true, filePath, mtimeMs: stat.mtimeMs, error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') return { available: false, filePath, mtimeMs: 0, error: 'missing' };
    return { available: false, filePath, mtimeMs: 0, error: error.message || String(error) };
  }
}

// The maintenance jsonl files are pretty-printed JSON documents appended one
// after another; read the last complete document in the tail of the file.
export async function readLastJsonDocument(filePath, { maxBytes = 262144 } = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) return null;
  try {
    return await withObservedFile(filePath, async (handle, size) => {
      const start = Math.max(0, size - maxBytes);
      const prefixBytes = start > 0 ? 1 : 0;
      const buffer = Buffer.alloc(size - start + prefixBytes);
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, start - prefixBytes + offset);
        if (!bytesRead) return null;
        offset += bytesRead;
      }
      let text = buffer.subarray(prefixBytes).toString('utf8');
      if (prefixBytes && buffer[0] !== 10) {
        const newline = text.indexOf('\n');
        if (newline < 0) return null;
        text = text.slice(newline + 1);
      }
      const lines = text.split('\n');
      let end = lines.length;
      for (let index = lines.length - 1; index >= 0; index -= 1) {
        if (!lines[index].startsWith('{')) continue; // Only complete column-zero document starts.
        const candidate = lines.slice(index, end).join('\n');
        try {
          return JSON.parse(candidate);
        } catch {
          // Exclude this incomplete document when trying the preceding one.
          end = index;
        }
      }
      return null;
    });
  } catch {
    return null;
  }
}

export async function probeDiskFreePercent(directory) {
  let probe = directory;
  for (let depth = 0; depth < 8; depth += 1) {
    try {
      const stat = await fs.statfs(probe);
      const total = Number(stat.blocks) || 0;
      const available = Number(stat.bavail) || 0;
      if (total > 0) return Math.round((available / total) * 1000) / 10;
      return null;
    } catch {
      const parent = path.dirname(probe);
      if (parent === probe) return null;
      probe = parent;
    }
  }
  return null;
}

export async function collectDashboardSources({ configDir, repoRoot, now = new Date() } = {}) {
  const logsDir = path.join(configDir, 'logs');
  const [
    lanes,
    threads,
    bridge,
    simulators,
    processes,
    artifacts,
    priorities,
    lifecycle,
    trust,
    config,
    template,
    watchdogLog,
    idleMaintenanceLog,
    templateUpdateLog,
    templateUpdateStatus,
  ] = await Promise.all([
    readExecutionLaneRegistry({ filePath: path.join(configDir, 'execution-lanes.json') }),
    readAgentThreadRegistry({ filePath: path.join(configDir, 'agent-thread-orchestration.json') }),
    readAgentBridgeState({ filePath: path.join(configDir, 'agent-bridge', 'state.json') }),
    readSimulatorLeaseRegistry({ filePath: path.join(configDir, 'simulator-leases.json') }),
    readManagedProcessRegistry({ filePath: path.join(configDir, 'managed-processes.json') }),
    readTaskArtifactRegistry({ filePath: path.join(configDir, 'task-artifacts.json') }),
    readProjectPriorityRegistry({ filePath: path.join(configDir, 'project-priorities.json') }),
    readLifecyclePhaseHandoffRegistry({ filePath: path.join(configDir, 'lifecycle-phase-handoffs.json') }),
    readExecutionLaneTrust({ filePath: path.join(configDir, 'execution-lane-trust.json') }),
    readJsonFile(path.join(repoRoot, 'config.json')),
    readJsonFile(path.join(repoRoot, 'template.json')),
    probeLogFile(path.join(logsDir, 'execution-lane-watchdog.jsonl')),
    probeLogFile(path.join(logsDir, 'idle-resource-maintenance.jsonl')),
    probeLogFile(path.join(logsDir, 'template-auto-update.jsonl')),
    readJsonFile(path.join(configDir, 'template-auto-update-status.json')),
  ]);
  const templateUpdateLogDoc = templateUpdateLog.available
    ? await readLastJsonDocument(templateUpdateLog.filePath)
    : null;
  const watchdogLogDoc = watchdogLog.available
    ? await readLastJsonDocument(watchdogLog.filePath)
    : null;
  return {
    configDir,
    repoRoot,
    now,
    lanes,
    threads,
    bridge,
    simulators,
    processes,
    artifacts,
    priorities,
    lifecycle,
    trust,
    config,
    template,
    watchdogLog,
    watchdogLogDoc,
    idleMaintenanceLog,
    templateUpdateLog,
    templateUpdateLogDoc,
    templateUpdateStatus,
  };
}
