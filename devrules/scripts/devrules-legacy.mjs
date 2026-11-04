#!/usr/bin/env node
// Compatibility dispatcher loaded lazily by scripts/devrules.mjs.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runDeveloperServicesCommand } from './developer-services-registry.mjs';
import { runDeveloperServiceCredentialCommand } from './devrules-lib/developer-service-credential-command.mjs';
import { formatCliHelp } from './devrules-lib/cli-help.mjs';
import { isApply, output } from './devrules-lib/cli-io.mjs';
import {
  resolveRuntimeLocation,
  resolveTemplateSourceLocation,
  runRuntimeLocationCommand,
} from './devrules-lib/runtime-location.mjs';
import { commandRepoHandoff, commandRepoPreflight, commandRepoCarryOver, commandRepoTidyLanes } from './devrules-lib/git-repository-command.mjs';
import { runGitPublishReadinessCommand } from './devrules-lib/git-publish-readiness-command.mjs';
import { checkpointTemplateSync } from './devrules-lib/template-sync-checkpoint.mjs';
import {
  commandRegistryInspect,
  commandRegistryRefresh,
  commandRegistryRetire,
} from './devrules-lib/registry-command.mjs';
import { runSkillsCommand } from './devrules-lib/skills-command.mjs';
import { commandTerminalAudit } from './devrules-lib/terminal-audit.mjs';
import { DEFAULT_ADOPTION_PROFILE } from './devrules-lib/repo-config.mjs';
import { TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './devrules-lib/repo-init-audit.mjs';
import { runTemplateReleaseAuditCommand } from './devrules-lib/template-release-audit-command.mjs';
import { commandAudit, commandInit, commandScan } from './devrules-lib/repo-init-command.mjs';
import {
  commandBatchApplyReady,
  commandBatchReadiness,
  commandBatchSyncTemplate,
  commandRepoRefreshEntries,
  commandRepoSyncTemplate,
  commandWorkspaceSyncTemplate,
  syncTemplateRepo,
  workspaceOptions,
} from './devrules-lib/batch-workspace.mjs';
import {
  commandEvolutionCollect, commandEvolutionDecide, commandEvolutionReview,
} from './devrules-lib/memory-evolution.mjs';
import { runRetrospectiveCommand } from './devrules-lib/retrospective-command.mjs';
import { renderRetrospectiveCommandResult } from './devrules-lib/retrospective-command-result.mjs';
import { commandProjectTruth } from './devrules-lib/project-truth-command.mjs';
import { commandAutomationAudit } from './devrules-lib/automation-audit-command.mjs';
import {
  renderTemplateAutoUpdateResult,
  runTemplateAutoUpdateCommand,
} from './devrules-lib/template-auto-update-command.mjs';
import { ensureGitignoreBaseline, readGitignoreBaseline } from './devrules-lib/gitignore-baseline.mjs';
import { appleAppStoreLaunchCommandFailed, renderAppleAppStoreLaunchResult, runAppleAppStoreLaunchCommand } from './devrules-lib/apple-app-store-launch-command.mjs';
import { appleAppStoreCreativeCommandFailed, renderAppleAppStoreCreativeResult, runAppleAppStoreCreativeCommand } from './devrules-lib/apple-app-store-creative-command.mjs';
import { appleAppReviewRiskCommandFailed, renderAppleAppReviewRiskResult, runAppleAppReviewRiskCommand } from './devrules-lib/apple-app-review-risk-command.mjs';
import { appleTestFlightControlCommandFailed, renderAppleTestFlightControlResult, runAppleTestFlightControlCommand } from './devrules-lib/apple-testflight-control-command.mjs';
import { appleAscRequestCommandFailed, renderAppleAscRequestResult, runAppleAscRequestCommand } from './devrules-lib/apple-asc-request-command.mjs';
import { appleInternalTestersCommandFailed, renderAppleInternalTestersResult, runAppleInternalTestersCommand } from './devrules-lib/apple-internal-testers-command.mjs';
import { applePhysicalDeviceCommandFailed, renderApplePhysicalDeviceResult, runApplePhysicalDeviceCommand } from './devrules-lib/apple-physical-device-command.mjs';
import { releaseAssuranceCommandFailed, renderReleaseAssuranceResult, runReleaseAssuranceCommand } from './devrules-lib/release-assurance-command.mjs';
import { renderAppleProjectInitResult, runAppleProjectInitCommand } from './devrules-lib/apple-project-init-command.mjs';
import { appleSigningRegistryCommandFailed, renderAppleSigningRegistryResult, runAppleSigningRegistryCommand } from './devrules-lib/apple-signing-registry-command.mjs';
import { appleSigningArtifactCommandFailed, renderAppleSigningArtifactResult, runAppleSigningArtifactCommand } from './devrules-lib/apple-signing-artifact-command.mjs';
import { runI18nCli } from './devrules-lib/i18n-command.mjs';
import { runUiCli } from './devrules-lib/ui-command.mjs';
import { runSourceSafetyCommand } from './devrules-lib/source-safety-command.mjs';
import {
  agentThreadCommandFailed,
  renderAgentThreadCommandResult,
  runAgentThreadCliCommand,
} from './devrules-lib/agent-thread-command.mjs';
import {
  agentBridgeCommandFailed,
  renderAgentBridgeCommandResult,
  runAgentBridgeCliCommand,
} from './devrules-lib/agent-bridge-command.mjs';
import { lifecyclePhaseHandoffCommandFailed, renderLifecyclePhaseHandoffResult, runLifecyclePhaseHandoffCliCommand } from './devrules-lib/lifecycle-phase-handoff-command.mjs';
import { lifecycleOverviewCommandFailed, renderLifecycleOverviewResult, runLifecycleOverviewCliCommand } from './devrules-lib/lifecycle-overview-command.mjs';
import { lifecycleObservationCommandFailed, renderLifecycleObservationResult, runLifecycleObservationCliCommand } from './devrules-lib/lifecycle-observation-command.mjs';
import { browserExecutionObservationCommandFailed, renderBrowserExecutionObservationResult, runBrowserExecutionObservationCliCommand } from './devrules-lib/browser-execution-observation-command.mjs';
import { browserCapabilityPreflightFailed, renderBrowserCapabilityPreflight, runBrowserCapabilityPreflightCli } from './devrules-lib/browser-capability-preflight-command.mjs';
import { runDeviceBaselineCommand, renderDeviceBaselineResult } from './devrules-lib/device-baseline-command.mjs';
import { renderSpeechPreferencesResult, runSpeechPreferencesCommand } from './devrules-lib/speech-preferences-command.mjs';
import { runContentCliIfMatched } from './devrules-lib/content-inspection-command.mjs';
import { runAndRenderDebugCommand } from './devrules-lib/debug-experience-command.mjs';
import { commercePricingCommandFailed, renderCommercePricingResult, runCommercePricingCommand } from './devrules-lib/commerce-pricing-command.mjs';
import { commerceLocalizationCommandFailed, renderCommerceLocalizationResult, runCommerceLocalizationCommand } from './devrules-lib/commerce-localization-command.mjs';
import { appleAccessibilityLabelCommandFailed, renderAppleAccessibilityLabelResult, runAppleAccessibilityLabelCommand } from './devrules-lib/apple-accessibility-label-command.mjs';
import { appleAppInstallCommandFailed, renderAppleAppInstallResult, runAppleAppInstallCommand } from './devrules-lib/apple-app-install-command.mjs';
import { auditPersonalDataManifest } from './devrules-lib/personal-data-manifest.mjs';
import {
  renderDashboardSnapshotSummary,
  runDashboardSnapshotCommand,
} from './devrules-lib/dashboard-snapshot.mjs';
import { runRoutingCli } from './devrules-lib/routing-command.mjs';
import { runRoutingAuditCli } from './devrules-lib/routing-audit.mjs';
import { runWorkflowCli } from './devrules-lib/workflow-command.mjs';
import { piGoalRunnerStatus, runPiGoalRunner } from './devrules-lib/pi-goal-runner.mjs';
import {
  buildRegistryCommandContext,
  commandRepoRecoverSync,
  commandTemplateStatus,
  commandWorkspaceGitStatus,
} from './devrules-lib/legacy-dispatcher-support.mjs';
const VERSION = '5.96.0';
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const FALLBACK_TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const RUNTIME_LOCATION = await resolveRuntimeLocation({ fallbackTemplateRoot: FALLBACK_TEMPLATE_ROOT });
const TEMPLATE_ROOT = RUNTIME_LOCATION.templateRoot;
const RUNTIME_WORKSPACE_ROOTS = RUNTIME_LOCATION.workspaceRoots || [];
const TEMPLATE_MANIFEST = await fs.readFile(path.join(TEMPLATE_ROOT, 'template.json'), 'utf8')
  .then((content) => JSON.parse(content))
  .catch(() => ({}));
const TEMPLATE_ID = String(TEMPLATE_MANIFEST.templateId || '');
const CLI_CONTEXT = {
  version: VERSION, templateRoot: TEMPLATE_ROOT, templateId: TEMPLATE_ID, historyBootstrap: true, runtimeLocation: RUNTIME_LOCATION, runtimeWorkspaceRoots: RUNTIME_WORKSPACE_ROOTS,
};
function parseArgs(argv) {
  const positionals = [];
  const options = {};
  const passthrough = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      passthrough.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const raw = arg.slice(2);
    const eqIndex = raw.indexOf('=');
    if (eqIndex !== -1) {
      options[raw.slice(0, eqIndex)] = raw.slice(eqIndex + 1);
      continue;
    }
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      options[raw] = next;
      i += 1;
    } else {
      options[raw] = true;
    }
  }
  return { positionals, options, passthrough };
}
function printHelp() { console.log(formatCliHelp({ version: VERSION, defaultAdoptionProfile: DEFAULT_ADOPTION_PROFILE })); }
function finishCommand(result, options, render, failed) {
  output(result, options, (data) => console.log(render(data)));
  if (failed(result)) process.exitCode = 1;
}
function registryCommandContext() {
  return buildRegistryCommandContext({
    templateId: TEMPLATE_ID,
    templateRoot: TEMPLATE_ROOT,
    templateRealpath: RUNTIME_LOCATION.templateRealpath,
    registryRoot: RUNTIME_LOCATION.sourceRealpath || TEMPLATE_ROOT,
    cliContext: CLI_CONTEXT,
    isApply,
    output,
  });
}

