import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertProjectPortfolio,
  loadProjectPortfolioSync,
  projectIdFromName,
  projectActiveDeviceId,
  projectMigrationEventHash,
  projectPortfolioPaths,
  projectPortfolioRecordFileId,
  resolveDeviceProfile,
  resolvePortfolioSourceRootSync,
  resolveProjectRecord,
  validateProjectPortfolioRecords,
} from '../../hooks/project-portfolio-core.mjs';
import { serviceAccountLoginLabel } from '../../hooks/project-service-account.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';

export function oneLine(value, label = 'value') {
  const result = String(value || '').trim();
  if (!result || /[\r\n]/.test(result)) throw new Error(`${label} must be one line`);
  return result;
}

export function optionalLine(value) {
  const result = String(value || '').trim();
  if (/[\r\n]/.test(result)) throw new Error('value must be one line');
  return result;
}

export function normalized(value) {
  return String(value || '').normalize('NFKC').trim().toLocaleLowerCase('en-US');
}

export function unique(values) {
  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right));
}

export function isApply(options) {
  return options.apply === true;
}

export function isoNow(options) {
  if (options.now instanceof Date) return options.now.toISOString();
  if (typeof options.now === 'string' && Number.isFinite(Date.parse(options.now))) return new Date(options.now).toISOString();
  return new Date().toISOString();
}

export function sourceRoot(options) {
  const root = options['source-root'] || options.sourceRoot || resolvePortfolioSourceRootSync();
  if (!root) throw new Error('no mutable devrules source is configured');
  return path.resolve(String(root));
}

export function readPortfolio(root) {
  return assertProjectPortfolio(loadProjectPortfolioSync(root));
}

function replaceRecords(current, replacements) {
  const byId = new Map(current.map((record) => [record.recordId, record]));
  const replacementIds = new Set();
  for (const record of replacements) {
    if (replacementIds.has(record.recordId)) throw new Error(`duplicate recordId ${record.recordId}`);
    replacementIds.add(record.recordId);
    byId.set(record.recordId, record);
  }
  return [...byId.values()];
}

export function assertCandidatePortfolio(portfolio, replacements = {}) {
  const candidate = validateProjectPortfolioRecords({
    deviceProfiles: replaceRecords(portfolio.deviceProfiles, replacements.deviceProfiles || []),
    projects: replaceRecords(portfolio.projects, replacements.projects || []),
    events: replaceRecords(portfolio.events, replacements.events || []),
  });
  if (candidate.status !== 'pass') throw new Error(`invalid project portfolio candidate: ${candidate.issues.join('; ')}`);
}

async function snapshotPortfolioRecords(root) {
  const paths = projectPortfolioPaths(root);
  const snapshot = new Map();
  for (const kind of ['deviceProfiles', 'projects', 'events']) {
    const directory = paths[kind];
    const names = await fs.readdir(directory).catch((error) => error?.code === 'ENOENT' ? [] : Promise.reject(error));
    for (const name of names.filter((value) => value.endsWith('.json'))) {
      const filePath = path.join(directory, name);
      const [content, stat] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)]);
      snapshot.set(filePath, { content, mode: stat.mode & 0o777 });
    }
  }
  return snapshot;
}

async function restorePortfolioRecords(root, snapshot) {
  const paths = projectPortfolioPaths(root);
  for (const kind of ['deviceProfiles', 'projects', 'events']) {
    const directory = paths[kind];
    const names = await fs.readdir(directory).catch((error) => error?.code === 'ENOENT' ? [] : Promise.reject(error));
    for (const name of names.filter((value) => value.endsWith('.json'))) {
      const filePath = path.join(directory, name);
      if (!snapshot.has(filePath)) await fs.rm(filePath, { force: true });
    }
  }
  for (const [filePath, original] of snapshot) {
    await atomicWriteFile(filePath, original.content, { mode: original.mode });
  }
}


export function portfolioSummary(portfolio) {
  const maintenance = {};
  for (const record of portfolio.projects) {
    const status = record.project.maintenanceStatus;
    maintenance[status] = (maintenance[status] || 0) + 1;
  }
  const byMigration = new Map();
  for (const record of portfolio.events) byMigration.set(record.event.migrationId, record.event);
  const openMigrations = [...byMigration.values()]
    .filter((event) => !['migration-completed', 'migration-cancelled'].includes(event.eventType)).length;
  const locations = portfolio.projects.flatMap((record) => record.project.locations || []);
  const serviceAccounts = portfolio.projects.flatMap((record) => record.project.serviceAccounts || []);
  return {
    deviceCount: portfolio.deviceProfiles.length,
    boundDeviceCount: portfolio.deviceProfiles.filter((record) => record.deviceProfile.runtimeDeviceIds.length > 0).length,
    projectCount: portfolio.projects.length,
    maintenance,
    eventCount: portfolio.events.length,
    openMigrationCount: openMigrations,
    locationCount: locations.length,
    activeLocationCount: locations.filter((location) => location.status === 'active').length,
    replicaLocationCount: locations.filter((location) => location.status === 'replica').length,
    repositoryIdentityCount: locations.filter((location) => location.repositoryName || location.remoteUrl).length,
    overviewDocumentCount: portfolio.projects.reduce((count, record) => (
      count + (record.project.overviewDocuments || []).length
    ), 0),
    projectWithoutLocationCount: portfolio.projects.filter((record) => !(record.project.locations || []).length).length,
    serviceAccountCount: serviceAccounts.length,
    serviceProviderCount: new Set(serviceAccounts.map((entry) => entry.provider)).size,
  };
}

