#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { COPY_DIRS, TEMPLATE_SYNC_DIRS as CURRENT_SYNC_DIRS } from './devrules-lib/repo-init-assets.mjs';
import { defaultTemplateModule } from './devrules-lib/template-sync-policy.mjs';
import { templateFixtureCopyAllowed } from './devrules-lib/selftest-template-copy.mjs';
import { withFileLock } from './devrules-lib/safe-files.mjs';
import { exists } from './devrules-lib/selftest-utils.mjs';
import { registerGitHubFixtureRepository } from './devrules-lib/selftest-github-repository.mjs';
import {
  templateLocalAuditIssues,
  templateReleaseAuditIssues,
} from './devrules-lib/template-authority.mjs';
import {
  collectManagedTemplateFiles,
  readTemplateSource,
  syncTemplateRepository,
} from './devrules-lib/template-sync.mjs';

import {
  CLI, SOURCE_TEMPLATE_ROOT, run, runExpectFailureJson, git, write, read,
  configureRepository, commitAll, setTemplateRevision, tagTemplateRevision, publishTemplate,
} from './devrules-sync-test-support.mjs';
import { testIgnoredArtifactsAndRepositoryScopedSync } from './devrules-sync-repository-tests.mjs';
import { testTemplateSynchronization, testGitHandoff } from './devrules-sync-lifecycle-tests.mjs';

async function testNonGitMetadataFallback(root) {
  const template = path.join(root, 'non-git-template');
  await write(path.join(template, 'rules', 'rule.md'), '# rule\n');
  await write(path.join(template, 'rules', '._rule.md'), 'appledouble\n');
  await write(path.join(template, 'rules', '.DS_Store'), 'finder metadata\n');
  await write(path.join(template, 'rules', 'Thumbs.db'), 'windows metadata\n');
  const files = await collectManagedTemplateFiles(template, ['rules'], []);
  assert.deepEqual(files.map((file) => file.relPath), ['rules/rule.md'], 'non-Git fallback must exclude machine metadata');
}

async function testHookRegistrySplit(root) {
  const repo = path.join(root, 'node-project');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, 'init', '-b', 'main');
  await configureRepository(repo);
  await write(path.join(repo, 'package.json'), '{"name":"hook-selftest","private":true}\n');
  await commitAll(repo, 'initialize node project');
  registerGitHubFixtureRepository(repo);
  await run(process.execPath, [CLI, 'init', '--repo', repo, '--apply']);
  const shared = JSON.parse(await read(path.join(repo, 'devrules/hooks/hooks.json')));
  const local = JSON.parse(await read(path.join(repo, 'devrules/hooks/hooks.local.json')));
  assert.equal(shared.hooks.some((hook) => hook.ownership === 'local'), false, 'shared hook registry must not contain local hooks');
  assert.equal(local.hooks.every((hook) => hook.ownership === 'local'), true);
  assert.equal(local.hooks.some((hook) => hook.id === 'node-package-change'), true, 'stack-specific hooks belong in the local overlay');

  const sentinel = `${JSON.stringify({
    schemaVersion: 3,
    hooks: [{
      id: 'project-only',
      ownership: 'local',
      governs: 'agent',
      activation: 'explicit',
      enforcement: 'advisory',
      decision_owner: 'project',
      side_effects: 'local',
      read: [],
      run: [],
      workflows: [],
    }],
  }, null, 2)}\n`;
  await write(path.join(repo, 'devrules/hooks/hooks.local.json'), sentinel);
  await run(process.execPath, [CLI, 'init', '--repo', repo, '--apply']);
  assert.equal(await read(path.join(repo, 'devrules/hooks/hooks.local.json')), sentinel, 'repeat initialization must preserve the local overlay');

  const workspaceStatus = JSON.parse(await run(process.execPath, [CLI, 'workspace', 'git-status', '--root', repo, '--json']));
  assert.equal(workspaceStatus.summary.total, 1, 'workspace git-status must include a Git repository passed as the root itself');
  assert.equal(workspaceStatus.results[0].repo, repo);
}

