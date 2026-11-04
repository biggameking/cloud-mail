import {
  locationIdentityKey,
  projectActiveDeviceId,
} from './project-portfolio-metadata.mjs';

function normalizedLookup(value) {
  return String(value || '').normalize('NFKC').trim().toLocaleLowerCase('en-US');
}
export function validateCrossRecordConstraints(deviceRecords, projectRecords, eventRecords, issues) {
  const activeDevices = deviceRecords.filter((record) => record.status === 'active');
  const activeProjects = projectRecords.filter((record) => record.status === 'active');
  const deviceIds = new Set(activeDevices.map((record) => record.recordId));
  const projectIds = new Set(activeProjects.map((record) => record.recordId));
  const deviceLookups = new Map();
  const runtimeBindings = new Map();
  for (const record of activeDevices) {
    const profile = record.deviceProfile || {};
    for (const value of [profile.deviceId, profile.displayName, ...(profile.aliases || [])]) {
      const key = normalizedLookup(value);
      if (!key) continue;
      if (deviceLookups.has(key) && deviceLookups.get(key) !== record.recordId) {
        issues.push(`device name or alias ${JSON.stringify(value)} is ambiguous`);
      }
      deviceLookups.set(key, record.recordId);
    }
    for (const runtimeId of profile.runtimeDeviceIds || []) {
      const key = normalizedLookup(runtimeId);
      if (runtimeBindings.has(key) && runtimeBindings.get(key) !== record.recordId) {
        issues.push(`runtime device ${runtimeId} is bound to more than one logical device`);
      }
      runtimeBindings.set(key, record.recordId);
    }
  }
  const projectLookups = new Map();
  const locationLookups = new Map();
  for (const record of activeProjects) {
    const project = record.project || {};
    if (['maintained', 'paused'].includes(project.maintenanceStatus)
      && !deviceIds.has(projectActiveDeviceId(project))) {
      issues.push(`${record._filePath}: active device ${projectActiveDeviceId(project)} is not active`);
    }
    for (const location of project.locations || []) {
      if (!deviceIds.has(location.deviceId)) issues.push(`${record._filePath}: location device ${location.deviceId} is not active`);
      const locationKey = locationIdentityKey(location);
      if (locationLookups.has(locationKey) && locationLookups.get(locationKey) !== record.recordId) {
        issues.push(`project location ${location.path} on ${location.deviceId} belongs to more than one project`);
      }
      locationLookups.set(locationKey, record.recordId);
    }
    for (const serviceAccount of project.serviceAccounts || []) {
      if (!deviceIds.has(serviceAccount.deviceId)) {
        issues.push(`${record._filePath}: service account ${serviceAccount.provider} is assigned to inactive device ${serviceAccount.deviceId}`);
      }
    }
    for (const value of [project.projectId, project.displayName, ...(project.aliases || [])]) {
      const key = normalizedLookup(value);
      if (!key) continue;
      if (projectLookups.has(key) && projectLookups.get(key) !== record.recordId) {
        issues.push(`project name or alias ${JSON.stringify(value)} is ambiguous`);
      }
      projectLookups.set(key, record.recordId);
    }
  }

  const migrations = new Map();
  for (const record of eventRecords.filter((item) => item.status === 'active')) {
    const event = record.event || {};
    if (!projectIds.has(event.projectId)) issues.push(`${record._filePath}: event project ${event.projectId} is not active`);
    if (event.fromDeviceId && !deviceIds.has(event.fromDeviceId)) issues.push(`${record._filePath}: fromDeviceId is not active`);
    if (event.toDeviceId && !deviceIds.has(event.toDeviceId)) issues.push(`${record._filePath}: toDeviceId is not active`);
    const entries = migrations.get(event.migrationId) || [];
    entries.push(record);
    migrations.set(event.migrationId, entries);
  }
  const transition = new Map([
    ['migration-intent-detected', new Set(['migration-requested', 'migration-cancelled'])],
    ['migration-requested', new Set(['source-ready', 'migration-cancelled'])],
    ['source-ready', new Set(['destination-confirmed', 'migration-cancelled'])],
    ['destination-confirmed', new Set(['migration-completed', 'migration-cancelled'])],
    ['migration-completed', new Set()],
    ['migration-cancelled', new Set()],
  ]);
  const openByProject = new Map();
  for (const [migrationId, records] of migrations) {
    records.sort((left, right) => left.event.sequence - right.event.sequence);
    if (records[0] && !['migration-intent-detected', 'migration-requested'].includes(records[0].event.eventType)) {
      issues.push(`${records[0]._filePath}: migration must begin with intent detection or a request`);
    }
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index];
      const event = record.event;
      if (event.sequence !== index + 1) issues.push(`${record._filePath}: migration ${migrationId} has a sequence gap`);
      const previous = records[index - 1]?.event;
      if (previous) {
        if (Date.parse(event.observedAt) < Date.parse(previous.observedAt)) {
          issues.push(`${record._filePath}: migration observedAt cannot move backwards`);
        }
        if (event.previousEventId !== previous.eventId || event.previousEventHash !== previous.eventHash) {
          issues.push(`${record._filePath}: migration chain does not reference the previous event`);
        }
        if (!transition.get(previous.eventType)?.has(event.eventType)) {
          issues.push(`${record._filePath}: invalid transition ${previous.eventType} -> ${event.eventType}`);
        }
        const targetCanBeResolved = previous.eventType === 'migration-intent-detected'
          && !previous.toDeviceId && event.eventType === 'migration-requested' && Boolean(event.toDeviceId);
        if (event.projectId !== previous.projectId
          || event.fromDeviceId !== previous.fromDeviceId
          || (!targetCanBeResolved && event.toDeviceId !== previous.toDeviceId)) {
          issues.push(`${record._filePath}: migration identity changed within the event chain`);
        }
      }
    }
    const last = records.at(-1)?.event;
    if (last && !['migration-completed', 'migration-cancelled'].includes(last.eventType)) {
      if (openByProject.has(last.projectId)) issues.push(`project ${last.projectId} has more than one open migration`);
      openByProject.set(last.projectId, migrationId);
    }
    if (last?.eventType === 'migration-completed') {
      const project = activeProjects.find((record) => record.recordId === last.projectId)?.project;
      if (project && projectActiveDeviceId(project) !== last.toDeviceId) {
        issues.push(`completed migration ${migrationId} does not match project assignment`);
      }
    }
  }
}
