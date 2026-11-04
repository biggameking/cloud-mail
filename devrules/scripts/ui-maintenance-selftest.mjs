#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  runUiCommand,
  writeJson,
  prepareUiTask,
  baseRuntimeEvidence,
  fixture,
  cli,
} from './ui-maintenance-test-support.mjs';
import {
  testCrossPlatformUiEvidence,
} from './ui-maintenance-platform-tests.mjs';

await fixture('devrules-ui-lifecycle-', async (repo) => {
  await writeJson(path.join(repo, 'package.json'), {
    private: true,
    dependencies: { react: 'test-fixture' },
  });
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  const sourcePath = path.join(repo, 'src', 'App.tsx');
  const originalSource = [
    'export function App() {',
    '  return <main><h1>Workspace</h1><button>Continue</button></main>;',
    '}',
    '',
  ].join('\n');
  await fs.writeFile(sourcePath, originalSource, 'utf8');
  await fs.writeFile(path.join(repo, 'DESIGN.md'), '# Product design authority\n', 'utf8');
  await fs.mkdir(path.join(repo, 'docs', 'design-materials'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'docs', 'design-materials', 'system.md'),
    '# Project UI standard and reusable owners\n',
    'utf8',
  );

  const discovery = await runUiCommand('discover', { repo });
  assert.equal(discovery.exitCode, 0);
  assert(discovery.platforms.includes('web'));
  assert(discovery.authorityCandidates.some((item) => item.path === 'DESIGN.md'));

  const dryInit = await runUiCommand('init', { repo });
  assert.equal(dryInit.mode, 'dry-run');
  assert.equal(dryInit.readyToApply, true);
  await assert.rejects(fs.access(path.join(repo, 'devrules', 'config.json')));

  const initialized = await runUiCommand('init', { repo, apply: true });
  assert.equal(initialized.exitCode, 0);
  assert(initialized.bootstrap?.surfaceDigest);
  const config = JSON.parse(await fs.readFile(path.join(repo, 'devrules', 'config.json'), 'utf8'));
  const initializedConfigText = await fs.readFile(path.join(repo, 'devrules', 'config.json'), 'utf8');
  assert.equal(config.ui.enabled, true);
  assert.deepEqual(config.ui.sourceRoots, ['src']);
  assert(config.ui.authorityPaths.includes('DESIGN.md'));
  await runUiCommand('init', { repo, apply: true });
  assert.equal(
    await fs.readFile(path.join(repo, 'devrules', 'config.json'), 'utf8'),
    initializedConfigText,
    'repeated UI initialization must be idempotent',
  );

  const validation = await runUiCommand('validate', { repo, apply: true });
  assert.equal(validation.exitCode, 0);
  const staticAudit = await runUiCommand('audit', { repo, stage: 'static', apply: true });
  assert.equal(staticAudit.exitCode, 0);

  const missingRuntime = await runUiCommand('audit', { repo, stage: 'runtime' });
  assert.equal(missingRuntime.exitCode, 2);
  assert(missingRuntime.blockers.some((item) => item.code === 'missing_runtime_evidence'));

  await prepareUiTask(repo);
  const baseEvidence = await baseRuntimeEvidence(repo);
  await writeJson(path.join(repo, 'ui-evidence-input.json'), {
    runtime: baseEvidence.runtime,
    coverage: baseEvidence.coverage,
    review: baseEvidence.review,
    constraintChecks: [],
    criterionChecks: baseEvidence.criterionChecks,
    scope: {
      coverageMode: 'all_discovered_surfaces',
      surfaceIds: ['*'],
      basis: 'full_product_audit',
    },
    observations: ['visual', 'interaction', 'accessibility'].map((dimension) => ({
      dimension,
      platform: 'web',
      surfaceIds: ['*'],
      state: 'default',
      viewportOrDevice: '1280x800',
      appearance: 'light',
      locale: 'en',
      command: `npm run ui-${dimension}`,
      method: dimension === 'visual' ? 'rendered_capture' : dimension === 'interaction' ? 'interaction_run' : 'accessibility_run',
      evidence: dimension === 'visual' ? 'artifacts/runtime.png' : dimension === 'interaction' ? 'artifacts/interaction.log' : 'artifacts/accessibility.json',
      evidenceSha256: dimension === 'visual' ? baseEvidence.artifacts.visualSha : dimension === 'interaction' ? baseEvidence.artifacts.interactionSha : baseEvidence.artifacts.accessibilitySha,
      result: 'pass',
    })),
  });
  const evidence = await runUiCommand('evidence', {
    repo,
    input: 'ui-evidence-input.json',
    apply: true,
  });
  assert.equal(evidence.exitCode, 0);
  const approval = await runUiCommand('approve', { repo, apply: true });
  assert.equal(approval.exitCode, 0, JSON.stringify(approval.errors));
  const runtimeAudit = await runUiCommand('audit', { repo, stage: 'runtime', apply: true });
  assert.equal(runtimeAudit.exitCode, 0);

  assert.equal(
    await fs.readFile(sourcePath, 'utf8'),
    originalSource,
    'UI maintenance may write reports but must not rewrite product source',
  );

  await fs.appendFile(sourcePath, '// source changed after approval\n');
  const staleAudit = await runUiCommand('audit', { repo, stage: 'runtime' });
  assert.equal(staleAudit.exitCode, 2);
  assert(staleAudit.blockers.some((item) => item.code.startsWith('stale_ui_')));

  const cliResult = spawnSync(
    process.execPath,
    [cli, 'ui', 'discover', '--repo', repo, '--json'],
    { encoding: 'utf8', windowsHide: true },
  );
  assert.equal(cliResult.status, 0, cliResult.stderr);
  assert.equal(JSON.parse(cliResult.stdout).command, 'discover');
});

