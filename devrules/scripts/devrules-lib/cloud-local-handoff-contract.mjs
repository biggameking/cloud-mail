import fs from 'node:fs/promises';
import path from 'node:path';

const SCHEMA_VERSION = 1;
const INPUT_RECORD_TYPE = 'cloud-local-project-handoff';
const MAX_INPUT_BYTES = 1 * 1024 * 1024;
const SAFE_ID = /^[a-z0-9][a-z0-9._:-]{0,119}$/u;
const REPOSITORY = /^[a-z0-9][a-z0-9._-]{0,99}\/[a-z0-9][a-z0-9._-]{0,99}$/u;
const ALLOWED_INPUT_KEYS = new Set([
  'schemaVersion',
  'recordType',
  'cloudSource',
  'cloudTaskRef',
  'repository',
  'remoteUrl',
  'projectName',
  'sourcePath',
  'destinationName',
  'allowNameFallback',
]);

function oneLine(value, label, max = 240) {
  const result = String(value ?? '').trim();
  if (!result || /[\r\n]/u.test(result) || result.length > max) {
    throw new Error(`${label} must be a bounded one-line value`);
  }
  return result;
}

function optionalLine(value, label, max = 240) {
  if (value === undefined || value === null || value === '') return '';
  return oneLine(value, label, max);
}

function normalized(value) {
  return String(value || '').normalize('NFKC').trim().toLocaleLowerCase('en-US');
}

function normalizedName(value) {
  return normalized(value).replace(/[^a-z0-9]+/gu, '');
}

function safeId(value, label) {
  const result = oneLine(value, label, 120).toLocaleLowerCase('en-US');
  if (!SAFE_ID.test(result)) throw new Error(`${label} contains unsupported characters`);
  return result;
}

function normalizeRepository(value) {
  const raw = oneLine(value, 'repository', 220).replace(/^\/+|\/+$/gu, '');
  let candidate = raw;
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(raw) || /^git@[^:]+:/iu.test(raw)) {
    const remote = normalizeRemoteUrl(raw);
    candidate = remote.repository || '';
  }
  candidate = candidate.replace(/\.git$/iu, '').toLocaleLowerCase('en-US');
  if (!REPOSITORY.test(candidate)) throw new Error('repository must use the owner/name form');
  return candidate;
}

function repositoryFromPath(pathname) {
  const parts = String(pathname || '').replace(/\\/gu, '/').split('/').filter(Boolean);
  if (parts.length < 2) return '';
  const owner = parts.at(-2)?.replace(/\.git$/iu, '');
  const name = parts.at(-1)?.replace(/\.git$/iu, '');
  const candidate = `${owner}/${name}`.toLocaleLowerCase('en-US');
  return REPOSITORY.test(candidate) ? candidate : '';
}

function normalizeRemoteUrl(value) {
  const raw = oneLine(value, 'remoteUrl', 400);
  const scp = raw.match(/^git@([^:/@\\\s]+):([^\\\s]+)$/iu);
  if (scp) {
    const host = scp[1].toLocaleLowerCase('en-US');
    const remotePath = scp[2].replace(/^\/+|\/+$/gu, '');
    const repository = repositoryFromPath(remotePath);
    if (!repository) throw new Error('remoteUrl must identify an owner/name repository');
    return { value: `git@${host}:${remotePath}`, host, repository, protocol: 'ssh' };
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('remoteUrl must be an HTTPS or SSH Git URL without credentials');
  }
  if (!['https:', 'ssh:'].includes(parsed.protocol) || parsed.password
    || parsed.search || parsed.hash || (parsed.username && parsed.username !== 'git')) {
    throw new Error('remoteUrl must be an HTTPS or SSH Git URL without credentials');
  }
  if (!parsed.hostname || parsed.port) throw new Error('remoteUrl host is invalid');
  const remotePath = parsed.pathname.replace(/^\/+|\/+$/gu, '');
  const repository = repositoryFromPath(remotePath);
  if (!repository) throw new Error('remoteUrl must identify an owner/name repository');
  const host = parsed.hostname.toLocaleLowerCase('en-US');
  const username = parsed.protocol === 'ssh:' && parsed.username ? 'git@' : '';
  const valueWithoutQuery = `${parsed.protocol}//${username}${host}/${remotePath}`;
  return { value: valueWithoutQuery, host, repository, protocol: parsed.protocol.slice(0, -1) };
}

