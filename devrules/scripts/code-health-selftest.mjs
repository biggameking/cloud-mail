#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { registerGitHubFixtureRepository } from './devrules-lib/selftest-github-repository.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const DEVRULES_SCRIPT = path.join(SCRIPT_DIR, 'devrules.mjs');
const CODE_HEALTH_SCRIPT = path.join(SCRIPT_DIR, 'code-health.mjs');

async function run(command, args, options = {}) {
  return execFileAsync(command, args, {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
    ...options,
  });
}

async function main() {
  const changeHealthRule = await fs.readFile(path.join(TEMPLATE_ROOT, 'rules', 'change-health.md'), 'utf8');
  const codeChangeWorkflow = await fs.readFile(path.join(TEMPLATE_ROOT, 'workflows', 'code-change.md'), 'utf8');
  const codexHook = await fs.readFile(path.join(
    TEMPLATE_ROOT, 'hooks', 'codex-global-code-health-hook.mjs',
  ), 'utf8');
  const sessionHostHooks = await Promise.all([
    'cursor-global-routing-hook.mjs',
    'claude-code-global-routing-hook.mjs',
  ].map((file) => fs.readFile(path.join(TEMPLATE_ROOT, 'hooks', file), 'utf8')));
  assert.match(changeHealthRule, /canonical admission and safety boundary/);
  assert.match(changeHealthRule, /contract-required validation/);
  assert.match(codeChangeWorkflow, /Uncertainty is not a product requirement/);
  assert.match(codeChangeWorkflow, /A regression test is warranted when it would fail/);
  assert.match(codeChangeWorkflow, /never from how long the Agent deliberated/);
  assert.match(codeChangeWorkflow, /Do not produce a plan, lane classification, impact table/);
  assert.match(codeChangeWorkflow, /never means removing necessary validation or allowing a\s+program to crash/);
  assert.match(codeChangeWorkflow, /it is not a universal companion to executable code changes/);
  assert.match(codeChangeWorkflow, /Treat the\s+selected completion evidence set as closed/);
  assert.match(codeChangeWorkflow, /verification is\s+closed/);
  assert.doesNotMatch(codexHook, /After edits,|finish with.*code-health/i);
  for (const hook of sessionHostHooks) {
    assert.match(hook, /closest sufficient proof/);
    assert.match(hook, /code-health audit is conditional on/);
    assert.doesNotMatch(hook, /finish with(?: the repository code-health audit|: node .*code-health\.mjs audit)/i);
  }

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-code-health-'));
  const repo = path.join(tempRoot, 'repo');
  try {
    await fs.mkdir(repo, { recursive: true });
    const templateEnvironment = {
      ...process.env,
      DEVRULES_TEMPLATE_ROOT: TEMPLATE_ROOT,
    };
    await run('git', ['init', '--quiet', repo]);
    await run('git', ['-C', repo, 'config', 'user.email', 'devrules-selftest@example.invalid']);
    await run('git', ['-C', repo, 'config', 'user.name', 'devrules selftest']);
    await fs.writeFile(path.join(repo, 'package.json'), '{"private":true}\n', 'utf8');
    await fs.writeFile(path.join(repo, 'index.js'), 'export const answer = 42;\n', 'utf8');
    await run('git', ['-C', repo, 'add', '.']);
    await run('git', ['-C', repo, 'commit', '--quiet', '-m', 'fixture']);
    registerGitHubFixtureRepository(repo);

    await run(process.execPath, [DEVRULES_SCRIPT, 'init', '--repo', repo, '--maturity', '3', '--apply'], {
      env: templateEnvironment,
    });
    for (const relativePath of [
      'devrules/rules/code-quality.md',
      'devrules/rules/modularity-and-dependencies.md',
      'devrules/rules/change-health.md',
      'devrules/workflows/code-change.md',
      'devrules/profiles/typescript-javascript.md',
      'devrules/scripts/code-health.mjs',
      'devrules/scripts/devrules-lib/hooks.mjs',
    ]) {
      await fs.access(path.join(repo, relativePath));
    }
    await run('git', ['-C', repo, 'add', '.']);
    await run('git', ['-C', repo, 'commit', '--quiet', '-m', 'initialize devrules']);
    const projectAudit = await run(process.execPath, [DEVRULES_SCRIPT, 'audit', '--repo', repo, '--json'], {
      env: templateEnvironment,
    });
    const projectIssues = JSON.parse(projectAudit.stdout).issues;
    const projectErrors = projectIssues.filter((issue) => issue.severity === 'error');
    assert.equal(
      projectErrors.length,
      0,
      `initialized project must pass the core devrules audit without errors: ${JSON.stringify(projectErrors)}`,
    );

    const cleanAudit = await run(process.execPath, [CODE_HEALTH_SCRIPT, 'audit', '--repo', repo, '--json']);
    assert.equal(JSON.parse(cleanAudit.stdout).summary.status, 'pass');

    const journalFile = path.join(repo, '.devrules-source-journal', 'checkpoint', 'files', 'ignored.js');
    await fs.mkdir(path.dirname(journalFile), { recursive: true });
    await fs.writeFile(journalFile, Array.from({ length: 900 }, (_, index) => `export const archived${index} = ${index};`).join('\n'));
    const allAudit = await run(process.execPath, [CODE_HEALTH_SCRIPT, 'audit', '--repo', repo, '--all', '--json']);
    const allReport = JSON.parse(allAudit.stdout);
    assert.equal(allReport.summary.status, 'pass');
    assert.ok(
      !allReport.files.some((file) => file.includes('.devrules-source-journal')),
      'source-safety checkpoint journals are recovery payloads, not active source',
    );

    const snapshotFile = path.join(repo, 'releases', 'v0', 'archived.js');
    await fs.mkdir(path.dirname(snapshotFile), { recursive: true });
    const oversizedSnapshot = Array.from(
      { length: 801 },
      (_, index) => `export const archivedValue${index} = ${index};`,
    ).join('\n') + '\n';
    await fs.writeFile(snapshotFile, oversizedSnapshot, 'utf8');
    const snapshotAudit = await run(
      process.execPath,
      [CODE_HEALTH_SCRIPT, 'audit', '--repo', repo, '--all', '--scope', 'snapshot', '--json'],
    );
    const snapshotReport = JSON.parse(snapshotAudit.stdout);
    assert.equal(snapshotReport.scope, 'snapshot');
    assert.ok(snapshotReport.files.includes('releases/v0/archived.js'));
    assert.ok(!snapshotReport.files.includes('index.js'));
    assert.equal(snapshotReport.scopeSummary.maintained.files, 0);

    const largeFile = Array.from({ length: 801 }, (_, index) => `export const value${index} = ${index};`).join('\n') + '\n';
    await fs.writeFile(path.join(repo, 'oversized.js'), largeFile, 'utf8');
    const maintainedAudit = await run(
      process.execPath,
      [CODE_HEALTH_SCRIPT, 'audit', '--repo', repo, '--all', '--scope', 'maintained', '--json'],
    );
    const maintainedReport = JSON.parse(maintainedAudit.stdout);
    assert.equal(maintainedReport.scope, 'maintained');
    assert.ok(maintainedReport.files.includes('oversized.js'));
    assert.ok(!maintainedReport.files.some((file) => file.startsWith('releases/')));
    assert.equal(maintainedReport.scopeSummary.snapshot.files, 0);

    const snapshotConfigPath = path.join(repo, 'devrules', 'config.json');
    const snapshotConfig = JSON.parse(await fs.readFile(snapshotConfigPath, 'utf8'));
    await fs.writeFile(snapshotConfigPath, JSON.stringify({
      ...snapshotConfig,
      codeHealth: { ...snapshotConfig.codeHealth, snapshotPaths: ['archive/releases/**', 'history/*/snapshot/**'] },
    }));
    const nestedSnapshots = ['archive/releases/v0/nested.js', 'history/2026/snapshot/nested.js'];
    for (const relative of nestedSnapshots) {
      const file = path.join(repo, relative);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, oversizedSnapshot);
    }
    const scopedReports = {};
    for (const scope of ['all', 'snapshot', 'maintained']) {
      const result = await run(process.execPath, [CODE_HEALTH_SCRIPT, 'audit', '--repo', repo, '--scope', scope, '--json']);
      scopedReports[scope] = JSON.parse(result.stdout);
    }
    for (const relative of nestedSnapshots) {
      assert.ok(scopedReports.snapshot.files.includes(relative), `snapshot traversal must reach ${relative}`);
      assert.ok(!scopedReports.maintained.files.includes(relative));
    }
    assert.deepEqual(
      [...scopedReports.snapshot.files, ...scopedReports.maintained.files].sort(),
      [...scopedReports.all.files].sort(),
      'snapshot and maintained scopes must form a complete, disjoint partition',
    );
    await fs.writeFile(snapshotConfigPath, JSON.stringify(snapshotConfig));
    for (const directory of ['archive', 'history']) await fs.rm(path.join(repo, directory), { recursive: true });
    await fs.rm(path.join(repo, 'releases'), { recursive: true, force: true });

    const advisoryLarge = await run(process.execPath, [CODE_HEALTH_SCRIPT, 'audit', '--repo', repo, '--json']);
    const advisoryReport = JSON.parse(advisoryLarge.stdout);
    assert.equal(advisoryReport.summary.status, 'degraded');
    assert.equal(advisoryReport.outcome.status, 'degraded');
    assert.ok(
      advisoryReport.issues.some((item) => item.rule === 'large-file-no-growth' && item.severity === 'warning'),
      'default size thresholds are review signals, not universal hard failures',
    );
    let strictAdvisoryFailure;
    try {
      await run(process.execPath, [CODE_HEALTH_SCRIPT, 'audit', '--repo', repo, '--strict', '--json']);
    } catch (error) {
      strictAdvisoryFailure = error;
    }
    assert.ok(strictAdvisoryFailure, '--strict must turn warnings into a failing command contract');
    assert.equal(JSON.parse(strictAdvisoryFailure.stdout).summary.status, 'fail');

    const configPath = path.join(repo, 'devrules', 'config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    assert.deepEqual(config.codeHealth.snapshotPaths, ['releases/**']);
    config.codeHealth.mode = 'ratchet';
    await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);
    let largeFailure;
    try {
      await run(process.execPath, [CODE_HEALTH_SCRIPT, 'audit', '--repo', repo, '--json']);
    } catch (error) {
      largeFailure = error;
    }
    assert.ok(largeFailure, 'a project-selected ratchet may turn its configured threshold into a gate');
    const largeReport = JSON.parse(largeFailure.stdout);
    assert.ok(largeReport.issues.some((item) => item.rule === 'large-file-no-growth' && item.severity === 'error'));
    config.codeHealth.reviewedLargeFileBaselines = { 'oversized.js': 801 };
    await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);
    let reviewedFailure;
    try {
      await run(process.execPath, [CODE_HEALTH_SCRIPT, 'audit', '--repo', repo, '--json']);
    } catch (error) {
      reviewedFailure = error;
      const reviewedReport = JSON.parse(error.stdout);
      assert.ok(
        !reviewedReport.issues.some((item) => item.rule === 'large-file-review'),
        'a reviewed per-file baseline should suppress only the repeated review prompt',
      );
      assert.ok(
        reviewedReport.issues.some((item) => item.rule === 'large-file-no-growth'),
        'a reviewed baseline must preserve the no-growth ratchet',
      );
    }
    assert.ok(reviewedFailure, 'a reviewed baseline must not turn off the no-growth ratchet');

    process.stdout.write('code-health selftest: PASS\n');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`code-health selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
