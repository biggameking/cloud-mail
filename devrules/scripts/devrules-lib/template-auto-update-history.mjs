import crypto from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const HISTORY_KIND = 'devrules-template-auto-update-attempt';
const HISTORY_VIEW_KIND = 'devrules-template-auto-update-history';
const HISTORY_SCHEMA_VERSION = 1;
const MAX_HISTORY_BYTES = 64 * 1024 * 1024;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const SURFACE_STATUSES = new Set(['pass', 'fail', 'deferred', 'not-applicable']);

function environment(options) {
  return options.env || process.env;
}

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(typeof value === 'string' ? value : stable(value)).digest('hex')}`;
}

function recordDigest(record) {
  const { entryDigest: ignored, ...payload } = record;
  return digest(payload);
}

function releaseIdentity(value) {
  if (!value || typeof value !== 'object') return null;
  return {
    templateId: String(value.templateId || ''),
    version: String(value.version || ''),
    revision: Number.isInteger(value.revision) ? value.revision : 0,
    commit: String(value.commit || ''),
    tagName: String(value.tagName || ''),
    tagObject: String(value.tagObject || ''),
  };
}

function safeSurface(surface) {
  return {
    id: String(surface?.id || ''),
    status: SURFACE_STATUSES.has(surface?.status) ? surface.status : 'fail',
    reasonCode: String(surface?.reasonCode || ''),
    expectedRelease: releaseIdentity(surface?.expectedRelease),
    observedRelease: releaseIdentity(surface?.observedRelease),
  };
}

function safeSentinel(value) {
  const surfaces = Array.isArray(value?.surfaces) ? value.surfaces.map(safeSurface) : [];
  const status = SURFACE_STATUSES.has(value?.status) ? value.status : 'not-applicable';
  return { schemaVersion: 1, status, surfaces };
}

function projectCounts(projects) {
  const number = (key) => Number.isInteger(projects?.[key]) && projects[key] >= 0 ? projects[key] : 0;
  return {
    discovered: number('discoveredCount'),
    applied: number('appliedCount'),
    current: number('currentCount'),
    unchecked: number('uncheckedCount'),
    deferred: number('deferredCount'),
    partial: number('partialAppliedCount'),
    manualOnly: number('manualOnlyProjectCount'),
  };
}

function rollbackSummary(result) {
  const rollback = result?.activation?.rollback;
  return {
    attempted: rollback?.attempted === true,
    runtime: rollback?.runtime === true,
    deviceSurfaces: rollback?.deviceSurfaces === true,
    errorCount: Array.isArray(rollback?.errors) ? rollback.errors.length : 0,
  };
}

function failureCategory(result) {
  if (!['failed', 'blocked', 'blocked-major', 'deferred'].includes(result?.status)) return '';
  if (result?.activation?.rollback?.attempted) return 'activation-rollback';
  if (result?.activation?.sentinel?.status === 'fail') return 'activation-sentinel';
  if (result?.status === 'blocked-major') return 'release-policy';
  if (result?.status === 'deferred') return 'compatibility-deferred';
  if (result?.status === 'blocked') return 'authorization-or-runtime-boundary';
  if (result?.releases?.rejected?.length) return 'release-verification';
  return 'update-execution';
}

function candidateEvidence(result, category, activation, projects) {
  if (!category) return null;
  const evidenceDigest = digest({
    status: result.status,
    category,
    releases: {
      current: releaseIdentity(result?.releases?.current),
      candidate: releaseIdentity(result?.releases?.candidate),
      installed: releaseIdentity(result?.installedRelease?.source),
    },
    activation,
    projects,
  });
  return {
    status: 'candidate',
    problemKey: `template-auto-update:${category}`,
    evidenceDigest,
    promotion: 'review-required',
  };
}

function validRelease(value) {
  return value === null || (value && typeof value === 'object'
    && typeof value.templateId === 'string' && typeof value.version === 'string'
    && Number.isInteger(value.revision) && value.revision >= 0
    && typeof value.commit === 'string' && typeof value.tagName === 'string'
    && typeof value.tagObject === 'string');
}

function validSurface(value) {
  return value && typeof value === 'object' && typeof value.id === 'string' && value.id.length > 0
    && SURFACE_STATUSES.has(value.status) && typeof value.reasonCode === 'string'
    && validRelease(value.expectedRelease) && validRelease(value.observedRelease);
}

function validRecord(record, sequence, previousEntryDigest) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  if (record.schemaVersion !== HISTORY_SCHEMA_VERSION || record.kind !== HISTORY_KIND
    || record.sequence !== sequence || typeof record.checkedAt !== 'string'
    || !Number.isFinite(Date.parse(record.checkedAt)) || typeof record.status !== 'string'
    || typeof record.authorization !== 'string' || typeof record.updateApplied !== 'boolean') return false;
  if (record.previousEntryDigest !== previousEntryDigest || !DIGEST.test(String(record.entryDigest || ''))
    || record.entryDigest !== recordDigest(record)) return false;
  if (!record.releases || !validRelease(record.releases.current) || !validRelease(record.releases.candidate)
    || !validRelease(record.releases.installed)) return false;
  if (!record.activation || record.activation.schemaVersion !== 1 || !SURFACE_STATUSES.has(record.activation.status)
    || !Array.isArray(record.activation.surfaces) || !record.activation.surfaces.every(validSurface)) return false;
  const counts = record.projects;
  if (!counts || ['discovered','applied','current','unchecked','deferred','partial','manualOnly']
    .some((key) => !Number.isInteger(counts[key]) || counts[key] < 0)) return false;
  const rollback = record.rollback;
  if (!rollback || ['attempted','runtime','deviceSurfaces'].some((key) => typeof rollback[key] !== 'boolean')
    || !Number.isInteger(rollback.errorCount) || rollback.errorCount < 0) return false;
  if (record.failure !== null && (!record.failure || typeof record.failure.category !== 'string'
    || !DIGEST.test(String(record.failure.reasonDigest || '')))) return false;
  if (record.growthCandidate !== null && (!record.growthCandidate
    || record.growthCandidate.status !== 'candidate'
    || typeof record.growthCandidate.problemKey !== 'string'
    || !DIGEST.test(String(record.growthCandidate.evidenceDigest || ''))
    || record.growthCandidate.promotion !== 'review-required')) return false;
  return true;
}

export function defaultTemplateAutoUpdateHistoryPath(options = {}) {
  return path.resolve(environment(options).DEVRULES_TEMPLATE_AUTO_UPDATE_HISTORY
    || path.join(options.homeDir || os.homedir(), '.config', 'devrules', 'template-auto-update-history.jsonl'));
}

export async function readTemplateAutoUpdateHistory(options = {}) {
  const historyPath = path.resolve(options.historyPath || defaultTemplateAutoUpdateHistoryPath(options));
  const limit = options.limit === undefined ? 20 : Math.max(0, Number(options.limit) || 0);
  try {
    const stat = await fs.lstat(historyPath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return { schemaVersion: 1, kind: HISTORY_VIEW_KIND, status: 'invalid', historyPath, total: 0, records: [],
        reason: 'attempt history is not a regular file' };
    }
    if (stat.size > MAX_HISTORY_BYTES) {
      return { schemaVersion: 1, kind: HISTORY_VIEW_KIND, status: 'invalid', historyPath, total: 0, records: [],
        reason: 'attempt history exceeds the bounded audit size' };
    }
    if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) {
      return { schemaVersion: 1, kind: HISTORY_VIEW_KIND, status: 'invalid', historyPath, total: 0, records: [],
        reason: 'attempt history permissions must be 0600 or stricter' };
    }
    const text = await fs.readFile(historyPath, 'utf8');
    if (text.length > 0 && !text.endsWith('\n')) {
      return { schemaVersion: 1, kind: HISTORY_VIEW_KIND, status: 'invalid', historyPath, total: 0, records: [],
        reason: 'attempt history contains an incomplete record' };
    }
    const lines = text.split('\n').filter(Boolean);
    const records = [];
    let previousEntryDigest = null;
    for (let index = 0; index < lines.length; index += 1) {
      let record;
      try { record = JSON.parse(lines[index]); } catch {
        return { schemaVersion: 1, kind: HISTORY_VIEW_KIND, status: 'invalid', historyPath, total: 0, records: [],
          reason: 'attempt history contains invalid JSON' };
      }
      if (!validRecord(record, index + 1, previousEntryDigest)) {
        return { schemaVersion: 1, kind: HISTORY_VIEW_KIND, status: 'invalid', historyPath, total: 0, records: [],
          reason: 'attempt history schema or digest chain is invalid' };
      }
      records.push(record);
      previousEntryDigest = record.entryDigest;
    }
    return {
      schemaVersion: 1,
      kind: HISTORY_VIEW_KIND,
      status: records.length ? 'pass' : 'never-recorded',
      historyPath,
      total: records.length,
      records: limit === 0 ? [] : records.slice(-limit),
      latestEntryDigest: previousEntryDigest,
    };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { schemaVersion: 1, kind: HISTORY_VIEW_KIND, status: 'never-recorded', historyPath,
        total: 0, records: [], latestEntryDigest: null };
    }
    return { schemaVersion: 1, kind: HISTORY_VIEW_KIND, status: 'invalid', historyPath,
      total: 0, records: [], reason: 'attempt history cannot be read safely' };
  }
}

export async function appendTemplateAutoUpdateHistory(result, options = {}) {
  const current = await readTemplateAutoUpdateHistory({ ...options, limit: Number.MAX_SAFE_INTEGER });
  if (current.status === 'invalid') throw new Error(current.reason || 'attempt history is invalid');
  const activation = safeSentinel(result?.activation?.sentinel);
  const projects = projectCounts(result?.projects);
  const category = failureCategory(result);
  const record = {
    schemaVersion: HISTORY_SCHEMA_VERSION,
    kind: HISTORY_KIND,
    sequence: current.total + 1,
    checkedAt: String(result?.checkedAt || new Date().toISOString()),
    status: String(result?.status || 'unknown'),
    authorization: String(result?.authorization || 'unknown'),
    updateApplied: result?.updateApplied === true,
    releases: {
      current: releaseIdentity(result?.releases?.current),
      candidate: releaseIdentity(result?.releases?.candidate),
      installed: releaseIdentity(result?.installedRelease?.source),
    },
    activation,
    projects,
    rollback: rollbackSummary(result),
    failure: category ? { category, reasonDigest: digest(String(result?.reason || category)) } : null,
    growthCandidate: candidateEvidence(result, category, activation, projects),
    previousEntryDigest: current.latestEntryDigest || null,
  };
  record.entryDigest = recordDigest(record);
  const historyPath = current.historyPath;
  await fs.mkdir(path.dirname(historyPath), { recursive: true, mode: 0o700 });
  const flags = fsConstants.O_APPEND | fsConstants.O_CREAT | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW || 0);
  const handle = await fs.open(historyPath, flags, 0o600);
  try {
    const [opened, linked] = await Promise.all([handle.stat(), fs.lstat(historyPath)]);
    if (!opened.isFile() || linked.isSymbolicLink() || !linked.isFile()
      || opened.dev !== linked.dev || opened.ino !== linked.ino) {
      throw new Error('attempt history target changed during append');
    }
    await handle.chmod(0o600).catch(() => {});
    await handle.writeFile(`${JSON.stringify(record)}\n`);
    await handle.sync();
  } finally {
    await handle.close();
  }
  return { historyPath, sequence: record.sequence, entryDigest: record.entryDigest, record };
}
