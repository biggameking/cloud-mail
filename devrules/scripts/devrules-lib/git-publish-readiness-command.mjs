import path from 'node:path';

import { inspectGitPublishReadiness } from './git-publish-readiness.mjs';
import { pathExists, readJson } from './fs-actions.mjs';

export async function resolveDeveloperServiceAccountsDirectory(repo, templateRoot, accountsOption = '') {
  if (accountsOption) return path.resolve(String(accountsOption));

  const projectAccounts = path.join(repo, 'devrules', 'registry', 'developer-account-records');
  if (await pathExists(projectAccounts)) return projectAccounts;

  return path.resolve(path.join(templateRoot, 'registry', 'developer-account-records'));
}

export async function resolveTemplateGitHosting(repo, templateRoot, templateManifest) {
  if (repo === path.resolve(templateRoot)) return templateManifest.gitHosting || null;
  const sourceManifest = await readJson(path.join(repo, 'template.json')).catch(() => null);
  if (!sourceManifest?.templateId || !sourceManifest?.gitHosting) return null;
  return sourceManifest.gitHosting;
}

export async function runGitPublishReadinessCommand(options, templateRoot, templateManifest, output) {
  if (!options.repo) throw new Error('repo publish-readiness requires --repo <dir>');
  const repo = path.resolve(String(options.repo));
  const result = await inspectGitPublishReadiness(repo, {
    fetch: options.fetch === true,
    verifyHost: options['verify-host'] === true,
    defaultBranch: options['default-branch'] || '',
    replicaBranch: options['replica-branch'] || '',
    fetchRemote: options['fetch-remote'] || '',
    wipBranches: options['wip-branches'] || '',
    accountsDir: await resolveDeveloperServiceAccountsDirectory(repo, templateRoot, options.accounts),
    templateBinding: await resolveTemplateGitHosting(repo, templateRoot, templateManifest),
    templateRoot,
  });
  output(result, options, (data) => {
    console.log(`Git publish readiness: ${data.status}`);
    console.log(`Repository: ${data.repo}`);
    console.log(`Branch: ${data.branches?.current || 'DETACHED'} (default=${data.branches?.default || 'unknown'}${data.branches?.replicaBranch ? `, replica=${data.branches.replicaBranch}` : ''})`);
    console.log(`Worktree: dirty=${data.repository?.dirtyCount || 0}, untracked=${data.hygiene?.untracked?.length || 0}`);
    if (data.hosting?.kind === 'github') {
      console.log(`GitHub: ${data.hosting.github.nameWithOwner} via ${data.hosting.binding?.binding?.accountRef || 'UNBOUND'}`);
    }
    for (const reason of data.blockingReasons || []) console.log(`- BLOCK: ${reason}`);
    for (const reason of data.reviewReasons || []) console.log(`- REVIEW: ${reason}`);
    for (const action of data.actions || []) console.log(`  action: ${action}`);
  });
  if (!result.ready) process.exitCode = 1;
  return result;
}
