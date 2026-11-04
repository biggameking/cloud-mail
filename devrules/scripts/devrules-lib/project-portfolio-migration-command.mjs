import fs from 'node:fs/promises';
import path from 'node:path';

import {
  currentRuntimeDeviceId,
  mergeProjectLocation,
  projectActiveDeviceId,
  resolveDeviceProfile,
  resolveProjectRecord,
} from '../../hooks/project-portfolio-core.mjs';
import { atomicWriteFile } from './safe-files.mjs';
import {
  assertCandidatePortfolio,
  eventRecord,
  isApply,
  isoNow,
  migrationViews,
  mutate,
  newMigrationId,
  oneLine,
  openMigration,
  optionalLine,
  resolveDevice,
  resolveProject,
  writeNewEvent,
  writeRecord,
} from './project-portfolio-command-support.mjs';

function directPromotionRepo(portfolio, project, targetDeviceId, options) {
  const requestedRepo = options.repo ? path.resolve(String(options.repo)) : '';
  const targetLocations = project.project.locations.filter((location) => location.deviceId === targetDeviceId);
  if (!requestedRepo) {
    if (targetLocations.length !== 1) {
      throw new Error('user-authorized direct promotion requires --repo when the target location is not unique');
    }
    return path.resolve(targetLocations[0].path);
  }
  const matchingLocation = project.project.locations.find((location) => path.resolve(location.path) === requestedRepo);
  if (matchingLocation && matchingLocation.deviceId !== targetDeviceId) {
    throw new Error(`--repo must identify a location on ${targetDeviceId}`);
  }
  const exactProject = resolveProjectRecord(portfolio, '', { repoPath: requestedRepo });
  if (exactProject?.matchBasis === 'exact-path' && exactProject.record.recordId !== project.recordId) {
    throw new Error(`--repo is already registered to project ${exactProject.record.recordId}`);
  }
  return requestedRepo;
}

function promotedProjectRecord(project, migration, repo, observedAt, evidenceSource) {
  let locations = project.project.locations.map((location) => location.status === 'active'
    ? { ...location, status: 'replica' }
    : location);
  const existingTarget = locations.find((location) => location.deviceId === migration.toDeviceId
    && (!repo || path.resolve(location.path) === repo));
  if (repo || existingTarget) {
    const targetLocation = {
      ...(existingTarget || {}),
      deviceId: migration.toDeviceId,
      path: repo || existingTarget.path,
      status: 'active',
      directoryName: existingTarget?.directoryName || path.basename(repo || existingTarget.path),
      lastObservedAt: observedAt,
      evidence: { source: evidenceSource, observedAt, matchBasis: repo ? 'confirmed-path' : 'known-secondary-location' },
    };
    locations = mergeProjectLocation(locations, targetLocation);
  }
  return {
    ...project,
    updatedAt: observedAt,
    project: { ...project.project, activeDeviceId: migration.toDeviceId,
      assignedDeviceId: migration.toDeviceId, locations },
  };
}

