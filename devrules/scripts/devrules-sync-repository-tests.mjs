// Repository-scoped synchronization, release authority and zero-write boundaries.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { exists } from './devrules-lib/selftest-utils.mjs';
import { registerGitHubFixtureRepository } from './devrules-lib/selftest-github-repository.mjs';
import { collectManagedTemplateFiles, readTemplateSource } from './devrules-lib/template-sync.mjs';
import { REQUIRED_HOOKS } from './devrules-lib/repo-init-assets.mjs';
import {
  CLI, run, runExpectFailureJson, git, write, read, configureRepository,
  commitAll, setTemplateRevision, tagTemplateRevision, publishTemplate, expectFileSet,
} from './devrules-sync-test-support.mjs';

const TEMPLATE_SYNC_DIRS = ['modules', 'rules', 'workflows', 'profiles', 'templates', 'scripts', 'hooks', 'design-styles', 'experience-packs'];
const TEMPLATE_SYNC_ROOT_FILES = [
  'template.json',
  'CHANGELOG.md',
  'always-readme.md',
  'DESIGN.template.md',
  'DESIGN.example.md',
  'design-readme.md',
  'design.config.json',
  'design-guard.allow.json',
];
// The fixture stages every hook a fresh initialization copies. Deriving the set
// from REQUIRED_HOOKS keeps the fixture complete when the adoption copy set
// grows; a hardcoded list previously drifted behind the hooks closure and broke
// 'devrules init --apply' with a missing-module ENOENT.
const HOOK_FIXTURE_FILES = Object.fromEntries(REQUIRED_HOOKS.map((name) => {
  if (name === 'hooks.json') return ['hooks/hooks.json', '{"schemaVersion":1,"hooks":[]}\n'];
  if (name === 'README.md') return ['hooks/README.md', '# hooks fixture\n'];
  return [`hooks/${name}`, 'export {};\n'];
}));

async function createRepositoryScopedTemplate(root) {
  const template = path.join(root, 'repository-scoped-template');
  const remote = path.join(root, 'repository-scoped-template.git');
  await fs.mkdir(template, { recursive: true });
  await run('git', ['init', '--bare', remote]);
  await git(template, 'init', '-b', 'main');
  await configureRepository(template);
  await setTemplateRevision(template, 1, {
    '.gitignore': '._*\n.DS_Store\nThumbs.db\nrules/tracked-ignored.md\n',
    'always-readme.md': '# template 1\n',
    'rules/rule.md': '# rule 1\n',
    'rules/tracked-ignored.md': '# tracked even after ignore\n',
    ...HOOK_FIXTURE_FILES,
  }, remote);
  await git(template, 'add', '-f', 'rules/tracked-ignored.md');
  await commitAll(template, 'publish repository-scoped template revision 1');
  await git(template, 'remote', 'add', 'origin', remote);
  await git(template, 'push', '-u', 'origin', 'main');
  const managedFiles = await collectManagedTemplateFiles(template, TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES);
  const missingTag = await readTemplateSource(template, managedFiles);
  assert.equal(missingTag.authoritative, false, 'a published branch without the version tag is not authoritative');

  await git(template, 'tag', 'v1.0.1');
  await git(template, 'push', 'origin', 'v1.0.1');
  const lightweightTag = await readTemplateSource(template, managedFiles, { verifyRemoteTag: true });
  assert.equal(lightweightTag.tagAnnotated, false, 'a lightweight version tag must not satisfy release authority');
  assert.equal(lightweightTag.remoteAuthoritative, false);

  await git(template, 'push', 'origin', ':refs/tags/v1.0.1');
  await git(template, 'tag', '-d', 'v1.0.1');
  await tagTemplateRevision(template, 1);
  const localOnlyTag = await readTemplateSource(template, managedFiles, { verifyRemoteTag: true });
  assert.equal(localOnlyTag.authoritative, true, 'an annotated local tag on HEAD satisfies local authority');
  assert.equal(localOnlyTag.remoteAuthoritative, false, 'an unpushed annotated tag must not satisfy remote authority');
  await git(template, 'push', 'origin', 'v1.0.1');
  const released = await readTemplateSource(template, managedFiles, { verifyRemoteTag: true });
  assert.equal(released.authoritative, true, 'an annotated local version tag on HEAD satisfies local authority');
  assert.equal(released.remoteAuthoritative, true, 'the exact annotated tag object and commit must exist on the remote');
  return { template, remote };
}

