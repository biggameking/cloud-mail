import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { checkAuthorizationReceipts } from './authorization-receipt-core.mjs';

export const BROWSER_PREFLIGHT_SCHEMA_VERSION = 1;

const LANES = new Set(['in-app-browser', 'exact-profile-chrome']);
const CAPABILITIES = new Set(['persisted-secret-download']);
const FAILURE_CLASSES = new Set(['capability-gap', 'route-failure', 'network-failure', 'user-presence']);
const EVENTS = new Set(['probe-succeeded', 'probe-failed', 'select-fallback']);
const STATES = new Set(['pending', 'fallback-required', 'blocked', 'ready', 'consumed']);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function ref(prefix, value, length = 20) {
  return `${prefix}-${hash(value).slice(0, length)}`;
}

function safe(value, label) {
  const text = String(value || '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/.test(text)
    || /^(?:\/|~|[A-Za-z]:[\\/])/.test(text)
    || text.split(/[\\/]/).includes('..')) throw new Error(`${label} must be a privacy-safe stable reference`);
  return text;
}

function exactKeys(input, allowed, label) {
  const extras = Object.keys(input || {}).filter((key) => !allowed.has(key));
  if (extras.length) throw new Error(`${label} has unsupported fields: ${extras.join(', ')}`);
}

function storage(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'browser-capability-preflights'));
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) throw new Error(`unsafe browser preflight root: ${dataRoot}`);
  return { dataRoot };
}

function repoRef(repo) {
  if (!repo) throw new Error('browser preflight requires an exact repository root');
  return ref('project', path.resolve(String(repo)), 16);
}

function operationId(projectRef, operationRef) {
  return ref('browser-preflight', `${projectRef}:${safe(operationRef, 'operationRef')}`, 24);
}

function targetPath(projectRef, id, options) {
  return path.join(storage(options).dataRoot, projectRef, `${id}.json`);
}

async function writePrivateJson(target, value) {
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') await fs.chmod(path.dirname(target), 0o700);
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  await fs.rename(temporary, target);
  if (process.platform !== 'win32') await fs.chmod(target, 0o600);
}

function normalizeInit(input) {
  if (!isObject(input)) throw new Error('browser preflight init input must be one object');
  exactKeys(input, new Set(['operationRef', 'capability', 'targetType', 'targetRef', 'environment', 'custodyDestinationRef']), 'browser preflight init input');
  const capability = String(input.capability || '');
  if (!CAPABILITIES.has(capability)) throw new Error(`capability must use: ${[...CAPABILITIES].join(', ')}`);
  return {
    operationRef: safe(input.operationRef, 'operationRef'),
    capability,
    targetType: safe(input.targetType, 'targetType'),
    targetRef: safe(input.targetRef, 'targetRef'),
    environment: safe(input.environment, 'environment'),
    custodyDestinationRef: safe(input.custodyDestinationRef, 'custodyDestinationRef'),
  };
}

function validState(value) {
  return isObject(value)
    && value.schemaVersion === BROWSER_PREFLIGHT_SCHEMA_VERSION
    && value.recordType === 'devrules-browser-capability-preflight'
    && /^browser-preflight-[a-f0-9]{24}$/.test(value.operationId || '')
    && /^project-[a-f0-9]{16}$/.test(value.repoRef || '')
    && CAPABILITIES.has(value.capability)
    && LANES.has(value.currentLane)
    && STATES.has(value.state)
    && Array.isArray(value.history)
    && Number.isFinite(Date.parse(value.createdAt))
    && Number.isFinite(Date.parse(value.updatedAt));
}

async function readState(projectRef, id, options = {}) {
  const target = targetPath(projectRef, id, options);
  const value = JSON.parse(await fs.readFile(target, 'utf8'));
  if (!validState(value)) throw new Error(`stored browser preflight is invalid: ${id}`);
  return { target, value };
}

