#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runDebugCommand } from './devrules-lib/debug-experience-command.mjs';

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-debug-command-'));
const now = '2026-08-13T04:00:00.000Z';

async function writeJson(target, value) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function project(name) {
  const repo = path.join(tempRoot, name);
  await fs.mkdir(path.join(repo, '.git'), { recursive: true });
  await fs.mkdir(path.join(repo, 'devrules', 'memory'), { recursive: true });
  await fs.writeFile(path.join(repo, 'devrules', 'memory', 'lessons.md'), '# Lessons\n\n## Existing package lesson\n\n- Symptom: package missing.\n- Root cause: active cache incomplete.\n', 'utf8');
  return repo;
}

function captureInput(platform, extra = {}) {
  return {
    title: `${platform} dependency failure`,
    signature: 'dependency-cache-mismatch',
    boundary: `${platform}-build`,
    symptom: `The ${platform} build cannot resolve a locked dependency.`,
    expected: 'The locked dependency resolves.',
    actual: 'The active build lane reports a missing dependency.',
    status: 'investigating',
    causalStatus: 'unresolved',
    environment: { platform, stack: [platform === 'web' ? 'typescript' : platform === 'android' ? 'kotlin' : 'swift'], tags: ['dependency-cache'] },
    reproduction: { steps: ['Run the native build.'], command: 'native-build', result: 'Dependency missing.' },
    problemOracle: {
      kind: 'command',
      procedure: 'Run native-build for the active locked dependency graph.',
      failureSignal: 'The active lane reports the locked dependency as missing.',
      passSignal: 'The active lane resolves the locked dependency and completes the build.',
      environmentBinding: ['Same source, lockfile, target, and toolchain.'],
    },
    baseline: {
      status: 'reproduced',
      observedAt: now,
      observation: 'The active lane reports the locked dependency as missing.',
      evidenceRefs: [],
    },
    scopeAssessment: {
      classification: 'local',
      owner: 'active dependency cache',
      rationale: 'The identical locked graph resolves outside the active cache.',
      signals: ['Only the active cache differs.'],
    },
    betterFirstCheck: 'Compare the active dependency cache with the lockfile.',
    abstractions: { automationSignals: ['Add a cache consistency preflight.'] },
    ...extra,
  };
}