export function publicPortfolio(portfolio, filters = {}) {
  const device = filters.device ? resolveDeviceProfile(portfolio, filters.device) : null;
  const projects = portfolio.projects
    .filter((record) => !device
      || projectActiveDeviceId(record.project) === device.deviceProfile.deviceId
      || (record.project.locations || []).some((location) => location.deviceId === device.deviceProfile.deviceId))
    .filter((record) => !filters.status || record.project.maintenanceStatus === filters.status)
    .map((record) => record.project)
    .sort((left, right) => left.displayName.localeCompare(right.displayName));
  return {
    schemaVersion: 1,
    status: 'pass',
    summary: portfolioSummary(portfolio),
    deviceProfiles: portfolio.deviceProfiles.map((record) => record.deviceProfile),
    projects,
    migrations: migrationViews(portfolio),
  };
}

function migrationGroups(portfolio) {
  const groups = new Map();
  for (const record of portfolio.events) {
    const list = groups.get(record.event.migrationId) || [];
    list.push(record.event);
    groups.set(record.event.migrationId, list);
  }
  for (const list of groups.values()) list.sort((left, right) => left.sequence - right.sequence);
  return groups;
}

export function migrationViews(portfolio, projectId = '') {
  return [...migrationGroups(portfolio).entries()]
    .filter(([, events]) => !projectId || events[0]?.projectId === projectId)
    .map(([migrationId, events]) => {
      const latestIdentity = [...events].reverse();
      return {
        migrationId,
        projectId: events[0]?.projectId || '',
        fromDeviceId: latestIdentity.find((event) => event.fromDeviceId)?.fromDeviceId || '',
        toDeviceId: latestIdentity.find((event) => event.toDeviceId)?.toDeviceId || '',
        status: events.at(-1)?.eventType || '',
        lastObservedAt: events.at(-1)?.observedAt || '',
        events,
      };
    })
    .sort((left, right) => right.lastObservedAt.localeCompare(left.lastObservedAt));
}

export function resolveProject(portfolio, value, repoPath = '') {
  const match = resolveProjectRecord(portfolio, value, { repoPath });
  if (!match) throw new Error(`project is not registered: ${value || repoPath}`);
  return match.record;
}

export function resolveDevice(portfolio, value) {
  const record = resolveDeviceProfile(portfolio, value);
  if (!record) throw new Error(`device is not registered: ${value}`);
  return record;
}

function recordPath(root, kind, id) {
  const paths = projectPortfolioPaths(root);
  return path.join(paths[kind], `${projectPortfolioRecordFileId(id)}.json`);
}

export async function writeRecord(root, kind, record, apply, actions) {
  const filePath = recordPath(root, kind, record.recordId);
  const content = `${JSON.stringify(record, null, 2)}\n`;
  const current = await fs.readFile(filePath, 'utf8').catch((error) => error?.code === 'ENOENT' ? '' : Promise.reject(error));
  if (current === content) {
    actions.push({ action: 'unchanged', path: filePath });
    return;
  }
  actions.push({ action: current ? 'update' : 'create', path: filePath });
  if (apply) await atomicWriteFile(filePath, content, { mode: 0o644 });
}

