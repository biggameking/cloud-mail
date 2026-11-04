import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const MAX_TRANSCRIPT_BYTES = 32 * 1024 * 1024;

// Codex host adapter: discover rollout sessions and resume one headlessly for
// an operator check. It never reads credentials, never passes auth or approval
// flags, and reports `unavailable` instead of failing when the CLI or login is
// missing on this device.
export async function findCodexBinary({ homeDir = os.homedir(), env = process.env, probe } = {}) {
  if (typeof probe === 'function') return String(probe() || '');
  const candidates = [
    path.join(homeDir, '.local', 'bin', 'codex'),
    '/usr/local/bin/codex',
    '/usr/bin/codex',
  ];
  for (const candidate of candidates) {
    try {
      await fs.lstat(candidate);
      return candidate;
    } catch {
      // try the next candidate
    }
  }
  try {
    const { stdout } = await execFileAsync('which', ['codex'], { timeout: 5000, env });
    return String(stdout || '').trim();
  } catch {
    return '';
  }
}

export async function codexStatus({ homeDir = os.homedir(), probe, sessions } = {}) {
  const binary = await findCodexBinary({ homeDir, probe });
  const authPath = path.join(homeDir, '.codex', 'auth.json');
  const loggedIn = await fs.lstat(authPath).then((stat) => stat.isFile(), () => false);
  const discovered = sessions ?? await discoverCodexSessions({ homeDir }).then((items) => items.length, () => 0);
  return {
    host: 'codex',
    available: Boolean(binary),
    binary,
    loggedIn,
    ready: Boolean(binary) && loggedIn,
    sessions: discovered,
    reason: !binary ? 'codex-cli-not-installed' : !loggedIn ? 'codex-not-logged-in' : '',
  };
}

function messageText(payload) {
  if (!payload || typeof payload !== 'object') return '';
  if (typeof payload.message === 'string') return payload.message;
  if (payload.role !== 'user') return '';
  const content = payload.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((item) => (typeof item?.text === 'string' ? item.text : ''))
    .filter(Boolean)
    .join('\n');
}

function rowTimestamp(row) {
  const value = row?.timestamp || row?.payload?.timestamp || '';
  return Number.isFinite(Date.parse(value)) ? value : '';
}

export async function readCodexSession(sessionFile) {
  const resolved = path.resolve(sessionFile);
  const stat = await fs.stat(resolved).catch(() => null);
  if (!stat?.isFile() || stat.size > MAX_TRANSCRIPT_BYTES) return null;
  const text = await fs.readFile(resolved, 'utf8');
  let sessionId = '';
  let cwd = '';
  let lastUserAt = '';
  let lastAssistantAt = '';
  let messageCount = 0;
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    const payload = row?.payload || {};
    if (row.type === 'session_meta') {
      sessionId = String(payload.id || sessionId);
      cwd = String(payload.cwd || cwd);
      continue;
    }
    if (row.type === 'response_item') {
      if (payload.role === 'user' && messageText(payload)) {
        const at = rowTimestamp(row);
        if (at && (!lastUserAt || Date.parse(at) > Date.parse(lastUserAt))) lastUserAt = at;
      } else if (payload.role === 'assistant') {
        const at = rowTimestamp(row);
        if (at && (!lastAssistantAt || Date.parse(at) > Date.parse(lastAssistantAt))) lastAssistantAt = at;
      }
      messageCount += 1;
      continue;
    }
    if (row.type === 'event_msg' && payload.type === 'user_message' && typeof payload.message === 'string') {
      const at = rowTimestamp(row);
      if (at && (!lastUserAt || Date.parse(at) > Date.parse(lastUserAt))) lastUserAt = at;
    }
  }
  if (!sessionId) return null;
  return {
    host: 'codex',
    sessionFile: resolved,
    sessionId,
    cwd,
    lastUserAt,
    lastAssistantAt,
    messageCount,
    mtimeMs: stat.mtimeMs,
  };
}

async function walk(dir, out, maxFiles) {
  let entries = [];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length >= maxFiles) return;
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(target, out, maxFiles);
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) out.push(target);
  }
}

export async function discoverCodexSessions({ homeDir = os.homedir(), maxFiles = 100 } = {}) {
  const root = path.join(homeDir, '.codex', 'sessions');
  const files = [];
  await walk(root, files, maxFiles);
  const sessions = [];
  for (const file of files) {
    const session = await readCodexSession(file).catch(() => null);
    if (session) sessions.push(session);
  }
  return sessions.sort((left, right) => right.mtimeMs - left.mtimeMs);
}

export function codexResumeArgv({ binary = 'codex', sessionId }) {
  if (!sessionId) throw new Error('codex resume requires a session id');
  // The prompt travels on stdin ('-'): it never lands in argv or the process
  // list, and no approval or auth flag is ever passed.
  return [binary, ['exec', 'resume', sessionId, '-']];
}

export async function resumeCodexOperatorCheck({
  binary = 'codex',
  sessionId,
  cwd = process.cwd(),
  prompt,
  timeoutMs = 600_000,
  spawnProcess = spawn,
} = {}) {
  if (!prompt) throw new Error('codex operator check requires a prompt');
  const [command, args] = codexResumeArgv({ binary, sessionId });
  return new Promise((resolve) => {
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    let child;
    try {
      child = spawnProcess(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
    } catch (error) {
      finish({ status: 'failed', reason: error instanceof Error ? error.message : String(error) });
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // bounded result still resolves
      }
      finish({ status: 'aborted', reason: 'timeout' });
    }, Math.max(1000, timeoutMs));
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout = `${stdout}${chunk.toString('utf8')}`.slice(0, 8000);
    });
    child.stderr?.on('data', (chunk) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(0, 8000);
    });
    child.once('error', (error) => finish({ status: 'failed', reason: error instanceof Error ? error.message : String(error) }));
    child.once('close', (code) => {
      if (code === 0) finish({ status: 'ok', stdout: stdout.trim(), stderr: stderr.trim() });
      else finish({ status: 'failed', reason: `exit-${code ?? 'null'}`, stderr: stderr.trim().slice(0, 300) });
    });
    try {
      child.stdin?.end(prompt);
    } catch (error) {
      finish({ status: 'failed', reason: error instanceof Error ? error.message : String(error) });
    }
  });
}