try {
  const iosRepo = await project('private-ios-product');
  const inputPath = path.join(tempRoot, 'ios-input.json');
  await writeJson(inputPath, captureInput('ios'));

  const initDry = await runDebugCommand('init', { repo: iosRepo, now });
  assert.equal(initDry.status, 'dry-run');
  assert.equal(await fs.access(path.join(iosRepo, 'devrules', 'debug')).then(() => true).catch(() => false), false);

  const initApplied = await runDebugCommand('init', { repo: iosRepo, apply: true, now });
  assert.equal(initApplied.status, 'applied');
  assert.equal((await runDebugCommand('init', { repo: iosRepo, apply: true, now })).actions.every((item) => item.action === 'skip'), true);

  const captureDry = await runDebugCommand('capture', { repo: iosRepo, input: inputPath, now });
  assert.equal(captureDry.status, 'dry-run');
  assert.equal((await runDebugCommand('audit', { repo: iosRepo })).caseCount, 0);

  const captured = await runDebugCommand('capture', { repo: iosRepo, input: inputPath, apply: true, now }, { runtime: { templateId: 'test/devrules', version: '1.0.0', revision: 1 } });
  assert.equal(captured.status, 'applied');
  const caseId = captured.case.id;
  assert.equal((await runDebugCommand('show', { repo: iosRepo, case: caseId })).case.id, caseId);
  assert.equal((await runDebugCommand('search', { repo: iosRepo, platform: 'ios', stack: ['swift'], text: 'dependency cache' })).results[0].case.id, caseId);

  const updatePath = path.join(tempRoot, 'update.json');
  await writeJson(updatePath, {
    append: {
      attempts: [{
        at: '2026-08-13T04:10:00.000Z',
        hypothesis: 'The active cache is incomplete.',
        prediction: 'Only the active cache will lack a dependency present in the unchanged lockfile.',
        controlledVariable: 'Active cache contents; source, lockfile, target, and toolchain remain unchanged.',
        action: 'Compare cache contents with the lockfile.',
        outcome: 'succeeded',
        causalDisposition: 'supports',
        observation: 'Only the active cache was incomplete.',
        evidenceRefs: ['evidence/cache-diff.txt'],
      }],
      counterexamples: ['A toolchain upgrade can preserve the symptom while changing the cause.'],
    },
    causalStatus: 'confirmed',
    rootCause: 'The active dependency cache was incomplete.',
  });
  const updated = await runDebugCommand('update', { repo: iosRepo, case: caseId, input: updatePath, apply: true, now: '2026-08-13T04:20:00.000Z' });
  assert.equal(updated.case.attempts.length, 1);

  const resolutionPath = path.join(tempRoot, 'resolution.json');
  await writeJson(resolutionPath, { resolution: {
    summary: 'Restore dependency resolution in the active lane.',
    resolvedAt: '2026-08-13T04:30:00.000Z',
    verification: ['The same native build passed without source changes.'],
    disposition: 'fixed',
    verificationObservation: {
      outcome: 'pass',
      observedAt: '2026-08-13T04:30:00.000Z',
      observation: 'The same native-build oracle resolves the dependency and completes.',
      evidenceRefs: ['evidence/fixed-build.txt'],
    },
    regressionVerification: ['The adjacent locked target still builds.'],
  }, applicability: { conditions: ['The lockfile is unchanged.'], invalidWhen: ['The toolchain changed.'] }, abstractions: { lesson: 'Check the active dependency cache before changing implementation.', evolutionCandidate: 'Add dependency-cache integrity search and verification to shared build debugging.' } });
  const resolved = await runDebugCommand('resolve', { repo: iosRepo, case: caseId, input: resolutionPath, apply: true, now: '2026-08-13T04:30:00.000Z' });
  assert.equal(resolved.case.status, 'resolved');
  assert.equal((await runDebugCommand('audit', { repo: iosRepo })).status, 'pass');
  assert.equal((await runDebugCommand('distill', { repo: iosRepo })).candidates[0].causalStatus, 'confirmed');
  const proposed = await runDebugCommand('propose-evolution', { repo: iosRepo, apply: true, now });
  assert.equal(proposed.proposedCount, 1);
  assert.equal((await runDebugCommand('propose-evolution', { repo: iosRepo, apply: true, now })).status, 'current');
  assert.match(await fs.readFile(path.join(iosRepo, 'devrules', 'memory', 'evolution-suggestions.md'), 'utf8'), /DEVRULES:DEBUG-CANDIDATE/);

  const indexPath = path.join(iosRepo, 'devrules', 'debug', 'index.json');
  const stale = JSON.parse(await fs.readFile(indexPath, 'utf8'));
  stale.cases = [];
  await writeJson(indexPath, stale);
  assert.equal((await runDebugCommand('audit', { repo: iosRepo })).status, 'fail');
  await runDebugCommand('reindex', { repo: iosRepo, apply: true, now: '2026-08-13T04:40:00.000Z' });
  assert.equal((await runDebugCommand('audit', { repo: iosRepo })).status, 'pass');

  const migrated = await runDebugCommand('migrate-lessons', { repo: iosRepo, apply: true, now });
  assert.equal(migrated.candidateCount, 1);
  assert.equal(migrated.actions[0].preservesSource, true);
  assert.match(await fs.readFile(path.join(iosRepo, 'devrules', 'memory', 'lessons.md'), 'utf8'), /Existing package lesson/);

  for (const platform of ['web', 'android']) {
    const repo = await project(`${platform}-product`);
    const input = path.join(tempRoot, `${platform}.json`);
    await writeJson(input, captureInput(platform, { createdAt: now, updatedAt: now }));
    await runDebugCommand('capture', { repo, input, apply: true, now });
  }
  const workspace = await runDebugCommand('workspace-search', { root: tempRoot, recursive: true, text: 'dependency cache' });
  assert.equal(workspace.count, 3);
  assert(workspace.results.every((item) => /^project-[a-f0-9]+$/.test(item.projectLabel)));
  assert.doesNotMatch(JSON.stringify(workspace), new RegExp(tempRoot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(JSON.stringify(workspace), /private-ios-product/);

  const lockPath = path.join(iosRepo, 'devrules', '.debug-experience.lock');
  await fs.writeFile(lockPath, '{}\n', 'utf8');
  await assert.rejects(runDebugCommand('reindex', { repo: iosRepo, apply: true, now }), /another devrules operation holds lock/);
  await fs.rm(lockPath);

  const invalidPath = path.join(tempRoot, 'invalid.json');
  await writeJson(invalidPath, captureInput('web', { symptom: 'Bearer abcdefghijklmnop' }));
  const before = await fs.readdir(path.join(iosRepo, 'devrules', 'debug', 'cases'));
  await assert.rejects(runDebugCommand('capture', { repo: iosRepo, input: invalidPath, apply: true, now: '2026-08-13T05:00:00.000Z' }), /private or secret/);
  assert.deepEqual(await fs.readdir(path.join(iosRepo, 'devrules', 'debug', 'cases')), before);

  const cli = spawnSync(process.execPath, [path.join(sourceRoot, 'scripts', 'devrules.mjs'), 'debug', 'audit', '--repo', iosRepo, '--json'], { cwd: sourceRoot, encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(JSON.parse(cli.stdout).status, 'pass');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}

console.log('debug experience command selftest: PASS');
