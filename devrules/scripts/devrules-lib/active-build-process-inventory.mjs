import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { prepareBuildProcessInventory } from './mobile-build-process-filter.mjs';
import { basename, normalizedProcess, processRootPid } from './active-build-process-classification.mjs';

const execFileAsync = promisify(execFile);

export async function defaultRunCapture(command, args) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      maxBuffer: 8 * 1024 * 1024,
      timeout: 30_000,
      killSignal: 'SIGTERM',
      windowsHide: true,
    });
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (error) {
    return {
      ok: false,
      stdout: String(error.stdout || ''),
      stderr: String(error.stderr || error.message || error),
    };
  }
}

function parseWindowsProcesses(stdout) {
  const parsed = JSON.parse(stdout || '[]');
  return (Array.isArray(parsed) ? parsed : [parsed]).map((item) => ({
    pid: Number(item.ProcessId || 0),
    ppid: Number(item.ParentProcessId || 0),
    name: item.Name || '',
    commandLine: item.CommandLine || '',
    creationDate: item.CreationDate || '',
    kernelModeTime: item.KernelModeTime,
    userModeTime: item.UserModeTime,
    workingSetSize: item.WorkingSetSize,
    threadCount: item.ThreadCount,
    executionState: item.ExecutionState || '',
  }));
}

function parsePosixProcesses(stdout) {
  const processes = [];
  for (const line of String(stdout || '').split('\n')) {
    const uidPrefix = line.trim().match(/^(\d+)\s+(?=\d+\s+\d+\s+\d+\s+[A-Za-z])/);
    const text = uidPrefix ? line.trim().slice(uidPrefix[0].length) : line.trim();
    const uid = uidPrefix ? Number(uidPrefix[1]) : undefined;
    const timed = text.match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+([0-9.]+)\s+(\S+)\s+(\S+)\s+([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d+\s+[0-9:]+\s+\d{4})\s+(\S+)\s*(.*)$/);
    if (timed) {
      processes.push({ uid, pid: Number(timed[1]), ppid: Number(timed[2]), pgid: Number(timed[3]), state: timed[4], cpuPercent: Number(timed[5]), rssKb: Number(timed[6]), etime: timed[7], cpuTime: timed[8], startTime: timed[9].replace(/\s+/g, ' '), name: timed[10], args: timed[11] });
      continue;
    }
    const match = text.match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+([0-9.]+)\s+(\S+)\s+(\S+)\s+(\S+)\s*(.*)$/);
    if (match) processes.push({
      uid,
      pid: Number(match[1]),
      ppid: Number(match[2]),
      pgid: Number(match[3]),
      state: match[4],
      cpuPercent: Number(match[5]),
      rssKb: Number(match[6]),
      etime: match[7],
      cpuTime: match[8],
      name: match[9],
      args: match[10],
    });
  }
  return processes;
}

export async function inspectBuildProcessInventory({ platform = process.platform, runCapture = defaultRunCapture, candidateFamiliesOnly = false, preservePids = [] } = {}) {
  let result;
  try {
    result = platform === 'win32'
      ? await runCapture('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,CreationDate,KernelModeTime,UserModeTime,WorkingSetSize,ThreadCount,ExecutionState | ConvertTo-Json -Compress',
      ])
      : await runCapture('ps', ['-axo', 'uid=,pid=,ppid=,pgid=,state=,%cpu=,rss=,etime=,time=,lstart=,comm=,args=']);
  } catch (error) {
    result = { ok: false, stderr: String(error.message || error) };
  }
  if (!result?.ok) {
    return {
      available: false,
      error: String(result?.stderr || 'process inventory unavailable').trim(),
      processes: [],
    };
  }
  try {
    const inventory = prepareBuildProcessInventory({ platform, stdout: result.stdout,
      candidateFamiliesOnly, preservePids, parseWindows: parseWindowsProcesses, parsePosix: parsePosixProcesses });
    if (platform !== 'win32') {
      const rawProcessLines = String(result.stdout || '').split('\n').filter((line) => line.trim().length > 0);
      const expectedParsedLines = candidateFamiliesOnly ? inventory.lines.length : rawProcessLines.length;
      if (rawProcessLines.length === 0
        || inventory.totalProcessCount !== rawProcessLines.length
        || inventory.processes.length !== expectedParsedLines) {
        return {
          available: false,
          error: `process inventory parse incomplete: rows=${rawProcessLines.length}, counted=${inventory.totalProcessCount}, parsed=${inventory.processes.length}`,
          processes: [],
        };
      }
    }
    return { available: true, error: '', ...inventory };
  } catch (error) {
    return {
      available: false,
      error: `process inventory parse failed: ${error.message}`,
      processes: [],
    };
  }
}

function processRootMap(processes) {
  const entries = (Array.isArray(processes) ? processes : [])
    .map(normalizedProcess)
    .filter((entry) => entry.pid > 0);
  return new Map(entries.map((entry) => [entry.pid, entry]));
}

function xcodeProcessName(entry) {
  return basename(String(entry?.name || '')).toLowerCase();
}

export function countBuildProcessUnits(processes = []) {
  const entries = Array.isArray(processes) ? processes : [];
  const heavyProcesses = entries.filter((entry) => (
    ['xcodebuild', 'xcbuild', 'xctest'].includes(xcodeProcessName(entry))
  ));
  const byPid = processRootMap(heavyProcesses);
  const groups = new Set();
  for (const entry of heavyProcesses) {
    const pgid = Number(entry.pgid || 0);
    if (pgid > 0) {
      groups.add(`pgid:${pgid}`);
      continue;
    }
    const rootPid = Number(entry.rootPid || processRootPid(Number(entry.pid || 0), byPid));
    groups.add(`root:${rootPid || Number(entry.pid || 0)}`);
  }
  return groups.size;
}
