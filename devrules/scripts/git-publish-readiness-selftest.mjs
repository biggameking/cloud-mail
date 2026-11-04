#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  inspectCommitIdentity,
  inspectGitHubHost,
  inspectGitPublishReadiness,
  parseGitHubRemote,
} from './devrules-lib/git-publish-readiness.mjs';
import {
  resolveDeveloperServiceAccountsDirectory,
  resolveTemplateGitHosting,
  runGitPublishReadinessCommand,
} from './devrules-lib/git-publish-readiness-command.mjs';
import { runGit } from './devrules-lib/git-repository.mjs';
import { recordCarryOver } from './devrules-lib/git-carry-over.mjs';
import { writeJson } from './devrules-lib/selftest-utils.mjs';
import { runFreshnessTests } from './git-publish-freshness-tests.mjs';

async function commitAll(repo, message) {
  await runGit(repo, ['add', '-A']);
  await runGit(repo, ['commit', '-m', message]);
}

function githubAccount(includeCommitIdentity = true) {
  const record = {
    schemaVersion: 1,
    recordType: 'developer-service-account',
    accountRef: 'github:octocat',
    provider: 'github',
    displayName: 'octocat / GitHub',
    owner: 'octocat',
    identity: { login: 'octocat', host: 'github.com' },
    automationProfiles: [
      {
        profileId: 'github:octocat:gh-write',
        method: 'cli',
        toolName: 'gh',
        credentialRef: 'Selftest gh profile',
        defaultMode: 'read-write',
        writesRequireExplicitApproval: true,
        expectedIdentity: { login: 'octocat' },
        status: 'verified',
        lastVerified: '2026-07-16',
      },
    ],
    status: 'active',
    lastVerified: '2026-07-16',
  };
  if (includeCommitIdentity) {
    record.commitIdentity = {
      name: 'Octo Cat',
      email: 'octocat@users.noreply.github.com',
    };
  }
  return record;
}

function githubInventory() {
  return {
    schemaVersion: 1,
    recordType: 'developer-services-project',
    project: {
      id: 'widgets',
      repository: 'widgets',
      displayName: 'Widgets',
      status: 'active',
    },
    serviceBindings: [
      {
        bindingId: 'github-repository',
        provider: 'github',
        accountRef: 'github:octocat',
        environment: 'repository',
        role: 'primary',
        status: 'active',
        target: {
          kind: 'github-repository',
          name: 'octocat/widgets',
          identifiers: [{ kind: 'repository', value: 'octocat/widgets' }],
        },
        dataAuthority: { mode: 'none', notes: 'Git history is authoritative.' },
        resources: [],
        environmentContract: [],
        automation: [
          {
            profileRef: 'github:octocat:gh-write',
            scope: 'repository',
            defaultMode: 'read-write',
            expectedIdentity: [{ kind: 'login', value: 'octocat' }],
            status: 'verified',
          },
        ],
        lastVerified: '2026-07-16',
      },
    ],
    lastReviewed: '2026-07-16',
  };
}