export async function initializeBrowserCapabilityPreflight(input, options = {}) {
  const normalized = normalizeInit(input);
  const projectRef = repoRef(options.repo);
  const id = operationId(projectRef, normalized.operationRef);
  const now = new Date(options.now || Date.now()).toISOString();
  const state = {
    schemaVersion: BROWSER_PREFLIGHT_SCHEMA_VERSION,
    recordType: 'devrules-browser-capability-preflight',
    operationId: id,
    repoRef: projectRef,
    ...normalized,
    currentLane: 'in-app-browser',
    state: 'pending',
    persistedArtifactRef: '',
    adapterRef: '',
    authorizationReceiptId: '',
    consumedActionRef: '',
    createdAt: now,
    updatedAt: now,
    history: [],
  };
  let current = null;
  try {
    current = (await readState(projectRef, id, options)).value;
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  if (current && JSON.stringify(normalized) !== JSON.stringify(Object.fromEntries(Object.keys(normalized).map((key) => [key, current[key]])))) {
    throw new Error(`browser preflight already exists with different scope: ${id}`);
  }
  if (!current && options.apply === true) await writePrivateJson(targetPath(projectRef, id, options), state);
  return { schemaVersion: 1, command: 'browser preflight init', status: current ? 'current' : options.apply === true ? 'initialized' : 'dry-run', applied: options.apply === true && !current, preflight: current || state };
}

async function mutate(options, callback) {
  const projectRef = repoRef(options.repo);
  const id = String(options.operationId || '');
  if (!/^browser-preflight-[a-f0-9]{24}$/.test(id)) throw new Error('browser preflight operation id is invalid');
  const { target, value } = await readState(projectRef, id, options);
  const next = await callback(structuredClone(value));
  next.updatedAt = new Date(options.now || Date.now()).toISOString();
  if (!validState(next)) throw new Error('browser preflight mutation produced invalid state');
  if (options.apply === true) await writePrivateJson(target, next);
  return next;
}

function normalizeEvent(input) {
  if (!isObject(input)) throw new Error('browser preflight observation must be one object');
  exactKeys(input, new Set(['event', 'lane', 'failureClass', 'adapterRef', 'persistedArtifactRef', 'authorizationRequest']), 'browser preflight observation');
  const event = String(input.event || '');
  if (!EVENTS.has(event)) throw new Error(`event must use: ${[...EVENTS].join(', ')}`);
  const lane = String(input.lane || '');
  if (!LANES.has(lane)) throw new Error(`lane must use: ${[...LANES].join(', ')}`);
  return {
    event,
    lane,
    failureClass: input.failureClass ? String(input.failureClass) : '',
    adapterRef: input.adapterRef ? safe(input.adapterRef, 'adapterRef') : '',
    persistedArtifactRef: input.persistedArtifactRef ? safe(input.persistedArtifactRef, 'persistedArtifactRef') : '',
    authorizationRequest: input.authorizationRequest || null,
  };
}

export async function observeBrowserCapabilityPreflight(input, options = {}) {
  const event = normalizeEvent(input);
  let outcome = { status: '', blocked: false, reason: '' };
  const next = await mutate(options, async (state) => {
    if (event.event === 'select-fallback') {
      if (state.state !== 'fallback-required' || state.currentLane !== 'in-app-browser' || event.lane !== 'exact-profile-chrome') {
        outcome = { status: 'blocked', blocked: true, reason: 'fallback-not-available' };
        return state;
      }
      const request = event.authorizationRequest || {};
      if (request.targetType !== state.targetType
        || request.targetRef !== state.targetRef
        || request.environment !== state.environment
        || request.action !== 'browser.exact-profile-fallback') {
        outcome = { status: 'fresh-authority-required', blocked: true, reason: 'fallback-scope-mismatch' };
        return state;
      }
      const authorization = await checkAuthorizationReceipts(request, {
        repo: options.repo,
        dataRoot: options.authorizationDataRoot,
        now: options.now,
      });
      if (!authorization.authorized) {
        outcome = { status: 'fresh-authority-required', blocked: true, reason: authorization.reason };
        return state;
      }
      state.currentLane = 'exact-profile-chrome';
      state.state = 'pending';
      state.authorizationReceiptId = authorization.receiptId;
      state.history.push({ event: 'select-fallback', lane: event.lane, result: 'authorized', receiptId: authorization.receiptId });
      outcome = { status: 'fallback-selected', blocked: false, reason: 'exact-profile-fallback-authorized' };
      return state;
    }
    if (event.lane !== state.currentLane || state.state !== 'pending') {
      outcome = { status: 'unchanged-retry-blocked', blocked: true, reason: 'lane-not-pending' };
      return state;
    }
    if (event.event === 'probe-failed') {
      if (!FAILURE_CLASSES.has(event.failureClass)) throw new Error(`failureClass must use: ${[...FAILURE_CLASSES].join(', ')}`);
      state.history.push({ event: event.event, lane: event.lane, result: event.failureClass });
      state.state = event.failureClass === 'capability-gap' && event.lane === 'in-app-browser'
        ? 'fallback-required'
        : 'blocked';
      outcome = state.state === 'fallback-required'
        ? { status: 'fallback-required', blocked: false, reason: 'verified-in-app-capability-gap' }
        : { status: 'blocked', blocked: true, reason: event.failureClass };
      return state;
    }
    if (!event.adapterRef || !event.persistedArtifactRef) {
      outcome = { status: 'blocked', blocked: true, reason: 'persisted-path-proof-required' };
      return state;
    }
    state.adapterRef = event.adapterRef;
    state.persistedArtifactRef = event.persistedArtifactRef;
    state.state = 'ready';
    state.history.push({ event: event.event, lane: event.lane, result: 'persisted-path-proven', adapterRef: event.adapterRef, persistedArtifactRef: event.persistedArtifactRef });
    outcome = { status: 'ready', blocked: false, reason: 'persisted-path-and-custody-proven' };
    return state;
  });
  return { schemaVersion: 1, command: 'browser preflight observe', ...outcome, applied: options.apply === true && !outcome.blocked, preflight: next };
}

export async function consumeBrowserCapabilityPreflight(actionRef, options = {}) {
  const value = safe(actionRef, 'actionRef');
  let outcome = { status: '', blocked: false, reason: '' };
  const next = await mutate(options, (state) => {
    if (state.state === 'consumed') {
      outcome = { status: 'duplicate-blocked', blocked: true, reason: 'one-time-action-already-consumed' };
      return state;
    }
    if (state.state !== 'ready' || !state.persistedArtifactRef || !state.custodyDestinationRef) {
      outcome = { status: 'blocked', blocked: true, reason: 'capability-preflight-not-ready' };
      return state;
    }
    state.state = 'consumed';
    state.consumedActionRef = value;
    state.history.push({ event: 'consume', lane: state.currentLane, result: 'one-time-action-authorized', actionRef: value });
    outcome = { status: 'consumed', blocked: false, reason: 'one-time-action-preflight-satisfied' };
    return state;
  });
  return { schemaVersion: 1, command: 'browser preflight consume', ...outcome, applied: options.apply === true && !outcome.blocked, preflight: next };
}

export async function browserCapabilityPreflightStatus(options = {}) {
  const projectRef = repoRef(options.repo);
  const id = String(options.operationId || '');
  return { schemaVersion: 1, command: 'browser preflight status', status: 'report', preflight: (await readState(projectRef, id, options)).value };
}
