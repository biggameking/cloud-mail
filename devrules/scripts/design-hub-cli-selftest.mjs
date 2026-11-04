import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cliCommandMetadata } from './devrules-lib/cli-command-registry.mjs';
import { runDesignHubCli } from './devrules-lib/design-hub-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const createdAt = '2026-08-27T12:00:00Z';

async function invoke(args) {
  let stdout = '';
  let stderr = '';
  const result = await runDesignHubCli(args, {
    stdout: (value) => { stdout += value; },
    stderr: (value) => { stderr += value; },
  });
  return { ...result, stdout, stderr };
}

async function createProject(prefix) {
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  await fs.mkdir(path.join(repo, 'docs', 'design-materials'), { recursive: true });
  await fs.mkdir(path.join(repo, 'src', 'components'), { recursive: true });
  await fs.writeFile(path.join(repo, 'PRD.md'), '# Product\n\nA focused local-first product.\n');
  await fs.writeFile(path.join(repo, 'docs', 'design-materials', 'README.md'), '# Design authority\n');
  await fs.writeFile(path.join(repo, 'src', 'components', 'PrimaryView.tsx'), 'export const PrimaryView = () => null;\n');
  await fs.writeFile(path.join(repo, 'package.json'), '{"name":"design-hub-test","private":true}\n');
  return repo;
}

function briefFromStatus(status, id = 'brief-cli-test') {
  return {
    schemaVersion: 1,
    briefId: id,
    projectRef: status.project.projectRef,
    authority: { ...status.project.authority },
    mode: 'open',
    risk: 'high',
    surfaceIds: ['surface-home'],
    states: ['default', 'empty', 'error'],
    viewports: ['390x844'],
    platforms: ['ios'],
    primaryTask: 'Complete the authentic primary task without inventing product behavior.',
    contentHierarchy: [
      { priority: 'P1', id: 'primary-task', summary: 'The real primary task and its state.' },
    ],
    authenticContentFixtures: [
      { id: 'fixture-default', state: 'default', description: 'A bounded authentic default-state fixture.' },
    ],
    constraints: ['Preserve the existing project authority.'],
    protectedBehavior: ['Do not change product navigation.'],
    currentOwners: ['project-native-design-authority'],
    openQuestions: [],
    successEvidence: ['fresh-runtime-evidence'],
  };
}

