import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { validateWorkflowActivationPlan } from './workflow-activation-core.mjs';

export const WORKFLOW_SESSION_SCHEMA_VERSION = 1;

const SESSION_STATES = new Set(['active', 'completed']);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function digest(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function ref(prefix, value, length = 20) {
  return `${prefix}-${digest(value).slice(0, length)}`;
}

export function safeRef(value, label) {
  const text = String(value || '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/.test(text)
    || /^(?:\/|~|[A-Za-z]:[\\/])/.test(text)
    || text.split(/[\\/]/).includes('..')) throw new Error(`${label} must be a privacy-safe stable reference`);
  return text;
}

function storage(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'workflow-sessions'));
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) throw new Error(`unsafe workflow session root: ${dataRoot}`);
  return { dataRoot };
}

export function repoRef(repo) {
  if (!repo) throw new Error('workflow session requires an exact repository root');
  return ref('project', path.resolve(String(repo)), 16);
}

export function sessionId(externalRef, projectRef) {
  return ref('workflow-session', `${projectRef}:${safeRef(externalRef, 'session reference')}`, 24);
}

export function sessionPath(projectRef, id, options) {
  return path.join(storage(options).dataRoot, projectRef, `${id}.json`);
}

export async function writePrivateJson(target, value) {
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') await fs.chmod(path.dirname(target), 0o700);
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  await fs.rename(temporary, target);
  if (process.platform !== 'win32') await fs.chmod(target, 0o600);
}

export function validSession(value) {
  if (!isObject(value)
    || value.schemaVersion !== WORKFLOW_SESSION_SCHEMA_VERSION
    || value.recordType !== 'devrules-workflow-session'
    || !/^workflow-session-[a-f0-9]{24}$/.test(value.sessionId || '')
    || !/^project-[a-f0-9]{16}$/.test(value.repoRef || '')
    || !SESSION_STATES.has(value.status)
    || !Array.isArray(value.authorizationReceiptIds)
    || value.authorizationReceiptIds.some((id) => !/^authorization-[a-f0-9]{24}$/.test(id))
    || !isObject(value.evidence)
    || !Array.isArray(value.evidence.observations)
    || value.completionNotice !== undefined && (
      !isObject(value.completionNotice)
      || !/^$|^sha256:[a-f0-9]{64}$/.test(String(value.completionNotice.fingerprint || ''))
      || value.completionNotice.notifiedAt
        && !Number.isFinite(Date.parse(String(value.completionNotice.notifiedAt)))
    )
    || validateWorkflowActivationPlan(value.plan).length) return false;
  return value.evidence.planId === value.plan.planId
    && Number.isFinite(Date.parse(value.createdAt))
    && Number.isFinite(Date.parse(value.updatedAt));
}

export async function readSessionById(projectRef, id, options = {}) {
  const target = sessionPath(projectRef, id, options);
  const value = JSON.parse(await fs.readFile(target, 'utf8'));
  if (!validSession(value)) throw new Error(`stored workflow session is invalid: ${id}`);
  return { target, value };
}

export async function listSessions(options = {}) {
  const projectRef = repoRef(options.repo);
  const directory = path.join(storage(options).dataRoot, projectRef);
  let entries = [];
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const sessions = [];
  for (const entry of entries.filter((item) => item.isFile() && !item.isSymbolicLink() && item.name.endsWith('.json'))) {
    const value = JSON.parse(await fs.readFile(path.join(directory, entry.name), 'utf8'));
    if (!validSession(value)) throw new Error(`invalid workflow session: ${entry.name}`);
    sessions.push(value);
  }
  return sessions.sort((left, right) => left.updatedAt.localeCompare(right.updatedAt));
}
