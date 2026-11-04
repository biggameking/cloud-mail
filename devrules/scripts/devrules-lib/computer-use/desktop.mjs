// macOS desktop control: Accessibility tree snapshots, AX actions, and CGEvent input
// through a locally compiled helper. Screenshots use the system `screencapture`.

import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { DESKTOP_DENIED_APPS, LIMITS, boundedInteger, fail, okResult, requiredString } from './contract.mjs';
import { DESKTOP_HELPER_SOURCE, DESKTOP_HELPER_VERSION } from './desktop-helper-source.mjs';

const execFileAsync = promisify(execFile);

function cacheRoot(env) {
  const base = env.XDG_CACHE_HOME || path.join(os.homedir(), 'Library', 'Caches');
  return path.join(base, 'devrules', 'computer-use');
}

function stateFile(env) {
  const base = env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  return path.join(base, 'devrules', 'computer-use', 'desktop', 'last-snapshot.json');
}

function assertMacOS(platform) {
  if (platform !== 'darwin') fail('platform-unsupported', 'Desktop control currently supports macOS only; use the browser lane or the host Agent computer-use tool elsewhere');
}

export async function ensureDesktopHelper({ env = process.env } = {}) {
  const digest = crypto.createHash('sha256').update(DESKTOP_HELPER_SOURCE).digest('hex').slice(0, 16);
  const directory = cacheRoot(env);
  const binary = path.join(directory, `desktop-helper-v${DESKTOP_HELPER_VERSION}-${digest}`);
  try {
    await fs.access(binary);
    return binary;
  } catch { /* compile below */ }
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  // Concurrent cold starts must not rewrite a source being read by swiftc.
  const buildDirectory = await fs.mkdtemp(`${binary}-build-`);
  const source = path.join(buildDirectory, 'helper.swift');
  const temporary = path.join(buildDirectory, 'helper');
  try {
    await fs.writeFile(source, DESKTOP_HELPER_SOURCE, { mode: 0o600 });
    await execFileAsync('xcrun', ['swiftc', '-O', '-swift-version', '5', '-o', temporary, source], { timeout: 180_000 });
    await fs.rename(temporary, binary);
  } catch (error) {
    fail('helper-build-failed', `Desktop helper compilation failed: ${String(error.stderr || error.message).split('\n')[0]}`);
  } finally {
    await fs.rm(buildDirectory, { recursive: true, force: true });
  }
  return binary;
}

async function helper(args, { env }) {
  const binary = await ensureDesktopHelper({ env });
  let stdout;
  try {
    ({ stdout } = await execFileAsync(binary, [...args, '--deny', DESKTOP_DENIED_APPS.join(',')], { timeout: 30_000, maxBuffer: 8 * 1024 * 1024 }));
  } catch (error) {
    stdout = error.stdout;
    if (!stdout) fail('helper-failed', String(error.stderr || error.message).split('\n')[0]);
  }
  const result = JSON.parse(stdout);
  if (result.status === 'error') fail(result.code, result.message);
  delete result.status;
  return result;
}

async function rememberSnapshot(env, snapshot) {
  const file = stateFile(env);
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const refs = Object.fromEntries(snapshot.elements.map(({ ref, role, name }) => [ref, { role, name }]));
  await fs.writeFile(file, JSON.stringify({ pid: snapshot.app.pid, refs }), { mode: 0o600 });
}

async function expectedIdentity(env, ref) {
  const saved = JSON.parse(await fs.readFile(stateFile(env), 'utf8').catch(() => '{}'));
  const identity = saved.refs?.[ref];
  if (!identity) fail('unknown-ref', `Element ${ref} is not in the latest desktop snapshot; take a new snapshot`);
  return { pid: saved.pid, ...identity };
}

async function targetArgs(env, options) {
  const ref = requiredString(options.ref, 'ref', 200);
  const identity = await expectedIdentity(env, ref);
  const args = ['--app', String(options.app || identity.pid), '--ref', ref, '--expect-role', identity.role];
  if (identity.name) args.push('--expect-name', identity.name);
  return args;
}

