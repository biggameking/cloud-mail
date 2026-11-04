import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  comparableProjectPath,
  locationIdentityKey,
  matchingProjectRecords,
  projectActiveDeviceId,
  validateProjectMetadata,
} from './project-portfolio-metadata.mjs';
import { validateCrossRecordConstraints } from './project-portfolio-cross-record-validation.mjs';

export * from './project-portfolio-metadata.mjs';

export const PROJECT_MAINTENANCE_STATUSES = Object.freeze([
  'maintained',
  'paused',
  'archived',
  'excluded',
]);

export const PROJECT_MIGRATION_EVENT_TYPES = Object.freeze([
  'migration-intent-detected',
  'migration-requested',
  'source-ready',
  'destination-confirmed',
  'migration-completed',
  'migration-cancelled',
]);

const MAINTENANCE_STATUS_SET = new Set(PROJECT_MAINTENANCE_STATUSES);
const MIGRATION_EVENT_TYPE_SET = new Set(PROJECT_MIGRATION_EVENT_TYPES);
const RECORD_TYPES = Object.freeze({
  deviceProfiles: ['device-profile-records', 'device-profile'],
  projects: ['project-records', 'project'],
  events: ['project-event-records', 'project-event'],
});
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HASH_PATTERN = /^sha256:[a-f0-9]{64}$/;

function oneLine(value) {
  const result = String(value || '').trim();
  return result && !/[\r\n]/.test(result) ? result : '';
}

function normalizedLookup(value) {
  return String(value || '').normalize('NFKC').trim().toLocaleLowerCase('en-US');
}

function uniqueStrings(values) {
  return [...new Set((Array.isArray(values) ? values : []).map(oneLine).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right));
}

function portablePath(value) {
  return String(value || '').replace(/\\/g, '/').replace(/\/$/, '');
}

function isPortableAbsolutePath(value) {
  const candidate = oneLine(value);
  return Boolean(candidate) && (path.posix.isAbsolute(candidate) || path.win32.isAbsolute(candidate));
}

function comparablePath(value, platform = process.platform) {
  return comparableProjectPath(value, platform);
}

function comparableRecordedPath(value, platform = process.platform) {
  const candidate = path.isAbsolute(String(value || '')) ? canonicalRepoPath(value) : value;
  return comparablePath(candidate, platform);
}

export function canonicalRepoPath(repoPath) {
  try {
    return fs.realpathSync.native(repoPath);
  } catch {
    return path.resolve(repoPath);
  }
}

function isIsoDate(value) {
  return oneLine(value) && Number.isFinite(Date.parse(value));
}

function sortedValue(value) {
  if (Array.isArray(value)) return value.map(sortedValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortedValue(value[key])]));
}

function stableJson(value) {
  return JSON.stringify(sortedValue(value));
}

export function projectMigrationEventHash(event) {
  const payload = { ...event };
  delete payload.eventHash;
  return `sha256:${crypto.createHash('sha256').update(stableJson(payload)).digest('hex')}`;
}

export function projectPortfolioRecordFileId(value) {
  const raw = oneLine(value);
  const slug = raw.toLocaleLowerCase('en-US')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'unknown';
  const suffix = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 8);
  return `${slug}-${suffix}`;
}

export function projectIdFromName(value) {
  const name = oneLine(value);
  if (!name) throw new Error('project name must be one line');
  const slug = name.normalize('NFKC').toLocaleLowerCase('en-US')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || `project-${crypto.createHash('sha256').update(name).digest('hex').slice(0, 10)}`;
}

export function projectPortfolioPaths(rootPath) {
  const root = path.resolve(rootPath);
  const registry = path.basename(root).toLocaleLowerCase('en-US') === 'registry'
    ? root
    : path.join(root, 'registry');
  return {
    root,
    registry,
    deviceProfiles: path.join(registry, RECORD_TYPES.deviceProfiles[0]),
    projects: path.join(registry, RECORD_TYPES.projects[0]),
    events: path.join(registry, RECORD_TYPES.events[0]),
  };
}

function decodeRecordFile(filePath, expectedType, text, issues) {
  let record;
  try {
    record = JSON.parse(text);
  } catch (error) {
    issues.push(`${filePath}: malformed JSON (${error?.message || error})`);
    return null;
  }
  const prefix = `${filePath}:`;
  if (record?.schemaVersion !== 1) issues.push(`${prefix} schemaVersion must be 1`);
  if (record?.recordType !== expectedType) issues.push(`${prefix} recordType must be ${expectedType}`);
  if (!['active', 'retired'].includes(record?.status)) issues.push(`${prefix} status must be active or retired`);
  if (!ID_PATTERN.test(oneLine(record?.recordId))) issues.push(`${prefix} recordId must be a stable lowercase ID`);
  if (oneLine(record?.recordId)
    && path.basename(filePath) !== `${projectPortfolioRecordFileId(record.recordId)}.json`) {
    issues.push(`${prefix} filename does not match recordId`);
  }
  return { ...record, _filePath: filePath };
}

