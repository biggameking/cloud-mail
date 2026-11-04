import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  currentRuntimeDeviceId,
  inspectProjectRegistration,
  listProjectPendingDecisions,
  loadProjectPortfolioSync,
  projectActiveDeviceId,
  projectIdFromName,
  resolveDeviceProfile,
  resolveProjectPendingDecision,
  resolveProjectRecord,
} from '../../hooks/project-portfolio-core.mjs';
import { auditProjectPortfolioActivation } from './project-portfolio-activation-health.mjs';
import { claimProjectRepository, reconcileWorkspaceRegistry } from './project-portfolio-claim.mjs';
import {
  assertCandidatePortfolio,
  deviceProfileRecord,
  isApply,
  isoNow,
  migrationViews,
  mutate,
  normalized,
  oneLine,
  optionalLine,
  portfolioSummary,
  projectRecord,
  publicPortfolio,
  readPortfolio,
  resolveDevice,
  resolveProject,
  sourceRoot,
  unique,
  writeRecord,
} from './project-portfolio-command-support.mjs';
import {
  planProjectParallelCoordination,
  readProjectParallelCoordinationRequest,
} from './project-parallel-coordination.mjs';

import { requestMove, transitionMigration, applyIntent } from './project-portfolio-migration-command.mjs';
import {
  setProjectServiceAccount,
  removeProjectServiceAccount,
  listProjectServiceAccounts,
  auditProjectServices,
} from './project-portfolio-service-command.mjs';

function parseArgs(argv) {
  const positionals = [];
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith('--')) {
      positionals.push(argument);
      continue;
    }
    const raw = argument.slice(2);
    const equal = raw.indexOf('=');
    if (equal >= 0) {
      options[raw.slice(0, equal)] = raw.slice(equal + 1);
      continue;
    }
    const next = argv[index + 1];
    if (next && !next.startsWith('--')) {
      options[raw] = next;
      index += 1;
    } else {
      options[raw] = true;
    }
  }
  return { positionals, options };
}
async function importPortfolio(root, options) {
  const inputPath = path.resolve(oneLine(options.file, '--file'));
  const payload = JSON.parse(await fs.readFile(inputPath, 'utf8'));
  if (payload?.schemaVersion !== 1 || payload?.recordType !== 'project-portfolio-import') {
    throw new Error('portfolio import must be a schemaVersion 1 project-portfolio-import');
  }
  const observedAt = isoNow({ now: payload.observedAt || options.now });
  const devices = (payload.devices || []).map((device) => deviceProfileRecord(device, observedAt));
  const deviceIds = new Set(devices.map((record) => record.recordId));
  if (deviceIds.size !== devices.length) throw new Error('portfolio import contains duplicate device IDs');
  const projects = [];
  const seenNames = new Map();
  for (const column of payload.columns || []) {
    const assignedDeviceId = oneLine(column.deviceId, 'columns[].deviceId');
    if (!deviceIds.has(assignedDeviceId)) throw new Error(`column references unknown device ${assignedDeviceId}`);
    for (const raw of column.projects || []) {
      const input = typeof raw === 'string' ? { displayName: raw } : raw;
      const key = normalized(input.displayName || input.name);
      if (seenNames.has(key)) {
        if (seenNames.get(key) === assignedDeviceId) continue;
        throw new Error(`project ${input.displayName || input.name} appears under more than one device`);
      }
      seenNames.set(key, assignedDeviceId);
      projects.push(projectRecord({ ...input, assignedDeviceId, provenance: payload.source || 'manual-import' }, observedAt));
    }
  }
  return mutate(root, isApply(options), async (portfolio, actions) => {
    const existingDevices = new Map(portfolio.deviceProfiles.map((record) => [record.recordId, record]));
    const existingProjects = new Map(portfolio.projects.map((record) => [record.recordId, record]));
    const nextDevices = [];
    const nextProjects = [];
    for (const record of devices) {
      const existing = existingDevices.get(record.recordId);
      if (existing && JSON.stringify(existing.deviceProfile) !== JSON.stringify(record.deviceProfile) && options.replace !== true) {
        throw new Error(`device ${record.recordId} differs from import; pass --replace to update it`);
      }
      nextDevices.push(existing && options.replace !== true ? existing : record);
    }
    for (const record of projects) {
      const existing = existingProjects.get(record.recordId);
      if (existing && JSON.stringify(existing.project) !== JSON.stringify(record.project) && options.replace !== true) {
        throw new Error(`project ${record.recordId} differs from import; pass --replace to update it`);
      }
      if (existing && projectActiveDeviceId(existing.project) !== projectActiveDeviceId(record.project)) {
        throw new Error(`project ${record.recordId} assignment changes require devrules projects move`);
      }
      if (existing && options.replace === true) {
        nextProjects.push({
          ...record,
          updatedAt: existing.updatedAt > record.updatedAt ? existing.updatedAt : record.updatedAt,
          project: {
            ...record.project,
            aliases: unique([...(record.project.aliases || []), ...(existing.project.aliases || [])]),
            repositoryNames: unique([...(record.project.repositoryNames || []), ...(existing.project.repositoryNames || [])]),
            locations: existing.project.locations || [],
            overviewDocuments: existing.project.overviewDocuments || [],
            serviceAccounts: record.project.serviceAccounts || existing.project.serviceAccounts || [],
          },
        });
      } else {
        nextProjects.push(existing || record);
      }
    }
    assertCandidatePortfolio(portfolio, { deviceProfiles: nextDevices, projects: nextProjects });
    for (const record of nextDevices) await writeRecord(root, 'deviceProfiles', record, isApply(options), actions);
    for (const record of nextProjects) await writeRecord(root, 'projects', record, isApply(options), actions);
    return { command: 'import', status: isApply(options) ? 'applied' : 'dry-run', inputPath,
      imported: { deviceCount: devices.length, projectCount: projects.length } };
  });
}

