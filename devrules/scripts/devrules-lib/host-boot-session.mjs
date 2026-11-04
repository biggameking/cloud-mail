import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

async function defaultRunCapture(command, args) {
  try {
    const { stdout } = await execFileAsync(command, args, {
      timeout: 10_000, maxBuffer: 1024 * 1024, windowsHide: true,
    });
    return { ok: true, stdout: String(stdout || '') };
  } catch {
    return { ok: false, stdout: '' };
  }
}

async function defaultReadText(filePath) {
  try { return await fs.readFile(filePath, 'utf8'); } catch { return ''; }
}

export async function inspectHostBootSession({
  platform = process.platform,
  runCapture = defaultRunCapture,
  readText = defaultReadText,
} = {}) {
  if (platform === 'linux') {
    const value = String(await readText('/proc/sys/kernel/random/boot_id')).trim();
    return value
      ? { available: true, bootId: `linux:${value}`, source: 'linux-boot-id' }
      : { available: false, bootId: '', source: 'linux-boot-id-unavailable' };
  }
  if (platform === 'win32') {
    const result = await runCapture('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      '(Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).LastBootUpTime.ToUniversalTime().ToString("O")',
    ]);
    const value = String(result?.stdout || '').trim();
    return result?.ok && value
      ? { available: true, bootId: `win32:${value}`, source: 'win32-last-boot-up-time' }
      : { available: false, bootId: '', source: 'win32-boot-session-unavailable' };
  }
  if (platform === 'darwin') {
    const result = await runCapture('sysctl', ['-n', 'kern.boottime']);
    const seconds = String(result?.stdout || '').match(/sec\s*=\s*(\d+)/)?.[1] || '';
    return result?.ok && seconds
      ? { available: true, bootId: `darwin:${seconds}`, source: 'darwin-kern-boottime' }
      : { available: false, bootId: '', source: 'darwin-boot-session-unavailable' };
  }
  return { available: false, bootId: '', source: 'unsupported-platform' };
}