function remoteMayContainCredentials(value) {
  const raw = String(value || '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return Boolean(parsed.password || parsed.search || parsed.hash
      || (parsed.username && parsed.username !== 'git'));
  } catch {
    return /^(?:https?|ssh):\/\/[^/\s@]+@/iu.test(raw);
  }
}

function normalizeDestinationName(value, fallback) {
  const raw = value === undefined || value === null || value === '' ? fallback : oneLine(value, 'destinationName', 120);
  if (!raw || raw === '.' || raw === '..' || path.isAbsolute(raw)
    || path.basename(raw) !== raw || raw.includes('/') || raw.includes('\\')) {
    throw new Error('destinationName must be one safe directory name');
  }
  if (/^[.]/u.test(raw) || /[\u0000-\u001f]/u.test(raw)) throw new Error('destinationName is unsafe');
  return raw;
}

function validateInputShape(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('cloud-local project handoff must be a JSON object');
  }
  for (const key of Object.keys(value)) {
    if (!ALLOWED_INPUT_KEYS.has(key)) throw new Error(`handoff input contains unsupported field: ${key}`);
  }
  if (value.schemaVersion !== SCHEMA_VERSION || value.recordType !== INPUT_RECORD_TYPE) {
    throw new Error(`handoff input must use schemaVersion ${SCHEMA_VERSION} ${INPUT_RECORD_TYPE}`);
  }
  const repository = normalizeRepository(value.repository);
  const remote = value.remoteUrl ? normalizeRemoteUrl(value.remoteUrl) : null;
  if (remote && remote.repository !== repository) {
    throw new Error('remoteUrl repository does not match repository');
  }
  const projectName = optionalLine(value.projectName, 'projectName', 160);
  const sourcePath = optionalLine(value.sourcePath, 'sourcePath', 1_000);
  if (sourcePath && !path.isAbsolute(sourcePath)) throw new Error('sourcePath must be absolute');
  const destinationFallback = repository.split('/').at(-1);
  return {
    schemaVersion: SCHEMA_VERSION,
    recordType: INPUT_RECORD_TYPE,
    cloudSource: safeId(value.cloudSource || 'cloud', 'cloudSource'),
    cloudTaskRef: optionalLine(value.cloudTaskRef, 'cloudTaskRef', 160),
    repository,
    ...(remote ? { remoteUrl: remote.value } : {}),
    ...(projectName ? { projectName } : {}),
    ...(sourcePath ? { sourcePath: path.resolve(sourcePath) } : {}),
    destinationName: normalizeDestinationName(value.destinationName, destinationFallback),
    allowNameFallback: value.allowNameFallback === true,
  };
}

async function readInputFile(filePath) {
  const resolved = path.resolve(String(filePath || ''));
  const stat = await fs.lstat(resolved).catch((error) => {
    if (error?.code === 'ENOENT') throw new Error(`handoff input does not exist: ${resolved}`);
    throw error;
  });
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('handoff input must be a regular file');
  if (stat.size > MAX_INPUT_BYTES) throw new Error('handoff input exceeds the 1 MiB limit');
  let parsed;
  try { parsed = JSON.parse(await fs.readFile(resolved, 'utf8')); }
  catch (error) { throw new Error(`handoff input is invalid JSON: ${error.message}`); }
  return validateInputShape(parsed);
}

export {
  SCHEMA_VERSION,
  INPUT_RECORD_TYPE,
  oneLine,
  normalizedName,
  normalizeRemoteUrl,
  normalizeRepository,
  remoteMayContainCredentials,
  validateInputShape,
  readInputFile,
};