async function bindDevice(root, options) {
  const observedAt = isoNow(options);
  return mutate(root, isApply(options), async (portfolio, actions) => {
    const record = resolveDevice(portfolio, oneLine(options.device, '--device'));
    const runtimeId = optionalLine(options['runtime-device-id']) || currentRuntimeDeviceId();
    const occupied = resolveDeviceProfile(portfolio, runtimeId);
    if (occupied && occupied.recordId !== record.recordId) {
      throw new Error(`runtime device ${runtimeId} is already bound to ${occupied.deviceProfile.displayName}`);
    }
    const next = {
      ...record,
      updatedAt: observedAt,
      deviceProfile: {
        ...record.deviceProfile,
        runtimeDeviceIds: unique([...record.deviceProfile.runtimeDeviceIds, runtimeId]),
      },
    };
    assertCandidatePortfolio(portfolio, { deviceProfiles: [next] });
    await writeRecord(root, 'deviceProfiles', next, isApply(options), actions);
    return { command: 'device-bind', status: isApply(options) ? 'applied' : 'dry-run', deviceProfile: next.deviceProfile };
  });
}

async function addProject(root, options) {
  const observedAt = isoNow(options);
  return mutate(root, isApply(options), async (portfolio, actions) => {
    const displayName = oneLine(options.name, '--name');
    const existing = resolveProjectRecord(portfolio, displayName)?.record || null;
    const runtime = resolveDeviceProfile(portfolio, currentRuntimeDeviceId());
    const device = resolveDevice(portfolio, options.device || runtime?.recordId || '');
    if (existing && projectActiveDeviceId(existing.project) !== device.recordId) {
      throw new Error(`project ${existing.recordId} assignment changes require devrules projects move`);
    }
    const repo = options.repo ? path.resolve(String(options.repo)) : '';
    const location = repo ? [{ deviceId: device.recordId, path: repo, status: 'active' }] : [];
    const next = projectRecord({
      projectId: existing?.recordId || projectIdFromName(displayName),
      displayName,
      aliases: existing?.project?.aliases || [],
      maintenanceStatus: options.status || existing?.project?.maintenanceStatus || 'maintained',
      activeDeviceId: device.recordId,
      locations: existing?.project?.locations?.length ? existing.project.locations : location,
      repositoryNames: existing?.project?.repositoryNames || [],
      overviewDocuments: existing?.project?.overviewDocuments || [],
      serviceAccounts: existing?.project?.serviceAccounts || [],
      provenance: existing?.project?.provenance || 'manual-cli',
    }, observedAt);
    assertCandidatePortfolio(portfolio, { projects: [next] });
    await writeRecord(root, 'projects', next, isApply(options), actions);
    return { command: 'add', status: isApply(options) ? 'applied' : 'dry-run', project: next.project };
  });
}

