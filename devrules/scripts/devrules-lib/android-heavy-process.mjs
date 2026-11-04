import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';
import { nonEmpty, safeString, boundedError, errorText } from './android-heavy-contract.mjs';

const execFileAsync = promisify(execFile);

function commandInvocation({ command, args, cwd, nodePath = process.execPath }) {
  return {
    command: nodePath,
    args: [command, ...args],
    cwd,
  };
}

function shellBatchRequired(command, platform = process.platform) {
  return platform === 'win32' && /\.(?:bat|cmd)$/i.test(String(command || ''));
}

export function runCaptured(command, args, {
  cwd = process.cwd(),
  env = process.env,
  nodePath = process.execPath,
  timeoutMs = 60_000,
} = {}) {
  return execFileAsync(command, args, {
    cwd,
    env,
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  }).then(({ stdout, stderr }) => ({
    ok: true,
    code: 0,
    stdout: String(stdout || ''),
    stderr: String(stderr || ''),
    command: commandInvocation({ command, args, cwd, nodePath }),
  })).catch((error) => ({
    ok: false,
    code: Number.isInteger(error?.code) ? error.code : null,
    stdout: String(error?.stdout || ''),
    stderr: String(error?.stderr || ''),
    error: boundedError(errorText(error), 'command failed'),
    command: commandInvocation({ command, args, cwd, nodePath }),
  }));
}

/**
 * Execute the project command while preserving its exact exit result. The
 * command/argv are intentionally never copied into a result or error string.
 */
export function executeAndroidHeavyChild(command, {
  cwd = process.cwd(),
  env = process.env,
  platform = process.platform,
  spawnProcess = spawn,
  signalProcess = process,
  onSpawn,
} = {}) {
  if (!Array.isArray(command) || !nonEmpty(command[0])) {
    return Promise.resolve({ exitCode: null, signal: '', error: 'an executable is required' });
  }
  return new Promise((resolve) => {
    let child;
    let settled = false;
    let spawned = false;
    let closed = false;
    let terminationRequested = false;
    let executionError = '';
    let bindingPromise = Promise.resolve();
    const batch = shellBatchRequired(command[0], platform);
    const finish = (result) => {
      if (settled) return;
      settled = true;
      signalProcess.off?.('SIGINT', forwardInterrupt);
      signalProcess.off?.('SIGTERM', forwardTerminate);
      resolve(result);
    };
    const forward = (signal) => {
      try {
        if (child?.pid) child.kill(signal);
      } catch {
        // The close/error event remains authoritative if the child already exited.
      }
    };
    const forwardInterrupt = () => forward('SIGINT');
    const forwardTerminate = () => forward('SIGTERM');
    const stopAfterFailure = (error, fallback) => {
      executionError ||= boundedError(errorText(error), fallback);
      if (closed || terminationRequested) return;
      terminationRequested = true;
      forward('SIGTERM');
      // A requested signal is not exit evidence. Keep the caller's claims and
      // signal forwarding alive until close confirms the process has stopped.
    };
    try {
      child = spawnProcess(command[0], command.slice(1), {
        cwd: path.resolve(cwd),
        env: { ...env },
        stdio: 'inherit',
        windowsHide: true,
        shell: batch,
      });
    } catch (error) {
      finish({ exitCode: null, signal: '', error: boundedError(errorText(error), 'child process could not be started') });
      return;
    }
    signalProcess.on?.('SIGINT', forwardInterrupt);
    signalProcess.on?.('SIGTERM', forwardTerminate);
    child.once?.('spawn', () => {
      spawned = true;
      if (typeof onSpawn !== 'function') return;
      bindingPromise = Promise.resolve().then(() => onSpawn(child))
        .catch(error => stopAfterFailure(error, 'heavy process lease binding failed'));
    });
    child.once?.('error', (error) => {
      if (spawned) stopAfterFailure(error, 'child process failed');
      else finish({ exitCode: null, signal: '', error: boundedError(errorText(error), 'child process failed') });
    });
    child.once?.('close', (code, signal) => {
      closed = true;
      void bindingPromise.then(() => finish({
        exitCode: Number.isInteger(code) ? code : null,
        signal: safeString(signal),
        error: executionError,
      }));
    });
  });
}
