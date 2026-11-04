import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';

import { atomicWriteFile } from '../safe-files.mjs';

export const AGENTS_RECORD_TYPE = 'devrules-resident-agents';
const AGENTS_SCHEMA_VERSION = 1;

// Device-local defaults for the Hermes app on this Olares host. Nothing here
// carries credentials: hermes send reuses the platform credentials that the
// Hermes gateway already owns, and the resident only invokes it.
export const DEFAULT_HERMES_AGENT = Object.freeze({
  kind: 'hermes',
  kubectl: '/usr/local/bin/kubectl',
  namespace: 'hermesagent-jojonass',
  workload: 'deploy/hermesagent',
  container: 'hermesagent',
  binary: '/opt/hermes/.venv/bin/hermes',
  target: '',
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function bounded(value, label, maxLength = 500) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new Error(`${label} must be a string`);
  const text = value.trim();
  if (text.length > maxLength) throw new Error(`${label} exceeds ${maxLength} characters`);
  return text;
}

export function defaultAgents() {
  return {
    schemaVersion: AGENTS_SCHEMA_VERSION,
    recordType: AGENTS_RECORD_TYPE,
    agents: { hermes: { ...DEFAULT_HERMES_AGENT } },
    notify: { enabled: true, agent: 'hermes' },
  };
}

export function normalizeAgents(raw) {
  const fallback = defaultAgents();
  if (!isPlainObject(raw)) return fallback;
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== AGENTS_SCHEMA_VERSION) {
    throw new Error(`resident agents schemaVersion must be ${AGENTS_SCHEMA_VERSION}`);
  }
  const agents = {};
  for (const [name, value] of Object.entries(isPlainObject(raw.agents) ? raw.agents : {})) {
    if (!/^[a-z0-9][a-z0-9._-]{0,39}$/.test(name)) throw new Error(`invalid agent name: ${name}`);
    if (!isPlainObject(value)) throw new Error(`agent ${name} must be an object`);
    if (value.kind === 'hermes') {
      agents[name] = {
        kind: 'hermes',
        kubectl: bounded(value.kubectl, `${name}.kubectl`, 500) || DEFAULT_HERMES_AGENT.kubectl,
        namespace: bounded(value.namespace, `${name}.namespace`, 120) || DEFAULT_HERMES_AGENT.namespace,
        workload: bounded(value.workload, `${name}.workload`, 200) || DEFAULT_HERMES_AGENT.workload,
        container: bounded(value.container, `${name}.container`, 120) || DEFAULT_HERMES_AGENT.container,
        binary: bounded(value.binary, `${name}.binary`, 500) || DEFAULT_HERMES_AGENT.binary,
        target: bounded(value.target, `${name}.target`, 200),
      };
    } else if (value.kind === 'command') {
      const args = Array.isArray(value.args) ? value.args.map((item) => bounded(item, `${name}.args`, 300)).filter(Boolean) : [];
      if (args.length > 32) throw new Error(`${name}.args exceeds 32 entries`);
      agents[name] = {
        kind: 'command',
        command: bounded(value.command, `${name}.command`, 500),
        args,
        target: bounded(value.target, `${name}.target`, 200),
      };
      if (!agents[name].command) throw new Error(`agent ${name} requires a command`);
    } else {
      throw new Error(`agent ${name} has unsupported kind: ${String(value?.kind || '')}`);
    }
  }
  for (const [name, agent] of Object.entries(fallback.agents)) {
    if (!agents[name]) agents[name] = agent;
  }
  const notify = isPlainObject(raw.notify) ? raw.notify : {};
  const notifyAgent = bounded(notify.agent, 'notify.agent', 40) || fallback.notify.agent;
  return {
    schemaVersion: AGENTS_SCHEMA_VERSION,
    recordType: AGENTS_RECORD_TYPE,
    agents,
    notify: { enabled: notify.enabled !== false, agent: notifyAgent },
  };
}