async function setProjectStatus(root, options) {
  const observedAt = isoNow(options);
  return mutate(root, isApply(options), async (portfolio, actions) => {
    const record = resolveProject(portfolio, oneLine(options.project, '--project'));
    const status = oneLine(options.status, '--status');
    if (!['maintained', 'paused', 'archived', 'excluded'].includes(status)) throw new Error('status is invalid');
    const next = { ...record, updatedAt: observedAt, project: { ...record.project, maintenanceStatus: status } };
    assertCandidatePortfolio(portfolio, { projects: [next] });
    await writeRecord(root, 'projects', next, isApply(options), actions);
    return { command: 'set-status', status: isApply(options) ? 'applied' : 'dry-run', project: next.project };
  });
}

// Kinds eligible for batch resolution: high-volume, low-blast-radius queues
// where the recommended action is uniform. Everything else stays
// individual-review-only by design.
const BATCH_ELIGIBLE_KINDS = new Set(['project-registration', 'device-governance']);
const BATCH_DISPOSITIONS = new Set(['accepted', 'declined', 'superseded']);

function pendingDecisionDigest(decisions, options = {}) {
  const nowMs = Number.isFinite(Date.parse(options.now)) ? Date.parse(options.now) : Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  const byKind = {};
  const byRepo = {};
  let oldest = null;
  for (const decision of decisions) {
    const kind = byKind[decision.kind] || (byKind[decision.kind] = {
      count: 0,
      batchEligible: BATCH_ELIGIBLE_KINDS.has(decision.kind),
      recommendedActions: {},
      ageBuckets: { under7d: 0, between7and30d: 0, over30d: 0 },
      totalOccurrences: 0,
    });
    kind.count += 1;
    kind.totalOccurrences += decision.occurrenceCount;
    if (decision.recommendedAction) {
      kind.recommendedActions[decision.recommendedAction] = (kind.recommendedActions[decision.recommendedAction] || 0) + 1;
    }
    const ageMs = nowMs - Date.parse(decision.firstObservedAt);
    kind.ageBuckets[ageMs > 30 * DAY ? 'over30d' : ageMs > 7 * DAY ? 'between7and30d' : 'under7d'] += 1;
    byRepo[decision.repoPath] = (byRepo[decision.repoPath] || 0) + 1;
    if (!oldest || decision.firstObservedAt < oldest.firstObservedAt) oldest = decision;
  }
  for (const kind of Object.values(byKind)) {
    const top = Object.entries(kind.recommendedActions).sort((a, b) => b[1] - a[1])[0];
    kind.dominantRecommendedAction = top ? top[0] : '';
    delete kind.recommendedActions;
  }
  const topRepos = Object.entries(byRepo).sort((a, b) => b[1] - a[1]).slice(0, 10)
    .map(([repoPath, count]) => ({ repoPath, count }));
  return {
    pendingCount: decisions.length,
    byKind: Object.fromEntries(Object.entries(byKind).sort((a, b) => b[1].count - a[1].count)),
    topRepos,
    oldestPending: oldest
      ? { decisionId: oldest.decisionId, kind: oldest.kind, firstObservedAt: oldest.firstObservedAt, question: oldest.question }
      : null,
  };
}

