import { isApply } from './cli-io.mjs';
import { ensureTemplateAutoUpdateAgent, templateAutoUpdateAgentStatus, uninstallTemplateAutoUpdateAgent } from './template-auto-update-agent.mjs';
import {
  readTemplateAutoUpdateHistory,
  runTemplateAutoUpdate,
  runTemplateReleaseRollback,
} from './template-auto-update-core.mjs';
import { clearTemplateReleasePin, readTemplateReleasePin, setTemplateReleasePin } from './template-release-controls.mjs';
import { readTemplateAutoUpdateStatus } from './template-auto-update-status.mjs';
import { attachAppliedSourceSync } from './template-auto-update-source-sync.mjs';

function value(options, camel, dashed = camel) { return options[camel] ?? options[dashed]; }
function common(options, context) {
  return { env: context.env, platform: context.platform, homeDir: context.homeDir, cwd: context.cwd,
    runtimeLocation: context.runtimeLocation, fallbackTemplateRoot: context.templateRoot,
    runtimeConfigPath: value(options, 'runtimeConfigPath', 'runtime-config'), statusPath: value(options, 'statusPath', 'status-file'),
    historyPath: value(options, 'historyPath', 'history-file'),
    lockPath: value(options, 'lockPath', 'lock-file'), releasesDirectory: value(options, 'releasesDirectory', 'releases-dir'),
    temporaryDirectory: value(options, 'temporaryDirectory', 'temporary-dir'), allowMajor: value(options, 'allowMajor', 'allow-major') === true,
    deviceCommitLedgerPath: value(options, 'deviceCommitLedgerPath', 'device-commit-ledger'),
    historyBootstrap: context.historyBootstrap === true,
    reconcileOwnership: value(options, 'reconcileOwnership', 'reconcile-ownership') === true,
    includePrerelease: value(options, 'includePrerelease', 'include-prerelease') === true };
}
function agentOptions(options, context) {
  return { env: context.env, platform: context.platform, homeDir: context.homeDir, apply: isApply(options),
    allowMajor: value(options, 'allowMajor', 'allow-major') === true, schedule: options.schedule,
    reconcileOwnership: value(options, 'reconcileOwnership', 'reconcile-ownership') === true,
    launcherPath: value(options, 'launcherPath', 'launcher-path'), policyPath: value(options, 'policyPath', 'policy-file') };
}

export async function runTemplateAutoUpdateCommand(subcommand, options = {}, context = {}) {
  if (subcommand === 'status') return readTemplateAutoUpdateStatus({
    ...common(options, context),
    includeRuntimeReadback: true,
    includeProjectionConsumption: true,
  });
  if (subcommand === 'history') return readTemplateAutoUpdateHistory({
    ...common(options, context),
    limit: Math.max(0, Number(value(options, 'limit')) || 20),
  });
  if (subcommand === 'agent-status') return templateAutoUpdateAgentStatus(agentOptions(options, context));
  if (subcommand === 'ensure-agent') return ensureTemplateAutoUpdateAgent(agentOptions(options, context));
  if (subcommand === 'uninstall-agent') return uninstallTemplateAutoUpdateAgent(agentOptions(options, context));
  const pinOptions = { env: context.env, homeDir: context.homeDir, pinPath: value(options, 'pinPath', 'pin-file'), apply: isApply(options) };
  if (subcommand === 'pin') {
    if (value(options, 'version') === undefined) {
      return { kind: 'devrules-template-release-pin', status: 'read', pin: await readTemplateReleasePin(pinOptions) };
    }
    return setTemplateReleasePin({ ...pinOptions, version: value(options, 'version'), reason: value(options, 'reason') });
  }
  if (subcommand === 'unpin') return clearTemplateReleasePin(pinOptions);
  if (subcommand === 'rollback') {
    return runTemplateReleaseRollback({ ...common(options, context), ...pinOptions, to: value(options, 'to'), reason: value(options, 'reason'),
      contextFile: value(options, 'contextFile', 'context-file'), logFile: value(options, 'logFile', 'log-file'),
      report: value(options, 'noReport', 'no-report') !== true });
  }
  if (subcommand !== 'run') throw new Error(`Unknown template auto-update command: ${subcommand}`);
  const scheduled = value(options, 'deviceOptIn', 'device-opt-in') === true;
  const agent = scheduled ? await templateAutoUpdateAgentStatus(agentOptions(options, context)) : null;
  const apply = isApply(options);
  const result = await runTemplateAutoUpdate({ ...common(options, context), apply, invocation: scheduled ? 'agent' : 'manual',
    deviceOptIn: scheduled && agent?.healthy === true,
    schedule: scheduled ? agent?.schedule || '' : '',
    allowMajor: scheduled ? agent?.allowMajor === true : value(options, 'allowMajor', 'allow-major') === true,
    reconcileOwnership: scheduled ? agent?.reconcileOwnership === true : value(options, 'reconcileOwnership', 'reconcile-ownership') === true });
  return attachAppliedSourceSync(result, result.runtime || {}, {
    apply,
    homeDir: context.homeDir,
    env: context.env,
  });
}