async function screenshot(env, options) {
  const file = options.path ? path.resolve(options.path)
    : path.join(path.dirname(stateFile(env)), 'screenshots', `${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
  // Preflight instead of letting screencapture raise an unbounded privacy prompt.
  const { screenRecording } = await helper(['status'], { env });
  if (!screenRecording) fail('screen-recording-permission', 'Grant Screen Recording to the host application running this Agent (run desktop status --prompt once)');
  await fs.mkdir(path.dirname(file), { recursive: true });
  const args = ['-x', '-o', '-t', 'png'];
  if (options.app) {
    const { windows } = await helper(['windows', '--app', String(options.app)], { env });
    if (!windows.length) fail('no-window', `${options.app} has no on-screen window`);
    args.push('-l', String(windows[0].id));
  }
  try {
    await execFileAsync('screencapture', [...args, file], { timeout: 20_000 });
    await fs.access(file);
  } catch {
    fail('screen-recording-permission', 'Screen capture failed; grant Screen Recording to the host application running this Agent');
  }
  return file;
}

export async function runDesktopOperation(operation, options = {}, { env = process.env, platform = process.platform } = {}) {
  assertMacOS(platform);
  switch (operation) {
    case 'status':
      return okResult(operation, await helper(['status', ...(options.prompt ? ['--prompt'] : [])], { env }));
    case 'apps':
      return okResult(operation, await helper(['apps'], { env }));
    case 'focus':
      return okResult(operation, await helper(['focus', '--app', requiredString(String(options.app || ''), 'app', 200)], { env }));
    case 'snapshot': {
      const maxElements = boundedInteger(options.maxElements, { name: 'maxElements', min: 1, max: LIMITS.maxSnapshotElements, fallback: LIMITS.defaultSnapshotElements });
      const args = ['snapshot', '--max', String(maxElements)];
      if (options.app) args.push('--app', String(options.app));
      if (options.includeText) args.push('--include-text');
      if (options.menus) args.push('--menus');
      const result = await helper(args, { env });
      await rememberSnapshot(env, result);
      return okResult(operation, result);
    }
    case 'press':
      return okResult(operation, await helper(['press', ...(await targetArgs(env, options))], { env }));
    case 'set-value': {
      const text = String(options.text ?? '');
      if (text.length > LIMITS.maxTypeChars) fail('invalid-argument', `text exceeds ${LIMITS.maxTypeChars} characters`);
      return okResult(operation, await helper(['set-value', ...(await targetArgs(env, options)), '--text', text], { env }));
    }
    case 'click': {
      const x = boundedInteger(options.x, { name: 'x', min: -20_000, max: 20_000 });
      const y = boundedInteger(options.y, { name: 'y', min: -20_000, max: 20_000 });
      if (x === undefined || y === undefined) fail('invalid-argument', 'desktop click needs x and y (use press for snapshot refs)');
      const args = ['click', '--x', String(x), '--y', String(y), '--count', options.double ? '2' : '1'];
      if (options.button === 'right') args.push('--button', 'right');
      return okResult(operation, await helper(args, { env }));
    }
    case 'type': {
      const text = requiredString(String(options.text ?? ''), 'text', LIMITS.maxTypeChars);
      return okResult(operation, await helper(['type', '--text', text], { env }));
    }
    case 'key':
      return okResult(operation, await helper(['key', '--combo', requiredString(options.key, 'key', 64)], { env }));
    case 'scroll': {
      const amount = boundedInteger(options.amount, { name: 'amount', min: 1, max: 20_000, fallback: 400 });
      const args = ['scroll', '--dy', String(options.direction === 'up' ? amount : -amount)];
      if (options.x !== undefined && options.y !== undefined) args.push('--x', String(options.x), '--y', String(options.y));
      return okResult(operation, await helper(args, { env }));
    }
    case 'screenshot':
      return okResult(operation, { path: await screenshot(env, options) });
    default:
      fail('invalid-operation', `Unknown desktop operation: ${operation}`);
  }
}

// Structured backend used by the fast goal loop; it is bound to one application.
export function createDesktopGoalBackend(options = {}, { env = process.env, platform = process.platform } = {}) {
  const app = requiredString(String(options.app || ''), 'app', 200);
  const run = (operation, extra = {}) => runDesktopOperation(operation, { app, ...extra }, { env, platform });
  return {
    kind: 'desktop',
    async start() { await run('focus'); },
    async observe() {
      const result = await run('snapshot', { includeText: true, maxElements: LIMITS.maxDecisionTargets * 2 });
      const text = result.elements.filter((entry) => entry.kind === 'text').map((entry) => entry.value || entry.name).join('\n').slice(0, 2_000);
      return {
        location: `${result.app.name}${result.windows[0]?.title ? ` — ${result.windows[0].title}` : ''}`,
        title: result.windows[0]?.title || result.app.name,
        text,
        elements: result.elements.filter((entry) => entry.kind !== 'text' && !entry.disabled)
          .slice(0, LIMITS.maxDecisionTargets)
          .map(({ ref, role, kind, name, value }) => ({ ref, role, kind, name, value })),
      };
    },
    async act(action) {
      if (action.operation === 'CLICK') return run('press', { ref: action.ref });
      if (action.operation === 'TYPE_TEXT') return run('set-value', { ref: action.ref, text: action.text });
      if (action.operation === 'PRESS_ENTER') return run('key', { key: 'return' });
      if (action.operation === 'SCROLL_DOWN' || action.operation === 'SCROLL_UP') {
        return run('scroll', { direction: action.operation === 'SCROLL_UP' ? 'up' : 'down' });
      }
      if (action.operation === 'WAIT') return new Promise((resolve) => setTimeout(resolve, 800));
      fail('invalid-operation', `Unsupported desktop goal action: ${action.operation}`);
    },
  };
}
