#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { ensureManifest } from './devrules-lib/instance-bootstrap.mjs';

const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-instance-manifest-'));
try {
  await fs.mkdir(path.join(repo, 'devrules'), { recursive: true });
  const projection = {
    schemaVersion: 1,
    readmeAnchorSchemaVersion: 2,
    mode: 'source-root-and-strong-boundaries',
    sourceRoots: ['src'],
    semanticModules: [],
    anchorCount: 1,
    appliedAt: '2026-08-27T00:00:00.000Z',
  };
  await fs.writeFile(path.join(repo, 'devrules', 'manifest.json'), `${JSON.stringify({
    schemaVersion: 1,
    system: 'devrules',
    devrulesVersion: '9.9.0',
    devrulesRevision: 999,
    initializedAt: '2026-08-27T00:00:00.000Z',
    installedModules: ['core-orchestration', 'context-fractal'],
    enabledModules: ['core-orchestration', 'context-fractal'],
    dormantModules: [],
    contextFractalProjection: projection,
  }, null, 2)}\n`);

  const config = { schemaVersion: 1, hooks: { enabled: true } };
  const args = [
    repo,
    config,
    path.join(repo, 'devrules', 'config.json'),
    [],
    ['src'],
    [],
    [],
    ['node'],
    'minimal',
    1,
    [],
    true,
  ];
  const actions = [];
  await ensureManifest(...args, true, actions, '9.9.0');
  const manifest = JSON.parse(await fs.readFile(path.join(repo, 'devrules', 'manifest.json'), 'utf8'));
  assert(manifest.installedModules.includes('context-fractal'));
  assert(manifest.enabledModules.includes('context-fractal'));
  assert(!manifest.dormantModules.includes('context-fractal'));
  assert.deepEqual(manifest.contextFractalProjection, projection);
  assert.equal(manifest.devrulesRevision, 999);

  const repeatedActions = [];
  await ensureManifest(...args, true, repeatedActions, '9.9.0');
  assert(!repeatedActions.some((action) => action.action === 'write'));
  assert(repeatedActions.some((action) => action.action === 'skip'));

  process.stdout.write('instance bootstrap context fractal selftest: PASS\n');
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}
