import path from 'node:path';

import { isApply, output } from './cli-io.mjs';
import { inspectGitHubRepositoryRegistration } from './git-repository.mjs';
import { findGitRepos, isGitRepo } from './repo-discovery.mjs';
import {
  auditRepo,
  initializeRepo,
  isSharedTemplateRoot,
  scanRepo,
} from './repo-init-audit.mjs';
import {
  TEMPLATE_SYNC_DIRS,
  TEMPLATE_SYNC_ROOT_FILES,
} from './repo-init-assets.mjs';
import { runRepositoryAuditCommand } from './repository-audit-command.mjs';

function formatScan(statuses) {
  const rows = statuses.map((status) => ({
    repo: status.name,
    profile: status.adoptionProfile || 'unselected',
    level: status.maturityLevel,
    instance: status.hasDevRulesInstance ? 'yes' : 'no',
    manifest: status.hasManifest ? 'yes' : 'no',
    agents: status.entryBindings.AGENTS.valid ? 'bound' : status.hasAgents ? 'unbound' : 'absent',
    claude: status.entryBindings.CLAUDE.valid ? 'bound' : status.hasClaude ? 'unbound' : 'n/a',
    missingAnchors: status.missingAnchors.length,
  }));
  console.table(rows);
}

export async function commandScan(options) {
  const root = path.resolve(String(options.root || '..'));
  const repos = await findGitRepos(root, options.recursive === true);
  const statuses = [];
  for (const repo of repos) statuses.push(await scanRepo(repo));
  output({ root, count: statuses.length, repos: statuses }, options, (data) => {
    console.log(`Scanned ${data.count} repositories under ${data.root}`);
    formatScan(data.repos);
  });
}

export async function commandInit(options, context) {
  const repos = [];
  if (options.repo) {
    repos.push(path.resolve(String(options.repo)));
  } else {
    const root = path.resolve(String(options.root || '..'));
    repos.push(...(await findGitRepos(root, options.recursive === true)));
  }

  const results = [];
  const apply = isApply(options);
  for (const repo of repos) {
    if (!(await isGitRepo(repo))) {
      results.push({ repo, error: 'not a git repository' });
      continue;
    }
    const githubRegistration = await inspectGitHubRepositoryRegistration(repo, {
      verifyRemote: apply,
    });
    if (!githubRegistration.registered || apply && !githubRegistration.writeEligible) {
      results.push({
        repo,
        error: `devrules adoption requires an existing registered GitHub repository: ${githubRegistration.reasons.join('; ')}`,
        githubRegistration,
      });
      continue;
    }
    results.push({
      ...(await initializeRepo(repo, options, context)),
      githubRegistration,
    });
  }

  output({ apply: isApply(options), count: results.length, results }, options, (data) => {
    console.log(`${data.apply ? 'Applied' : 'Dry-run'} initialization for ${data.count} repositories.`);
    for (const result of data.results) {
      console.log(`\n${result.repo}`);
      if (result.error) {
        console.log(`  ERROR: ${result.error}`);
        continue;
      }
      console.log(`  Profile: ${result.adoptionProfile} (observed level ${result.observedAdoptionLevel ?? result.maturityLevel})`);
      for (const action of result.actions) {
        const target = action.path || action.from || '';
        console.log(`  - ${action.action}: ${target} (${action.reason})`);
      }
    }
  });
  if (results.some((result) => result.error)) process.exitCode = 1;
}

export async function commandAudit(options, context) {
  const result = await runRepositoryAuditCommand(options, {
    templateRoot: context.templateRoot,
    directoryNames: TEMPLATE_SYNC_DIRS,
    rootFiles: TEMPLATE_SYNC_ROOT_FILES,
    isSharedTemplateRoot,
    auditRepo,
    output,
  });
  if (options.strict === true && result.issues.some((issue) => issue.severity === 'error')) {
    process.exitCode = 1;
  }
}