async function requestMove(root, options) {
  const observedAt = isoNow(options);
  return mutate(root, isApply(options), async (portfolio, actions) => {
    const project = resolveProject(portfolio, oneLine(options.project, '--project'));
    const target = resolveDevice(portfolio, oneLine(options['to-device'], '--to-device'));
    if (projectActiveDeviceId(project.project) === target.recordId) throw new Error('project is already assigned to the target device');
    const direct = options['user-authorized'] === true;
      const directNote = 'User-authorized direct promotion on the target device; source-device readiness is waived and prior locations remain secondary locations.';
    let repo = '';
    if (direct) {
      const runtimeDevice = resolveDeviceProfile(portfolio, currentRuntimeDeviceId());
      if (!runtimeDevice || runtimeDevice.recordId !== target.recordId) {
        throw new Error(`user-authorized direct promotion must run on ${target.recordId}`);
      }
      repo = directPromotionRepo(portfolio, project, target.recordId, options);
    }
    const open = openMigration(portfolio, project.recordId);
    let migrationId = optionalLine(options.migration);
    let previous = null;
    if (open) {
      if (!direct && open.status !== 'migration-intent-detected') {
        throw new Error(`project already has open migration ${open.migrationId}`);
      }
      if (migrationId && migrationId !== open.migrationId) throw new Error(`project open migration is ${open.migrationId}`);
      if (direct && open.toDeviceId && open.toDeviceId !== target.recordId) {
        throw new Error(`project open migration targets ${open.toDeviceId}, not ${target.recordId}`);
      }
      migrationId = open.migrationId;
      previous = open.events.at(-1);
    }
    migrationId ||= newMigrationId(project.recordId, observedAt, target.recordId);
    const request = eventRecord({
      migrationId,
      projectId: project.recordId,
      eventType: 'migration-requested',
      fromDeviceId: projectActiveDeviceId(project.project),
      toDeviceId: target.recordId,
      sequence: previous ? previous.sequence + 1 : 1,
      previous,
      source: direct ? 'manual' : 'cli',
      note: direct ? (optionalLine(options.note) || directNote) : options.note,
      observedAt,
    });
    if (!direct) {
      assertCandidatePortfolio(portfolio, { events: [request] });
      await writeNewEvent(root, request, isApply(options), actions);
      return { command: 'move', status: isApply(options) ? 'applied' : 'dry-run', migration: request.event };
    }

    const producedRecords = [];
    const produced = [];
    if (!previous || previous.eventType === 'migration-intent-detected') {
      producedRecords.push(request);
      produced.push(request.event);
      previous = request.event;
    }
    const directEvents = [
      ['migration-requested', 'source-ready'],
      ['source-ready', 'destination-confirmed'],
      ['destination-confirmed', 'migration-completed'],
    ];
    let nextProject = null;
    for (const [fromState, nextState] of directEvents) {
      if (previous.eventType !== fromState) continue;
      const next = eventRecord({
        migrationId,
        projectId: project.recordId,
        eventType: nextState,
        fromDeviceId: projectActiveDeviceId(project.project),
        toDeviceId: target.recordId,
        sequence: previous.sequence + 1,
        previous,
        source: 'manual',
        note: optionalLine(options.note) || directNote,
        observedAt,
      });
      producedRecords.push(next);
      produced.push(next.event);
      previous = next.event;
      if (nextState === 'migration-completed') {
        nextProject = promotedProjectRecord(project, {
          fromDeviceId: projectActiveDeviceId(project.project),
          toDeviceId: target.recordId,
        }, repo, observedAt, 'user-authorized-migration');
      }
    }
    if (previous.eventType !== 'migration-completed') {
      throw new Error(`user-authorized direct promotion cannot continue from ${previous.eventType}`);
    }
    assertCandidatePortfolio(portfolio, { events: producedRecords, projects: [nextProject] });
    for (const event of producedRecords) await writeNewEvent(root, event, isApply(options), actions);
    await writeRecord(root, 'projects', nextProject, isApply(options), actions);
    return {
      command: 'move',
      status: isApply(options) ? 'applied' : 'dry-run',
      directPromotion: true,
      targetRepo: repo,
      migrationId,
      migration: produced.at(-1),
      events: produced,
      project: nextProject.project,
    };
  });
}

async function transitionMigration(root, options, eventType) {
  const observedAt = isoNow(options);
  return mutate(root, isApply(options), async (portfolio, actions) => {
    const migrationId = oneLine(options.migration, '--migration');
    const migration = migrationViews(portfolio).find((candidate) => candidate.migrationId === migrationId);
    if (!migration) throw new Error(`migration is not registered: ${migrationId}`);
    const previous = migration.events.at(-1);
    const project = resolveProject(portfolio, migration.projectId);
    const expected = {
      'source-ready': 'migration-requested',
      'destination-confirmed': 'source-ready',
      'migration-cancelled': null,
    }[eventType];
    if (expected && previous.eventType !== expected) throw new Error(`${eventType} requires current state ${expected}`);
    if (eventType === 'migration-cancelled'
      && ['migration-completed', 'migration-cancelled'].includes(previous.eventType)) throw new Error('migration is already closed');
    if (eventType === 'source-ready') {
      const runtimeDevice = resolveDeviceProfile(portfolio, currentRuntimeDeviceId());
      if (!runtimeDevice || runtimeDevice.recordId !== migration.fromDeviceId) {
        throw new Error(`source readiness must run on ${migration.fromDeviceId}`);
      }
    }
    if (eventType === 'destination-confirmed') {
      const runtimeDevice = resolveDeviceProfile(portfolio, currentRuntimeDeviceId());
      if (!runtimeDevice || runtimeDevice.recordId !== migration.toDeviceId) {
        throw new Error(`destination confirmation must run on ${migration.toDeviceId}`);
      }
    }
    const record = eventRecord({
      migrationId,
      projectId: migration.projectId,
      eventType,
      fromDeviceId: migration.fromDeviceId,
      toDeviceId: migration.toDeviceId,
      sequence: previous.sequence + 1,
      previous,
      note: options.note,
      observedAt,
    });
    const producedRecords = [record];
    const produced = [record.event];
    let nextProject = null;
    if (eventType === 'destination-confirmed') {
      const completed = eventRecord({
        migrationId,
        projectId: migration.projectId,
        eventType: 'migration-completed',
        fromDeviceId: migration.fromDeviceId,
        toDeviceId: migration.toDeviceId,
        sequence: record.event.sequence + 1,
        previous: record.event,
        note: options.note,
        observedAt,
      });
      producedRecords.push(completed);
      produced.push(completed.event);
      const repo = options.repo ? path.resolve(String(options.repo)) : '';
      nextProject = promotedProjectRecord(project, migration, repo, observedAt, 'migration-confirmation');
    }
    assertCandidatePortfolio(portfolio, {
      events: producedRecords,
      ...(nextProject ? { projects: [nextProject] } : {}),
    });
    for (const event of producedRecords) await writeNewEvent(root, event, isApply(options), actions);
    if (nextProject) await writeRecord(root, 'projects', nextProject, isApply(options), actions);
    return { command: eventType, status: isApply(options) ? 'applied' : 'dry-run', migrationId, events: produced };
  });
}