async function run() {
  assert.deepEqual(parseGitHubRemote('https://github.com/octocat/widgets.git'), {
    host: 'github.com',
    owner: 'octocat',
    repository: 'widgets',
    nameWithOwner: 'octocat/widgets',
  });
  assert.equal(parseGitHubRemote('git@github.com:octocat/widgets.git')?.nameWithOwner, 'octocat/widgets');
  assert.equal(parseGitHubRemote('https://gitlab.com/octocat/widgets.git'), null);

  const hostCalls = [];
  let activeHostCalls = 0;
  let maxActiveHostCalls = 0;
  let userAttempts = 0;
  const host = await inspectGitHubHost({
    owner: 'octocat',
    repository: 'widgets',
    nameWithOwner: 'octocat/widgets',
  }, true, async (args) => {
    hostCalls.push(args.join(' '));
    activeHostCalls += 1;
    maxActiveHostCalls = Math.max(maxActiveHostCalls, activeHostCalls);
    await new Promise((resolve) => setImmediate(resolve));
    try {
      if (args[0] === 'api' && args[1] === 'user') {
        userAttempts += 1;
        if (userAttempts === 1) return { ok: false, stdout: '', stderr: 'Get "https://api.github.com/user": EOF' };
        return { ok: true, stdout: 'octocat', stderr: '' };
      }
      if (args[0] === 'repo') return { ok: false, stdout: '', stderr: 'GraphQL EOF' };
      if (args[0] === 'api' && args[1] === 'repos/octocat/widgets') {
        return {
          ok: true,
          stdout: JSON.stringify({
            full_name: 'octocat/widgets',
            visibility: 'private',
            default_branch: 'main',
          }),
          stderr: '',
        };
      }
      throw new Error(`unexpected gh call: ${args.join(' ')}`);
    } finally {
      activeHostCalls -= 1;
    }
  });
  assert.equal(host.ok, true);
  assert.equal(host.login, 'octocat');
  assert.equal(host.repository.nameWithOwner, 'octocat/widgets');
  assert.equal(host.repository.defaultBranchRef.name, 'main');
  assert.equal(maxActiveHostCalls, 1);
  assert.deepEqual(hostCalls, [
    'api user --jq .login',
    'api user --jq .login',
    'repo view octocat/widgets --json nameWithOwner,visibility,defaultBranchRef',
    'api repos/octocat/widgets',
  ]);

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-publish-readiness-'));
  const repo = path.join(root, 'widgets');
  const remote = path.join(root, 'widgets.git');
  const accountsDir = path.join(root, 'accounts');
  const globalConfig = path.join(root, 'global.gitconfig');
  const previousGlobalConfig = process.env.GIT_CONFIG_GLOBAL;
  try {
    process.env.GIT_CONFIG_GLOBAL = globalConfig;
    await runGit(root, ['config', '--file', globalConfig, 'user.name', 'Wrong Global Identity']);
    await runGit(root, ['config', '--file', globalConfig, 'user.email', 'wrong-global@example.invalid']);
    await fs.mkdir(repo, { recursive: true });
    await runGit(repo, ['init', '--initial-branch=main']);
    await runGit(repo, ['config', 'user.name', 'devrules selftest']);
    await runGit(repo, ['config', 'user.email', 'devrules@example.invalid']);
    await fs.writeFile(path.join(repo, '.gitignore'), '*.log\n', 'utf8');
    await fs.writeFile(path.join(repo, 'README.md'), '# Widgets\n', 'utf8');
    await commitAll(repo, 'initial');
    await runGit(root, ['init', '--bare', remote]);
    await runGit(remote, ['symbolic-ref', 'HEAD', 'refs/heads/main']);
    await runGit(repo, ['remote', 'add', 'origin', remote]);
    await runGit(repo, ['push', '-u', 'origin', 'main']);
    await runGit(repo, ['remote', 'set-head', 'origin', '-a']);

    const clean = await inspectGitPublishReadiness(repo, { fetch: true, accountsDir });
    assert.equal(clean.status, 'ready');
    assert.equal(clean.branches.default, 'main');

    await fs.appendFile(path.join(repo, 'README.md'), 'Reviewed retained work.\n');
    await recordCarryOver(repo, { fetch: true, apply: true });
    await commitAll(repo, 'publish reviewed retained work');
    await runGit(repo, ['push', 'origin', 'main']);
    const historicalCarryOver = await inspectGitPublishReadiness(repo, { fetch: true, accountsDir });
    assert.equal(historicalCarryOver.status, 'ready', 'historical preservation must not make publication depend on a future release');
    assert.equal(historicalCarryOver.carryOver.outstandingCount, 1, 'preserved observations remain visible and are not silently accepted');

    await runGit(repo, ['switch', '-c', 'feature/complete']);
    await fs.writeFile(path.join(repo, 'feature.txt'), 'complete\n', 'utf8');
    await commitAll(repo, 'feature');
    await runGit(repo, ['push', '-u', 'origin', 'feature/complete']);
    const feature = await inspectGitPublishReadiness(repo, { fetch: true, accountsDir });
    assert.equal(feature.status, 'blocked');
    assert.match(feature.blockingReasons.join('\n'), /not default branch main/);
    assert.equal(feature.branches.localNonDefault[0].disposition, 'wip');

    await runGit(repo, ['switch', 'main']);
    await runGit(repo, ['merge', '--no-ff', 'feature/complete', '-m', 'merge feature']);
    const mergedBranchRemains = await inspectGitPublishReadiness(repo, { fetch: true, accountsDir });
    assert.equal(mergedBranchRemains.status, 'review');
    assert.equal(mergedBranchRemains.branches.localNonDefault[0].disposition, 'cleanup');
    await runGit(repo, ['branch', '-d', 'feature/complete']);
    const integrated = await inspectGitPublishReadiness(repo, { fetch: true, accountsDir });
    assert.equal(integrated.status, 'ready');
    assert.equal(integrated.branches.remoteDivergence.ahead > 0, true);
    assert.equal(integrated.branches.remoteNonDefault[0].disposition, 'cleanup-after-push');
    await runGit(repo, ['push', 'origin', 'main']);
    const remoteCleanup = await inspectGitPublishReadiness(repo, { fetch: true, accountsDir });
    assert.equal(remoteCleanup.status, 'review');
    assert.equal(remoteCleanup.branches.remoteNonDefault[0].disposition, 'cleanup');
    await runGit(repo, ['push', 'origin', '--delete', 'feature/complete']);
    const cleaned = await inspectGitPublishReadiness(repo, { fetch: true, accountsDir });
    assert.equal(cleaned.status, 'ready');

    await runGit(repo, ['switch', '-c', 'replica/readiness']);
    await fs.writeFile(path.join(repo, 'replica.txt'), 'replica lane\n', 'utf8');
    await commitAll(repo, 'replica lane');
    const replicaBeforePush = await inspectGitPublishReadiness(repo, {
      fetch: true, accountsDir, replicaBranch: 'replica/readiness',
    });
    assert.equal(replicaBeforePush.status, 'ready', 'a declared replica branch may be checked before its first push');
    assert.equal(replicaBeforePush.branches.replicaBranch, 'replica/readiness');
    assert.equal(replicaBeforePush.branches.replicaRemote, null);
    assert.doesNotMatch(replicaBeforePush.blockingReasons.join('\n'), /not default branch/);
    await runGit(repo, ['push', '-u', 'origin', 'replica/readiness']);
    const replicaAfterPush = await inspectGitPublishReadiness(repo, {
      fetch: true, accountsDir, replicaBranch: 'replica/readiness',
    });
    assert.equal(replicaAfterPush.status, 'ready');
    assert.equal(replicaAfterPush.branches.replicaRemote.name, 'origin/replica/readiness');
    assert.equal(replicaAfterPush.branches.replicaDivergence.ahead, 0);
    assert.equal(replicaAfterPush.branches.replicaDivergence.behind, 0);
    await runGit(repo, ['switch', 'main']);
    await runGit(repo, ['branch', '-D', 'replica/readiness']);
    await runGit(repo, ['push', 'origin', '--delete', 'replica/readiness']);

    await fs.mkdir(path.join(repo, 'target'), { recursive: true });
    await fs.writeFile(path.join(repo, 'target', 'debug.bin'), 'artifact', 'utf8');
    const artifact = await inspectGitPublishReadiness(repo, { fetch: true, accountsDir });
    assert.equal(artifact.status, 'blocked');
    assert.equal(artifact.hygiene.suspiciousUntracked.length, 1);
    await fs.appendFile(path.join(repo, '.gitignore'), 'target/\n', 'utf8');
    await commitAll(repo, 'ignore build output');
    const ignored = await inspectGitPublishReadiness(repo, { fetch: true, accountsDir });
    assert.equal(ignored.status, 'ready');

    await writeJson(path.join(accountsDir, 'github-octocat.json'), githubAccount());
    await writeJson(
      path.join(repo, 'devrules', 'memory', 'developer-services-inventory.json'),
      githubInventory(),
    );
    await runGit(repo, ['remote', 'set-url', 'origin', 'https://github.com/octocat/widgets.git']);
    await runGit(repo, ['config', 'user.name', 'Octo Cat']);
    await runGit(repo, ['config', 'user.email', 'octocat@users.noreply.github.com']);
    const localOverride = await inspectCommitIdentity(repo);
    assert.deepEqual(localOverride.effective, {
      name: 'Octo Cat',
      email: 'octocat@users.noreply.github.com',
    });
    assert.deepEqual(localOverride.global, {
      name: 'Wrong Global Identity',
      email: 'wrong-global@example.invalid',
    });
    assert.deepEqual(localOverride.source, { name: 'local', email: 'local' });
    const configured = await inspectGitPublishReadiness(repo, {
      fetch: false,
      verifyHost: false,
      defaultBranch: 'main',
      accountsDir,
    });
    assert.equal(configured.hosting.kind, 'github');
    assert.equal(configured.hosting.binding.binding.accountRef, 'github:octocat');
    assert.equal(configured.hosting.binding.ownerMatches, true);
    assert.doesNotMatch(configured.blockingReasons.join('\n'), /local commit identity/);
    assert.match(configured.blockingReasons.join('\n'), /readback were not verified/);

    await runGit(repo, ['switch', '-c', 'feature/no-upstream']);
    const noUpstream = await inspectGitPublishReadiness(repo, {
      fetch: true,
      verifyHost: false,
      defaultBranch: 'main',
      accountsDir,
    });
    assert.equal(noUpstream.repository.upstream, '');
    assert.equal(noUpstream.repository.fetchRemote, '');
    assert.equal(noUpstream.repository.fetch.attempted, true);
    assert.equal(noUpstream.repository.fetch.ok, false, 'an origin fallback must not invent an upstream or claim a successful fetch');
    assert.match(noUpstream.repository.reasons.join('\n'), /branch has no upstream/);
    assert.equal(noUpstream.hosting.kind, 'github', 'configured origin still identifies the repository without a branch upstream');
    assert.equal(noUpstream.hosting.remoteSource, 'configured-origin');
    assert.equal(noUpstream.hosting.github.nameWithOwner, 'octocat/widgets');
    assert.doesNotMatch(noUpstream.blockingReasons.join('\n'), /origin remote is missing/);
    assert.doesNotMatch(noUpstream.actions.join('\n'), /create a private repository/);

    await runGit(repo, ['remote', 'set-url', '--add', 'origin', 'https://github.com/octocat/alternate.git']);
    const ambiguousOrigin = await inspectGitPublishReadiness(repo, {
      fetch: false,
      verifyHost: false,
      defaultBranch: 'main',
      accountsDir,
    });
    assert.equal(ambiguousOrigin.hosting.kind, 'ambiguous');
    assert.match(ambiguousOrigin.blockingReasons.join('\n'), /origin remote has 2 configured fetch URLs/);
    assert.doesNotMatch(ambiguousOrigin.blockingReasons.join('\n'), /origin remote is missing/);
    await runGit(repo, ['remote', 'set-url', '--delete', 'origin', 'https://github.com/octocat/alternate.git']);

    await runGit(repo, ['remote', 'remove', 'origin']);
    const missingOrigin = await inspectGitPublishReadiness(repo, {
      fetch: false,
      verifyHost: false,
      defaultBranch: 'main',
      accountsDir,
    });
    assert.equal(missingOrigin.hosting.kind, 'missing');
    assert.match(missingOrigin.blockingReasons.join('\n'), /origin remote is missing/);
    await runGit(repo, ['remote', 'add', 'origin', 'https://github.com/octocat/widgets.git']);

    await runGit(repo, ['switch', 'main']);
    await runGit(repo, ['branch', '-D', 'feature/no-upstream']);

    await runGit(repo, ['config', 'user.name', 'Expired Account']);
    await runGit(repo, ['config', 'user.email', 'expired@example.invalid']);
    const mismatched = await inspectGitPublishReadiness(repo, {
      fetch: false,
      verifyHost: false,
      defaultBranch: 'main',
      accountsDir,
    });
    assert.equal(mismatched.ready, false);
    assert.match(
      mismatched.blockingReasons.join('\n'),
      /local commit identity Expired Account <expired@example.invalid> does not match binding github:octocat \(expected Octo Cat <octocat@users.noreply.github.com>\)/,
    );
    const priorExitCode = process.exitCode;
    process.exitCode = undefined;
    await runGitPublishReadinessCommand({
      repo,
      accounts: accountsDir,
      'default-branch': 'main',
    }, root, {}, () => {});
    assert.equal(process.exitCode, 1);
    process.exitCode = priorExitCode;

    await writeJson(path.join(accountsDir, 'github-octocat.json'), githubAccount(false));
    const missingCommitIdentity = await inspectGitPublishReadiness(repo, {
      fetch: false,
      verifyHost: false,
      defaultBranch: 'main',
      accountsDir,
    });
    assert.match(missingCommitIdentity.reviewReasons.join('\n'), /has no complete commitIdentity/);
    assert.doesNotMatch(missingCommitIdentity.blockingReasons.join('\n'), /local commit identity/);

    await writeJson(path.join(repo, 'devrules', 'config.json'), {
      schemaVersion: 1,
      publication: {
        standard: 'open-source',
        visibility: 'public',
        documentationLanguage: 'en',
      },
    });
    const publicWithoutOpenSourceAccount = await inspectGitPublishReadiness(repo, {
      fetch: false,
      verifyHost: false,
      defaultBranch: 'main',
      accountsDir,
    });
    assert.equal(publicWithoutOpenSourceAccount.ready, false);
    assert.match(
      publicWithoutOpenSourceAccount.blockingReasons.join('\n'),
      /public visibility requires the dedicated open-source publication account; github:octocat is not designated assignment.role=open-source-publication/,
    );
    const openSourceAccount = githubAccount(false);
    openSourceAccount.assignment = {
      role: 'open-source-publication',
      defaultForProvider: false,
      requiresExplicitUserDesignation: true,
      notes: 'Selftest open-source publication account.',
    };
    await writeJson(path.join(accountsDir, 'github-octocat.json'), openSourceAccount);
    const publicWithOpenSourceAccount = await inspectGitPublishReadiness(repo, {
      fetch: false,
      verifyHost: false,
      defaultBranch: 'main',
      accountsDir,
    });
    assert.doesNotMatch(
      publicWithOpenSourceAccount.blockingReasons.join('\n'),
      /open-source publication account/,
    );
    await fs.rm(path.join(repo, 'devrules', 'config.json'));
    await writeJson(path.join(accountsDir, 'github-octocat.json'), githubAccount(false));

    const projectAccounts = path.join(repo, 'devrules', 'registry', 'developer-account-records');
    await fs.mkdir(projectAccounts, { recursive: true });
    assert.equal(
      await resolveDeveloperServiceAccountsDirectory(repo, path.join(root, 'installed-runtime')),
      projectAccounts,
    );

    const templateHosting = {
      provider: 'github',
      accountRef: 'github:octocat',
      repository: 'octocat/widgets',
      visibility: 'private',
      defaultBranch: 'main',
    };
    await writeJson(path.join(repo, 'template.json'), {
      schemaVersion: 1,
      templateId: 'octocat/devrules',
      version: '1.0.0',
      revision: 1,
      gitHosting: templateHosting,
    });
    assert.deepEqual(
      await resolveTemplateGitHosting(repo, path.join(root, 'installed-runtime'), {}),
      templateHosting,
    );
    console.log('git publish readiness self-test passed');
  } finally {
    if (previousGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = previousGlobalConfig;
    await fs.rm(root, { recursive: true, force: true });
  }
}


await run();
await runFreshnessTests(commitAll);
