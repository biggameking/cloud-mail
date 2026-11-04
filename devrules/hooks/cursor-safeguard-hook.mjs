#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  evaluateCursorBeforeMcp,
  evaluateCursorBeforeRead,
  evaluateCursorBeforeShell,
} from './cursor-safeguard-adapter.mjs';
import { buildGateGuard, evaluateRecoveryTool } from './pi-gate-guard.mjs';
import { isSensitivePath } from './safeguard-sensitive-paths.mjs';

function pathExists(target) {
  try {
    fs.accessSync(target);
    return true;
  } catch {
    return false;
  }
}

function findGitRoot(start) {
  let current = path.resolve(start || process.cwd());
  while (true) {
    if (pathExists(path.join(current, '.git'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return '';
    current = parent;
  }
}

// Same source-root test the Codex pre-tool gate uses (devrulesDir(root) === root).
function isDevrulesSourceRoot(root) {
  return Boolean(root)
    && !pathExists(path.join(root, 'devrules', 'always-readme.md'))
    && pathExists(path.join(root, 'always-readme.md'))
    && pathExists(path.join(root, 'hooks', 'hooks.json'));
}

// The installed compiled gate registry is a sibling of this hook. As on Codex,
// an unavailable registry fails closed rather than silently dropping the gates.
export function loadCursorGateGuard(cwd, registryUrl = new URL('./gate-registry.json', import.meta.url)) {
  let registry = null;
  try { registry = JSON.parse(fs.readFileSync(registryUrl, 'utf8')); } catch { /* bounded recovery remains available */ }
  const repoRoot = findGitRoot(cwd);
  const guard = buildGateGuard(registry, { isSourceRoot: isDevrulesSourceRoot(repoRoot), repoRoot });
  return { guard, repoRoot };
}


function readStdin(timeoutMs = 8000) {
  return new Promise((resolve) => {
    const chunks = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try { process.stdin.pause(); } catch { /* ignore */ }
      try { process.stdin.removeAllListeners('data'); } catch { /* ignore */ }
      try { process.stdin.removeAllListeners('end'); } catch { /* ignore */ }
      try { process.stdin.unref(); } catch { /* ignore */ }
      resolve(Buffer.concat(chunks).toString('utf8'));
    };
    const timer = setTimeout(finish, timeoutMs);
    const tryComplete = () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) return;
      try {
        JSON.parse(text);
        clearTimeout(timer);
        finish();
      } catch {
        // Keep reading until timeout or end.
      }
    };
    process.stdin.on('data', (chunk) => {
      chunks.push(Buffer.from(chunk));
      tryComplete();
    });
    process.stdin.on('end', () => {
      clearTimeout(timer);
      finish();
    });
    if (process.stdin.readableEnded) {
      clearTimeout(timer);
      finish();
    } else {
      process.stdin.resume();
    }
  });
}

function denyClosed(mode) {
  return {
    permission: 'deny',
    user_message: 'DevRules Safeguard failed closed before a protected Cursor action.',
    agent_message: `Safeguard ${mode} preflight could not be evaluated. Repair the installed adapter and retry; do not bypass it with another tool.`,
  };
}

function allowOrdinary() {
  return { permission: 'allow' };
}

export function cursorReadPathFromRaw(raw) {
  const match = /"(?:file_path|path)"\s*:\s*"((?:\\.|[^"\\])*)"/.exec(String(raw || ''));
  if (!match) return '';
  try {
    return JSON.parse(`"${match[1]}"`);
  } catch {
    return match[1];
  }
}

function ordinaryReadPath(payload, raw = '') {
  const fromPayload = String(payload?.file_path || payload?.path || '');
  if (fromPayload) return fromPayload;
  return cursorReadPathFromRaw(raw);
}

function allowOrdinaryRead(payload, raw = '') {
  const filePath = ordinaryReadPath(payload, raw);
  return Boolean(filePath) && !isSensitivePath(filePath);
}

export function runCursorSafeguardHook(mode, payload, options = {}) {
  try {
    if (mode === 'before-shell') {
      if (options.beforeShell) return options.beforeShell(payload, options);
      const gate = options.gateGuard === undefined ? loadCursorGateGuard(payload?.cwd) : null;
      return evaluateCursorBeforeShell(payload, gate
        ? { ...options, gateGuard: gate.guard, repoRoot: options.repoRoot || gate.repoRoot }
        : options);
    }
    if (mode === 'before-read') return (options.beforeRead || evaluateCursorBeforeRead)(payload, options);
    if (mode === 'before-mcp') return (options.beforeMcp || evaluateCursorBeforeMcp)(payload, options);
    return denyClosed('unknown-mode');
  } catch {
    if (mode === 'before-read' && allowOrdinaryRead(payload)) return allowOrdinary();
    if (mode === 'before-shell') {
      const hit = evaluateRecoveryTool('bash', payload, { cwd: payload?.cwd, repoRoot: options.repoRoot || findGitRoot(payload?.cwd), host: 'cursor' });
      if (hit?.mode !== 'enforce') return allowOrdinary();
    }
    return denyClosed(mode);
  }
}

function writeResult(result) {
  const text = `${JSON.stringify(result)}\n`;
  try { process.stdin.pause(); } catch { /* ignore */ }
  try { process.stdin.destroy(); } catch { /* ignore */ }
  const done = () => {
    try { process.exit(0); } catch { /* ignore */ }
  };
  if (!process.stdout.write(text, done)) process.stdout.once('drain', done);
  setTimeout(done, 200);
}

async function main() {
  const mode = String(process.argv[2] || '');
  const raw = (await readStdin()).trim();
  if (!raw) {
    writeResult(denyClosed(mode));
    return;
  }
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    if (mode === 'before-read' && allowOrdinaryRead({}, raw)) {
      writeResult(allowOrdinary());
      return;
    }
    writeResult(denyClosed(mode));
    return;
  }
  writeResult(runCursorSafeguardHook(mode, payload));
}

const CURRENT_FILE = fileURLToPath(import.meta.url);
const CLI_MODES = new Set(['before-shell', 'before-read', 'before-mcp']);

function sameResolvedPath(left, right) {
  const resolvedLeft = path.resolve(left);
  const resolvedRight = path.resolve(right);
  if (process.platform === 'win32') {
    return resolvedLeft.localeCompare(resolvedRight, undefined, { sensitivity: 'accent' }) === 0;
  }
  return resolvedLeft === resolvedRight;
}

function invokedDirectly() {
  if (CLI_MODES.has(String(process.argv[2] || ''))) return true;
  const argvPath = process.argv[1];
  if (!argvPath) return false;
  if (sameResolvedPath(argvPath, CURRENT_FILE)) return true;
  return path.basename(argvPath) === path.basename(CURRENT_FILE);
}

if (invokedDirectly()) {
  main().catch(() => writeResult(denyClosed(String(process.argv[2] || 'unknown'))));
}