function readRecordDirectory(directory, expectedType, issues) {
  let entries;
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    issues.push(`${directory}: cannot read (${error?.message || error})`);
    return [];
  }
  const records = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const filePath = path.join(directory, entry.name);
    let text;
    try {
      text = fs.readFileSync(filePath, 'utf8');
    } catch (error) {
      issues.push(`${filePath}: malformed JSON (${error?.message || error})`);
      continue;
    }
    const record = decodeRecordFile(filePath, expectedType, text, issues);
    if (record) records.push(record);
  }
  return records;
}

async function readRecordDirectoryAsync(directory, expectedType) {
  const issues = [];
  let entries;
  try {
    entries = await fs.promises.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code !== 'ENOENT') issues.push(`${directory}: cannot read (${error?.message || error})`);
    return { records: [], issues };
  }
  const files = entries.filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .sort((left, right) => left.name.localeCompare(right.name));
  const records = [];
  // Bound descriptors independently of portfolio size and retain deterministic
  // file/error ordering. All records still pass the shared validation below.
  for (let start = 0; start < files.length; start += 16) {
    const batch = await Promise.all(files.slice(start, start + 16).map(async (entry) => {
      const filePath = path.join(directory, entry.name);
      try { return { filePath, text: await fs.promises.readFile(filePath, 'utf8') }; }
      catch (error) { return { filePath, error }; }
    }));
    for (const item of batch) {
      if (item.error) { issues.push(`${item.filePath}: malformed JSON (${item.error?.message || item.error})`); continue; }
      const record = decodeRecordFile(item.filePath, expectedType, item.text, issues);
      if (record) records.push(record);
    }
  }
  return { records, issues };
}

function validateDeviceProfile(record, issues) {
  const prefix = `${record._filePath}:`;
  const profile = record.deviceProfile;
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    issues.push(`${prefix} deviceProfile is required`);
    return;
  }
  if (profile.deviceId !== record.recordId) issues.push(`${prefix} deviceProfile.deviceId must equal recordId`);
  if (!oneLine(profile.displayName)) issues.push(`${prefix} displayName must be one line`);
  if (!Array.isArray(profile.aliases) || uniqueStrings(profile.aliases).length !== profile.aliases.length) {
    issues.push(`${prefix} aliases must contain unique one-line values`);
  }
  if (!Array.isArray(profile.runtimeDeviceIds)
    || uniqueStrings(profile.runtimeDeviceIds).length !== profile.runtimeDeviceIds.length) {
    issues.push(`${prefix} runtimeDeviceIds must contain unique one-line values`);
  }
  if (profile.bindingEvidence != null) {
    const evidence = profile.bindingEvidence;
    if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)
      || evidence.confidence !== 'inferred'
      || !oneLine(evidence.method)
      || !Number.isInteger(evidence.observedRuntimeProjectCount) || evidence.observedRuntimeProjectCount < 0
      || !Number.isInteger(evidence.matchedProjectCount) || evidence.matchedProjectCount < 1
      || !Array.isArray(evidence.matchedProjects)
      || uniqueStrings(evidence.matchedProjects).length !== evidence.matchedProjects.length
      || evidence.matchedProjects.length !== evidence.matchedProjectCount) {
      issues.push(`${prefix} bindingEvidence is invalid`);
    }
  }
  if (profile.agentCapabilities != null) {
    const capabilities = profile.agentCapabilities;
    const allowedKeys = new Set(['cursorAgentCli', 'pi', 'antigravityInstancePool']);
    const allowedValues = new Set(['required', 'optional', 'unused']);
    if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) {
      issues.push(`${prefix} agentCapabilities is invalid`);
    } else {
      for (const [key, value] of Object.entries(capabilities)) {
        if (!allowedKeys.has(key) || !allowedValues.has(value)) {
          issues.push(`${prefix} agentCapabilities.${key} is invalid`);
        }
      }
    }
  }
  if (!isIsoDate(record.updatedAt)) issues.push(`${prefix} updatedAt must be ISO-8601`);
}

