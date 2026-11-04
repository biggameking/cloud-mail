import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { admitCompanionInventory, nativeProcessStartMs } from './host-companion-identity.mjs';

const execFileAsync = promisify(execFile);

export function parsePosixEtime(text) {
  const match = String(text || '').trim().match(/^(?:(\d+)-)?(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/);
  if (!match) return NaN;
  const days = Number(match[1] || 0), hours = Number(match[2] || 0), minutes = Number(match[3]), seconds = Number(match[4]);
  if (minutes >= 60 || seconds >= 60 || (match[1] !== undefined && (match[2] === undefined || hours >= 24))) return NaN;
  const result = days * 86400 + hours * 3600 + minutes * 60 + seconds;
  return Number.isFinite(result) ? result : NaN;
}

function parsePosixInventory(stdout) {
  const entries = [];
  for (const line of String(stdout || '').split('\n').filter(line => line.trim())) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s+(.+)$/);
    if (!match) throw new Error('unparseable process row; parent absence cannot be proven');
    const ageSeconds = parsePosixEtime(match[3]);
    const startTime = match[4].replace(/\s+/g, ' ');
    if (!Number.isFinite(ageSeconds) || !Number.isFinite(nativeProcessStartMs(startTime))) throw new Error('invalid native process time');
    entries.push({ pid: Number(match[1]), ppid: Number(match[2]), name: match[5].split(/\s+/)[0],
      args: match[5], ageSeconds, startTime });
  }
  return entries;
}

function parseWindowsInventory(stdout, nowMs) {
  const parsed = JSON.parse(stdout || '[]');
  const entries = Array.isArray(parsed) ? parsed : [parsed];
  return entries.map(item => {
    if (!item || typeof item !== 'object') throw new Error('invalid Windows process row');
    const startTime = typeof item.CreationDate === 'string' ? item.CreationDate : '';
    const created = nativeProcessStartMs(startTime);
    return { pid: item.ProcessId, ppid: item.ParentProcessId, name: item.Name,
      args: typeof item.CommandLine === 'string' ? item.CommandLine : '', startTime,
      ageSeconds: Number.isFinite(created) && created <= nowMs ? (nowMs - created) / 1000 : NaN };
  });
}

async function defaultRunCapture(command, args) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 8 * 1024 * 1024,
      timeout: 30_000, killSignal: 'SIGTERM', windowsHide: true,
    });
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (error) {
    return { ok: false, stderr: String(error.stderr || error.message || error) };
  }
}

export async function inspectHostCompanionInventory({ platform = process.platform, runCapture = defaultRunCapture, nowMs = Date.now() } = {}) {
  let result;
  try {
    result = platform === 'win32' ? await runCapture('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,CreationDate | ConvertTo-Json -Compress',
    ]) : await runCapture('ps', ['-axo', 'pid=,ppid=,etime=,lstart=,args=']);
  } catch (error) { result = { ok: false, stderr: error.message }; }
  if (!result?.ok) return { available: false, error: String(result?.stderr || 'process inventory unavailable'), processes: [] };
  try {
    const processes = platform === 'win32' ? parseWindowsInventory(result.stdout, nowMs) : parsePosixInventory(result.stdout);
    const admitted = admitCompanionInventory({ available: true, processes });
    if (!admitted.safe) throw new Error(admitted.detail);
    return { available: true, error: '', processes };
  } catch (error) { return { available: false, error: `process inventory parse failed: ${error.message}`, processes: [] }; }
}
