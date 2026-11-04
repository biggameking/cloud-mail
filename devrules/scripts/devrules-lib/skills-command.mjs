import { isApply, output } from './cli-io.mjs';
import {
  commandSkillsAudit,
  commandSkillsList,
  commandSkillsLocation,
  commandSkillsRecommend,
} from './skills-registry.mjs';
import { commandSkillsConsistency, commandSkillsObserve } from './skills-consistency.mjs';
import {
  commandSkillsManifestSeal,
  commandSkillsManifestStatus,
  commandSkillsProvenanceSet,
  commandSkillsTrustSet,
} from './skills-manifest.mjs';
import {
  commandSkillsMigrationApply,
  commandSkillsMigrationPlan,
  commandSkillsMigrationRecover,
} from './skills-migration.mjs';
import {
  commandSkillsAuthorityImport,
  commandSkillsAuthorityImportRecover,
  commandSkillsAuthorityMaterialize,
  commandSkillsAuthorityMaterializeRecover,
} from './skills-authority.mjs';
import {
  commandSkillsAuthorityRelocateBackups,
  commandSkillsAuthorityRelocateBackupsRecover,
  commandSkillsConflictsQuarantine,
  commandSkillsConflictsRecover,
} from './skills-backups.mjs';
import {
  commandSkillsProfileActivate,
  commandSkillsProfileAudit,
  commandSkillsProfileDeactivate,
  commandSkillsProfileDefine,
  commandSkillsProfileInit,
  commandSkillsProfileReconcile,
  commandSkillsProfileStatus,
} from './skills-profiles.mjs';
import {
  commandSkillsProfileRelocateBackups,
  commandSkillsProfileRelocateBackupsRecover,
} from './skills-profile-backups.mjs';
import { commandSkillsResolve, commandSkillsRoute } from './skills-router.mjs';
import {
  commandSkillsDispatchIndex,
  commandSkillsDispatchResolve,
  commandSkillsDispatchRoute,
  commandSkillsRouteMigrate,
} from './skills-dispatch-command.mjs';
import {
  commandSkillsCoreResolve,
  commandSkillsCoreStatus,
  commandSkillsCoreSync,
} from './skills-core-library.mjs';
import {
  commandSkillsBundleAdopt,
  commandSkillsBundleBootstrap,
  commandSkillsBundleRegister,
  commandSkillsBundleStatus,
  commandSkillsBundleSync,
} from './skills-bundle-authority.mjs';
import {
  coreSkillsAgentStatus,
  ensureCoreSkillsAgent,
  uninstallCoreSkillsAgent,
} from './skills-core-agent.mjs';

function outputCoreSkillsAgent(result, options) {
  output(result, options, (data) => {
    console.log(`Core skills scheduler: ${data.status} (${data.scheduler || 'unknown'})`);
    if (data.schedule && data.weekday) console.log(`Weekly: ISO weekday ${data.weekday} at ${data.schedule}`);
    if (data.reason) console.log(`Reason: ${data.reason}`);
  });
}

