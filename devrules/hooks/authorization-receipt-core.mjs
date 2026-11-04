import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const AUTHORIZATION_RECEIPT_SCHEMA_VERSION = 1;

const SOURCES = new Set(['user-explicit', 'task-request', 'host-unrestricted']);
const ENVIRONMENTS = new Set(['local', 'development', 'test', 'sandbox', 'provider', 'production']);
const BOUNDARIES = new Set([
  'routine',
  'external',
  'credential',
  'destructive',
  'production',
  'financial',
  'privacy',
  'legal',
]);
const TARGET_TYPES = new Set(['project', 'provider-account', 'browser-profile', 'artifact', 'device']);
const INPUT_KEYS = new Set(['issuedAt', 'expiresAt', 'source', 'scope', 'boundaries']);
const SCOPE_KEYS = new Set(['targetType', 'targetRef', 'environment', 'actions']);
const REQUEST_KEYS = new Set(['targetType', 'targetRef', 'environment', 'action', 'boundaries']);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stableDigest(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function stableRef(prefix, value, length = 16) {
  return `${prefix}-${stableDigest(value).slice(0, length)}`;
}

function stableToken(value, label) {
  const text = String(value || '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,159}$/.test(text)
    || /^(?:\/|~|[A-Za-z]:[\\/])/.test(text)
    || text.split(/[\\/]/).includes('..')) {
    throw new Error(`${label} must be a privacy-safe stable reference`);
  }
  return text;
}

function iso(value, label) {
  const text = String(value || '');
  if (!Number.isFinite(Date.parse(text))) throw new Error(`${label} must be ISO-compatible`);
  return new Date(text).toISOString();
}

function exactKeys(value, allowed, label) {
  const extras = Object.keys(value || {}).filter((key) => !allowed.has(key));
  if (extras.length) throw new Error(`${label} has unsupported fields: ${extras.join(', ')}`);
}

function enums(values, allowed, label, { allowEmpty = false } = {}) {
  if (!Array.isArray(values) || (!allowEmpty && values.length === 0)) {
    throw new Error(`${label} must be ${allowEmpty ? 'an' : 'a non-empty'} array`);
  }
  const normalized = [...new Set(values.map(String))].sort();
  if (normalized.some((value) => !allowed.has(value))) {
    throw new Error(`${label} must use: ${[...allowed].join(', ')}`);
  }
  return normalized;
}

function actions(values, label) {
  if (!Array.isArray(values) || values.length === 0) throw new Error(`${label} must be a non-empty array`);
  const normalized = [...new Set(values.map((value) => stableToken(value, label)))].sort();
  if (normalized.length > 12) throw new Error(`${label} supports at most 12 exact actions`);
  return normalized;
}

function normalizeScope(scope) {
  if (!isObject(scope)) throw new Error('scope must be one object');
  exactKeys(scope, SCOPE_KEYS, 'scope');
  const targetType = String(scope.targetType || '');
  if (!TARGET_TYPES.has(targetType)) throw new Error(`scope.targetType must use: ${[...TARGET_TYPES].join(', ')}`);
  const environment = String(scope.environment || '');
  if (!ENVIRONMENTS.has(environment)) throw new Error(`scope.environment must use: ${[...ENVIRONMENTS].join(', ')}`);
  return {
    targetType,
    targetRef: stableToken(scope.targetRef, 'scope.targetRef'),
    environment,
    actions: actions(scope.actions, 'scope.actions'),
  };
}

export function normalizeAuthorizationGrantInput(input = {}) {
  if (!isObject(input)) throw new Error('authorization grant input must be one object');
  exactKeys(input, INPUT_KEYS, 'authorization grant input');
  const issuedAt = iso(input.issuedAt, 'issuedAt');
  const expiresAt = iso(input.expiresAt, 'expiresAt');
  if (Date.parse(expiresAt) <= Date.parse(issuedAt)) throw new Error('expiresAt must be later than issuedAt');
  const source = String(input.source || '');
  if (!SOURCES.has(source)) throw new Error(`source must use: ${[...SOURCES].join(', ')}`);
  return {
    issuedAt,
    expiresAt,
    source,
    scope: normalizeScope(input.scope),
    boundaries: enums(input.boundaries, BOUNDARIES, 'boundaries'),
  };
}

export function normalizeAuthorizationRequest(input = {}) {
  if (!isObject(input)) throw new Error('authorization request must be one object');
  exactKeys(input, REQUEST_KEYS, 'authorization request');
  const targetType = String(input.targetType || '');
  if (!TARGET_TYPES.has(targetType)) throw new Error(`targetType must use: ${[...TARGET_TYPES].join(', ')}`);
  const environment = String(input.environment || '');
  if (!ENVIRONMENTS.has(environment)) throw new Error(`environment must use: ${[...ENVIRONMENTS].join(', ')}`);
  return {
    targetType,
    targetRef: stableToken(input.targetRef, 'targetRef'),
    environment,
    action: stableToken(input.action, 'action'),
    boundaries: enums(input.boundaries || [], BOUNDARIES, 'boundaries', { allowEmpty: true }),
  };
}

function storage(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'authorization-receipts'));
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) {
    throw new Error(`unsafe authorization receipt root: ${dataRoot}`);
  }
  return { dataRoot };
}

