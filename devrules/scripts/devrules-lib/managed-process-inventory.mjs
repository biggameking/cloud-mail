import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { nativeProcessStartMs } from './native-process-time.mjs';

const execFileAsync = promisify(execFile);
export function admitManagedInventory(inventory) {
  if (inventory?.available !== true || !Array.isArray(inventory.processes) || !inventory.processes.length) {
    return { safe: false, error: inventory?.error || 'complete managed process inventory unavailable' };
  }
  const byPid = new Map();
  for (const row of inventory.processes) {
    if (!Number.isSafeInteger(row?.pid) || row.pid < 0 || byPid.has(row.pid)
      || !Number.isSafeInteger(row.parentPid) || row.parentPid < 0 || (row.pid > 0 && row.parentPid === row.pid)
      || !Number.isSafeInteger(row.processGroupId) || row.processGroupId < 0
      || typeof row.name !== 'string' || !row.name.trim()) return { safe: false, error: 'invalid or duplicate managed process inventory row' };
    byPid.set(row.pid, row);
  }
  return { safe: true, byPid };
}

function parsePosixProcesses(stdout) {
  return String(stdout || '').split('\n').filter(line => line.trim()).map(line => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s+(.+)$/);
    if (!match) throw new Error('unparseable native row; parent absence cannot be proven');
    const startTime = match[4].replace(/\s+/g, ' ');
    if (!Number.isFinite(nativeProcessStartMs(startTime))) throw new Error('invalid native process start time');
    return { pid: Number(match[1]), parentPid: Number(match[2]), processGroupId: Number(match[3]), name: path.win32.basename(match[5]), startTime };
  });
}

function parseWindowsProcesses(stdout) {
  const parsed = JSON.parse(stdout || '[]');
  return (Array.isArray(parsed) ? parsed : [parsed]).map(item => {
    if (!item || typeof item !== 'object') throw new Error('invalid Windows process row');
    return { pid: item.ProcessId, parentPid: item.ParentProcessId, processGroupId: item.ProcessId,
      name: item.Name, startTime: typeof item.CreationDate === 'string' ? item.CreationDate : '' };
  });
}

async function defaultRunCapture(command, args) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 8 * 1024 * 1024, timeout: 30_000, killSignal: 'SIGTERM', windowsHide: true,
    });
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (error) { return { ok: false, stderr: String(error.stderr || error.message || error) }; }
}

export async function inspectManagedProcesses({ platform = process.platform, runCapture = defaultRunCapture } = {}) {
  try {
    const result = platform === 'win32' ? await runCapture('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CreationDate | ConvertTo-Json -Compress',
    ]) : await runCapture('ps', ['-axo', 'pid=,ppid=,pgid=,lstart=,comm=']);
    if (!result?.ok) return { available: false, error: String(result?.stderr || 'managed process inventory unavailable').trim(), processes: [] };
    const processes = platform === 'win32' ? parseWindowsProcesses(result.stdout) : parsePosixProcesses(result.stdout);
    const admitted = admitManagedInventory({ available: true, processes });
    if (!admitted.safe) throw new Error(admitted.error);
    return { available: true, error: '', processes };
  } catch (error) { return { available: false, error: `managed process inventory unavailable: ${error.message}`, processes: [] }; }
}

// Planning may share one capture. Apply must request a new observation for every action.
export function createManagedProcessInventoryReader(inspect = inspectManagedProcesses) {
  let pending = null;
  return function readManagedProcessInventory() {
    if (!pending) pending = Promise.resolve().then(() => inspect());
    return pending;
  };
}
