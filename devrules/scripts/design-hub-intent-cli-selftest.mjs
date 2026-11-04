import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runDesignHubCli } from './devrules-lib/design-hub-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function write(repo, relativePath, content) {
  const target = path.join(repo, ...relativePath.split('/'));
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}

async function invoke(args) {
  let stdout = '';
  let stderr = '';
  const result = await runDesignHubCli(args, {
    stdout: (value) => { stdout += value; },
    stderr: (value) => { stderr += value; },
  });
  return { ...result, stdout, stderr };
}

const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'design-intent-cli-'));
try {
  execFileSync('git', ['init', '--quiet', repo]);
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'https://github.com/example/design-intent-cli.git']);
  await write(repo, 'PRD.md', '# Product authority\n');
  await write(repo, 'docs/design-materials/README.md', '# Design authority\n');
  await write(repo, 'src/components/Home.tsx', 'export const Home = () => null;\n');
  await write(repo, 'src/theme.ts', 'export const spacing = 8;\n');
  await write(repo, 'package.json', '{"name":"design-intent-cli","private":true}\n');

  const statusRun = await invoke(['status', '--root', root, '--repo', repo, '--json']);
  assert.equal(statusRun.exitCode, 0, statusRun.stderr);
  const status = JSON.parse(statusRun.stdout);
  assert.ok(status.phase >= 1);
  assert.ok(status.implementedCapabilities.includes('design.intent@1'));
  assert.equal(status.project.status, 'ready');
  assert.ok(!statusRun.stdout.includes(repo));

  const brief = {
    schemaVersion: 1,
    briefId: 'brief-intent-cli',
    projectRef: status.project.projectRef,
    authority: { ...status.project.authority },
    mode: 'established',
    risk: 'high',
    surfaceIds: ['surface-home'],
    states: ['default', 'empty', 'error'],
    viewports: ['390x844'],
    platforms: ['ios'],
    primaryTask: 'Complete the authentic primary task without inventing product behavior.',
    contentHierarchy: [
      { priority: 'P1', id: 'primary-task', summary: 'The real primary task.' },
    ],
    authenticContentFixtures: [
      { id: 'fixture-default', state: 'default', description: 'Authentic default content.' },
      { id: 'fixture-empty', state: 'empty', description: 'Authentic empty-state content.' },
      { id: 'fixture-error', state: 'error', description: 'Authentic error-state content.' },
    ],
    constraints: ['Preserve the project-native stack.'],
    protectedBehavior: ['Do not change navigation.'],
    currentOwners: ['project-native-design-authority'],
    openQuestions: [],
    successEvidence: ['fresh-runtime-evidence'],
  };
  const briefPath = path.join(repo, 'brief.json');
  await fs.writeFile(briefPath, `${JSON.stringify(brief, null, 2)}\n`);

  const briefRun = await invoke(['brief', '--repo', repo, '--input', briefPath, '--json']);
  assert.equal(briefRun.exitCode, 0, briefRun.stderr);
  const briefResult = JSON.parse(briefRun.stdout);
  assert.equal(briefResult.status, 'ready');
  assert.equal(briefResult.writeMode, 'none');
  assert.ok(!briefRun.stdout.includes(repo));

  const compileRun = await invoke(['intent', 'compile', '--repo', repo, '--input', briefPath, '--json']);
  assert.equal(compileRun.exitCode, 0, compileRun.stderr);
  const compiled = JSON.parse(compileRun.stdout);
  assert.equal(compiled.command, 'design-hub intent compile');
  assert.equal(compiled.status, 'ready');
  assert.equal(compiled.intent.directionPolicy.candidateGeneration, 'not-required');
  assert.equal(compiled.intent.outputPolicy.writes, 'none');
  assert.ok(!compileRun.stdout.includes(repo));

  const repeatedRun = await invoke(['intent', 'compile', '--repo', repo, '--input', briefPath, '--json']);
  assert.equal(repeatedRun.exitCode, 0, repeatedRun.stderr);
  assert.equal(JSON.parse(repeatedRun.stdout).intentDigest, compiled.intentDigest);

  const markdownRun = await invoke(['intent', 'compile', '--repo', repo, '--input', briefPath, '--markdown']);
  assert.equal(markdownRun.exitCode, 0, markdownRun.stderr);
  assert.match(markdownRun.stdout, /^# Design Intent · intent-/);
  assert.match(markdownRun.stdout, /read-only coordination evidence/);
  assert.ok(!markdownRun.stdout.includes(repo));

  const preferenceContext = {
    schemaVersion: 1,
    status: 'provided',
    source: 'explicit-input',
    recordDigests: [
      `sha256:${'1'.repeat(64)}`,
    ],
    limitations: [
      'digest-only-test-context',
    ],
  };
  const preferencePath = path.join(repo, 'preference-context.json');
  await fs.writeFile(preferencePath, `${JSON.stringify(preferenceContext, null, 2)}\n`);
  const preferenceRun = await invoke([
    'intent', 'compile', '--repo', repo, '--input', briefPath,
    '--preference-input', preferencePath, '--json',
  ]);
  assert.equal(preferenceRun.exitCode, 0, preferenceRun.stderr);
  assert.deepEqual(JSON.parse(preferenceRun.stdout).intent.preferenceContext.recordDigests, preferenceContext.recordDigests);

  const validateRun = await invoke([
    'validate', '--kind', 'design-intent',
    '--input', path.join(root, 'templates', 'design-hub', 'design-intent.template.json'), '--json',
  ]);
  assert.equal(validateRun.exitCode, 0, validateRun.stderr);
  assert.equal(JSON.parse(validateRun.stdout).status, 'valid');

  const ambiguous = await invoke([
    'intent', 'compile', '--repo', repo, '--input', briefPath, '--markdown', '--json',
  ]);
  assert.equal(ambiguous.exitCode, 1);
  assert.match(ambiguous.stderr, /output mode is ambiguous/);
  assert.ok(!ambiguous.stderr.includes(repo));

  assert.equal(await fs.access(path.join(repo, 'devrules')).then(() => true, () => false), false);
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}

process.stdout.write('design-hub intent cli selftest: PASS\n');