function runPendingDecisionCommand(positionals, options) {
  const subcommand = positionals[1] || 'list';
  const shared = {
    dataRoot: options['decision-root'],
    homeDir: options['decision-home'],
    now: options.now,
  };
  if (subcommand === 'list') {
    const decisions = listProjectPendingDecisions({
      ...shared,
      repoPath: options.repo ? path.resolve(String(options.repo)) : '',
      status: options.status || 'pending',
    });
    return {
      schemaVersion: 1,
      command: 'pending-decision-list',
      status: 'pass',
      count: decisions.length,
      decisions,
    };
  }
  if (subcommand === 'digest') {
    const decisions = listProjectPendingDecisions({
      ...shared,
      repoPath: options.repo ? path.resolve(String(options.repo)) : '',
      status: 'pending',
    });
    return {
      schemaVersion: 1,
      command: 'pending-decision-digest',
      status: 'pass',
      ...pendingDecisionDigest(decisions, { now: options.now }),
    };
  }
  if (subcommand === 'batch-resolve') {
    const kind = oneLine(options.kind, '--kind');
    if (!BATCH_ELIGIBLE_KINDS.has(kind)) {
      throw new Error(`kind is not batch-eligible: ${kind || '(missing)'}; batch resolution is restricted to: ${[...BATCH_ELIGIBLE_KINDS].join(', ')} — resolve other kinds individually`);
    }
    const disposition = oneLine(options.disposition, '--disposition');
    if (!BATCH_DISPOSITIONS.has(disposition)) {
      throw new Error(`batch disposition must use: ${[...BATCH_DISPOSITIONS].join(', ')} (completed requires the accepted-then-complete flow)`);
    }
    const candidates = listProjectPendingDecisions({ ...shared, status: 'pending' })
      .filter((decision) => decision.kind === kind)
      .filter((decision) => !options.repo || decision.repoPath === path.resolve(String(options.repo)));
    const apply = isApply(options);
    const batchDigest = crypto.createHash('sha256').update(JSON.stringify({
      kind,
      disposition,
      repo: options.repo ? path.resolve(String(options.repo)) : null,
      candidates,
    })).digest('hex');
    if (apply && candidates.length > 0 && options['expected-batch-digest'] !== batchDigest) {
      throw new Error('batch changed or was not reviewed: dry-run with --json, inspect every candidate, then pass --expected-batch-digest from that exact preview');
    }
    const results = [];
    const failures = [];
    if (apply) {
      for (const candidate of candidates) {
        try {
          const resolved = resolveProjectPendingDecision(candidate.decisionId, disposition, {
            ...shared, apply: true, expectedRecord: candidate,
          });
          results.push({ decisionId: candidate.decisionId, status: resolved.status });
        } catch (error) {
          failures.push({ decisionId: candidate.decisionId, error: error.message });
        }
      }
    }
    return {
      schemaVersion: 1,
      command: 'pending-decision-batch-resolve',
      status: failures.length ? 'partial-failure' : apply ? 'resolved' : 'dry-run',
      applied: apply,
      kind,
      disposition,
      matched: candidates.length,
      resolved: results.length,
      failed: failures.length,
      batchDigest,
      preview: candidates.map((decision) => ({
        decisionId: decision.decisionId,
        repoPath: decision.repoPath,
        question: decision.question,
        recommendedAction: decision.recommendedAction,
        occurrenceCount: decision.occurrenceCount,
      })),
      results: apply ? results : [],
      failures,
    };
  }
  if (subcommand === 'resolve') {
    const resolved = resolveProjectPendingDecision(
      oneLine(options.id, '--id'),
      oneLine(options.disposition, '--disposition'),
      { ...shared, apply: isApply(options) },
    );
    return {
      schemaVersion: 1,
      command: 'pending-decision-resolve',
      status: resolved.status,
      applied: resolved.applied,
      decision: resolved.decision,
    };
  }
  throw new Error(`unknown projects pending-decision command: ${subcommand}`);
}

