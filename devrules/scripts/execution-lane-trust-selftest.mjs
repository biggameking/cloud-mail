#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  ensureExecutionLaneTrust,
  executionLaneTrustedCommand,
  readExecutionLaneTrust,
} from './devrules-lib/execution-lane-trust.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'execution-lane-trust-'));
const filePath = path.join(root, 'config', 'execution-lane-trust.json');
const commandPath = path.join(root, 'bin', 'codex');
const aliasPath = path.join(root, 'bin', 'codex-alias');
const secondPath = path.join(root, 'bin', 'codex-second');

try {
  await fs.mkdir(path.dirname(commandPath), { recursive: true });
  await fs.writeFile(commandPath, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  await fs.symlink(commandPath, aliasPath);
  await fs.writeFile(secondPath, '#!/bin/sh\nexit 0\n', { mode: 0o755 });

  const missing = await readExecutionLaneTrust({ filePath });
  assert.equal(missing.initialized, false);

  const dryRun = await ensureExecutionLaneTrust({ filePath, commandPaths: [commandPath] });
  assert.equal(dryRun.status, 'dry-run');
  assert.equal(dryRun.wouldChange, true);
  await assert.rejects(fs.access(filePath));

  const initialized = await ensureExecutionLaneTrust({ filePath, commandPaths: [commandPath], apply: true });
  assert.equal(initialized.status, 'pass');
  assert.equal(initialized.applied, true);
  if (process.platform !== 'win32') assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);

  const alias = await executionLaneTrustedCommand({ filePath, commandPath: aliasPath });
  assert.equal(alias.ok, true, 'canonical realpath aliases must share one trust identity');

  const repeated = await ensureExecutionLaneTrust({ filePath, commandPaths: [aliasPath], apply: true });
  assert.equal(repeated.applied, false);
  assert.equal(repeated.trustedRealpaths.length, 1);

  await fs.chmod(filePath, 0o644);
  const insecure = await executionLaneTrustedCommand({ filePath, commandPath });
  assert.equal(insecure.ok, process.platform === 'win32', 'POSIX group/world-readable trust registries must fail closed');
  const repairedPermissions = await ensureExecutionLaneTrust({ filePath, commandPaths: [commandPath], apply: true });
  assert.equal(repairedPermissions.applied, process.platform !== 'win32');
  if (process.platform !== 'win32') assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);

  const invalid = await executionLaneTrustedCommand({ filePath, commandPath: path.join(root, 'missing-codex') });
  assert.equal(invalid.ok, false);

  const ambiguousFile = path.join(root, 'config', 'ambiguous-trust.json');
  const ambiguous = await ensureExecutionLaneTrust({
    filePath: ambiguousFile,
    commandPaths: [commandPath, secondPath],
    requireSingleRealpath: true,
    apply: true,
  });
  assert.equal(ambiguous.status, 'blocked');
  await assert.rejects(fs.access(ambiguousFile));

  process.stdout.write('execution lane trust selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