function validateProject(record, issues) {
  const prefix = `${record._filePath}:`;
  const project = record.project;
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    issues.push(`${prefix} project is required`);
    return;
  }
  if (project.projectId !== record.recordId) issues.push(`${prefix} project.projectId must equal recordId`);
  if (!oneLine(project.displayName)) issues.push(`${prefix} displayName must be one line`);
  if (!Array.isArray(project.aliases) || uniqueStrings(project.aliases).length !== project.aliases.length) {
    issues.push(`${prefix} aliases must contain unique one-line values`);
  }
  if (!MAINTENANCE_STATUS_SET.has(project.maintenanceStatus)) {
    issues.push(`${prefix} maintenanceStatus is invalid`);
  }
  const activeDeviceId = projectActiveDeviceId(project);
  if (['maintained', 'paused'].includes(project.maintenanceStatus)
    && !ID_PATTERN.test(activeDeviceId)) {
    issues.push(`${prefix} maintained or paused projects require activeDeviceId`);
  }
  validateProjectMetadata(project, prefix, issues);
  if (!Array.isArray(project.locations)) {
    issues.push(`${prefix} locations must be an array`);
  } else {
    const keys = new Set();
    const activeLocations = [];
    for (const [index, location] of project.locations.entries()) {
      const locationPrefix = `${prefix} locations[${index}]`;
      if (!ID_PATTERN.test(oneLine(location?.deviceId))) issues.push(`${locationPrefix}.deviceId is invalid`);
      if (!isPortableAbsolutePath(location?.path)) issues.push(`${locationPrefix}.path must be absolute`);
      if (!['active', 'replica', 'historical'].includes(location?.status)) issues.push(`${locationPrefix}.status is invalid`);
      if (location?.status === 'active') activeLocations.push(location);
      const key = locationIdentityKey(location);
      if (keys.has(key)) issues.push(`${locationPrefix} duplicates another location`);
      keys.add(key);
    }
    if (activeLocations.length > 1) issues.push(`${prefix} project can have at most one active location`);
    if (activeLocations.some((location) => location.deviceId !== activeDeviceId)) {
      issues.push(`${prefix} active location must belong to activeDeviceId`);
    }
  }
  if (!isIsoDate(record.updatedAt)) issues.push(`${prefix} updatedAt must be ISO-8601`);
}

function validateEventRecord(record, issues) {
  const prefix = `${record._filePath}:`;
  if (record.status !== 'active') issues.push(`${prefix} project events are append-only and cannot be retired`);
  const event = record.event;
  if (!event || typeof event !== 'object' || Array.isArray(event)) {
    issues.push(`${prefix} event is required`);
    return;
  }
  if (event.eventId !== record.recordId) issues.push(`${prefix} event.eventId must equal recordId`);
  if (!ID_PATTERN.test(oneLine(event.migrationId))) issues.push(`${prefix} migrationId is invalid`);
  if (!ID_PATTERN.test(oneLine(event.projectId))) issues.push(`${prefix} projectId is invalid`);
  if (!MIGRATION_EVENT_TYPE_SET.has(event.eventType)) issues.push(`${prefix} eventType is invalid`);
  if (!ID_PATTERN.test(oneLine(event.fromDeviceId))) issues.push(`${prefix} fromDeviceId is invalid`);
  if (!['migration-intent-detected', 'migration-cancelled'].includes(event.eventType)
    && !ID_PATTERN.test(oneLine(event.toDeviceId))) {
    issues.push(`${prefix} toDeviceId is required after intent detection`);
  }
  if (event.note && !oneLine(event.note)) issues.push(`${prefix} note must be one line`);
  if (event.intentId && !/^intent-[a-f0-9]{20}$/.test(oneLine(event.intentId))) issues.push(`${prefix} intentId is invalid`);
  if (!Number.isInteger(event.sequence) || event.sequence < 1) issues.push(`${prefix} sequence must be a positive integer`);
  if (!isIsoDate(event.observedAt)) issues.push(`${prefix} observedAt must be ISO-8601`);
  if (!['agent-detected', 'manual', 'cli'].includes(event.source)) issues.push(`${prefix} source is invalid`);
  if (!HASH_PATTERN.test(oneLine(event.eventHash)) || event.eventHash !== projectMigrationEventHash(event)) {
    issues.push(`${prefix} eventHash does not match the event payload`);
  }
  if (event.sequence === 1) {
    if (oneLine(event.previousEventId) || oneLine(event.previousEventHash)) {
      issues.push(`${prefix} first event cannot reference a previous event`);
    }
  } else if (!ID_PATTERN.test(oneLine(event.previousEventId))
    || !HASH_PATTERN.test(oneLine(event.previousEventHash))) {
    issues.push(`${prefix} chained event requires previousEventId and previousEventHash`);
  }
}

export function loadProjectPortfolioSync(rootPath) {
  const paths = projectPortfolioPaths(rootPath);
  const issues = [];
  const deviceRecords = readRecordDirectory(paths.deviceProfiles, RECORD_TYPES.deviceProfiles[1], issues);
  const projectRecords = readRecordDirectory(paths.projects, RECORD_TYPES.projects[1], issues);
  const eventRecords = readRecordDirectory(paths.events, RECORD_TYPES.events[1], issues);
  return buildProjectPortfolio(paths, deviceRecords, projectRecords, eventRecords, issues);
}

