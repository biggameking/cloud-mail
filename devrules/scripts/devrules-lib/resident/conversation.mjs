import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { atomicWriteFile } from '../safe-files.mjs';

const execFileAsync = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));
// scripts/devrules-lib/resident/ -> repository root
const REPO_ROOT = path.resolve(HERE, '..', '..', '..');

export const CONVERSATION_UNITS = ['tmux.service', 'pi-supervisor.service'];

function defaultRun(command, args) {
  return execFileAsync(command, args, { encoding: 'utf8', timeout: 30_000 }).then(
    (result) => ({ ok: true, stdout: String(result.stdout || ''), stderr: '' }),
    (error) => ({ ok: false, stdout: String(error?.stdout || ''), stderr: String(error?.stderr || error?.message || error) }),
  );
}

export function conversationPaths({ homeDir = os.homedir() } = {}) {
  const binDir = path.join(homeDir, '.local', 'bin');
  const configDir = path.join(homeDir, '.config', 'devrules');
  const unitDir = path.join(homeDir, '.config', 'systemd', 'user');
  return {
    homeDir,
    binDir,
    configDir,
    unitDir,
    wrapperPath: path.join(binDir, 'pi'),
    piwPath: path.join(binDir, 'piw'),
    piwServerPath: path.join(binDir, 'piw-server'),
    supervisorScriptPath: path.join(configDir, 'pi-supervisor.sh'),
    supervisorUnitPath: path.join(unitDir, 'pi-supervisor.service'),
    tmuxUnitPath: path.join(unitDir, 'tmux.service'),
  };
}

function supervisorUnit(paths) {
  return `[Unit]
Description=Keep the interactive Pi conversation alive (tmux + auto --continue)
After=default.target

[Service]
Type=simple
ExecStart=/bin/bash ${paths.supervisorScriptPath}
Restart=always
RestartSec=5
Environment=PI_SUPERVISOR_INTERVAL=15

[Install]
WantedBy=default.target
`;
}

function tmuxUnit(paths) {
  return `[Unit]
Description=tmux server for the persistent pi session (SSH-independent)
After=default.target

[Service]
Type=oneshot
RemainAfterExit=yes
Environment=LANG=C.UTF-8
Environment=SHELL=/bin/bash
ExecStart=${paths.piwServerPath}
ExecStop=/usr/bin/tmux kill-server

[Install]
WantedBy=default.target
`;
}

// The scripts live in the repository, so a fresh device installs exactly the
// versions it was shipped with instead of a hand-maintained copy.
export function conversationArtifacts(paths) {
  return [
    { id: 'wrapper', path: paths.wrapperPath, source: path.join(REPO_ROOT, 'scripts', 'pi-tmux-wrapper.sh'), mode: 0o700 },
    { id: 'piw', path: paths.piwPath, source: path.join(REPO_ROOT, 'scripts', 'piw'), mode: 0o700 },
    { id: 'piw-server', path: paths.piwServerPath, source: path.join(REPO_ROOT, 'scripts', 'piw-server'), mode: 0o700 },
    { id: 'supervisor-script', path: paths.supervisorScriptPath, source: path.join(REPO_ROOT, 'scripts', 'resident-pi-supervisor.sh'), mode: 0o700 },
    { id: 'supervisor-unit', path: paths.supervisorUnitPath, content: supervisorUnit(paths), mode: 0o600 },
    { id: 'tmux-unit', path: paths.tmuxUnitPath, content: tmuxUnit(paths), mode: 0o600 },
  ];
}

async function readIfExists(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

export async function ensureConversation({
  homeDir = os.homedir(),
  platform = process.platform,
  apply = false,
  runCapture = defaultRun,
  userName = os.userInfo().username,
} = {}) {
  if (platform !== 'linux') {
    return { command: 'ensure-conversation', status: 'unsupported', applied: false, reason: `platform-not-supported: ${platform}`, actions: [] };
  }
  const paths = conversationPaths({ homeDir });
  const artifacts = conversationArtifacts(paths);
  const actions = [];
  const missingSource = [];
  const identical = [];
  const conflicting = [];

  for (const artifact of artifacts) {
    let content = artifact.content ?? null;
    if (content === null) {
      content = await readIfExists(artifact.source);
      if (content === null) {
        missingSource.push(artifact.source);
        continue;
      }
    }
    const current = await readIfExists(artifact.path);
    if (current === content) {
      identical.push(artifact.id);
      continue;
    }
    // Never clobber a device-specific unit that already exists with different
    // content (for example one carrying proxy environment variables).
    if (current !== null && artifact.id.endsWith('-unit')) {
      conflicting.push({ id: artifact.id, path: artifact.path });
      continue;
    }
    actions.push({ kind: 'write', id: artifact.id, path: artifact.path, mode: artifact.mode, content });
  }

  const plan = {
    command: 'ensure-conversation',
    status: apply ? 'applied' : 'dry-run',
    applied: false,
    paths,
    actions: actions.map(({ kind, id, path: filePath, mode }) => ({ kind, id, path: filePath, mode })),
    identical,
    conflicting,
  };
  if (missingSource.length > 0) {
    return { ...plan, status: 'blocked', reason: `installation sources are unavailable: ${missingSource.join(', ')}` };
  }
  if (!apply) return { ...plan, requiresApply: true, changed: actions.length > 0 };

  await fs.mkdir(paths.binDir, { recursive: true });
  await fs.mkdir(paths.configDir, { recursive: true });
  await fs.mkdir(paths.unitDir, { recursive: true });
  for (const artifact of actions) {
    await atomicWriteFile(artifact.path, artifact.content, { mode: artifact.mode });
  }

  const run = runCapture;
  const reloaded = await run('systemctl', ['--user', 'daemon-reload']);
  const enabled = reloaded.ok
    ? await run('systemctl', ['--user', 'enable', '--now', ...CONVERSATION_UNITS])
    : { ok: false, stderr: reloaded.stderr };
  const lingerShow = await run('loginctl', ['show-user', userName, '-p', 'Linger']);
  const lingerOn = /Linger=yes/.test(lingerShow.stdout || '');
  const linger = lingerOn ? { ok: true, stdout: lingerShow.stdout } : await run('loginctl', ['enable-linger', userName]);

  const checks = [];
  for (const artifact of artifacts) {
    const exists = await readIfExists(artifact.path);
    checks.push({ id: `file:${artifact.id}`, ok: exists !== null, detail: exists === null ? `missing ${artifact.path}` : 'present' });
  }
  for (const unit of CONVERSATION_UNITS) {
    const active = await run('systemctl', ['--user', 'is-active', '--quiet', unit]);
    checks.push({ id: `active:${unit}`, ok: active.ok, detail: active.ok ? 'active' : (active.stderr || 'not active') });
  }
  checks.push({ id: 'linger', ok: lingerOn || linger.ok, detail: lingerOn ? 'already enabled' : (linger.ok ? 'enabled now' : (linger.stderr || 'not enabled')) });
  const wrapperFirst = await run('bash', ['-lc', 'command -v pi']);
  checks.push({
    id: 'path:pi',
    ok: true,
    detail: String(wrapperFirst.stdout || '').trim() || '(unresolved in a login shell)',
  });

  const ready = checks.every((check) => check.ok);
  return { ...plan, status: ready ? 'pass' : 'degraded', applied: true, changed: actions.length > 0, ready, checks, enabled: enabled.ok, linger: lingerOn || linger.ok };
}