async function testFileLock(root) {
  const lockPath = path.join(root, 'registry', '.refresh.lock');
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const holder = withFileLock(lockPath, async () => gate);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await fs.stat(lockPath).then(() => true).catch(() => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  await assert.rejects(withFileLock(lockPath, async () => {}), /another devrules operation holds lock/);
  release();
  await holder;
  assert.equal(await fs.stat(lockPath).then(() => true).catch(() => false), false, 'lock file should be removed after completion');
}

async function testTemplateVersionIdentity(root) {
  const template = path.join(root, 'version-identity-template');
  await write(path.join(template, 'template.json'), `${JSON.stringify({
    schemaVersion: 1,
    templateId: 'selftest/version-identity',
    version: '2.3.0',
    revision: 11,
    sourceRepository: 'https://example.invalid/selftest/devrules',
  }, null, 2)}\n`);
  await write(path.join(template, 'scripts', 'devrules.mjs'), "const VERSION = '2.3.1';\n");
  const mismatch = await readTemplateSource(template, []);
  assert.equal(mismatch.manifestValid, true, 'a valid semantic template version should parse');
  assert.equal(mismatch.versionMatchesTool, false, 'template and CLI version mismatch must be detected');
  assert.equal(mismatch.versionMatchesChangelog, false, 'missing changelog release must be detected');
  assert.equal(mismatch.authoritative, false, 'version mismatch cannot be authoritative');
  assert.deepEqual(templateLocalAuditIssues(mismatch), [], 'local content audit must not treat release version alignment as a working-tree error');
  assert.equal(
    templateReleaseAuditIssues(mismatch).some((issue) => issue.code === 'tool-version'),
    true,
    'release audit must retain version alignment as a release gate',
  );

  await write(path.join(template, 'scripts', 'devrules.mjs'), "const VERSION = '2.3.0';\n");
  await write(path.join(template, 'scripts', 'devrules-legacy.mjs'), "const VERSION = '2.2.9';\n");
  const legacyMismatch = await readTemplateSource(template, []);
  assert.equal(legacyMismatch.versionMatchesTool, false, 'legacy CLI version mismatch must be detected');
  assert.equal(
    templateReleaseAuditIssues(legacyMismatch).some((issue) => issue.code === 'tool-version'),
    true,
    'release audit must reject a stale legacy CLI version',
  );
  await write(path.join(template, 'scripts', 'devrules-legacy.mjs'), "const VERSION = '2.3.0';\n");
  const match = await readTemplateSource(template, []);
  assert.equal(match.versionMatchesTool, true, 'matching template and CLI versions should pass');

  await write(path.join(template, 'CHANGELOG.md'), '# Changelog\n\n## [2.2.0] - 2026-07-14\n');
  const staleChangelog = await readTemplateSource(template, []);
  assert.equal(staleChangelog.versionMatchesChangelog, false, 'stale changelog release must be detected');
  assert.equal(staleChangelog.authoritative, false, 'stale changelog cannot be authoritative');
  await write(path.join(template, 'CHANGELOG.md'), '# Changelog\n\n## [2.3.0] - 2026-07-14\n');
  const aligned = await readTemplateSource(template, []);
  assert.equal(aligned.versionMatchesChangelog, true, 'matching changelog release should pass');

  await write(path.join(template, 'template.json'), `${JSON.stringify({
    schemaVersion: 1,
    templateId: 'selftest/version-identity',
    version: '2.3',
    revision: 12,
    sourceRepository: 'https://example.invalid/selftest/devrules',
  }, null, 2)}\n`);
  const invalid = await readTemplateSource(template, []);
  assert.equal(invalid.manifestValid, false, 'non-SemVer template versions must be rejected');
  assert.equal(templateLocalAuditIssues(invalid).some((issue) => issue.code === 'manifest'), true, 'local audit must still enforce template schema');
}

async function testLocalAuditReleaseIsolation(root) {
  const template = path.join(root, 'unreleased-working-template');
  await fs.cp(SOURCE_TEMPLATE_ROOT, template, {
    recursive: true,
    filter: (sourcePath) => templateFixtureCopyAllowed(SOURCE_TEMPLATE_ROOT, sourcePath),
  });
  await git(template, 'init', '-b', 'main');

  const localAudit = JSON.parse(await run(process.execPath, [
    CLI,
    'audit',
    '--repo', template,
    '--strict',
    '--json',
  ]));
  assert.equal(localAudit.templateMode, true);
  assert.equal(localAudit.auditScope, 'local-content');
  assert.equal(localAudit.releaseStateChecked, false);
  assert.equal(localAudit.templateSource.contentView, 'working-tree');
  assert.equal(localAudit.templateSource.dirty, true, 'fixture must exercise a dirty working tree');
  assert.equal(localAudit.templateSource.commit, '', 'fixture must exercise a template with no release commit');
  assert.equal(localAudit.templateSource.remote, '', 'fixture must exercise offline local audit with no remote');
  assert.equal(localAudit.templateSource.tagAnnotated, false, 'fixture must exercise a template with no release tag');
  assert.equal(
    localAudit.issues.some((issue) => issue.severity === 'error'),
    false,
    'local strict audit must validate content without requiring release state',
  );

  const releaseAudit = await runExpectFailureJson(process.execPath, [
    CLI,
    'template',
    'release-audit',
    '--json',
  ], {
    env: {
      ...process.env,
      DEVRULES_TEMPLATE_ROOT: template,
      DEVRULES_SOURCE_ROOT: template,
    },
  });
  const releaseCodes = new Set(releaseAudit.issues.map((issue) => issue.code));
  for (const code of ['fetch', 'commit', 'remote', 'upstream', 'tag-annotated', 'dirty']) {
    assert.equal(releaseCodes.has(code), true, `release audit must report ${code}`);
  }
}

async function testDesignLayoutMigration(root) {
  const template = path.join(root, 'design-layout-template');
  const remote = path.join(root, 'design-layout.git');
  const target = path.join(root, 'design-layout-project');
  const custom = path.join(root, 'design-layout-custom');
  const owned = '---\nownership: shared\n---\n';
  await fs.mkdir(template, { recursive: true });
  await run('git', ['init', '--bare', remote]);
  await git(template, 'init', '-b', 'main');
  await configureRepository(template);
  await setTemplateRevision(template, 1, {
    'always-readme.md': owned + '# Template\n',
    'design-styles/README.md': owned + '# Styles\n',
    'design-styles/catalog.json': '{"id":"styles"}\n',
    'experience-packs/catalog.json': '{"id":"experiences"}\n',
  }, remote);
  await commitAll(template, 'legacy design layout');
  await tagTemplateRevision(template, 1);
  await git(template, 'remote', 'add', 'origin', remote);
  await git(template, 'push', '-u', 'origin', 'main', '--follow-tags');
  const options = repoPath => ({ repoPath, templateRoot: template,
    directoryNames: CURRENT_SYNC_DIRS, rootFiles: ['template.json', 'always-readme.md'], apply: true });
  for (const project of [target, custom]) {
    await fs.mkdir(project, { recursive: true });
    await git(project, 'init', '-b', 'main');
    await configureRepository(project);
    await write(path.join(project, 'README.md'), '# Project\n');
    await commitAll(project, 'initialize project');
    const initial = await syncTemplateRepository(options(project));
    assert.equal(initial.applied, true, JSON.stringify(initial));
  }
  const customPath = path.join(custom, 'devrules/design-styles/catalog.json');
  await write(customPath, '{"id":"project-custom-style"}\n');
  await fs.mkdir(path.join(template, 'design-hub'), { recursive: true });
  await fs.rename(path.join(template, 'design-styles'), path.join(template, 'design-hub/styles'));
  await fs.rename(path.join(template, 'experience-packs'), path.join(template, 'design-hub/experience-packs'));
  await publishTemplate(template, 2, {
    'design-hub/knowledge/README.md': owned + '# Knowledge\n',
    'design-hub/knowledge/taxonomy.json': '{}\n',
    'design-hub/evaluation/private-to-source-fixture.json': '{}\n',
  }, 'consolidated design layout');
  const plan = await syncTemplateRepository({ ...options(target), apply: false });
  assert.ok(plan.actions.some(x => x.templatePath === 'design-styles/catalog.json' && x.action === 'delete'), JSON.stringify(plan));
  assert.ok(await exists(path.join(target, 'devrules/design-styles/catalog.json')), 'dry-run must preserve legacy bytes');
  const migrated = await syncTemplateRepository(options(target));
  assert.equal(migrated.applied, true, JSON.stringify(migrated));
  assert.equal(await exists(path.join(target, 'devrules/design-styles/catalog.json')), false);
  assert.equal(await read(path.join(target, 'devrules/design-hub/styles/catalog.json')), '{"id":"styles"}\n');
  assert.equal(await read(path.join(target, 'devrules/design-hub/experience-packs/catalog.json')), '{"id":"experiences"}\n');
  assert.ok(await exists(path.join(target, 'devrules/design-hub/knowledge/taxonomy.json')));
  assert.equal(await exists(path.join(target, 'devrules/design-hub/evaluation')), false);
  const conflict = await syncTemplateRepository(options(custom));
  assert.ok(conflict.actions.some(x => x.templatePath === 'design-styles/catalog.json' && x.action === 'conflict'), JSON.stringify(conflict));
  assert.equal(await read(customPath), '{"id":"project-custom-style"}\n');
  const repeat = await syncTemplateRepository({ ...options(target), apply: false });
  assert.ok(!repeat.actions.some(x => ['copy', 'delete', 'conflict'].includes(x.action)), JSON.stringify(repeat));
  const narrow = path.join(root, 'design-layout-narrow');
  await fs.mkdir(narrow, { recursive: true });
  await git(narrow, 'init', '-b', 'main');
  await configureRepository(narrow);
  await write(path.join(narrow, 'devrules/config.json'), JSON.stringify({ templateSync: { moduleSelection: 'explicit', modules: ['core-rules'] } }));
  await commitAll(narrow, 'only core rules requested');
  const narrowSync = await syncTemplateRepository(options(narrow));
  assert.equal(narrowSync.blocked, false, JSON.stringify(narrowSync));
  assert.equal(await exists(path.join(narrow, 'devrules/design-hub/styles/catalog.json')), false, 'module narrowing must not acquire design styles');
  assert.equal(await exists(path.join(narrow, 'devrules/design-hub/knowledge/taxonomy.json')), false, 'module narrowing must not acquire visual knowledge');
  const initialPayload = await collectManagedTemplateFiles(template, COPY_DIRS, []);
  assert.ok(initialPayload.some(x => x.relPath === 'design-hub/knowledge/taxonomy.json'));
  assert.ok(!initialPayload.some(x => x.relPath.startsWith('design-hub/evaluation/')));
  assert.equal(defaultTemplateModule('design-hub/styles/catalog.json'), defaultTemplateModule('design-styles/catalog.json'));
  assert.equal(defaultTemplateModule('design-hub/experience-packs/catalog.json'), defaultTemplateModule('experience-packs/catalog.json'));
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-sync-selftest-'));
  try {
    await testDesignLayoutMigration(root);
    if (process.argv.includes('--design-layout')) {
      console.log('devrules design layout migration selftest: PASS');
      return;
    }
    await testLocalAuditReleaseIsolation(root);
    await testTemplateVersionIdentity(root);
    await testNonGitMetadataFallback(root);
    await testIgnoredArtifactsAndRepositoryScopedSync(root);
    const template = await testTemplateSynchronization(root);
    await testGitHandoff(template);
    await testHookRegistrySplit(root);
    await testFileLock(root);
    console.log('devrules sync selftest: PASS');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
