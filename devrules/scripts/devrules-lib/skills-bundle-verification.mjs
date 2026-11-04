import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { runGit } from './git-repository.mjs';

const execFileAsync = promisify(execFile);
const OUTPUT_TAIL = 600;

// The devrules policy, not the bundle, declares which checks an upstream
// authority commit must pass before a device fast-forwards to it, so a commit
// cannot switch off its own verification.
export function normalizeUpstreamVerification(value) {
  if (value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('upstreamVerification must be an object');
  const { commands, timeoutMs } = value;
  if (!Array.isArray(commands) || commands.length === 0 || commands.length > 8) {
    throw new Error('upstreamVerification.commands must list 1-8 argv arrays');
  }
  for (const argv of commands) {
    if (!Array.isArray(argv) || argv.length === 0 || argv.some((part) => typeof part !== 'string' || !part || /[\0\n]/.test(part))) {
      throw new Error('upstreamVerification.commands entries must be non-empty string argv arrays');
    }
  }
  const timeout = timeoutMs === undefined ? 120_000 : Number(timeoutMs);
  if (!Number.isSafeInteger(timeout) || timeout < 1_000 || timeout > 600_000) {
    throw new Error('upstreamVerification.timeoutMs must be 1000-600000');
  }
  return { commands: commands.map((argv) => [...argv]), timeoutMs: timeout };
}

const tail = (text) => String(text || '').trim().slice(-OUTPUT_TAIL);

// Run the declared checks against the exact upstream commit in a disposable
// detached worktree. `unavailable` means the tool is missing on this device;
// only a check that actually ran and failed rejects the commit.
export async function verifyUpstreamBundle(repo, commit, verification) {
  if (!verification) return { status: 'not-configured', commit, results: [] };
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-bundle-verify-'));
  const tree = path.join(temp, 'tree');
  const added = await runGit(repo, ['worktree', 'add', '--detach', '--quiet', tree, commit], { allowFailure: true });
  if (!added.ok) {
    await fs.rm(temp, { recursive: true, force: true });
    return { status: 'unavailable', commit, results: [], reason: `verification worktree failed: ${tail(added.stderr)}` };
  }
  const results = [];
  try {
    for (const argv of verification.commands) {
      const command = argv.join(' ');
      try {
        const { stdout } = await execFileAsync(argv[0], argv.slice(1), {
          cwd: tree,
          timeout: verification.timeoutMs,
          maxBuffer: 8 * 1024 * 1024,
          env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
        });
        results.push({ command, status: 'pass', output: tail(stdout) });
      } catch (error) {
        if (error?.code === 'ENOENT') {
          results.push({ command, status: 'unavailable', output: `${argv[0]} is not installed` });
          return { status: 'unavailable', commit, results };
        }
        results.push({ command, status: 'fail', exitCode: typeof error?.code === 'number' ? error.code : null,
          output: tail(`${error?.stdout || ''}\n${error?.stderr || error?.message || ''}`) });
        return { status: 'fail', commit, results };
      }
    }
    return { status: 'pass', commit, results };
  } finally {
    await runGit(repo, ['worktree', 'remove', '--force', tree], { allowFailure: true });
    await runGit(repo, ['worktree', 'prune'], { allowFailure: true });
    await fs.rm(temp, { recursive: true, force: true });
  }
}