function render(result) {
  if (result.command === 'list') {
    return [
      `Global project portfolio: ${result.summary.projectCount} projects on ${result.summary.deviceCount} devices`,
      ...result.deviceProfiles.map((device) => {
        const count = result.projects.filter((project) => projectActiveDeviceId(project) === device.deviceId).length;
        return `- ${device.displayName} (${device.deviceId}): ${count} project(s); runtime bindings=${device.runtimeDeviceIds.length}`;
      }),
    ].join('\n');
  }
  if (result.command === 'inspect') {
    const registration = result.registration;
    const deviceLine = registration.status === 'device-mismatch'
      ? `Current device: ${registration.currentDeviceName || registration.currentDeviceId || 'unknown'} (${registration.currentDeviceId || 'unknown'}); primary sync device: ${registration.primaryDeviceName || registration.primaryDeviceId || 'unknown'} (${registration.primaryDeviceId || 'unknown'})`
      : registration.deviceRecord
        ? `Device: ${registration.deviceRecord.deviceProfile.displayName} (${registration.currentDeviceId || registration.deviceRecord.deviceProfile.deviceId})`
        : '';
    return [
      `Project registration: ${registration.status}`,
      registration.projectRecord ? `Project: ${registration.projectRecord.project.displayName}` : '',
      deviceLine,
      registration.advisory || '',
    ].filter(Boolean).join('\n');
  }
  if (result.command === 'doctor') {
    return [`Project portfolio: ${result.status}`, `Devices: ${result.summary.deviceCount}; projects: ${result.summary.projectCount}; locations: ${result.summary.locationCount} (${result.summary.replicaLocationCount} secondary locations); documents: ${result.summary.overviewDocumentCount}; events: ${result.summary.eventCount}; open migrations: ${result.summary.openMigrationCount}`,
      result.activation ? `Activation policy: ${result.activation.status}; ${result.activation.repositoryCount} current-device active repositories; ${result.activation.violationCount} forbidden hosted-automation file(s)` : '',
      ...(result.issues || []).map((issue) => `ERROR ${issue}`)].join('\n');
  }
  if (result.command === 'history') {
    return [`Migration history: ${result.migrations.length}`, ...result.migrations.map((migration) =>
      `- ${migration.migrationId}: ${migration.projectId} ${migration.fromDeviceId} -> ${migration.toDeviceId || '?'} (${migration.status}, ${migration.events.length} event(s))`)].join('\n');
  }
  if (result.command === 'service-account-list') {
    return [`Project service accounts: ${result.count}`, ...result.serviceAccounts.map((entry) => (
      `- ${entry.projectName} / ${entry.provider} / ${entry.deviceId}: ${entry.login} (${entry.status})`
    ))].join('\n');
  }
  if (result.command === 'service-account-set' || result.command === 'service-account-remove') {
    return [`Project service account ${result.command.endsWith('set') ? 'set' : 'removed'}: ${result.project.displayName}`,
      ...(result.actions || []).map((action) => `- ${action.action}: ${action.path}`)].join('\n');
  }
  if (result.command === 'service-audit') {
    return [`Project service audit: ${result.status}; detected=${result.summary.detectedProviderCount}; mapped=${result.summary.mappedProviderCount}; missing=${result.summary.missingCount}; unavailable=${result.summary.unavailableLocationCount}`,
      ...result.missing.map((item) => `- missing ${item.projectName} / ${item.provider} / ${item.deviceId}`),
      ...result.needsReview.map((item) => `- review ${item.projectName} / ${item.provider} / ${item.deviceId} (${item.coverage})`)].join('\n');
  }
  if (result.command === 'pending-decision-list') {
    return [`Project pending decisions: ${result.count}`, ...result.decisions.map((decision) => (
      `- ${decision.decisionId}: ${decision.kind} (${decision.status}) ${decision.question}`
    ))].join('\n');
  }
  if (result.command === 'pending-decision-resolve') {
    return `Project pending decision ${result.decision.decisionId}: ${result.status}`;
  }
  if (result.command === 'pending-decision-digest') {
    const lines = [`Project pending decision digest: ${result.pendingCount} pending`];
    for (const [kind, info] of Object.entries(result.byKind)) {
      lines.push(
        `- ${kind}: ${info.count} pending (${info.totalOccurrences} occurrences; age <7d=${info.ageBuckets.under7d} 7-30d=${info.ageBuckets.between7and30d} >30d=${info.ageBuckets.over30d})`
          + `${info.batchEligible ? ' [batch-eligible]' : ' [individual review only]'}`,
      );
      if (info.dominantRecommendedAction) lines.push(`  dominant recommendation: ${info.dominantRecommendedAction}`);
    }
    if (result.topRepos.length) {
      lines.push('Top repositories:');
      for (const repo of result.topRepos) lines.push(`- ${repo.count}× ${repo.repoPath}`);
    }
    if (result.oldestPending) {
      lines.push(`Oldest: ${result.oldestPending.decisionId} (${result.oldestPending.kind}, since ${result.oldestPending.firstObservedAt})`);
    }
    lines.push('Batch lane: dry-run --json, review every candidate, then --apply --expected-batch-digest <preview digest>');
    return lines.join('\n');
  }
  if (result.command === 'pending-decision-batch-resolve') {
    const lines = [
      `Project pending decision batch-resolve (${result.kind} -> ${result.disposition}): ${result.status}`,
      `Matched: ${result.matched}; resolved: ${result.resolved}; failed: ${result.failed}`,
      `Batch digest: ${result.batchDigest}`,
    ];
    if (!result.applied) lines.push('Dry-run only — re-run with --apply to resolve the matched records.');
    for (const failure of result.failures) lines.push(`- FAILED ${failure.decisionId}: ${failure.error}`);
    for (const item of result.preview.slice(0, 10)) lines.push(`- ${item.decisionId}: ${item.question}`);
    if (result.matched > 10) lines.push(`- +${result.matched - 10} more matched record(s)`);
    return lines.join('\n');
  }
  if (result.command === 'projects coordination plan') {
    return `Project coordination: ${result.status} (${result.acceptanceLanes.length} online lane(s), ${result.offlineAdvisoryLanes.length} offline advisory lane(s))`;
  }
  return [`Project portfolio ${result.command}: ${result.status}`, ...(result.actions || []).map((action) => `- ${action.action}: ${action.path}`)].join('\n');
}