export async function loadAgents(paths) {
  try {
    const raw = JSON.parse(await fs.readFile(paths.agentsPath, 'utf8'));
    return { agents: normalizeAgents(raw), exists: true, valid: true, error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') return { agents: defaultAgents(), exists: false, valid: true, error: '' };
    return { agents: defaultAgents(), exists: true, valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function saveAgents(paths, agents) {
  const normalized = normalizeAgents(agents);
  await atomicWriteFile(paths.agentsPath, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600 });
  return normalized;
}

export function agentArgv(agent, { subject = '', body = true, list = false } = {}) {
  if (agent.kind === 'hermes') {
    // -i forwards the message body on stdin into the workload; without it the
    // container sees an empty stream and hermes send reports no message.
    const parts = ['exec', '-i', '-n', agent.namespace, agent.workload, '-c', agent.container, '--', agent.binary, 'send'];
    if (list) return [agent.kubectl, [...parts, '--list']];
    parts.push('--to', agent.target);
    if (subject) parts.push('--subject', subject);
    if (body) parts.push('--file', '-');
    return [agent.kubectl, parts];
  }
  if (agent.kind === 'command') return [agent.command, [...(agent.args || [])]];
  throw new Error(`agent kind cannot be invoked: ${String(agent.kind || '')}`);
}

export async function invokeAgent(agent, { body = '', subject = '', list = false, timeoutMs = 30_000, spawnImpl = spawn } = {}) {
  let command;
  let args;
  try {
    [command, args] = agentArgv(agent, { subject, body: !list, list });
  } catch (error) {
    return { status: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
  return new Promise((resolve) => {
    let done = false;
    let stdinError = null;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    let child;
    try {
      child = spawnImpl(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
    } catch (error) {
      finish({ status: 'failed', reason: error instanceof Error ? error.message : String(error) });
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // The timeout still resolves; a stubborn child is an external-agent issue.
      }
      finish({ status: 'failed', reason: 'timeout' });
    }, Math.max(1000, timeoutMs));
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout = `${stdout}${chunk.toString('utf8')}`.slice(0, 4000);
    });
    child.stderr?.on('data', (chunk) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(0, 4000);
    });
    child.once('error', (error) => finish({ status: 'failed', reason: error instanceof Error ? error.message : String(error) }));
    child.once('close', (code) => {
      if (stdinError) {
        finish({ status: 'failed', reason: `stdin: ${stdinError}` });
        return;
      }
      if (code === 0) finish({ status: 'ok', stdout: stdout.trim(), stderr: stderr.trim() });
      else finish({ status: 'failed', reason: `exit-${code ?? 'null'}`, stderr: stderr.trim().slice(0, 300) });
    });
    try {
      child.stdin?.end(list ? undefined : body);
    } catch (error) {
      stdinError = error instanceof Error ? error.message : String(error);
      try {
        child.stdin?.end();
      } catch {
        // close/error settle the promise.
      }
    }
  });
}

export async function notifyViaAgent({ paths, subject = '', body = '', now = new Date(), spawnImpl } = {}) {
  const load = await loadAgents(paths);
  if (!load.valid) return { status: 'skipped', reason: `agents-invalid: ${load.error}` };
  const { agents, notify } = load.agents;
  if (!notify.enabled) return { status: 'skipped', reason: 'notify-disabled' };
  const agent = agents[notify.agent];
  if (!agent) return { status: 'skipped', reason: 'agent-missing' };
  if (agent.kind === 'hermes' && !agent.target) return { status: 'skipped', reason: 'no-target', agent: notify.agent };
  if (!body || body.length > 200_000) return { status: 'skipped', reason: 'body-out-of-bounds', agent: notify.agent };
  const result = await invokeAgent(agent, { body, subject, spawnImpl });
  return { ...result, agent: notify.agent, at: new Date(now).toISOString() };
}

export async function listAgentTargets({ paths, agentName = 'hermes', spawnImpl } = {}) {
  const load = await loadAgents(paths);
  if (!load.valid) return { status: 'failed', reason: `agents-invalid: ${load.error}` };
  const agent = load.agents.agents[agentName];
  if (!agent) return { status: 'failed', reason: 'agent-missing' };
  const result = await invokeAgent(agent, { list: true, spawnImpl });
  return { ...result, agent: agentName };
}