export function renderTemplateAutoUpdateResult(result) {
  if (result.kind === 'devrules-template-release-pin') {
    const pin = result.pin || result.previous;
    return [
      `Template release pin: ${String(result.status || 'unknown').toUpperCase()}`,
      pin ? `Version: v${pin.version}${pin.reason ? ` (${pin.reason})` : ''}` : 'Version: none',
      `Pin file: ${result.pinPath || 'default'}`,
    ].join('\n');
  }
  if (result.kind === 'devrules-template-release-rollback') {
    return [
      `Template release rollback: ${String(result.status || 'unknown').toUpperCase()}`,
      `From: v${result.from?.version} r${result.from?.revision}`,
      `To: v${result.to?.version} r${result.to?.revision}`,
      result.pin ? `Pinned at v${result.pin.version}; run \`devrules template auto-update unpin --apply\` to resume updates.` : '',
      result.projects ? `Projects: recovered=${result.projects.appliedCount || 0}, deferred=${result.projects.deferredCount || 0}` : '',
      result.report ? `Problem report: ${result.report.status}${result.report.url ? ` — ${result.report.url}` : ` — ${result.report.reportPath}`}` : '',
      result.reason || '',
    ].filter(Boolean).join('\n');
  }
  if (result.kind === 'devrules-template-auto-update-history') {
    const lines = [
      `Template auto-update history: ${String(result.status || 'unknown').toUpperCase()}`,
      `Recorded attempts: ${result.total || 0}`,
    ];
    for (const record of result.records || []) {
      const candidate = record.releases?.candidate;
      lines.push(`#${record.sequence} ${record.checkedAt}: ${record.status}${candidate ? ` -> v${candidate.version} r${candidate.revision}` : ''} [${record.activation?.status || 'not-applicable'}]`);
    }
    if (result.reason) lines.push(result.reason);
    return lines.join('\n');
  }
  if (['agent-status', 'ensure-agent', 'uninstall-agent'].includes(result.command)) return [
    `Template auto-update agent: ${String(result.status || 'unknown').toUpperCase()}`,
    `Scheduler: ${result.scheduler || 'unknown'}`,
    result.trustModel ? 'Trust: declared repository writers; exact release tags verified; publisher signatures not verified.' : '',
    result.launcherPath ? `Launcher: ${result.launcherPath} (${result.launcherAvailable ? 'available' : 'unavailable'})` : '',
    `Installed: ${result.installed ? 'yes' : 'no'}`,
    `Healthy: ${result.healthy ? 'yes' : 'no'}`,
    `Allow major: ${result.allowMajor ? 'yes' : 'no'}`,
    `Reconcile ownership: ${result.reconcileOwnership ? 'yes' : 'no'}`,
    result.deviceUpdateTask ? `Daily checks: ${result.deviceUpdateTask.checks.join(', ')}` : '',
    result.reason || '',
  ].filter(Boolean).join('\n');
  const lines = [`Template auto-update: ${String(result.status || 'unknown').toUpperCase()}`];
  if (result.statusSource === 'last-persisted-attempt') {
    lines.push(`Status record: last persisted attempt${result.checkedAt ? ` at ${result.checkedAt}` : ''}`);
  }
  if (result.runtimeReadback?.status === 'pass') {
    const live = result.runtimeReadback.release;
    lines.push(`Live runtime: v${live?.version || 'unknown'} r${live?.revision ?? 'unknown'}`);
    if (result.runtimeReadback.reconciliation?.status) {
      lines.push(`Runtime reconciliation: ${result.runtimeReadback.reconciliation.status} — ${result.runtimeReadback.reconciliation.reason}`);
    }
  } else if (result.runtimeReadback?.status === 'unavailable') {
    lines.push(`Live runtime: unavailable (${result.runtimeReadback.reason})`);
  }
  const releaseLabel = result.statusSource === 'last-persisted-attempt' ? 'Attempt current' : 'Current';
  if (result.releases?.current) lines.push(`${releaseLabel}: v${result.releases.current.version} r${result.releases.current.revision}`);
  if (result.releases?.candidate) lines.push(`Attempt candidate: v${result.releases.candidate.version} r${result.releases.candidate.revision}`);
  if (result.releases?.currentWithdrawn) lines.push(`Active release withdrawn: v${result.releases.currentWithdrawn.version} — ${result.releases.currentWithdrawn.reason}`);
  for (const entry of result.releases?.withdrawn || []) lines.push(`Skipped withdrawn: v${entry.version} — ${entry.reason}`);
  if (result.releases?.pin) lines.push(`Pinned: v${result.releases.pin.version}${result.releases.abovePin?.length ? ` (${result.releases.abovePin.length} newer waiting)` : ''}`);
  if (result.projects) lines.push(`Projects: discovered=${result.projects.discoveredCount || 0}, automatic=${result.projects.automaticProjectCount || 0}, manual-only=${result.projects.manualOnlyProjectCount || 0}, applied=${result.projects.appliedCount || 0}, current=${result.projects.currentCount || 0}, unchecked=${result.projects.uncheckedCount || 0}, deferred=${result.projects.deferredCount || 0}, partial=${result.projects.partialAppliedCount || 0}`);
  // Deliberately a separate line from the run-outcome summary above. The
  // summary says what the last attempt did; this says what each projection
  // actually consumes right now. They disagree whenever the attempt is stale,
  // and conflating them is the failure this readback exists to expose.
  const consumption = result.projectionConsumption;
  if (consumption?.summary) {
    const { summary, comparedAgainst } = consumption;
    const baseline = comparedAgainst?.revision != null
      ? `v${comparedAgainst.version || 'unknown'} r${comparedAgainst.revision}`
      : 'an unknown release';
    lines.push(`Projection consumption: current=${summary.current}, behind=${summary.behind}, ahead=${summary.ahead}, unknown=${summary.unknown}, missing=${summary.missing} of ${summary.total} against ${baseline} (${comparedAgainst?.baselineSource || 'unknown'})`);
    for (const project of consumption.projects || []) {
      // Every maintained project is expected to consume the template, so
      // anything that is not current is news worth printing — including
      // `missing`, which is the loudest case of all.
      if (project.status === 'current') continue;
      const consumed = project.consumed || {};
      const records = consumed.revision != null ? `records v${consumed.version || '?'} r${consumed.revision}` : 'records no ordered release';
      const drift = project.behindBy ? ` (behind by ${project.behindBy})` : project.aheadBy ? ` (ahead by ${project.aheadBy})` : '';
      const synced = project.consumedUpdatedAt ? `, synced ${project.consumedUpdatedAt}` : '';
      lines.push(`  ${project.name}: ${project.status}${drift} — ${records}${synced}`);
    }
    if (consumption.reason) lines.push(`  ${consumption.reason}`);
  }
  if (result.deviceCommits) {
    const summary = result.deviceCommits.summary || {};
    lines.push(`Device commits: ${result.deviceCommits.status || 'unknown'} (pending=${summary.pendingCommitCount || 0}, deferred-repos=${summary.deferredRepositoryCount || 0}, ledger=${result.deviceCommits.persisted ? 'recorded' : 'not-written'})`);
    for (const observation of result.deviceCommits.observations || []) {
      if (observation.status !== 'current') lines.push(`  ${observation.label || observation.id}: ${observation.status}${observation.pendingCommitCount ? ` (${observation.pendingCommitCount} local commit(s))` : ''}`);
    }
  }
  const selection = result.projects?.projectSelection;
  if (selection) lines.push(`Project scope: ${selection.scope || 'unknown'} (${selection.sourceStatus || 'unknown'})`);
  if (selection?.registeredProjectCount != null) lines.push(`Registry: registered=${selection.registeredProjectCount}, resolved=${result.projects?.discoveredCount || 0}, missing=${selection.missingRegisteredProjectCount || 0}, excluded=${selection.excludedRegisteredProjectCount || 0}`);
  if (result.sourceSync) {
    lines.push(`Source: ${result.sourceSync.status}${result.sourceSync.reason ? ` (${result.sourceSync.reason})` : ''}`);
  }
  if (result.reason) lines.push(result.reason);
  return lines.join('\n');
}
