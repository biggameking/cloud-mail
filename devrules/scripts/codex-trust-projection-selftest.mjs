#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  auditCodexTrustProjection,
  optimizeCodexTrustProjection,
  parseCodexProjectBlocks,
  restoreCodexTrustProjection,
} from './devrules-lib/codex-trust-projection.mjs';

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-codex-trust-projection-'));
const codexHome = path.join(tempRoot, 'codex');
const stateRoot = path.join(tempRoot, 'state');
const gitRoot = path.join(tempRoot, 'git-project');
const controlPlane = path.join(tempRoot, 'configured-project');
const container = path.join(tempRoot, 'portfolio');
const missing = path.join(tempRoot, 'missing');

function block(projectPath, level = 'trusted') {
  return `[projects.${JSON.stringify(projectPath)}]\ntrust_level = ${JSON.stringify(level)}\n`;
}

try {
  await fs.mkdir(codexHome, { recursive: true });
  await fs.mkdir(path.join(gitRoot, '.git'), { recursive: true });
  await fs.mkdir(path.join(controlPlane, '.codex'), { recursive: true });
  await fs.writeFile(path.join(controlPlane, '.codex', 'config.toml'), 'developer_instructions = "fixture"\n', 'utf8');
  await fs.mkdir(container, { recursive: true });
  const original = `model = "fixture"\n\n${block(gitRoot)}\n${block(controlPlane)}\n${block(container)}\n${block(missing)}\n${block(path.join(tempRoot, 'denied'), 'untrusted')}`;
  await fs.writeFile(path.join(codexHome, 'config.toml'), original, 'utf8');

  const parsed = parseCodexProjectBlocks(original);
  assert.equal(parsed.length, 5);
  const audit = await auditCodexTrustProjection({ codexHome });
  assert.equal(audit.trustSemantics, 'exact-path-no-parent-inheritance');
  assert.deepEqual(audit.summary, {
    total: 5, retained: 3, removable: 2, exactGitRoots: 1,
    projectControlPlanes: 1, missingPaths: 1, nonprojectOrContainerPaths: 1,
  });

  const dryRun = await optimizeCodexTrustProjection({ codexHome, stateRoot, apply: false, validate: false });
  assert.equal(dryRun.summary.after, 3);
  assert.equal(await fs.readFile(path.join(codexHome, 'config.toml'), 'utf8'), original);

  const applied = await optimizeCodexTrustProjection({ codexHome, stateRoot, apply: true, validate: false });
  assert.equal(applied.status, 'optimized');
  const optimized = await fs.readFile(path.join(codexHome, 'config.toml'), 'utf8');
  const optimizedPaths = parseCodexProjectBlocks(optimized).map((entry) => entry.path);
  assert.ok(optimizedPaths.includes(gitRoot));
  assert.ok(optimizedPaths.includes(controlPlane));
  assert.ok(!optimizedPaths.includes(container));
  assert.ok(!optimizedPaths.includes(missing));
  const stateFile = await fs.stat(path.join(stateRoot, 'codex-trust-last-optimization.json'));
  assert.ok(stateFile.isFile());
  if (process.platform !== 'win32') assert.equal(stateFile.mode & 0o777, 0o600);

  const second = await optimizeCodexTrustProjection({ codexHome, stateRoot, apply: true, validate: false });
  assert.equal(second.status, 'unchanged');

  const restored = await restoreCodexTrustProjection({ codexHome, stateRoot, apply: true, validate: false });
  assert.equal(restored.status, 'restored');
  const restoredText = await fs.readFile(path.join(codexHome, 'config.toml'), 'utf8');
  assert.equal(parseCodexProjectBlocks(restoredText).length, 5);
  assert.match(restoredText, /model = "fixture"/);

  let optimizationValidationCalls = 0;
  await assert.rejects(
    optimizeCodexTrustProjection({
      codexHome,
      stateRoot,
      apply: true,
      validateConfig: async (_home, candidateText = null) => {
        optimizationValidationCalls += 1;
        if (candidateText === null) throw new Error('post-write fixture failure');
      },
    }),
    /was rolled back/,
  );
  assert.equal(optimizationValidationCalls, 3, 'candidate, post-write, and rollback validation must all be attempted');
  assert.equal(await fs.readFile(path.join(codexHome, 'config.toml'), 'utf8'), restoredText,
    'failed post-write optimization validation must restore the exact original config');

  await optimizeCodexTrustProjection({ codexHome, stateRoot, apply: true, validate: false });
  const optimizedBeforeFailedRestore = await fs.readFile(path.join(codexHome, 'config.toml'), 'utf8');
  await assert.rejects(
    restoreCodexTrustProjection({
      codexHome,
      stateRoot,
      apply: true,
      validateConfig: async (_home, candidateText = null) => {
        if (candidateText === null) throw new Error('post-write fixture failure');
      },
    }),
    /was rolled back/,
  );
  assert.equal(await fs.readFile(path.join(codexHome, 'config.toml'), 'utf8'), optimizedBeforeFailedRestore,
    'failed post-write restore validation must restore the exact optimized config');
  console.log('Codex trust projection selftest: PASS');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