async function main() {
  if (process.argv[2] === 'routing' && process.argv[3] === 'query') {
    const result = runRoutingCli(process.argv.slice(4), {
      stdout: (text) => process.stdout.write(text),
    });
    process.exitCode = result.exitCode;
    return;
  }
  if (process.argv[2] === 'routing' && process.argv[3] === 'audit') {
    const result = await runRoutingAuditCli(process.argv.slice(4), {
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
    });
    process.exitCode = result.exitCode;
    return;
  }
  if (process.argv[2] === 'workflow') {
    const result = await runWorkflowCli(process.argv.slice(3), {
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
    });
    process.exitCode = result.exitCode;
    return;
  }
  const { positionals, options, passthrough } = parseArgs(process.argv.slice(2));
  const [command, subcommand, action] = positionals;

  if (!command || command === 'help' || (options.help && !['i18n', 'ui'].includes(command))) {
    printHelp();
    return;
  }

  if (command === 'scan') {
    await commandScan(options);
  } else if (command === 'init') {
    await commandInit(options, CLI_CONTEXT);
  } else if (command === 'audit') {
    await commandAudit(options, CLI_CONTEXT);
  } else if (command === 'repo' && subcommand === 'preflight') {
    await commandRepoPreflight(options);
  } else if (command === 'repo' && subcommand === 'tidy-lanes') {
    await commandRepoTidyLanes(options);
  } else if (command === 'repo' && subcommand === 'carry-over') {
    await commandRepoCarryOver(options);
  } else if (command === 'repo' && subcommand === 'publish-readiness') {
    await runGitPublishReadinessCommand(options, TEMPLATE_ROOT, TEMPLATE_MANIFEST, output);
  } else if (command === 'repo' && subcommand === 'checkpoint-template-sync') {
    if (!options.repo) throw new Error('repo checkpoint-template-sync requires --repo <dir>');
    const repo = path.resolve(String(options.repo));
    const syncPlan = await syncTemplateRepo(repo, false, options, CLI_CONTEXT);
    const result = await checkpointTemplateSync({
      repoPath: repo,
      syncPlan,
      apply: isApply(options),
      message: options.message,
      revalidateSyncPlan: () => syncTemplateRepo(repo, false, options, CLI_CONTEXT),
    });
    output(result, options, (data) => {
      const label = data.status === 'committed'
        ? 'Committed'
        : data.status === 'ready'
          ? 'Ready'
          : data.status === 'current'
            ? 'Current'
            : 'Blocked';
      console.log(`${label} template sync checkpoint for ${data.repo}`);
      console.log(`Template shared paths: ${data.ownershipChanges.templateShared.length}; project seed paths: ${data.ownershipChanges.projectSeed.length}; project local paths: ${data.ownershipChanges.projectLocal.length}; other project-owned paths: ${data.ownershipChanges.projectOwned.length}; unmanaged paths: ${data.ownershipChanges.unmanaged.length}`);
      if (data.commit) console.log(`Commit: ${data.commit}`);
      for (const reason of data.reasons || []) console.log(`- ${reason}`);
    });
    if (result.blocked) process.exitCode = 1;
  } else if (command === 'repo' && subcommand === 'gitignore-baseline') {
    if (!options.repo) throw new Error('repo gitignore-baseline requires --repo <dir>');
    const repo = path.resolve(String(options.repo));
    const apply = isApply(options);
    if (options.status === true) {
      output(await readGitignoreBaseline(repo), options, (data) => {
        console.log(`.gitignore baseline: ${data.status}`);
        if (data.schemaVersion) console.log(`Schema version: ${data.schemaVersion}`);
        if (data.reason) console.log(data.reason);
      });
    } else {
      const actions = [];
      await ensureGitignoreBaseline(repo, apply, actions);
      output({ repo, apply, actions }, options, (data) => {
        console.log(`.gitignore baseline: ${data.apply ? 'applied' : 'dry-run'} for ${data.repo}`);
        for (const action of data.actions) console.log(`- ${action.action}: ${action.path} (${action.reason})`);
        if (!data.apply) console.log('Dry run; pass --apply to write the managed block.');
      });
    }
  } else if (command === 'repo' && subcommand === 'handoff') {
    await commandRepoHandoff(options);
  } else if (command === 'repo' && subcommand === 'sync-template') {
    await commandRepoSyncTemplate(options, CLI_CONTEXT);
  } else if (command === 'repo' && subcommand === 'refresh-entries') {
    await commandRepoRefreshEntries(options);
  } else if (command === 'repo' && subcommand === 'recover-sync') {
    await commandRepoRecoverSync(options, { output, isApply });
  } else if (command === 'location' && ['show', 'source', 'audit', 'configure', 'install-launcher'].includes(subcommand)) {
    const result = await runRuntimeLocationCommand(subcommand, {
      ...options,
      apply: isApply(options),
      sourceRoot: options.sourceRoot ?? options['source-root'],
      templateRoot: options.templateRoot || options['template-root'],
      workspaceRoots: options.workspaceRoots || options['workspace-roots']
        || (options['workspace-root'] ? [options['workspace-root']] : undefined),
      configPath: options.configPath || options['config-path'],
      launcherPath: options.launcherPath || options['launcher-path'] || options.target,
      runtimeLocation: RUNTIME_LOCATION,
      fallbackTemplateRoot: FALLBACK_TEMPLATE_ROOT,
    });
    output(result, options, (data) => {
      console.log(`Runtime location ${data.command}: ${data.status}`);
      if (data.configPath) console.log(`Config: ${data.configPath}`);
      if (data.sourceRoot) console.log(`Source: ${data.sourceRoot}`);
      if (data.templateRoot) console.log(`Template: ${data.templateRoot}`);
      for (const root of data.workspaceRoots || data.configuration?.workspaceRoots || []) console.log(`Workspace: ${root}`);
      for (const check of data.checks || []) console.log(`- ${check.ok ? 'ok' : 'fail'} ${check.name}: ${check.path}${check.detail ? ` (${check.detail})` : ''}`);
      for (const action of data.actions || []) console.log(`- ${action.kind}: ${action.path}`);
    });
    if (subcommand === 'audit' && result.status === 'fail') process.exitCode = 1;
  } else if (command === 'template' && subcommand === 'status') {
    await commandTemplateStatus(options, {
      templateRoot: TEMPLATE_ROOT,
      runtimeLocation: RUNTIME_LOCATION,
      templateSyncDirs: TEMPLATE_SYNC_DIRS,
      templateSyncRootFiles: TEMPLATE_SYNC_ROOT_FILES,
      output,
    });
  } else if (command === 'template' && subcommand === 'release-audit') {
    await runTemplateReleaseAuditCommand(options, {
      runtimeLocation: RUNTIME_LOCATION,
      templateRoot: TEMPLATE_ROOT,
      templateId: TEMPLATE_ID,
      workspaceRoots: RUNTIME_WORKSPACE_ROOTS,
      directoryNames: TEMPLATE_SYNC_DIRS,
      rootFiles: TEMPLATE_SYNC_ROOT_FILES,
      output,
    });
  } else if (command === 'source' && ['status', 'checkpoint', 'reconcile', 'publish-readiness'].includes(subcommand)) {
    const sourceLocation = await resolveTemplateSourceLocation(RUNTIME_LOCATION, {
      sourceRoot: options.sourceRoot ?? options['source-root'],
    });
    await runSourceSafetyCommand(subcommand, options, {
      sourceRoot: sourceLocation.sourceRoot,
      apply: isApply(options),
      output,
    });
  } else if (command === 'template' && subcommand === 'auto-update') {
    const result = await runTemplateAutoUpdateCommand(action || 'status', options, CLI_CONTEXT);
    output(result, options, (data) => console.log(renderTemplateAutoUpdateResult(data)));
    if (['failed', 'blocked', 'blocked-major', 'locked', 'invalid', 'opt-in-required'].includes(result.status)) process.exitCode = 1;
  } else if (command === 'personal-data' && subcommand === 'audit') {
    const sourceLocation = await resolveTemplateSourceLocation(RUNTIME_LOCATION, {
      sourceRoot: options.sourceRoot ?? options['source-root'],
    });
    const result = await auditPersonalDataManifest(sourceLocation.sourceRoot);
    output(result, options, (data) => {
      console.log(`Personal data manifest: ${data.status}`);
      console.log(`Declared files: ${data.declaredFiles.length}`);
      for (const entry of data.classifications || []) console.log(`- ${entry.path}: ${entry.classification}`);
      for (const issue of data.issues) console.log(`ERROR ${issue.code}: ${issue.message}`);
    });
    if (result.status === 'fail') process.exitCode = 1;
  } else if (command === 'registry' && subcommand === 'inspect') {
    await commandRegistryInspect(options, registryCommandContext());
  } else if (command === 'registry' && subcommand === 'refresh') {
    await commandRegistryRefresh(options, registryCommandContext());
  } else if (command === 'registry' && subcommand === 'retire') {
    await commandRegistryRetire(options, registryCommandContext());
  } else if (command === 'device' && subcommand === 'baseline' && ['inspect', 'status', 'refresh', 'audit'].includes(action)) {
    const result = await runDeviceBaselineCommand(action, { ...options, apply: isApply(options) }, {
      version: VERSION,
      templateManifest: TEMPLATE_MANIFEST,
    });
    output(result, options, (data) => console.log(renderDeviceBaselineResult(data)));
    if (['fail'].includes(result.status)) process.exitCode = 1;
  } else if (command === 'preferences' && subcommand === 'speech' && ['list', 'resolve', 'confirm', 'retire', 'audit'].includes(action)) {
    const result = await runSpeechPreferencesCommand(action, { ...options, apply: isApply(options) });
    output(result, options, (data) => console.log(renderSpeechPreferencesResult(data)));
    if (['fail', 'ambiguous', 'invalid'].includes(result.status)) process.exitCode = 1;
  } else if (await runContentCliIfMatched(command, subcommand, action, options, { isApply, output })) {
  } else if (command === 'services' && ['init', 'validate', 'inspect', 'catalog'].includes(subcommand)) {
    await runDeveloperServicesCommand(subcommand, { ...options, apply: isApply(options) });
  } else if (
    command === 'services'
    && subcommand === 'credential'
    && ['status', 'store', 'exec', 'materialize-env', 'clear-env'].includes(action)
  ) {
    await runDeveloperServiceCredentialCommand(action, {
      ...options,
      apply: isApply(options),
      passthrough,
    }, {
      templateRoot: TEMPLATE_ROOT,
    });
  } else if (command === 'apple' && subcommand === 'launch' && ['init', 'scan', 'render', 'audit'].includes(action)) {
    const result = await runAppleAppStoreLaunchCommand(action, {
      ...options,
      apply: isApply(options),
      templateRoot: TEMPLATE_ROOT,
    });
    finishCommand(result, options, renderAppleAppStoreLaunchResult, (data) => appleAppStoreLaunchCommandFailed(action, data));
  } else if (command === 'apple' && subcommand === 'creative' && ['init', 'render', 'audit'].includes(action)) {
    const result = await runAppleAppStoreCreativeCommand(action, {
      ...options,
      apply: isApply(options),
      templateRoot: TEMPLATE_ROOT,
    });
    finishCommand(result, options, renderAppleAppStoreCreativeResult, (data) => appleAppStoreCreativeCommandFailed(action, data));
  } else if (command === 'apple' && subcommand === 'review-risk' && ['init', 'scan', 'render', 'audit'].includes(action)) {
    const result = await runAppleAppReviewRiskCommand(action, {
      ...options,
      apply: isApply(options),
    });
    finishCommand(result, options, renderAppleAppReviewRiskResult, (data) => appleAppReviewRiskCommandFailed(action, data));
  } else if (command === 'apple' && subcommand === 'testflight' && ['init-current', 'prepare-build', 'record-distribution', 'record-qa', 'promote', 'approve', 'render', 'audit', 'status'].includes(action)) {
    const result = await runAppleTestFlightControlCommand(action, { ...options, apply: isApply(options) });
    finishCommand(result, options, renderAppleTestFlightControlResult, (data) => appleTestFlightControlCommandFailed(action, data));
  } else if (command === 'apple' && subcommand === 'asc' && action === 'request') {
    const result = await runAppleAscRequestCommand({ ...options, apply: isApply(options) }, { templateRoot: TEMPLATE_ROOT });
    finishCommand(result, options, renderAppleAscRequestResult, appleAscRequestCommandFailed);
  } else if (command === 'apple' && subcommand === 'internal-testers' && action === 'sync') {
    const result = await runAppleInternalTestersCommand(action, { ...options, apply: isApply(options), templateRoot: TEMPLATE_ROOT });
    finishCommand(result, options, renderAppleInternalTestersResult, appleInternalTestersCommandFailed);
  } else if (command === 'apple' && subcommand === 'app' && action === 'install') { finishCommand(await runAppleAppInstallCommand(action, { ...options, apply: isApply(options) }), options, renderAppleAppInstallResult, appleAppInstallCommandFailed);
  } else if (command === 'apple' && subcommand === 'physical-device' && ['audit', 'resolve'].includes(action)) {
    const result = await runApplePhysicalDeviceCommand(action, options);
    finishCommand(result, options, renderApplePhysicalDeviceResult, applePhysicalDeviceCommandFailed);
  } else if (command === 'apple' && subcommand === 'signing-registry' && ['validate', 'inspect', 'plan', 'allocate'].includes(action)) {
    finishCommand(await runAppleSigningRegistryCommand(action, options, { registryRoot: RUNTIME_LOCATION.sourceRealpath || TEMPLATE_ROOT }), options, renderAppleSigningRegistryResult, appleSigningRegistryCommandFailed);
  } else if (command === 'apple' && subcommand === 'signing-artifact' && ['install', 'archive-certificate', 'quarantine-private-key', 'quarantine-api-key', 'audit'].includes(action)) {
    finishCommand(await runAppleSigningArtifactCommand(action, { ...options, apply: isApply(options) }, {
      registryRoot: RUNTIME_LOCATION.sourceRealpath || TEMPLATE_ROOT,
    }), options, renderAppleSigningArtifactResult, appleSigningArtifactCommandFailed);
  } else if (command === 'apple' && subcommand === 'project' && action === 'init') {
    output(await runAppleProjectInitCommand({ ...options, apply: isApply(options) }), options, (data) => console.log(renderAppleProjectInitResult(data)));
  } else if (command === 'commerce' && subcommand === 'pricing' && action === 'audit') { finishCommand(await runCommercePricingCommand(action, options), options, renderCommercePricingResult, commercePricingCommandFailed);
  } else if (command === 'commerce' && subcommand === 'localization' && action === 'audit') { finishCommand(await runCommerceLocalizationCommand(action, options), options, renderCommerceLocalizationResult, commerceLocalizationCommandFailed);
  } else if (command === 'apple' && subcommand === 'accessibility' && action === 'audit') { finishCommand(await runAppleAccessibilityLabelCommand(action, options), options, renderAppleAccessibilityLabelResult, appleAccessibilityLabelCommandFailed);
  } else if (command === 'assurance' && ['init', 'audit'].includes(subcommand)) {
    const result = await runReleaseAssuranceCommand(subcommand, { ...options, apply: isApply(options) });
    finishCommand(result, options, renderReleaseAssuranceResult, (data) => releaseAssuranceCommandFailed(subcommand, data));
  } else if (command === 'i18n') {
    await runI18nCli(process.argv.slice(process.argv.indexOf('i18n') + 1));
  } else if (command === 'ui') {
    await runUiCli(process.argv.slice(process.argv.indexOf('ui') + 1));
  } else if (command === 'skills') {
    const handled = await runSkillsCommand(subcommand, action, options);
    if (!handled) {
      printHelp();
      process.exitCode = 1;
    }
  } else if (command === 'automation' && subcommand === 'audit') {
    await commandAutomationAudit(options);
  } else if (command === 'lifecycle' && subcommand === 'overview') {
    finishCommand(await runLifecycleOverviewCliCommand(options), options, renderLifecycleOverviewResult, lifecycleOverviewCommandFailed);
  } else if (command === 'lifecycle' && subcommand === 'observation' && ['start', 'finish', 'summary'].includes(action)) {
    finishCommand(await runLifecycleObservationCliCommand(action, { ...options, apply: isApply(options) }, CLI_CONTEXT), options, renderLifecycleObservationResult, lifecycleObservationCommandFailed);
  } else if (command === 'browser' && subcommand === 'observation' && ['record', 'summary', 'guard', 'preflight', 'health'].includes(action)) {
    finishCommand(await runBrowserExecutionObservationCliCommand(action, { ...options, apply: isApply(options) }, CLI_CONTEXT), options, renderBrowserExecutionObservationResult, browserExecutionObservationCommandFailed);
  } else if (command === 'browser' && subcommand === 'preflight' && ['init', 'observe', 'consume', 'status'].includes(action)) {
    finishCommand(await runBrowserCapabilityPreflightCli(action, { ...options, apply: isApply(options) }), options, renderBrowserCapabilityPreflight, browserCapabilityPreflightFailed);
  } else if (command === 'lifecycle' && subcommand === 'handoff' && ['dispatch', 'confirm', 'defer', 'enter', 'refresh', 'status'].includes(action)) {
    const result = await runLifecyclePhaseHandoffCliCommand(action, { ...options, apply: isApply(options) });
    finishCommand(result, options, renderLifecyclePhaseHandoffResult, lifecyclePhaseHandoffCommandFailed);
  } else if (command === 'agent' && subcommand === 'thread' && ['init', 'register', 'enqueue', 'dispatch', 'report', 'decide', 'accept', 'reject', 'status', 'advise'].includes(action)) {
    const result = await runAgentThreadCliCommand(action, { ...options, apply: isApply(options) });
    finishCommand(result, options, renderAgentThreadCommandResult, agentThreadCommandFailed);
  } else if (command === 'agent' && subcommand === 'bridge' && ['register', 'heartbeat', 'claim', 'ack', 'report', 'unregister', 'recover', 'status', 'adapters', 'sync-dispatch', 'sync-report', 'sync-decision', 'sync-review'].includes(action)) {
    const result = await runAgentBridgeCliCommand(action, { ...options, apply: isApply(options) });
    finishCommand(result, options, renderAgentBridgeCommandResult, agentBridgeCommandFailed);
  } else if (command === 'goal' && subcommand === 'runner' && ['status', 'run'].includes(action)) {
    const sessionFile = options.session || options['session-file'];
    if (!sessionFile) throw new Error('goal runner requires --session <session.jsonl>');
    const result = action === 'status'
      ? await piGoalRunnerStatus(String(sessionFile))
      : await runPiGoalRunner({
        sessionFile: String(sessionFile),
        cwd: options.cwd ? path.resolve(String(options.cwd)) : process.cwd(),
        piCommand: options.pi ? String(options.pi) : 'pi',
      });
    output(result, options, (data) => console.log(`Pi Goal runner ${action}: ${data.status} (${data.sessionFile})`));
  } else if (command === 'batch' && subcommand === 'readiness') {
    await commandBatchReadiness(options, CLI_CONTEXT);
  } else if (command === 'batch' && subcommand === 'apply-ready') {
    await commandBatchApplyReady(options, CLI_CONTEXT);
  } else if (command === 'batch' && subcommand === 'sync-template') {
    await commandBatchSyncTemplate(options, CLI_CONTEXT);
  } else if (command === 'workspace' && subcommand === 'scan') {
    await commandScan(await workspaceOptions(options, CLI_CONTEXT));
  } else if (command === 'workspace' && subcommand === 'readiness') {
    await commandBatchReadiness(await workspaceOptions(options, CLI_CONTEXT), CLI_CONTEXT);
  } else if (command === 'workspace' && subcommand === 'apply-ready') {
    await commandBatchApplyReady(await workspaceOptions(options, CLI_CONTEXT), CLI_CONTEXT);
  } else if (command === 'workspace' && subcommand === 'sync-template') {
    await commandWorkspaceSyncTemplate(options, CLI_CONTEXT);
  } else if (command === 'workspace' && subcommand === 'git-status') {
    await commandWorkspaceGitStatus(await workspaceOptions(options, CLI_CONTEXT), {
      templateRoot: TEMPLATE_ROOT,
      output,
    });
  } else if (command === 'workspace' && subcommand === 'terminal-audit') {
    await commandTerminalAudit(await workspaceOptions(options, CLI_CONTEXT), { output });
  } else if (command === 'terminal-audit') {
    await commandTerminalAudit(options, { output });
  } else if (command === 'debug' && ['init', 'capture', 'search', 'workspace-search', 'show', 'update', 'resolve', 'reindex', 'audit', 'distill', 'propose-evolution', 'migrate-lessons', 'loop-metrics'].includes(subcommand)) {
    const debugOptions = {
      ...options,
      apply: isApply(options),
      problemFingerprint: options['problem-fingerprint'],
      stack: options.stack ? String(options.stack).split(',').map((item) => item.trim()).filter(Boolean) : [],
      tags: options.tags ? String(options.tags).split(',').map((item) => item.trim()).filter(Boolean) : [],
    };
    await runAndRenderDebugCommand(subcommand, debugOptions, {
      runtime: { templateId: TEMPLATE_ID, version: VERSION, revision: Number(TEMPLATE_MANIFEST.revision) || null },
    });
  } else if (command === 'truth' && ['show', 'audit', 'bootstrap', 'reconcile'].includes(subcommand)) {
    await commandProjectTruth(subcommand, options);
  } else if (command === 'evolution' && subcommand === 'collect') {
    await commandEvolutionCollect(options, CLI_CONTEXT);
  } else if (command === 'evolution' && subcommand === 'review') {
    await commandEvolutionReview(options, CLI_CONTEXT);
  } else if (command === 'evolution' && subcommand === 'decide') {
    await commandEvolutionDecide(options, CLI_CONTEXT);
  } else if (command === 'retrospective') {
    const result = await runRetrospectiveCommand(subcommand || 'status', {
      ...options,
      apply: isApply(options),
    });
    output(result, options, (data) => console.log(renderRetrospectiveCommandResult(data)));
    if (['blocked', 'failed', 'invalid', 'no-readable-sources'].includes(result.status)) process.exitCode = 1;
  } else if (command === 'dashboard' && subcommand === 'snapshot') {
    const result = await runDashboardSnapshotCommand(options);
    output(result, { ...options, json: options.json === true || options.pretty === true }, (data) => console.log(renderDashboardSnapshotSummary(data)));
  } else if (command === 'idle') {
    const { spawnSync } = await import('node:child_process');
    const idleScript = path.join(SCRIPT_DIR, 'idle-resource-maintenance.mjs');
    const forwarded = process.argv.slice(process.argv.indexOf('idle') + 1);
    const result = spawnSync(process.execPath, [idleScript, ...forwarded], {
      stdio: 'inherit',
      windowsHide: true,
    });
    process.exitCode = result.status == null ? 1 : result.status;
  } else {
    throw new Error(`Unknown command: ${positionals.join(' ')}`);
  }
}

main().catch((error) => {
  console.error(`devrules error: ${error.message}`);
  process.exitCode = 1;
});
