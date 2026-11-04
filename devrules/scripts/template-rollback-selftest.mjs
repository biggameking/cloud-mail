#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { git, run, write, writeJson, configure, completeProjectManifest } from './template-auto-update-test-support.mjs';
import { inspectRuntimeTemplateRelease } from './devrules-lib/template-auto-update-release.mjs';
import { syncTemplateRepository, recoverTemplateSyncTransaction } from './devrules-lib/template-sync.mjs';
import { TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './devrules-lib/repo-init-audit.mjs';
import { runTemplateReleaseRollback } from './devrules-lib/template-auto-update-core.mjs';
import { appendTemplateAutoUpdateHistory } from './devrules-lib/template-auto-update-history.mjs';
import { previousRollbackVersions } from './devrules-lib/template-release-controls.mjs';
import { readTemplateReleasePin } from './devrules-lib/template-release-controls.mjs';
import { backupRollbackFiles, publishRollbackIncident, sanitizeRollbackReport, readRollbackState } from './devrules-lib/template-rollback-report.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-rollback-'));
const source = path.join(root, 'source');
const remotePath = path.join(root, 'remote.git');
const remote = pathToFileURL(remotePath).href;
const releases = path.join(root, 'releases');
const oldRoot = path.join(releases, 'v3.0.0');
const currentRoot = path.join(releases, 'v3.5.0');
const project = path.join(root, 'project');
const offline = path.join(root, 'offline-project');
const runtimeConfigPath = path.join(root, 'device/runtime.json');
const homeDir = path.join(root, 'home');
const pinPath = path.join(root, 'device/pin.json');
const historyPath = path.join(root, 'device/history.jsonl');
const shared = (text) => `---\nownership: shared\n---\n${text}\n`;
const seed = (text) => `---\nownership: seed\n---\n${text}\n`;
async function publish(version, revision) {
  await writeJson(path.join(source, 'template.json'), { schemaVersion: 1, templateId: 'selftest/rollback', version, revision, sourceRepository: remote });
  await write(path.join(source, 'CHANGELOG.md'), `# Changelog\n\n## [${version}] - 2026-10-08\n`);
  await write(path.join(source, 'scripts/devrules.mjs'), `const VERSION = '${version}';\n`);
  await write(path.join(source, 'always-readme.md'), shared(version));
  await write(path.join(source, 'rules/rule.md'), shared(version));
  await write(path.join(source, 'memory/notes.md'), seed(version));
  if (revision > 10) await write(path.join(source, 'rules/new-rule.md'), shared('new runtime feature'));
  await git(source, 'add', '.'); await git(source, 'commit', '-m', version);
  await git(source, 'tag', '-a', `v${version}`, '-m', version);
  await git(source, 'push', '-u', 'origin', 'main', `v${version}`);
}
try {
  await run('git', ['init', '--bare', '--initial-branch=main', remotePath]);
  await run('git', ['init', '--initial-branch=main', source]);
  await configure(source); await git(source, 'remote', 'add', 'origin', remote);
  await fs.mkdir(releases);
  await publish('3.0.0', 10);
  await run('git', ['clone', remote, oldRoot]); await git(oldRoot, 'checkout', '--detach', 'v3.0.0');
  await publish('3.5.0', 15);
  await run('git', ['clone', remote, currentRoot]); await git(currentRoot, 'checkout', '--detach', 'v3.5.0');
  const old = await inspectRuntimeTemplateRelease(oldRoot);
  const current = await inspectRuntimeTemplateRelease(currentRoot);
  await run('git', ['init', '--initial-branch=main', project]); await configure(project);
  await writeJson(path.join(project, 'devrules/manifest.json'), completeProjectManifest('3.5.0'));
  await write(path.join(project, 'business.txt'), 'user business changes\n');
  const initial = await syncTemplateRepository({ repoPath: project, templateRoot: currentRoot,
    directoryNames: TEMPLATE_SYNC_DIRS, rootFiles: TEMPLATE_SYNC_ROOT_FILES, apply: true });
  assert.equal(initial.blocked, false, JSON.stringify(initial.transitionErrors));
  await write(path.join(project, 'devrules/memory/notes.md'), seed('new author content'));
  await write(path.join(project, 'devrules/rules/rule.md'), shared('user changed shared rules'));
  await write(path.join(project, 'devrules/rules/new-rule.md'), shared('user changed the new rule'));
  await write(path.join(project, 'devrules/new-user-file.md'), 'new user content\n');
  await write(path.join(project, 'AGENTS.md'), 'newer managed entry with author instructions\n');
  await writeJson(runtimeConfigPath, { schemaVersion: 1, sourceRoot: source, templateRoot: currentRoot, workspaceRoots: [root] });
  await appendTemplateAutoUpdateHistory({ status: 'pass', updateApplied: true,
    releases: { current: old.publicSource, candidate: current.publicSource }, installedRelease: { source: current.publicSource },
    activation: { sentinel: { schemaVersion: 1, status: 'pass', surfaces: [] } } }, { historyPath });
  const registration = { deviceId: 'fixture-device', workspaces: [{ available: true,
    projects: [{ name: 'project', projectId: 'project', path: project, automatic: false }] }], projectSelection: { missingRegisteredProjects: [] } };
  const options = { homeDir, env: {}, runtimeConfigPath, pinPath, historyPath, lockPath: path.join(root, 'device/lock'),
    reason: 'Rules regress after upgrade. password=abc ghp_12345678901234567890', report: false,
    resolveRegisteredProjects: async (args) => { assert.equal(args.includeAllDeviceProjects, true); return registration; },
    refreshGlobalAssets: async () => ({ status: 'pass' }), refreshMaintenanceAgent: async () => ({ status: 'skipped' }),
    refreshAutoUpdateAgent: async () => ({ status: 'skipped' }), refreshRetrospectiveAgent: async () => ({ status: 'skipped' }),
    refreshEntries: async (repoPath, apply, actions) => {
      const file = path.join(repoPath, 'AGENTS.md');
      actions.push({ action: 'write', path: file });
      if (apply) await write(file, 'older managed entry with author instructions\n');
      return { status: 'pass' };
    } };
  const planned = await runTemplateReleaseRollback(options);
  assert.equal(planned.to.version, '3.0.0', 'the real previous baseline is selected across skipped versions');
  assert.equal(planned.status, 'planned');
  assert.equal((await readRollbackState({ homeDir })).rejectedVersions.length, 0, 'dry run writes no incident');
  assert.equal(JSON.parse(await fs.readFile(runtimeConfigPath)).templateRoot, currentRoot);
  const missingHistory = await runTemplateReleaseRollback({ ...options, historyPath: path.join(root, 'missing.jsonl') });
  assert.equal(missingHistory.status, 'blocked', 'no previous version is guessed from installed tags');
  const invalidHistoryPath = path.join(root, 'invalid.jsonl');
  await write(invalidHistoryPath, '{broken'); await fs.chmod(invalidHistoryPath, 0o600);
  const invalidHistory = await runTemplateReleaseRollback({ ...options, historyPath: invalidHistoryPath, apply: true });
  assert.equal(invalidHistory.status, 'blocked');
  assert.equal(JSON.parse(await fs.readFile(runtimeConfigPath)).templateRoot, currentRoot);
  await backupRollbackFiles([path.join(project, 'business.txt')], path.join(root, 'backup'));
  const backupEntries = JSON.parse(await fs.readFile(path.join(root, 'backup/manifest.json')));
  assert.equal(await fs.readFile(backupEntries[0].backup, 'utf8'), 'user business changes\n');
  const ordinary = await syncTemplateRepository({ repoPath: project, templateRoot: oldRoot,
    directoryNames: TEMPLATE_SYNC_DIRS, rootFiles: TEMPLATE_SYNC_ROOT_FILES });
  assert.equal(ordinary.globalBlocked, true, 'ordinary downgrade remains blocked');
  const mismatched = await syncTemplateRepository({ repoPath: project, templateRoot: oldRoot,
    directoryNames: TEMPLATE_SYNC_DIRS, rootFiles: TEMPLATE_SYNC_ROOT_FILES,
    rollbackRelease: { ...old.source, commit: current.source.commit }, rollbackFromRoot: currentRoot });
  assert.ok(mismatched.transitionErrors.some((error) => error.includes('exact template authority')));
  const result = await runTemplateReleaseRollback({ ...options, apply: true });
  assert.equal(result.status, 'rolled-back', JSON.stringify(result, null, 2));
  assert.equal(result.projects.appliedCount, 1, 'paused local projects participate in explicit recovery');
  assert.equal(result.report.status, 'local-only');
  const entryBackup = JSON.parse(await fs.readFile(path.join(result.projects.projects[0].entryBackup.directory, 'manifest.json')));
  assert.equal(await fs.readFile(entryBackup[0].backup, 'utf8'), 'newer managed entry with author instructions\n',
    'entry refresh preserves the full original author bytes in its backup');
  assert.equal((await readTemplateReleasePin({ pinPath })).version, '3.0.0');
  assert.equal(JSON.parse(await fs.readFile(runtimeConfigPath)).templateRoot, oldRoot);
  assert.equal(await fs.readFile(path.join(project, 'devrules/rules/rule.md'), 'utf8'), shared('3.0.0'));
  assert.equal(await fs.readFile(path.join(project, 'devrules/memory/notes.md'), 'utf8'), seed('new author content'));
  assert.equal(await fs.readFile(path.join(project, 'devrules/new-user-file.md'), 'utf8'), 'new user content\n');
  assert.equal(await fs.readFile(path.join(project, 'business.txt'), 'utf8'), 'user business changes\n');
  assert.equal(JSON.parse(await fs.readFile(path.join(project, 'devrules/manifest.json'))).devrulesVersion, '3.0.0');
  await assert.rejects(fs.stat(path.join(project, 'devrules/rules/new-rule.md')), { code: 'ENOENT' });
  const transactionId = result.projects.projects[0].transactionId;
  const journal = JSON.parse(await fs.readFile(path.join(project, '.git/devrules-sync', transactionId, 'journal.json')));
  const backup = journal.entries.find((entry) => entry.relPath === 'devrules/rules/new-rule.md');
  assert.equal(await fs.readFile(backup.backupPath, 'utf8'), shared('user changed the new rule'), 'new shared edits remain recoverable');
  const report = await fs.readFile(result.report.reportPath, 'utf8');
  assert.ok(!report.includes('ghp_12345678901234567890') && !report.includes('password=abc') && !report.includes(root));
  // A deferred project is explicit; completed work is retained and a same-target retry is valid.
  registration.workspaces[0].projects.push({ name: 'offline', path: offline });
  const partial = await runTemplateReleaseRollback({ ...options, to: '3.0.0', apply: true });
  assert.equal(partial.status, 'rolled-back-partial'); assert.equal(partial.projects.deferredCount, 1);
  registration.workspaces[0].projects.pop();
  const retry = await runTemplateReleaseRollback({ ...options, to: '3.0.0', apply: true });
  assert.equal(retry.status, 'rolled-back');
  assert.ok(!(await readRollbackState({ homeDir })).rejectedVersions.includes('3.0.0'), 'retry does not mark the recovery target as bad');
  const surfaceFailure = await runTemplateReleaseRollback({ ...options, to: '3.0.0', apply: true,
    refreshGlobalAssets: async () => { throw new Error('global surface unavailable'); } });
  assert.equal(surfaceFailure.status, 'rolled-back-partial');
  assert.equal(surfaceFailure.projects.status, 'pass', 'surface failure does not stop independent project recovery');
  const persistenceFailure = await runTemplateReleaseRollback({ ...options, to: '3.0.0', apply: true,
    finishIncident: async () => { throw new Error('diagnostic disk unavailable'); } });
  assert.equal(persistenceFailure.status, 'rolled-back');
  assert.equal(persistenceFailure.report.status, 'pending', 'report persistence cannot hide completed recovery');
  // Recovery journal also restores the version metadata and all overwritten bytes.
  await recoverTemplateSyncTransaction(project, transactionId, true);
  assert.equal(await fs.readFile(path.join(project, 'devrules/rules/new-rule.md'), 'utf8'), shared('user changed the new rule'));
  assert.equal(JSON.parse(await fs.readFile(path.join(project, 'devrules/manifest.json'))).devrulesVersion, '3.5.0');
  const versions = previousRollbackVersions({ records: [{ updateApplied: true, releases: { current: old.publicSource, installed: current.publicSource } }] }, current.source, ['3.0.0']);
  assert.deepEqual(versions, [], 'reported bad versions are excluded from automatic selection');
  // Only report bytes enter the GitHub PR; exact repository, authority and head are read back.
  const calls = [];
  const fake = async (endpoint, payload) => {
    calls.push({ endpoint, payload });
    if (endpoint === 'repos/example/devrules') return { full_name: 'example/devrules', permissions: { push: true }, default_branch: 'main', html_url: 'https://github.com/example/devrules' };
    if (endpoint.endsWith('/git/ref/heads/main')) return { object: { sha: 'base' } };
    if (endpoint.endsWith('/git/commits/base')) return { tree: { sha: 'base-tree' } };
    if (endpoint.endsWith('/git/trees')) return { sha: 'tree' };
    if (endpoint.endsWith('/git/commits')) return { sha: 'report-commit' };
    if (endpoint.endsWith('/git/refs')) return {};
    return { number: 1, html_url: 'https://github.com/example/devrules/pull/1', head: { sha: 'report-commit' } };
  };
  const prepared = { incident: { incidentId: 'fixture', rollback: { from: { version: '3.5.0' } } }, reportPath: result.report.reportPath };
  const published = await publishRollbackIncident(prepared, report, 'https://github.com/example/devrules', { githubApi: fake });
  assert.equal(published.status, 'submitted');
  assert.equal(calls.find((call) => call.endpoint.endsWith('/git/trees')).payload.tree.length, 1);
  assert.ok(calls.find((call) => call.endpoint.endsWith('/pulls')).payload.draft);
  const failed = await publishRollbackIncident(prepared, report, 'https://github.com/example/devrules', { githubApi: async () => { throw new Error('network unavailable'); } });
  assert.equal(failed.status, 'pending'); assert.equal(await fs.readFile(failed.reportPath, 'utf8'), report);
  assert.ok(!sanitizeRollbackReport({ log: 'Authorization: Bearer abcdefghijklmnop\npassword=abc\n/Users/test/private.txt' }).includes('abcdefghijklmnop'));
  const structuredReport = JSON.parse(sanitizeRollbackReport({ symptom: 'password=abc', api_key: 'xyz',
    logs: 'Authorization: Bearer short', context: 'Expected: "old behavior"\nObserved: "new behavior"' }));
  assert.equal(structuredReport.api_key, '<REDACTED>');
  assert.match(structuredReport.symptom, /^password=<REDACTED(?::SECRET)?>$/);
  assert.equal(structuredReport.context, 'Expected: "old behavior"\nObserved: "new behavior"',
    'redaction retains valid JSON and non-sensitive context quotes/newlines');
  console.log('template-rollback-selftest: ok (real release switch, project preservation/recovery, history and diagnostic PR contract)');
} finally { await fs.rm(root, { recursive: true, force: true }); }