export async function testIgnoredArtifactsAndRepositoryScopedSync(root) {
  const { template } = await createRepositoryScopedTemplate(root);
  const templateEnv = {
    ...process.env,
    DEVRULES_TEMPLATE_ROOT: template,
    DEVRULES_SOURCE_ROOT: template,
  };
  const releaseAudit = JSON.parse(await run(process.execPath, [CLI, 'template', 'release-audit', '--json'], {
    env: templateEnv,
  }));
  assert.equal(releaseAudit.status, 'pass', 'release audit must verify the published branch and exact annotated remote tag');
  assert.equal(releaseAudit.remoteVerification.ok, true);

  const releaseRulePath = path.join(template, 'rules', 'rule.md');
  const releaseRule = await fs.readFile(releaseRulePath);
  await write(releaseRulePath, '# dirty release candidate\n');
  const dirtyReleaseAudit = await runExpectFailureJson(
    process.execPath,
    [CLI, 'template', 'release-audit', '--json'],
    { env: templateEnv },
  );
  assert.equal(dirtyReleaseAudit.status, 'fail');
  assert.equal(dirtyReleaseAudit.issues.some((issue) => issue.code === 'dirty'), true, 'release audit must reject a dirty template');
  await fs.writeFile(releaseRulePath, releaseRule);

  const beforeFiles = await collectManagedTemplateFiles(template, TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES);
  assert.equal(beforeFiles.some((file) => file.relPath === 'rules/tracked-ignored.md'), true, 'tracked files remain managed even when a later ignore rule matches them');
  const beforeSource = await readTemplateSource(template, beforeFiles);
  assert.equal(beforeSource.authoritative, true, 'published fixture must be authoritative before adding ignored metadata');

  await write(path.join(template, 'rules', 'untracked-review.md'), '# untracked review\n');
  const withUntracked = await collectManagedTemplateFiles(template, TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES);
  assert.equal(withUntracked.some((file) => file.relPath === 'rules/untracked-review.md'), true, 'untracked non-ignored files must enter the managed review set');
  await fs.rm(path.join(template, 'rules', 'untracked-review.md'));

  const ignoredArtifacts = [
    'rules/._rule.md',
    'rules/.DS_Store',
    'rules/Thumbs.db',
  ];
  for (const relPath of ignoredArtifacts) await write(path.join(template, relPath), `ignored ${relPath}\n`);
  assert.equal(await git(template, 'status', '--porcelain=v1'), '', 'ignored metadata must not dirty Git authority');

  const afterFiles = await collectManagedTemplateFiles(template, TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES);
  const afterSource = await readTemplateSource(template, afterFiles);
  assert.deepEqual(afterFiles.map((file) => file.relPath), beforeFiles.map((file) => file.relPath), 'ignored metadata must not enter the managed set');
  assert.equal(afterSource.manifestHash, beforeSource.manifestHash, 'ignored metadata must not change the managed manifest hash');
  assert.equal(afterSource.authoritative, true, 'ignored metadata must not weaken an otherwise published source');

  const initTarget = path.join(root, 'initialization-target');
  await fs.mkdir(initTarget, { recursive: true });
  await git(initTarget, 'init', '-b', 'main');
  await configureRepository(initTarget);
  await write(path.join(initTarget, 'package.json'), '{"name":"initialization-target","private":true}\n');
  await commitAll(initTarget, 'initialize target for init filtering');
  registerGitHubFixtureRepository(initTarget);
  await run(process.execPath, [CLI, 'init', '--repo', initTarget, '--maturity', '2', '--apply', '--json'], { env: templateEnv });
  for (const relPath of ignoredArtifacts) {
    assert.equal(await exists(path.join(initTarget, 'devrules', relPath)), false, `initial init must not copy ${relPath}`);
  }

  const target = path.join(root, 'repository-scoped-target');
  const sibling = path.join(root, 'repository-scoped-sibling');
  const unadopted = path.join(root, 'repository-scoped-unadopted');
  await fs.mkdir(path.join(target, 'devrules', 'hooks'), { recursive: true });
  await fs.mkdir(path.join(target, 'docs'), { recursive: true });
  await fs.mkdir(sibling, { recursive: true });
  await git(target, 'init', '-b', 'main');
  await configureRepository(target);
  await fs.mkdir(unadopted, { recursive: true });
  await git(unadopted, 'init', '-b', 'main');
  await configureRepository(unadopted);
  await write(path.join(unadopted, 'README.md'), '# unadopted\n');
  await commitAll(unadopted, 'initialize unadopted repository');
  await assert.rejects(
    run(process.execPath, [CLI, 'repo', 'sync-template', '--repo', unadopted, '--apply', '--json'], { env: templateEnv }),
    /not an adopted devrules repository/,
  );
  assert.equal(await exists(path.join(unadopted, 'devrules')), false, 'rejected unadopted targets must receive zero files');
  const preservedContent = {
    'AGENTS.md': '# Existing AGENTS\n\nHuman-owned instructions.\n',
    'docs/product.md': '# Product documentation\n',
    'devrules/always-readme.md': '# template 1\n',
    'devrules/manifest.json': '{"schemaVersion":1,"projectId":"keep-project-identity"}\n',
    'devrules/config.json': '{"schemaVersion":1,"projectIdentity":"keep-config"}\n',
    'devrules/hooks/hooks.local.json': '{"schemaVersion":1,"hooks":[{"id":"project-only","scope":"local"}]}\n',
  };
  for (const [relPath, content] of Object.entries(preservedContent)) await write(path.join(target, relPath), content);
  await write(path.join(sibling, 'sentinel.txt'), 'sibling must remain untouched\n');
  await commitAll(target, 'initialize adopted repository identity');
  registerGitHubFixtureRepository(target);
  await assert.rejects(
    run(process.execPath, [CLI, 'repo', 'sync-template', '--repo', path.join(target, 'docs'), '--apply', '--json'], { env: templateEnv }),
    /exact root of a Git working tree/,
  );
  assert.equal(await exists(path.join(target, 'docs', 'devrules')), false, 'rejected nested targets must receive zero files');
  const outside = path.join(root, 'repository-scoped-outside');
  const linkedRules = path.join(target, 'devrules', 'rules');
  await fs.mkdir(outside, { recursive: true });
  await write(path.join(outside, 'sentinel.txt'), 'outside must remain untouched\n');
  await fs.symlink(outside, linkedRules, process.platform === 'win32' ? 'junction' : 'dir');
  const outsideBefore = await expectFileSet(outside, ['sentinel.txt', 'rule.md']);
  await assert.rejects(
    run(process.execPath, [CLI, 'repo', 'sync-template', '--repo', target, '--apply', '--json'], { env: templateEnv }),
    /symlinked parent/,
  );
  assert.deepEqual(await expectFileSet(outside, Object.keys(outsideBefore)), outsideBefore, 'symlinked managed parents must not write outside the selected repository');
  await fs.rm(linkedRules);
  const preservedPaths = Object.keys(preservedContent);
  const preservedBefore = await expectFileSet(target, preservedPaths);
  const siblingBefore = await read(path.join(sibling, 'sentinel.txt'));

  const dryRun = JSON.parse(await run(process.execPath, [CLI, 'repo', 'sync-template', '--repo', target, '--json'], { env: templateEnv }));
  assert.equal(dryRun.apply, false);
  assert.equal(dryRun.applied, false);
  assert.equal(dryRun.blocked, false);
  assert.equal(dryRun.actions.some((action) => action.action === 'copy'), true, 'single-repository dry-run should expose the transactional copy plan');
  assert.equal(await exists(path.join(target, 'devrules', 'rules', 'rule.md')), false, 'dry-run must not copy managed files');
  assert.equal(await exists(path.join(target, 'devrules', '.template-sync.json')), false, 'dry-run must not create sync state');
  assert.deepEqual(await expectFileSet(target, preservedPaths), preservedBefore, 'dry-run must preserve project identity and human files');

  const applied = JSON.parse(await run(process.execPath, [CLI, 'repo', 'sync-template', '--repo', target, '--apply', '--json'], { env: templateEnv }));
  assert.equal(applied.apply, true);
  assert.equal(applied.applied, true);
  assert.equal(applied.blocked, false);
  assert.equal(await read(path.join(target, 'devrules', 'rules', 'rule.md')), '# rule 1\n');
  const state = JSON.parse(await read(path.join(target, 'devrules', '.template-sync.json')));
  assert.equal(state.source.templateId, 'selftest/devrules');
  assert.equal(state.source.version, '1.0.1');
  assert.equal(state.source.revision, 1);
  assert.equal(state.source.commit, await git(template, 'rev-parse', 'HEAD'));
  assert.equal(Boolean(state.files['hooks/hooks.local.json']), false, 'project-local hook overlays must never enter template state');
  const appliedManifest = JSON.parse(await read(path.join(target, 'devrules', 'manifest.json')));
  const originalManifest = JSON.parse(preservedBefore['devrules/manifest.json'].toString('utf8'));
  assert.equal(appliedManifest.projectId, originalManifest.projectId, 'apply must preserve the existing project identity');
  assert.equal(appliedManifest.contextFractalProjection?.readmeAnchorSchemaVersion, 2, 'apply must record the context-fractal projection');
  const identityPaths = preservedPaths.filter((relPath) => relPath !== 'AGENTS.md' && relPath !== 'devrules/manifest.json');
  assert.deepEqual(
    await expectFileSet(target, identityPaths),
    Object.fromEntries(Object.entries(preservedBefore).filter(([relPath]) => relPath !== 'AGENTS.md' && relPath !== 'devrules/manifest.json')),
    'apply must preserve project identity, local hooks, and docs',
  );
  const agentsAfter = await read(path.join(target, 'AGENTS.md'));
  assert.match(agentsAfter, /^# Existing AGENTS/m, 'entry refresh must preserve the existing AGENTS heading');
  assert.match(agentsAfter, /Human-owned instructions\./, 'entry refresh must preserve human-owned AGENTS content');
  assert.equal((agentsAfter.match(/DEVRULES:ENTRY-START/g) || []).length, 1, 'entry refresh must add exactly one managed block');
  assert.match(agentsAfter, /When the device-local devrules instance is absent, continue with this repository's tracked guidance/);
  assert.equal(
    await exists(path.join(target, '.cursor/rules/devrules.mdc')),
    false,
    'template sync must not materialize a Cursor entry when the project did not select Cursor',
  );
  assert.equal(await read(path.join(sibling, 'sentinel.txt')), siblingBefore, 'repo sync-template must not scan or mutate siblings');
  for (const relPath of ignoredArtifacts) {
    assert.equal(await exists(path.join(target, 'devrules', relPath)), false, `repository sync must not copy ${relPath}`);
    assert.equal(Boolean(state.files[relPath]), false, `sync state must not record ${relPath}`);
  }

  const noOp = JSON.parse(await run(process.execPath, [CLI, 'repo', 'sync-template', '--repo', target, '--json'], { env: templateEnv }));
  assert.equal(noOp.blocked, false);
  assert.equal(noOp.actions.some((action) => ['copy', 'delete', 'write'].includes(action.action)), false, 'repeat single-repository sync must be a true no-op');

  await write(path.join(target, 'src', 'index.mjs'), 'export const ready = true;\n');
  await run(process.execPath, [CLI, 'init', '--repo', target, '--maturity', '3', '--apply', '--json'], { env: templateEnv });
  await commitAll(target, 'prepare adopted repository for batch sync coverage');

  await write(path.join(target, 'devrules', 'rules', 'rule.md'), '# project-local rule\n');
  await publishTemplate(template, 2, {
    'always-readme.md': '# template 2\n',
    'rules/rule.md': '# rule 2\n',
  });
  const zeroWritePaths = [
    ...preservedPaths,
    'devrules/always-readme.md',
    'devrules/rules/rule.md',
    'devrules/template.json',
    'devrules/CHANGELOG.md',
    'devrules/scripts/devrules.mjs',
    'devrules/hooks/hooks.json',
    'devrules/.template-sync.json',
  ];
  const beforeConflict = await expectFileSet(target, zeroWritePaths);
  const conflict = await runExpectFailureJson(
    process.execPath,
    [CLI, 'repo', 'sync-template', '--repo', target, '--apply', '--json'],
    { env: templateEnv },
  );
  assert.equal(conflict.blocked, true);
  assert.equal(conflict.applied, false);
  assert.equal(conflict.conflicts.some((item) => item.templatePath === 'rules/rule.md'), true);
  assert.deepEqual(await expectFileSet(target, zeroWritePaths), beforeConflict, 'one conflict must leave all managed, identity, local-hook, docs, AGENTS, and state bytes unchanged');
  assert.equal(await read(path.join(sibling, 'sentinel.txt')), siblingBefore, 'blocked repository sync must not inspect or mutate siblings');

  const batchConflict = await runExpectFailureJson(
    process.execPath,
    [CLI, 'batch', 'sync-template', '--root', root, '--apply', '--json'],
    { env: templateEnv },
  );
  assert.equal(batchConflict.blockedCount > 0, true, 'batch sync must report blocked repositories');

  const workspaceConflict = await runExpectFailureJson(
    process.execPath,
    [CLI, 'workspace', 'sync-template', '--root', root, '--current-only', '--apply', '--json'],
    { env: templateEnv },
  );
  assert.equal(workspaceConflict.status, 'blocked', 'workspace sync must not report pass when a repository is blocked');
  assert.equal(workspaceConflict.blockedCount > 0, true, 'workspace sync must report blocked repositories');
}