function output(result, options, context) {
  const text = options.json === true ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`;
  context.stdout(text);
}

export async function runProjectPortfolioCli(argv, context = {}) {
  const { positionals, options } = parseArgs(argv);
  const command = positionals[0] || 'list';
  const root = sourceRoot(options);
  let result;
  if (command === 'list') {
    result = { command, ...publicPortfolio(readPortfolio(root), { device: options.device, status: options.status }) };
  } else if (command === 'inspect') {
    const repo = path.resolve(String(options.repo || process.cwd()));
    result = { schemaVersion: 1, command, status: 'pass', registration: inspectProjectRegistration(repo, { registryRoot: root }) };
    delete result.registration.portfolio;
  } else if (command === 'doctor') {
    const portfolio = loadProjectPortfolioSync(root);
    const activation = await auditProjectPortfolioActivation(portfolio);
    const activationIssues = activation.violations.map(({ repo, path: relativePath }) => (
      `forbidden hosted automation is present in ${repo}: ${relativePath}`
    ));
    const issues = [...portfolio.issues, ...activationIssues];
    result = {
      schemaVersion: 1,
      command,
      status: issues.length ? 'fail' : portfolio.status,
      summary: portfolioSummary(portfolio),
      issues,
      activation,
    };
  } else if (command === 'import') {
    result = await importPortfolio(root, options);
  } else if (command === 'device-bind') {
    result = await bindDevice(root, options);
  } else if (command === 'add') {
    result = await addProject(root, options);
  } else if (command === 'service-account') {
    const subcommand = positionals[1] || 'list';
    if (subcommand === 'list') result = listProjectServiceAccounts(root, options);
    else if (subcommand === 'set') result = await setProjectServiceAccount(root, options);
    else if (subcommand === 'remove') result = await removeProjectServiceAccount(root, options);
    else throw new Error(`unknown projects service-account command: ${subcommand}`);
  } else if (command === 'service-audit') {
    result = await auditProjectServices(root, options);
  } else if (command === 'pending-decision') {
    result = runPendingDecisionCommand(positionals, options);
  } else if (command === 'coordination' && (positionals[1] || 'plan') === 'plan') {
    if (options.apply === true) throw new Error('projects coordination plan is read-only and does not accept --apply');
    result = planProjectParallelCoordination(await readProjectParallelCoordinationRequest(oneLine(options.file, '--file')));
  } else if (command === 'claim') {
    result = await claimProjectRepository(root, options);
  } else if (command === 'reconcile-registry') {
    result = await reconcileWorkspaceRegistry(root, options);
  } else if (command === 'set-status') {
    result = await setProjectStatus(root, options);
  } else if (command === 'move') {
    result = await requestMove(root, options);
  } else if (command === 'ready') {
    result = await transitionMigration(root, options, 'source-ready');
  } else if (command === 'confirm') {
    result = await transitionMigration(root, options, 'destination-confirmed');
  } else if (command === 'cancel') {
    result = await transitionMigration(root, options, 'migration-cancelled');
  } else if (command === 'intent-apply') {
    result = await applyIntent(root, options);
  } else if (command === 'history') {
    const portfolio = readPortfolio(root);
    const projectId = options.project ? resolveProject(portfolio, options.project).recordId : '';
    result = { schemaVersion: 1, command, status: 'pass', migrations: migrationViews(portfolio, projectId) };
  } else {
    throw new Error(`unknown projects command: ${command}`);
  }
  output(result, options, context);
  return { exitCode: ['fail', 'portfolio-invalid', 'partial-failure'].includes(result.status) ? 1 : 0, result };
}