export async function runSkillsCommand(subcommand, action, options) {
  if (subcommand === 'list') {
    await commandSkillsList(options, { output });
  } else if (subcommand === 'recommend') {
    await commandSkillsRecommend(options, { output });
  } else if (subcommand === 'audit') {
    const result = await commandSkillsAudit(options, { output });
    if (options.strict && result.status === 'fail') process.exitCode = 1;
  } else if (subcommand === 'location' && action === 'show') {
    await commandSkillsLocation(options, { output });
  } else if (subcommand === 'consistency') {
    const result = await commandSkillsConsistency(options, { output });
    if (options.strict && result.status !== 'pass') process.exitCode = 1;
  } else if (subcommand === 'observe') {
    await commandSkillsObserve({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'manifest' && action === 'status') {
    const result = await commandSkillsManifestStatus(options, { output });
    if (options.strict && result.status !== 'pass') process.exitCode = 1;
  } else if (subcommand === 'manifest' && action === 'seal') {
    await commandSkillsManifestSeal({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'trust' && action === 'set') {
    await commandSkillsTrustSet({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'provenance' && action === 'set') {
    await commandSkillsProvenanceSet({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'migrate' && action === 'plan') {
    await commandSkillsMigrationPlan(options, { output });
  } else if (subcommand === 'migrate' && action === 'apply') {
    await commandSkillsMigrationApply({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'migrate' && action === 'recover') {
    await commandSkillsMigrationRecover({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'authority' && action === 'materialize') {
    await commandSkillsAuthorityMaterialize({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'authority' && action === 'materialize-recover') {
    await commandSkillsAuthorityMaterializeRecover({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'authority' && action === 'import') {
    await commandSkillsAuthorityImport({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'authority' && action === 'import-recover') {
    await commandSkillsAuthorityImportRecover({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'authority' && action === 'relocate-backups') {
    await commandSkillsAuthorityRelocateBackups({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'authority' && action === 'relocate-backups-recover') {
    await commandSkillsAuthorityRelocateBackupsRecover({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'conflicts' && action === 'quarantine') {
    await commandSkillsConflictsQuarantine({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'conflicts' && action === 'recover') {
    await commandSkillsConflictsRecover({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'core' && action === 'status') {
    const result = await commandSkillsCoreStatus(options, { output });
    if (options.strict && result.status !== 'pass') process.exitCode = 1;
  } else if (subcommand === 'core' && action === 'sync') {
    const applying = isApply(options);
    const result = await commandSkillsCoreSync({ ...options, apply: applying }, { output });
    if (result.status !== 'pass' || (applying && result.syncState !== 'pass')) process.exitCode = 1;
  } else if (subcommand === 'core' && action === 'resolve') {
    await commandSkillsCoreResolve(options, { output });
  } else if (subcommand === 'core' && action === 'agent-status') {
    outputCoreSkillsAgent(await coreSkillsAgentStatus(options), options);
  } else if (subcommand === 'core' && action === 'ensure-agent') {
    const applying = isApply(options);
    const result = await ensureCoreSkillsAgent({ ...options, apply: applying });
    outputCoreSkillsAgent(result, options);
    if (applying && result.status !== 'pass') process.exitCode = 1;
  } else if (subcommand === 'core' && action === 'uninstall-agent') {
    const applying = isApply(options);
    const result = await uninstallCoreSkillsAgent({ ...options, apply: applying });
    outputCoreSkillsAgent(result, options);
    if (applying && !['pass', 'unsupported'].includes(result.status)) process.exitCode = 1;
  } else if (subcommand === 'bundle' && action === 'status') {
    const result = await commandSkillsBundleStatus({ ...options, fetch: options.fetch === true }, { output });
    if (options.strict && result.status === 'fail') process.exitCode = 1;
  } else if (subcommand === 'bundle' && action === 'sync') {
    const result = await commandSkillsBundleSync({ ...options, apply: isApply(options), fetch: options.fetch === true }, { output });
    if (result.status === 'fail' || (isApply(options) && result.mode === 'blocked')) process.exitCode = 1;
  } else if (subcommand === 'bundle' && action === 'bootstrap') {
    const result = await commandSkillsBundleBootstrap({ ...options, apply: isApply(options) }, { output });
    if (result.status === 'fail' || (isApply(options) && result.mode === 'blocked')) process.exitCode = 1;
  } else if (subcommand === 'bundle' && action === 'adopt') {
    const result = await commandSkillsBundleAdopt({ ...options, apply: isApply(options), fetch: options.fetch === true }, { output });
    if (isApply(options) && result.mode !== 'applied') process.exitCode = 1;
  } else if (subcommand === 'bundle' && action === 'register') {
    const result = await commandSkillsBundleRegister({ ...options, apply: isApply(options), fetch: options.fetch === true }, { output });
    if (isApply(options) && result.mode !== 'applied') process.exitCode = 1;
  } else if (subcommand === 'profile' && action === 'init') {
    await commandSkillsProfileInit({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'profile' && action === 'define') {
    await commandSkillsProfileDefine({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'profile' && action === 'activate') {
    await commandSkillsProfileActivate({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'profile' && action === 'status') {
    await commandSkillsProfileStatus(options, { output });
  } else if (subcommand === 'profile' && action === 'audit') {
    const result = await commandSkillsProfileAudit(options, { output });
    if (result.status === 'drifted') process.exitCode = 1;
  } else if (subcommand === 'profile' && action === 'reconcile') {
    await commandSkillsProfileReconcile({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'profile' && action === 'deactivate') {
    await commandSkillsProfileDeactivate({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'profile' && action === 'relocate-backups') {
    await commandSkillsProfileRelocateBackups({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'profile' && action === 'relocate-backups-recover') {
    await commandSkillsProfileRelocateBackupsRecover({ ...options, apply: isApply(options) }, { output });
  } else if (subcommand === 'route' && action === 'migrate') {
    await commandSkillsRouteMigrate(options, { output });
  } else if (subcommand === 'route') {
    await commandSkillsRoute(options, { output });
  } else if (subcommand === 'resolve') {
    await commandSkillsResolve(options, { output });
  } else if (subcommand === 'dispatch' && action === 'index') {
    await commandSkillsDispatchIndex(options, { output });
  } else if (subcommand === 'dispatch' && action === 'route') {
    await commandSkillsDispatchRoute(options, { output });
  } else if (subcommand === 'dispatch' && action === 'resolve') {
    await commandSkillsDispatchResolve(options, { output });
  } else {
    return false;
  }
  return true;
}