export function authorizationRepoRef(repo) {
  const value = path.resolve(String(repo || ''));
  if (!repo) throw new Error('authorization receipt requires an exact repository root');
  return stableRef('project', value);
}

function receiptId(repoRef, grant) {
  return stableRef('authorization', JSON.stringify({ repoRef, ...grant }), 24);
}

function receiptPath(repoRef, id, options) {
  return path.join(storage(options).dataRoot, repoRef, `${id}.json`);
}

async function writePrivateJson(target, value) {
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') await fs.chmod(path.dirname(target), 0o700);
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  await fs.rename(temporary, target);
  if (process.platform !== 'win32') await fs.chmod(target, 0o600);
}

function validReceipt(value) {
  if (!isObject(value)
    || value.schemaVersion !== AUTHORIZATION_RECEIPT_SCHEMA_VERSION
    || value.recordType !== 'devrules-scoped-authorization'
    || !/^authorization-[a-f0-9]{24}$/.test(value.receiptId || '')
    || !/^project-[a-f0-9]{16}$/.test(value.repoRef || '')
    || !['active', 'revoked'].includes(value.status)) return false;
  try {
    const grant = normalizeAuthorizationGrantInput({
      issuedAt: value.issuedAt,
      expiresAt: value.expiresAt,
      source: value.source,
      scope: value.scope,
      boundaries: value.boundaries,
    });
    return value.receiptId === receiptId(value.repoRef, grant)
      && (value.status === 'active'
        ? value.revokedAt === ''
        : Number.isFinite(Date.parse(String(value.revokedAt || ''))));
  } catch {
    return false;
  }
}