await fixture('devrules-ui-path-safety-', async (repo) => {
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'App.tsx'), 'export const App = () => <main />;\n');
  await writeJson(path.join(repo, 'devrules', 'config.json'), {
    schemaVersion: 1,
    ui: {
      enabled: true,
      sourceRoots: ['src'],
      reportDir: '../escaped-ui-reports',
    },
  });
  await assert.rejects(
    runUiCommand('surface', { repo, apply: true }),
    /repository-relative|escapes|malformed/,
  );
  await assert.rejects(fs.access(path.join(path.dirname(repo), 'escaped-ui-reports')));
});

await fixture('devrules-ui-floor-authority-idempotence-', async (repo) => {
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'App.tsx'), 'export const App = () => <main />;\n');
  await fs.writeFile(path.join(repo, 'DESIGN.md'), '# Optional project design material\n');
  await writeJson(path.join(repo, 'devrules', 'config.json'), {
    schemaVersion: 1,
    ui: {
      enabled: true,
      sourceRoots: ['src'],
      authority: { mode: 'devrules_floor_only', status: 'active', paths: [] },
    },
  });
  await runUiCommand('init', { repo, apply: true });
  await runUiCommand('init', { repo, apply: true });
  const config = JSON.parse(await fs.readFile(path.join(repo, 'devrules', 'config.json'), 'utf8'));
  assert.equal(config.ui.authority.mode, 'devrules_floor_only');
  assert.deepEqual(config.ui.authority.paths, []);
  assert.deepEqual(config.ui.authorityPaths, []);
});

await fixture('devrules-ui-standard-approval-gate-', async (repo) => {
  await writeJson(path.join(repo, 'package.json'), {
    private: true,
    dependencies: { react: 'test-fixture' },
  });
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'src', 'App.tsx'),
    'export const App = () => <main><button>Continue</button></main>;\n',
  );
  await fs.writeFile(path.join(repo, 'DESIGN.md'), '# Coarse design note\n');
  await runUiCommand('init', { repo, apply: true });
  await prepareUiTask(repo);
  const baseEvidence = await baseRuntimeEvidence(repo);
  await writeJson(path.join(repo, 'evidence.json'), {
    runtime: baseEvidence.runtime,
    coverage: baseEvidence.coverage,
    review: baseEvidence.review,
    constraintChecks: [],
    criterionChecks: baseEvidence.criterionChecks,
    scope: {
      coverageMode: 'all_discovered_surfaces',
      surfaceIds: ['*'],
      basis: 'full_product_audit',
    },
    observations: ['visual', 'interaction', 'accessibility'].map((dimension) => ({
      dimension,
      platform: 'web',
      surfaceIds: ['*'],
      state: 'default',
      viewportOrDevice: '1280x800',
      appearance: 'light',
      locale: 'en',
      command: `npm run ui-${dimension}`,
      method: dimension === 'visual' ? 'rendered_capture' : dimension === 'interaction' ? 'interaction_run' : 'accessibility_run',
      evidence: dimension === 'visual' ? 'artifacts/runtime.png' : dimension === 'interaction' ? 'artifacts/interaction.log' : 'artifacts/accessibility.json',
      evidenceSha256: dimension === 'visual' ? baseEvidence.artifacts.visualSha : dimension === 'interaction' ? baseEvidence.artifacts.interactionSha : baseEvidence.artifacts.accessibilitySha,
      result: 'pass',
    })),
  });
  await runUiCommand('evidence', { repo, input: 'evidence.json', apply: true });
  const approval = await runUiCommand('approve', { repo });
  assert.equal(approval.exitCode, 2);
  assert(approval.errors.some(({ code }) => code === 'missing_affected_ui_standard'));
});

await fixture('devrules-ui-cross-platform-', testCrossPlatformUiEvidence);

console.log('ui maintenance selftest: PASS');