export async function loadProjectPortfolioAsync(rootPath) {
  const paths = projectPortfolioPaths(rootPath);
  const [devices, projects, events] = await Promise.all([
    readRecordDirectoryAsync(paths.deviceProfiles, RECORD_TYPES.deviceProfiles[1]),
    readRecordDirectoryAsync(paths.projects, RECORD_TYPES.projects[1]),
    readRecordDirectoryAsync(paths.events, RECORD_TYPES.events[1]),
  ]);
  return buildProjectPortfolio(paths, devices.records, projects.records, events.records,
    [...devices.issues, ...projects.issues, ...events.issues]);
}

function buildProjectPortfolio(paths, deviceRecords, projectRecords, eventRecords, issues) {
  for (const record of deviceRecords) validateDeviceProfile(record, issues);
  for (const record of projectRecords) validateProject(record, issues);
  for (const record of eventRecords) validateEventRecord(record, issues);
  validateCrossRecordConstraints(deviceRecords, projectRecords, eventRecords, issues);
  const clean = (record) => {
    const result = { ...record };
    delete result._filePath;
    return result;
  };
  return {
    schemaVersion: 1,
    status: issues.length ? 'fail' : 'pass',
    paths,
    issues,
    deviceProfiles: deviceRecords.filter((record) => record.status === 'active').map(clean),
    projects: projectRecords.filter((record) => record.status === 'active').map(clean),
    events: eventRecords.filter((record) => record.status === 'active').map(clean),
    retired: {
      deviceProfiles: deviceRecords.filter((record) => record.status === 'retired').map(clean),
      projects: projectRecords.filter((record) => record.status === 'retired').map(clean),
    },
  };
}

export function validateProjectPortfolioRecords(input = {}) {
  const issues = [];
  const prepare = (records, [directory, expectedType]) => {
    const recordIds = new Set();
    return (Array.isArray(records) ? records : []).map((record) => {
      const recordId = oneLine(record?.recordId);
      const prepared = {
        ...record,
        _filePath: path.join('<candidate>', directory, `${projectPortfolioRecordFileId(recordId)}.json`),
      };
      const prefix = `${prepared._filePath}:`;
      if (prepared.schemaVersion !== 1) issues.push(`${prefix} schemaVersion must be 1`);
      if (prepared.recordType !== expectedType) issues.push(`${prefix} recordType must be ${expectedType}`);
      if (!['active', 'retired'].includes(prepared.status)) issues.push(`${prefix} status must be active or retired`);
      if (!ID_PATTERN.test(recordId)) issues.push(`${prefix} recordId must be a stable lowercase ID`);
      if (recordIds.has(recordId)) issues.push(`${prefix} duplicate recordId ${recordId}`);
      recordIds.add(recordId);
      return prepared;
    });
  };
  const deviceRecords = prepare(input.deviceProfiles, RECORD_TYPES.deviceProfiles);
  const projectRecords = prepare(input.projects, RECORD_TYPES.projects);
  const eventRecords = prepare(input.events, RECORD_TYPES.events);
  for (const record of deviceRecords) validateDeviceProfile(record, issues);
  for (const record of projectRecords) validateProject(record, issues);
  for (const record of eventRecords) validateEventRecord(record, issues);
  validateCrossRecordConstraints(deviceRecords, projectRecords, eventRecords, issues);
  return { status: issues.length ? 'fail' : 'pass', issues };
}

export function assertProjectPortfolio(portfolio) {
  if (portfolio?.status !== 'pass') {
    throw new Error(`invalid project portfolio: ${(portfolio?.issues || []).join('; ')}`);
  }
  return portfolio;
}

export function resolveDeviceProfile(portfolio, value) {
  const key = normalizedLookup(value);
  if (!key) return null;
  return (portfolio?.deviceProfiles || []).find((record) => {
    const profile = record.deviceProfile || {};
    return [profile.deviceId, profile.displayName, ...(profile.aliases || []), ...(profile.runtimeDeviceIds || [])]
      .some((candidate) => normalizedLookup(candidate) === key);
  }) || null;
}

export function resolveProjectRecord(portfolio, value, options = {}) {
  const key = normalizedLookup(value);
  const repoPath = options.repoPath ? canonicalRepoPath(options.repoPath) : '';
  const pathKey = comparablePath(repoPath, options.platform);
  if (pathKey) {
    const exact = (portfolio?.projects || []).find((record) => (record.project?.locations || [])
      .some((location) => comparableRecordedPath(location.path, options.platform) === pathKey));
    if (exact) return { record: exact, matchBasis: 'exact-path' };
  }
  const nameKey = key || normalizedLookup(repoPath ? path.basename(repoPath) : '');
  if (!nameKey) return null;
  const matches = matchingProjectRecords(portfolio, nameKey, { compact: options.compact !== false });
  return matches.length === 1 ? matches[0] : null;
}