export async function grantAuthorizationReceipt(input, options = {}) {
  const repoRef = authorizationRepoRef(options.repo);
  const grant = normalizeAuthorizationGrantInput(input);
  const id = receiptId(repoRef, grant);
  const target = receiptPath(repoRef, id, options);
  const receipt = {
    schemaVersion: AUTHORIZATION_RECEIPT_SCHEMA_VERSION,
    recordType: 'devrules-scoped-authorization',
    receiptId: id,
    repoRef,
    status: 'active',
    revokedAt: '',
    ...grant,
  };
  let current = null;
  try {
    current = JSON.parse(await fs.readFile(target, 'utf8'));
    if (!validReceipt(current)) throw new Error(`stored authorization receipt is invalid: ${id}`);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  if (current && current.status === 'revoked') throw new Error(`authorization receipt is revoked: ${id}`);
  if (!current && options.apply === true) await writePrivateJson(target, receipt);
  return {
    schemaVersion: 1,
    command: 'authority grant',
    status: current ? 'current' : options.apply === true ? 'granted' : 'dry-run',
    applied: options.apply === true && !current,
    receipt: current || receipt,
  };
}

async function readReceipts(repoRef, options = {}) {
  const directory = path.join(storage(options).dataRoot, repoRef);
  let entries = [];
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const receipts = [];
  for (const entry of entries.filter((item) => item.isFile() && !item.isSymbolicLink() && item.name.endsWith('.json'))) {
    const value = JSON.parse(await fs.readFile(path.join(directory, entry.name), 'utf8'));
    if (!validReceipt(value)) throw new Error(`invalid authorization receipt: ${entry.name}`);
    receipts.push(value);
  }
  return receipts.sort((left, right) => left.issuedAt.localeCompare(right.issuedAt));
}

function covers(receipt, request, now) {
  if (receipt.status !== 'active') return { covered: false, reason: 'revoked' };
  if (Date.parse(receipt.expiresAt) <= now) return { covered: false, reason: 'expired' };
  if (receipt.scope.targetType !== request.targetType) return { covered: false, reason: 'target-type-changed' };
  if (receipt.scope.targetRef !== request.targetRef) return { covered: false, reason: 'target-changed' };
  if (receipt.scope.environment !== request.environment) return { covered: false, reason: 'environment-changed' };
  if (!receipt.scope.actions.includes(request.action)) return { covered: false, reason: 'action-changed' };
  const allowed = new Set(receipt.boundaries);
  if (request.boundaries.some((boundary) => !allowed.has(boundary))) return { covered: false, reason: 'boundary-expanded' };
  return { covered: true, reason: 'exact-scope-active' };
}

export async function checkAuthorizationReceipts(input, options = {}) {
  const repoRef = authorizationRepoRef(options.repo);
  const request = normalizeAuthorizationRequest(input);
  const now = Number.isFinite(options.now) ? Number(options.now) : Date.now();
  const receipts = await readReceipts(repoRef, options);
  const decisions = receipts.map((receipt) => ({ receipt, ...covers(receipt, request, now) }));
  const match = decisions.filter(({ covered }) => covered).at(-1);
  return {
    schemaVersion: 1,
    command: 'authority check',
    status: match ? 'authorized' : 'fresh-authority-required',
    authorized: Boolean(match),
    reason: match?.reason || decisions.at(-1)?.reason || 'no-receipt',
    repoRef,
    request,
    receiptId: match?.receipt.receiptId || '',
  };
}

export async function authorizationReceiptStatus(options = {}) {
  const repoRef = authorizationRepoRef(options.repo);
  const now = Number.isFinite(options.now) ? Number(options.now) : Date.now();
  const receipts = await readReceipts(repoRef, options);
  const active = receipts.filter((receipt) => receipt.status === 'active' && Date.parse(receipt.expiresAt) > now);
  return {
    schemaVersion: 1,
    command: 'authority status',
    status: 'report',
    repoRef,
    counts: {
      total: receipts.length,
      active: active.length,
      expired: receipts.filter((receipt) => receipt.status === 'active' && Date.parse(receipt.expiresAt) <= now).length,
      revoked: receipts.filter((receipt) => receipt.status === 'revoked').length,
    },
    active: active.map((receipt) => ({
      receiptId: receipt.receiptId,
      expiresAt: receipt.expiresAt,
      source: receipt.source,
      scope: receipt.scope,
      boundaries: receipt.boundaries,
    })),
  };
}

export async function revokeAuthorizationReceipt(id, options = {}) {
  const repoRef = authorizationRepoRef(options.repo);
  const receiptIdValue = String(id || '');
  if (!/^authorization-[a-f0-9]{24}$/.test(receiptIdValue)) throw new Error('revoke requires a valid authorization receipt id');
  const target = receiptPath(repoRef, receiptIdValue, options);
  const current = JSON.parse(await fs.readFile(target, 'utf8'));
  if (!validReceipt(current) || current.repoRef !== repoRef) throw new Error(`authorization receipt is invalid: ${receiptIdValue}`);
  if (current.status === 'revoked') return { schemaVersion: 1, command: 'authority revoke', status: 'current', applied: false, receipt: current };
  const next = { ...current, status: 'revoked', revokedAt: new Date(options.now || Date.now()).toISOString() };
  if (options.apply === true) await writePrivateJson(target, next);
  return {
    schemaVersion: 1,
    command: 'authority revoke',
    status: options.apply === true ? 'revoked' : 'dry-run',
    applied: options.apply === true,
    receipt: next,
  };
}

export function formatAuthorizationContext(status, { maxReceipts = 4 } = {}) {
  if (!status?.active?.length) return '';
  const values = status.active.slice(-maxReceipts).map((entry) => (
    `${entry.receiptId} target=${entry.scope.targetType}:${entry.scope.targetRef}`
    + ` env=${entry.scope.environment} actions=${entry.scope.actions.slice(0, 8).join(',')}`
    + ` boundaries=${entry.boundaries.join(',')} expires=${entry.expiresAt}`
  ));
  return `<devrules-active-authorizations repo="${status.repoRef}">${values.join(' | ')}</devrules-active-authorizations>`;
}