assert.equal(cliCommandMetadata('design-hub')?.mode, 'direct-design-hub');
const repo = await createProject('design-hub-cli-');
try {
  const statusRun = await invoke(['status', '--root', root, '--repo', repo, '--json']);
  assert.equal(statusRun.exitCode, 0, statusRun.stderr);
  const status = JSON.parse(statusRun.stdout);
  assert.equal(status.status, 'ready');
  assert.equal(status.project.status, 'ready');
  assert.equal(status.sources.sourceCount, 36);
  assert.ok(!statusRun.stdout.includes(repo));

  const brief = briefFromStatus(status);
  const briefPath = path.join(repo, 'brief.json');
  await fs.writeFile(briefPath, `${JSON.stringify(brief, null, 2)}\n`);

  const validation = await invoke(['validate', '--kind', 'design-brief', '--input', briefPath, '--json']);
  assert.equal(validation.exitCode, 0, validation.stderr);
  assert.equal(JSON.parse(validation.stdout).status, 'valid');

  const dryRun = await invoke([
    'session', 'init', '--root', root, '--repo', repo, '--input', briefPath,
    '--session-id', 'session-cli-test', '--created-at', createdAt, '--json',
  ]);
  assert.equal(dryRun.exitCode, 0, dryRun.stderr);
  const plan = JSON.parse(dryRun.stdout);
  assert.equal(plan.status, 'dry-run');
  assert.equal(plan.actions.length, 4);
  assert.ok(plan.actions.every(({ action }) => action === 'would-create'));
  assert.equal(await fs.access(path.join(repo, 'devrules', 'reports')).then(() => true, () => false), false);
  assert.ok(!dryRun.stdout.includes(repo));

  const applied = await invoke([
    'session', 'init', '--root', root, '--repo', repo, '--input', briefPath,
    '--session-id', 'session-cli-test', '--created-at', createdAt,
    '--expected-plan-digest', plan.planDigest, '--apply', '--json',
  ]);
  assert.equal(applied.exitCode, 0, applied.stderr);
  const appliedResult = JSON.parse(applied.stdout);
  assert.equal(appliedResult.status, 'applied');
  const sessionRoot = path.join(repo, 'devrules', 'reports', 'design-hub', 'session-cli-test');
  const expectedFiles = [
    'design-brief.json', 'design-session.json', 'candidate-plan.json', 'session-bundle-receipt.json',
  ];
  for (const name of expectedFiles) {
    const target = path.join(sessionRoot, name);
    const stat = await fs.stat(target);
    if (process.platform !== 'win32') assert.equal(stat.mode & 0o777, 0o600);
  }
  const candidate = JSON.parse(await fs.readFile(path.join(sessionRoot, 'candidate-plan.json'), 'utf8'));
  assert.equal(candidate.status, 'not-generated');
  assert.equal(candidate.candidateCount, 0);

  const repeated = await invoke([
    'session', 'init', '--root', root, '--repo', repo, '--input', briefPath,
    '--session-id', 'session-cli-test', '--created-at', createdAt,
    '--expected-plan-digest', plan.planDigest, '--apply', '--json',
  ]);
  assert.equal(repeated.exitCode, 0, repeated.stderr);
  assert.equal(JSON.parse(repeated.stdout).status, 'current');

  const stalePlanRun = await invoke([
    'session', 'init', '--root', root, '--repo', repo, '--input', briefPath,
    '--session-id', 'session-stale-test', '--created-at', createdAt, '--json',
  ]);
  assert.equal(stalePlanRun.exitCode, 0, stalePlanRun.stderr);
  const stalePlan = JSON.parse(stalePlanRun.stdout);
  await fs.appendFile(path.join(repo, 'PRD.md'), '\nAuthority changed.\n');
  const staleApply = await invoke([
    'session', 'init', '--root', root, '--repo', repo, '--input', briefPath,
    '--session-id', 'session-stale-test', '--created-at', createdAt,
    '--expected-plan-digest', stalePlan.planDigest, '--apply', '--json',
  ]);
  assert.equal(staleApply.exitCode, 1);
  assert.ok(!staleApply.stderr.includes(repo));

  await fs.writeFile(path.join(sessionRoot, 'candidate-plan.json'), '{"different":true}\n');
  const overwrite = await invoke([
    'session', 'init', '--root', root, '--repo', repo, '--input', briefPath,
    '--session-id', 'session-cli-test', '--created-at', createdAt,
    '--expected-plan-digest', plan.planDigest, '--apply', '--json',
  ]);
  assert.equal(overwrite.exitCode, 1);
  assert.equal(await fs.readFile(path.join(sessionRoot, 'candidate-plan.json'), 'utf8'), '{"different":true}\n');
  assert.ok(!overwrite.stderr.includes(repo));
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}

if (process.platform !== 'win32') {
  const repo = await createProject('design-hub-symlink-');
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'design-hub-outside-'));
  try {
    const statusRun = await invoke(['status', '--root', root, '--repo', repo, '--json']);
    const status = JSON.parse(statusRun.stdout);
    const brief = briefFromStatus(status, 'brief-symlink-test');
    const briefPath = path.join(repo, 'brief.json');
    await fs.writeFile(briefPath, `${JSON.stringify(brief, null, 2)}\n`);
    const dryRun = await invoke([
      'session', 'init', '--root', root, '--repo', repo, '--input', briefPath,
      '--session-id', 'session-symlink-test', '--created-at', createdAt, '--json',
    ]);
    const plan = JSON.parse(dryRun.stdout);
    await fs.symlink(outside, path.join(repo, 'devrules'));
    const applied = await invoke([
      'session', 'init', '--root', root, '--repo', repo, '--input', briefPath,
      '--session-id', 'session-symlink-test', '--created-at', createdAt,
      '--expected-plan-digest', plan.planDigest, '--apply', '--json',
    ]);
    assert.equal(applied.exitCode, 1);
    assert.ok(!applied.stderr.includes(repo));
    assert.equal((await fs.readdir(outside)).length, 0);
  } finally {
    await fs.rm(repo, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  }
}

process.stdout.write('design-hub cli selftest: PASS\n');
