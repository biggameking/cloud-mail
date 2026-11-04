import { spawn } from 'node:child_process';

const PROCESS_GROUP_GRACE_MS = 250;

function groupExists(child) {
  if (process.platform === 'win32' || !child.pid) return false;
  try {
    process.kill(-child.pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    // Signal zero is only an existence probe: EPERM does not prove absence.
    // Real TERM/KILL permission errors still propagate from signalOwnedProcess.
    if (error.code === 'EPERM') return true;
    throw error;
  }
}

function signalOwnedProcess(child, signal) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    if (child.exitCode === null && child.signalCode === null) child.kill(signal);
    return;
  }
  try { process.kill(-child.pid, signal); }
  catch (error) { if (error.code !== 'ESRCH') throw error; }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function settleOwnedGroup(child, failed) {
  if (!groupExists(child)) return;
  if (!failed) await delay(PROCESS_GROUP_GRACE_MS);
  if (!groupExists(child)) return;
  signalOwnedProcess(child, 'SIGTERM');
  await delay(PROCESS_GROUP_GRACE_MS);
  if (!groupExists(child)) return;
  signalOwnedProcess(child, 'SIGKILL');
  await delay(PROCESS_GROUP_GRACE_MS);
}

// Git-only transport. Callers own environment policy, text/binary decoding and
// public error contracts; this owner settles the invocation and its streams.
export function captureGitProcess(repoPath, args, options) {
  return new Promise((resolve) => {
    const child = spawn('git', ['-c', 'advice.graftFileDeprecated=false', '-C', repoPath, ...args], {
      env: options.env,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: [options.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    const stdout = [];
    const stderr = [];
    let error = null;
    let cleanup;
    let killTimer;

    const signal = (value) => {
      try { signalOwnedProcess(child, value); }
      catch (failure) { error ||= failure; }
    };
    const stop = (failure) => {
      error ||= failure;
      signal('SIGTERM');
      // This timer must run even if the process ignores TERM and never exits.
      killTimer ??= setTimeout(() => signal('SIGKILL'), PROCESS_GROUP_GRACE_MS);
    };
    const deadline = setTimeout(() => {
      stop(Object.assign(new Error(`git timed out after ${options.timeout}ms`), { code: 'ETIMEDOUT' }));
    }, options.timeout);
    const beginCleanup = () => {
      clearTimeout(deadline);
      cleanup ??= settleOwnedGroup(child, Boolean(error)).catch((failure) => { error ||= failure; });
      return cleanup;
    };
    const collect = (stream, chunks, name) => {
      let length = 0;
      stream.on('data', (chunk) => {
        const remaining = (options.maxBuffer ?? Infinity) - length;
        if (remaining > 0) chunks.push(chunk.subarray(0, remaining));
        length += chunk.length;
        if (chunk.length > remaining) {
          stop(Object.assign(new RangeError(`${name} maxBuffer length exceeded`), {
            code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
          }));
        }
      });
      stream.on('error', stop);
    };
    collect(child.stdout, stdout, 'stdout');
    collect(child.stderr, stderr, 'stderr');
    // An exited parent can leave inherited pipes open in a descendant. Start
    // cleanup on exit, before waiting for close to finish draining the streams.
    child.once('exit', beginCleanup);
    child.once('error', (failure) => { error ||= failure; beginCleanup(); });
    child.once('close', async (code, signalName) => {
      await beginCleanup();
      clearTimeout(killTimer);
      resolve({ stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr), code, signal: signalName, error });
    });
    if (child.stdin) {
      child.stdin.on('error', stop);
      child.stdin.end(options.input);
    }
  });
}