async function applyIntent(root, options) {
  const intentPath = path.resolve(oneLine(options.intent, '--intent'));
  const intent = JSON.parse(await fs.readFile(intentPath, 'utf8'));
  if (intent?.schemaVersion !== 1 || intent?.recordType !== 'project-migration-intent'
    || !/^intent-[a-f0-9]{20}$/.test(intent?.intentId || '') || intent?.status !== 'pending'
    || !/^sha256:[a-f0-9]{64}$/.test(intent?.promptHash || '')
    || !Number.isFinite(Date.parse(intent?.detectedAt || ''))
    || !optionalLine(intent?.sourceSurface)
    || intent?.signalClass !== 'cross-device-development'
    || !path.isAbsolute(String(intent?.repoPath || ''))) {
    throw new Error('intent receipt is invalid or already reconciled');
  }
  const observedAt = isoNow({ now: intent.detectedAt });
  const result = await mutate(root, isApply(options), async (portfolio, actions) => {
    const project = resolveProject(portfolio, intent.projectId);
    const from = resolveDevice(portfolio, intent.fromDeviceId);
    const target = intent.toDeviceId ? resolveDevice(portfolio, intent.toDeviceId) : null;
    if (projectActiveDeviceId(project.project) !== from.recordId) {
      throw new Error(`intent source ${from.recordId} does not own project ${project.recordId}`);
    }
    const receiptProject = resolveProjectRecord(portfolio, '', { repoPath: intent.repoPath })?.record;
    if (!receiptProject || receiptProject.recordId !== project.recordId) {
      throw new Error('intent repository does not resolve to the recorded project');
    }
    const runtime = resolveDeviceProfile(portfolio, currentRuntimeDeviceId());
    if (!runtime || runtime.recordId !== from.recordId) {
      throw new Error(`intent reconciliation must run on ${from.recordId}`);
    }
    if (target?.recordId === from.recordId) throw new Error('migration target must differ from the source device');
    const existing = migrationViews(portfolio, project.recordId)
      .find((migration) => migration.events[0]?.intentId === intent.intentId);
    if (existing) {
      return { command: 'intent-apply', status: 'unchanged', migrationId: existing.migrationId };
    }
    const open = openMigration(portfolio, project.recordId);
    if (open) {
      if (open.events[0]?.intentId !== intent.intentId) throw new Error(`project already has open migration ${open.migrationId}`);
      return { command: 'intent-apply', status: 'unchanged', migrationId: open.migrationId };
    }
    const migrationId = newMigrationId(project.recordId, observedAt, intent.intentId);
    const detected = eventRecord({
      migrationId,
      projectId: project.recordId,
      eventType: 'migration-intent-detected',
      fromDeviceId: from.recordId,
      toDeviceId: target?.recordId || '',
      sequence: 1,
      source: 'agent-detected',
      observedAt,
      intentId: intent.intentId,
    });
    const eventRecords = [detected];
    const events = [detected.event];
    if (target) {
      const requested = eventRecord({
        migrationId,
        projectId: project.recordId,
        eventType: 'migration-requested',
        fromDeviceId: from.recordId,
        toDeviceId: target.recordId,
        sequence: 2,
        previous: detected.event,
        source: 'agent-detected',
        observedAt,
        intentId: intent.intentId,
      });
      eventRecords.push(requested);
      events.push(requested.event);
    }
    assertCandidatePortfolio(portfolio, { events: eventRecords });
    for (const event of eventRecords) await writeNewEvent(root, event, isApply(options), actions);
    return { command: 'intent-apply', status: isApply(options) ? 'applied' : 'dry-run', migrationId, events };
  });
  if (isApply(options)) {
    const recorded = { ...intent, status: 'recorded', recordedAt: isoNow(options), migrationId: result.migrationId };
    await atomicWriteFile(intentPath, `${JSON.stringify(recorded, null, 2)}\n`, { mode: 0o600 });
  }
  return { ...result, intentPath };
}

export { requestMove, transitionMigration, applyIntent };