export async function writeNewEvent(root, record, apply, actions) {
  const filePath = recordPath(root, 'events', record.recordId);
  const exists = await fs.stat(filePath).then(() => true).catch((error) => error?.code === 'ENOENT' ? false : Promise.reject(error));
  if (exists) {
    const current = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (JSON.stringify(current) !== JSON.stringify(record)) throw new Error(`append-only event already exists with different bytes: ${filePath}`);
    actions.push({ action: 'unchanged', path: filePath });
    return;
  }
  actions.push({ action: 'create', path: filePath });
  if (!apply) return;
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(record, null, 2)}\n`, { encoding: 'utf8', mode: 0o644, flag: 'wx' });
}

export function deviceProfileRecord(device, observedAt) {
  const deviceId = oneLine(device.deviceId || device.id, 'deviceId');
  return {
    schemaVersion: 1,
    status: 'active',
    recordType: 'device-profile',
    recordId: deviceId,
    updatedAt: observedAt,
    deviceProfile: {
      deviceId,
      displayName: oneLine(device.displayName || device.name, 'device displayName'),
      aliases: unique(Array.isArray(device.aliases) ? device.aliases : []),
      runtimeDeviceIds: unique(Array.isArray(device.runtimeDeviceIds) ? device.runtimeDeviceIds : []),
      ...(device.bindingEvidence ? { bindingEvidence: device.bindingEvidence } : {}),
      ...(device.agentCapabilities ? { agentCapabilities: device.agentCapabilities } : {}),
    },
  };
}

export function projectRecord(project, observedAt) {
  const projectId = oneLine(project.projectId || project.id || projectIdFromName(project.displayName || project.name), 'projectId');
  const activeDeviceId = oneLine(project.activeDeviceId || project.assignedDeviceId || project.deviceId, 'activeDeviceId');
  const overviewDocuments = (Array.isArray(project.overviewDocuments) ? project.overviewDocuments : [])
    .map((document) => ({ kind: oneLine(document.kind, 'overview document kind'),
      relativePath: oneLine(document.relativePath || document.path, 'overview document relativePath').replace(/\\/g, '/') }))
    .filter((document, index, documents) => documents.findIndex((candidate) => (
      candidate.kind === document.kind && candidate.relativePath === document.relativePath
    )) === index)
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath) || left.kind.localeCompare(right.kind));
  return {
    schemaVersion: 1,
    status: 'active',
    recordType: 'project',
    recordId: projectId,
    updatedAt: observedAt,
    project: {
      projectId,
      displayName: oneLine(project.displayName || project.name, 'project displayName'),
      aliases: unique(Array.isArray(project.aliases) ? project.aliases : []),
      maintenanceStatus: project.maintenanceStatus || 'maintained',
      activeDeviceId,
      assignedDeviceId: activeDeviceId,
      repositoryNames: unique(Array.isArray(project.repositoryNames) ? project.repositoryNames : []),
      locations: Array.isArray(project.locations) ? project.locations : [],
      overviewDocuments,
      provenance: project.provenance || 'manual',
      ...(Array.isArray(project.serviceAccounts) ? { serviceAccounts: project.serviceAccounts } : {}),
    },
  };
}

export function projectServiceAccountViews(portfolio, filters = {}) {
  const project = filters.project ? resolveProject(portfolio, filters.project) : null;
  return portfolio.projects
    .filter((record) => !project || record.recordId === project.recordId)
    .flatMap((record) => (record.project.serviceAccounts || []).map((serviceAccount) => ({
      projectId: record.recordId,
      projectName: record.project.displayName,
      ...serviceAccount,
      login: serviceAccountLoginLabel(serviceAccount),
    })))
    .filter((entry) => !filters.provider || entry.provider === filters.provider)
    .filter((entry) => !filters.device || entry.deviceId === filters.device)
    .sort((left, right) => `${left.projectName}:${left.provider}:${left.deviceId}`
      .localeCompare(`${right.projectName}:${right.provider}:${right.deviceId}`));
}

export function eventRecord({ migrationId, projectId, eventType, fromDeviceId, toDeviceId, sequence,
  previous = null, source = 'cli', note = '', observedAt, intentId = '' }) {
  const eventId = `${migrationId}-${sequence}-${eventType.replace(/^migration-/, '')}`;
  const event = {
    eventId,
    migrationId,
    projectId,
    eventType,
    sequence,
    fromDeviceId,
    toDeviceId,
    observedAt,
    source,
    note: optionalLine(note),
    intentId: optionalLine(intentId),
    previousEventId: previous?.eventId || '',
    previousEventHash: previous?.eventHash || '',
  };
  event.eventHash = projectMigrationEventHash(event);
  return {
    schemaVersion: 1,
    status: 'active',
    recordType: 'project-event',
    recordId: eventId,
    event,
  };
}

export function newMigrationId(projectId, observedAt, discriminator = '') {
  const compact = observedAt.replace(/[-:.TZ]/g, '').slice(0, 14);
  const suffix = crypto.createHash('sha256').update(`${projectId}\0${observedAt}\0${discriminator}`).digest('hex').slice(0, 8);
  return `migration-${projectId}-${compact}-${suffix}`;
}

export function openMigration(portfolio, projectId) {
  return migrationViews(portfolio, projectId)
    .find((migration) => !['migration-completed', 'migration-cancelled'].includes(migration.status)) || null;
}

export async function mutate(root, apply, callback) {
  const execute = async () => {
    const portfolio = readPortfolio(root);
    const snapshot = apply ? await snapshotPortfolioRecords(root) : null;
    const actions = [];
    try {
      const result = await callback(portfolio, actions);
      if (apply) readPortfolio(root);
      return { schemaVersion: 1, applied: apply, actions, ...result };
    } catch (error) {
      if (apply) {
        try {
          await restorePortfolioRecords(root, snapshot);
          readPortfolio(root);
        } catch (rollbackError) {
          error.message = `${error.message}; portfolio rollback failed: ${rollbackError?.message || rollbackError}`;
        }
      }
      throw error;
    }
  };
  return apply
    ? withFileLock(path.join(projectPortfolioPaths(root).registry, '.project-portfolio.lock'), execute)
    : execute();
}
