#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { normalizeConfig } from './devrules-lib/repo-config.mjs';
import { registerGitHubFixtureRepository } from './devrules-lib/selftest-github-repository.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(SCRIPT_DIR, 'devrules.mjs');
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');

async function run(command, args, options = {}) {
  const result = await execFileAsync(command, args, {
    cwd: options.cwd,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, DEVRULES_TEMPLATE_ROOT: TEMPLATE_ROOT, ...(options.env || {}) },
  });
  return result.stdout.trim();
}

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-github-actions-policy-'));
  try {
    await run('git', ['init', '-b', 'main', root]);
    await run('git', ['-C', root, 'config', 'user.name', 'devrules selftest']);
    await run('git', ['-C', root, 'config', 'user.email', 'devrules-selftest@example.invalid']);
    await write(path.join(root, 'README.md'), '# GitHub Actions policy fixture\n');
    await run('git', ['-C', root, 'add', 'README.md']);
    await run('git', ['-C', root, 'commit', '-m', 'initialize policy fixture']);
    registerGitHubFixtureRepository(root);

    await run(process.execPath, [CLI, 'init', '--repo', root, '--apply', '--json']);
    const configPath = path.join(root, 'devrules', 'config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    assert.equal(
      config.automation.githubActionsPolicy,
      'deny',
      'new instances must deny hosted automation',
    );
    assert.equal(
      Object.hasOwn(config.automation, 'allowGitHubActions'),
      false,
      'new instances must emit the v3 policy key instead of the legacy boolean',
    );
    assert.equal(
      await fs.access(path.join(root, '.github', 'workflows')).then(() => true).catch(() => false),
      false,
      'initialization must not install hosted workflows',
    );

    const workflowPath = path.join(root, '.github', 'workflows', 'ci.yml');
    await write(workflowPath, 'name: needs approval\non: [push]\njobs: {}\n');
    const defaultDenied = JSON.parse(await run(process.execPath, [CLI, 'audit', '--repo', root, '--json']));
    assert.equal(
      defaultDenied.issues.some((issue) => issue.severity === 'error' && issue.message.includes('GitHub Actions is denied')),
      true,
      'universal deny policy must reject hosted workflows by default',
    );

    await run('git', ['-C', root, 'add', '.github/workflows/ci.yml']);
    await run('git', ['-C', root, 'commit', '-m', 'adopt existing hosted workflow']);
    const committed = JSON.parse(await run(process.execPath, [CLI, 'audit', '--repo', root, '--json']));
    assert.equal(
      committed.issues.some((issue) => issue.severity === 'error' && issue.message.includes('GitHub Actions is denied')),
      true,
      'committed hosted workflows remain rejected by the universal policy',
    );

    await write(workflowPath, 'name: needs approval\non: [push]\njobs: {}\n# documentation only\n');
    config.automation.githubActionsPolicy = 'deny';
    await write(configPath, `${JSON.stringify(config, null, 2)}\n`);
    const configuredDeny = JSON.parse(await run(process.execPath, [CLI, 'audit', '--repo', root, '--json']));
    assert.equal(
      configuredDeny.issues.some((issue) => issue.severity === 'error' && issue.message.includes('universal devrules automation policy')),
      true,
      'an explicit project deny must reject hosted workflows',
    );

    const normalizedConfig = normalizeConfig(config);
    assert.equal(normalizedConfig.automation.githubActionsPolicy, 'deny');

    normalizedConfig.automation.githubActionsPolicy = 'allow';
    assert.equal(
      normalizeConfig(normalizedConfig).automation.githubActionsPolicy,
      'deny',
      'legacy allow values migrate to the universal deny policy',
    );

    delete normalizedConfig.automation.githubActionsPolicy;
    normalizedConfig.automation.allowGitHubActions = true;
    assert.equal(
      normalizeConfig(normalizedConfig).automation.githubActionsPolicy,
      'deny',
      'legacy allowGitHubActions=true migrates to the universal deny policy',
    );

    normalizedConfig.automation.allowGitHubActions = false;
    const legacyDeny = normalizeConfig(normalizedConfig);
    assert.equal(legacyDeny.automation.githubActionsPolicy, 'deny');
    assert.equal(Object.hasOwn(legacyDeny.automation, 'allowGitHubActions'), false);
    await write(configPath, `${JSON.stringify(legacyDeny, null, 2)}\n`);
    const denied = JSON.parse(await run(process.execPath, [CLI, 'audit', '--repo', root, '--json']));
    assert.equal(
      denied.issues.some((issue) => issue.severity === 'error' && issue.message.includes('universal devrules automation policy')),
      true,
      'normalized explicit deny must continue to block the workflow',
    );
    process.stdout.write('GitHub Actions policy selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`GitHub Actions policy selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
