#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  auditProjectPublication,
  ensureProjectLocalIgnorePolicy,
  expectedRepositoryVisibility,
} from './devrules-lib/project-publication-governance.mjs';
import { normalizeConfig } from './devrules-lib/repo-config.mjs';
import { runGit } from './devrules-lib/git-repository.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-publication-'));
try {
  await runGit(root, ['init', '--initial-branch=main']);
  await runGit(root, ['config', 'user.name', 'devrules selftest']);
  await runGit(root, ['config', 'user.email', 'devrules@example.invalid']);

  const privateConfig = normalizeConfig({});
  assert.equal(privateConfig.publication.standard, 'private');
  assert.equal(privateConfig.publication.visibility, 'private');
  assert.equal(expectedRepositoryVisibility(privateConfig), 'private');

  const actions = [];
  await ensureProjectLocalIgnorePolicy(root, true, actions);
  const ignore = await fs.readFile(path.join(root, '.gitignore'), 'utf8');
  assert.doesNotMatch(ignore, /^\/devrules\/$/m, 'a private project must not blanket-ignore its devrules memory');
  assert.match(ignore, /^\/devrules\/\*$/m);
  assert.match(ignore, /^!\/devrules\/memory\/$/m);
  assert.match(ignore, /^\.env\.local$/m);
  const checkIgnored = async (repo, file) => (await runGit(repo, ['check-ignore', '--no-index', '--quiet', '--', file], { allowFailure: true })).ok;
  for (const kept of ['devrules/memory/lessons.md', 'devrules/memory/project-truth.md', 'devrules/debug/cases/case.md', 'devrules/config.json', 'devrules/hooks/hooks.local.json']) {
    assert.equal(await checkIgnored(root, kept), false, `project-owned ${kept} stays trackable`);
  }
  for (const hidden of ['devrules/always-readme.md', 'devrules/scripts/devrules.mjs', 'devrules/hooks/hooks.json', 'devrules/memory/interaction-log.md', 'devrules/memory/device.local.json', '.env.local']) {
    assert.equal(await checkIgnored(root, hidden), true, `runtime or device-local ${hidden} stays ignored`);
  }
  assert.deepEqual(await auditProjectPublication(root, privateConfig), []);

  // Committing project memory must not turn the project into a tracked
  // instance: the next run keeps ignoring the template runtime.
  await fs.mkdir(path.join(root, 'devrules', 'memory'), { recursive: true });
  await fs.writeFile(path.join(root, 'devrules', 'memory', 'lessons.md'), '# Lessons\n');
  await fs.writeFile(path.join(root, 'devrules', 'always-readme.md'), '# projected runtime\n');
  await runGit(root, ['add', '.gitignore', 'devrules']);
  await runGit(root, ['commit', '-m', 'track project memory']);
  const staged = (await runGit(root, ['ls-files', '--', 'devrules'])).stdout;
  assert.equal(staged.trim(), 'devrules/memory/lessons.md', 'only project-owned devrules files enter Git');
  const rerun = [];
  await ensureProjectLocalIgnorePolicy(root, true, rerun);
  assert.equal(await fs.readFile(path.join(root, '.gitignore'), 'utf8'), ignore, 'the policy is stable once project memory is tracked');
  assert.equal(rerun.some((action) => action.reason === 'private devrules ignore policy is current'), true);

  // Project-authored files inside template folders stay visible; files the
  // template sync manages, task reports and device state stay ignored.
  const authoredFilesRoot = path.join(root, 'authored-files');
  await fs.mkdir(path.join(authoredFilesRoot, 'devrules', 'rules'), { recursive: true });
  await fs.mkdir(path.join(authoredFilesRoot, 'devrules', 'hooks'), { recursive: true });
  await fs.mkdir(path.join(authoredFilesRoot, 'devrules', 'hooks', 'ci'), { recursive: true });
  await fs.mkdir(path.join(authoredFilesRoot, 'devrules', 'reports', 'ui'), { recursive: true });
  await fs.mkdir(path.join(authoredFilesRoot, 'devrules', 'registry', 'developer-account-records'), { recursive: true });
  await runGit(authoredFilesRoot, ['init', '--initial-branch=main']);
  await runGit(authoredFilesRoot, ['config', 'user.name', 'devrules selftest']);
  await runGit(authoredFilesRoot, ['config', 'user.email', 'devrules@example.invalid']);
  await fs.writeFile(path.join(authoredFilesRoot, 'devrules', '.template-sync.json'), JSON.stringify({
    files: { 'rules/safeguard.md': { ownership: 'template' }, 'hooks/hooks.json': { ownership: 'template' } },
    removedFiles: { 'rules/retired.md': { ownership: 'template' } },
  }));
  const authoredFileWrites = {
    'rules/safeguard.md': '# template rule\n',
    'rules/retired.md': '# retired template rule\n',
    'rules/project-deploy.md': '# project rule\n',
    'hooks/hooks.json': '{}\n',
    'hooks/hooks.local.json': '{}\n',
    'hooks/ci/project-check.yml': 'steps: []\n',
    'reports/ui/task-contract.json': '{}\n',
    'registry/developer-account-records/github-example.json': '{}\n',
    'manifest.json': '{}\n',
    'project-directory-contract.json': '{}\n',
  };
  for (const [relative, text] of Object.entries(authoredFileWrites)) await fs.writeFile(path.join(authoredFilesRoot, 'devrules', relative), text);
  await ensureProjectLocalIgnorePolicy(authoredFilesRoot, true, []);
  for (const visible of ['rules/project-deploy.md', 'hooks/hooks.local.json', 'hooks/ci/project-check.yml', 'registry/developer-account-records/github-example.json', 'manifest.json']) {
    assert.equal(await checkIgnored(authoredFilesRoot, `devrules/${visible}`), false, `project-authored devrules/${visible} stays visible`);
  }
  for (const hidden of ['rules/safeguard.md', 'rules/retired.md', 'hooks/hooks.json', 'reports/ui/task-contract.json', 'project-directory-contract.json', '.template-sync.json']) {
    assert.equal(await checkIgnored(authoredFilesRoot, `devrules/${hidden}`), true, `managed or device-local devrules/${hidden} stays ignored`);
  }
  await runGit(authoredFilesRoot, ['add', '.gitignore', 'devrules']);
  await runGit(authoredFilesRoot, ['commit', '-m', 'track project-authored devrules files']);
  const authoredFilesIgnore = await fs.readFile(path.join(authoredFilesRoot, '.gitignore'), 'utf8');
  const authoredFilesRerun = [];
  await ensureProjectLocalIgnorePolicy(authoredFilesRoot, true, authoredFilesRerun);
  assert.equal(await fs.readFile(path.join(authoredFilesRoot, '.gitignore'), 'utf8'), authoredFilesIgnore, 'tracking authored files does not flip the project into tracked-instance mode');
  assert.equal(authoredFilesRerun.some((action) => action.action === 'review'), false);
  assert.deepEqual(await auditProjectPublication(authoredFilesRoot, privateConfig), []);
  await fs.rm(authoredFilesRoot, { recursive: true, force: true });

  // A previously generated blanket block migrates in place; other lines survive.
  const legacyRoot = path.join(root, 'legacy-private');
  await fs.mkdir(legacyRoot, { recursive: true });
  await runGit(legacyRoot, ['init', '--initial-branch=main']);
  await fs.writeFile(path.join(legacyRoot, '.gitignore'), 'node_modules/\n\n# devrules device-local state and credentials\n/devrules/\n.env.local\n\n/.build/\n');
  await ensureProjectLocalIgnorePolicy(legacyRoot, true, []);
  const migrated = await fs.readFile(path.join(legacyRoot, '.gitignore'), 'utf8');
  assert.doesNotMatch(migrated, /^\/devrules\/$/m);
  assert.match(migrated, /^node_modules\/$/m);
  assert.match(migrated, /^\/\.build\/$/m);
  assert.equal(migrated.match(/^# devrules device-local state and credentials$/gm).length, 1);
  assert.equal(await checkIgnored(legacyRoot, 'devrules/memory/lessons.md'), false);

  // A project-authored blanket rule is reported, never rewritten.
  const authoredRoot = path.join(root, 'authored-private');
  await fs.mkdir(authoredRoot, { recursive: true });
  await runGit(authoredRoot, ['init', '--initial-branch=main']);
  await fs.writeFile(path.join(authoredRoot, '.gitignore'), '# Local configuration\n/devrules/\n');
  const authoredPlan = [];
  await ensureProjectLocalIgnorePolicy(authoredRoot, false, authoredPlan);
  assert.equal(authoredPlan.some((action) => action.action === 'review' && /blanket \/devrules\//.test(action.reason)), true, 'dry-run names the blocking project rule');
  const authoredActions = [];
  await ensureProjectLocalIgnorePolicy(authoredRoot, true, authoredActions);
  assert.match(await fs.readFile(path.join(authoredRoot, '.gitignore'), 'utf8'), /^# Local configuration\n\/devrules\/$/m);
  assert.equal(authoredActions.some((action) => action.action === 'review' && /devrules\/memory\/lessons\.md/.test(action.reason)), true);
  const authoredIssues = await auditProjectPublication(authoredRoot, privateConfig);
  assert.equal(authoredIssues.some((issue) => /Project-owned devrules path devrules\/memory\/lessons\.md is ignored/.test(issue.message)), true);
  await fs.rm(legacyRoot, { recursive: true, force: true });
  await fs.rm(authoredRoot, { recursive: true, force: true });

  const trackedRoot = path.join(root, 'tracked-instance');
  await fs.mkdir(path.join(trackedRoot, 'devrules'), { recursive: true });
  await runGit(trackedRoot, ['init', '--initial-branch=main']);
  await runGit(trackedRoot, ['config', 'user.name', 'devrules selftest']);
  await runGit(trackedRoot, ['config', 'user.email', 'devrules@example.invalid']);
  await fs.writeFile(path.join(trackedRoot, 'devrules', 'always-readme.md'), '# tracked devrules\n');
  await fs.writeFile(
    path.join(trackedRoot, '.gitignore'),
    '# devrules device-local state and credentials\n/devrules/\n.env.local\n',
  );
  await runGit(trackedRoot, ['add', '-f', 'devrules/always-readme.md']);
  await runGit(trackedRoot, ['add', '.gitignore']);
  await runGit(trackedRoot, ['commit', '-m', 'tracked devrules fixture']);

  const trackedActions = [];
  await ensureProjectLocalIgnorePolicy(trackedRoot, true, trackedActions);
  const trackedIgnore = await fs.readFile(path.join(trackedRoot, '.gitignore'), 'utf8');
  assert.doesNotMatch(trackedIgnore, /^\/devrules\/$/m);
  assert.match(trackedIgnore, /^\.env\.local$/m);
  assert.deepEqual(await auditProjectPublication(trackedRoot, privateConfig), []);

  await fs.appendFile(path.join(trackedRoot, '.gitignore'), '/devrules/\n');
  const hiddenManagedFiles = await auditProjectPublication(trackedRoot, privateConfig);
  assert.equal(hiddenManagedFiles.some((issue) => /must not blanket-ignore/.test(issue.message)), true);

  const legacyOpenSourceConfig = normalizeConfig({
    publication: { mode: 'open-source' },
  });
  assert.equal(legacyOpenSourceConfig.publication.standard, 'open-source');
  assert.equal(legacyOpenSourceConfig.publication.visibility, 'private');
  assert.equal(legacyOpenSourceConfig.publication.mode, undefined);
  assert.equal(expectedRepositoryVisibility(legacyOpenSourceConfig), 'private');

  const openSourceConfig = normalizeConfig({
    publication: { standard: 'open-source', visibility: 'private' },
  });
  assert.equal(openSourceConfig.publication.documentationLanguage, 'english');
  assert.equal(expectedRepositoryVisibility(openSourceConfig), 'private');
  const publicOpenSourceConfig = normalizeConfig({
    publication: { standard: 'open-source', visibility: 'public' },
  });
  assert.equal(expectedRepositoryVisibility(publicOpenSourceConfig), 'public');

  const publicRoot = path.join(root, 'public-instance');
  await fs.mkdir(path.join(publicRoot, 'devrules'), { recursive: true });
  await runGit(publicRoot, ['init', '--initial-branch=main']);
  await runGit(publicRoot, ['config', 'user.name', 'devrules selftest']);
  await runGit(publicRoot, ['config', 'user.email', 'devrules@example.invalid']);
  await fs.writeFile(path.join(publicRoot, 'devrules', 'always-readme.md'), '# public fixture\n');
  await runGit(publicRoot, ['add', 'devrules/always-readme.md']);
  await runGit(publicRoot, ['commit', '-m', 'public fixture']);
  const publicActions = [];
  await ensureProjectLocalIgnorePolicy(publicRoot, true, publicActions, publicOpenSourceConfig);
  const publicIgnore = await fs.readFile(path.join(publicRoot, '.gitignore'), 'utf8');
  assert.match(publicIgnore, /^\/devrules\/$/m);
  assert.match(publicIgnore, /^\.env\.local$/m);
  const publicIssues = await auditProjectPublication(publicRoot, publicOpenSourceConfig);
  assert.equal(publicIssues.some((issue) => /public repository must not track/.test(issue.message)), true);

  const missing = await auditProjectPublication(root, openSourceConfig);
  assert.equal(missing.filter((issue) => /requires/.test(issue.message)).length, 6);

  const files = {
    'README.md': '# Example\n\nPortable open-source project.\n',
    LICENSE: 'MIT License\n',
    'docs/SECURITY.md': '# Security\n\nReport vulnerabilities privately through the hosting platform.\n',
    'docs/CONTRIBUTING.md': '# Contributing\n\nRun the local checks before submitting changes.\n',
    'docs/CODE_OF_CONDUCT.md': '# Code of Conduct\n\nBe respectful.\n',
    'docs/CHANGELOG.md': '# Changelog\n\n## Unreleased\n',
  };
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(root, relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
  }
  await runGit(root, ['add', '-A']);
  await runGit(root, ['commit', '-m', 'open source fixture']);
  assert.deepEqual(await auditProjectPublication(root, openSourceConfig), []);

  await fs.appendFile(path.join(root, 'README.md'), '\nPrivate path: /Users/example/private\n', 'utf8');
  await runGit(root, ['add', 'README.md']);
  const privacy = await auditProjectPublication(root, openSourceConfig);
  assert.equal(privacy.some((issue) => /device-private absolute path/.test(issue.message)), true);

  console.log('project publication governance self-test: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
