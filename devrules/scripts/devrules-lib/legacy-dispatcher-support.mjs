import path from 'node:path';
import { inspectGitRepository } from './git-repository.mjs';
import { findGitRepos, isGitRepo } from './repo-discovery.mjs';
import { fetchTemplateSource, templateAuthorityIssues } from './template-authority.mjs';
import {
  collectManagedTemplateFiles,
  readTemplateSource,
  recoverTemplateSyncTransaction,
} from './template-sync.mjs';
import {
  DEFAULT_SCAN_CONCURRENCY,
  syncTemplateEligibility,
  workspaceOptions,
} from './batch-workspace.mjs';
import { scanRepo } from './repo-init-audit.mjs';
import { buildSkillsRegistry, defaultSkillRoots } from './skills-registry.mjs';
import { deviceBaselinePaths, readPrivateJson } from './device-baseline-storage.mjs';
import { sharedDeviceBaseline, validateDeviceBaseline } from './device-baseline.mjs';

export function buildRegistryCommandContext({
  templateId,
  templateRoot,
  templateRealpath,
  registryRoot,
  cliContext,
  isApply,
  output,
}) {
  return {
    templateId,
    templateRoot,
    templateRealpath,
    registryRoot,
    defaultSkillRoots,
    scanConcurrency: DEFAULT_SCAN_CONCURRENCY,
    scanRepo,
    syncTemplateEligibility,
    buildSkillsRegistry,
    workspaceOptions: (options) => workspaceOptions(options, cliContext),
    isApply,
    output,
    deviceBaselineSummary: async () => {
      const paths = deviceBaselinePaths();
      const stored = await readPrivateJson(paths.baselinePath);
      return stored && validateDeviceBaseline(stored, paths.deviceId).length === 0
        ? sharedDeviceBaseline(stored)
        : null;
    },
  };
}

export async function commandWorkspaceGitStatus(options, { templateRoot, output }) {
  const root = path.resolve(String(options.root || path.dirname(templateRoot)));
  const repoSet = new Set(await findGitRepos(root, options.recursive === true));
  if (await isGitRepo(root)) repoSet.add(root);
  const templateRelative = path.relative(root, templateRoot);
  const templateInsideRoot = templateRelative === ''
    || (!templateRelative.startsWith('..') && !path.isAbsolute(templateRelative));
  if (templateInsideRoot && await isGitRepo(templateRoot)) repoSet.add(templateRoot);
  const repos = [...repoSet].sort((a, b) => a.localeCompare(b));
  const results = [];
  for (const repo of repos) {
    results.push(await inspectGitRepository(repo, {
      fetch: options.fetch === true,
      expectedSha: '',
    }));
  }
  const summary = {
    total: results.length,
    ready: results.filter((item) => item.state === 'ready').length,
    handoffRequired: results.filter((item) => item.state === 'handoff-required').length,
    blocked: results.filter((item) => item.state === 'blocked').length,
    dirty: results.filter((item) => item.dirty).length,
    diverged: results.filter((item) => item.ahead > 0 && item.behind > 0).length,
  };
  output({ schemaVersion: 1, root, fetch: options.fetch === true, summary, results }, options, (data) => {
    console.log(`Workspace Git status: ${data.root}`);
    console.log(`ready=${data.summary.ready}, handoff-required=${data.summary.handoffRequired}, blocked=${data.summary.blocked}, dirty=${data.summary.dirty}`);
    for (const item of data.results) {
      console.log(`- ${path.basename(item.repo)}: ${item.state} (${item.branch || 'DETACHED'}, ahead=${item.ahead || 0}, behind=${item.behind || 0}, dirty=${item.dirtyCount || 0})`);
    }
  });
}

export async function commandTemplateStatus(options, {
  templateRoot,
  runtimeLocation,
  templateSyncDirs,
  templateSyncRootFiles,
  output,
}) {
  const managedFiles = await collectManagedTemplateFiles(templateRoot, templateSyncDirs, templateSyncRootFiles);
  const fetchResult = options.fetch === true ? await fetchTemplateSource(templateRoot) : null;
  const source = await readTemplateSource(templateRoot, managedFiles, {
    verifyRemoteTag: fetchResult?.ok === true,
  });
  const issues = templateAuthorityIssues(source, {
    mode: 'runtime',
    fetchFailed: fetchResult?.ok === false,
    remoteVerificationRequested: options.fetch === true,
  }).map((problem) => problem.message);
  const result = {
    schemaVersion: 1,
    templateRoot,
    runtimeLocation,
    managedFileCount: managedFiles.length,
    source,
    readyForApply: source.authoritative,
    readyForRemoteHandoff: source.remoteAuthoritative,
    remoteVerificationRequested: options.fetch === true,
    issues,
  };
  output(result, options, (data) => {
    console.log(`Template authority: ${data.readyForApply ? 'ready' : 'blocked'}`);
    console.log(`Template: ${data.source.templateId || 'unknown'} ${data.source.version || ''} revision=${data.source.revision}`);
    console.log(`Commit: ${data.source.commit || 'none'}`);
    console.log(`Remote: ${data.source.remote || 'none'}`);
    console.log(`Remote release verification: ${data.remoteVerificationRequested ? data.readyForRemoteHandoff ? 'ready' : 'blocked' : 'not requested (use --fetch)'}`);
    for (const issue of data.issues) console.log(`- ${issue}`);
  });
}

export async function commandRepoRecoverSync(options, { output, isApply }) {
  if (!options.repo) throw new Error('repo recover-sync requires --repo <dir>');
  if (!options.transaction) throw new Error('repo recover-sync requires --transaction <id>');
  const result = await recoverTemplateSyncTransaction(
    path.resolve(String(options.repo)),
    String(options.transaction),
    isApply(options),
  );
  output(result, options, (data) => {
    console.log(`${data.apply ? 'Applied' : 'Dry-run'} sync recovery ${data.transactionId} for ${data.repo}`);
    console.log(`Entries: ${data.entryCount}`);
    if (data.status) console.log(`Status: ${data.status}`);
  });
}
