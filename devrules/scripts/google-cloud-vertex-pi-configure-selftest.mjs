#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

const execFileAsync = promisify(execFile);
const SCRIPT = fileURLToPath(new URL('./google-cloud-vertex-pi-configure.mjs', import.meta.url));

async function run(args) {
  try {
    const result = await execFileAsync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
    return { code: 0, stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    return {
      code: error.code,
      stdout: error.stdout || '',
      stderr: error.stderr || '',
    };
  }
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'google-vertex-pi-configure-'));
try {
  const authFile = path.join(root, 'agent', 'auth.json');
  const baseArgs = [
    '--auth-file', authFile,
    '--project', 'project-example-01',
    '--location', 'us-central1',
    '--json',
  ];

  const dryRun = await run([...baseArgs, '--dry-run']);
  assert.equal(dryRun.code, 0);
  assert.equal(JSON.parse(dryRun.stdout).status, 'planned');
  await assert.rejects(fs.stat(authFile));

  await fs.mkdir(path.dirname(authFile), { recursive: true, mode: 0o700 });
  await fs.writeFile(authFile, JSON.stringify({ other: { type: 'api_key', key: 'preserved' } }), {
    encoding: 'utf8',
    mode: 0o600,
  });

  const applied = await run([...baseArgs, '--apply']);
  assert.equal(applied.code, 0);
  assert.equal(JSON.parse(applied.stdout).status, 'applied');
  const configured = JSON.parse(await fs.readFile(authFile, 'utf8'));
  assert.deepEqual(configured.other, { type: 'api_key', key: 'preserved' });
  assert.deepEqual(configured['google-vertex'], {
    type: 'api_key',
    env: {
      GOOGLE_CLOUD_PROJECT: 'project-example-01',
      GOOGLE_CLOUD_LOCATION: 'us-central1',
    },
  });
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(authFile)).mode & 0o777, 0o600);
  }

  const blockedFile = path.join(root, 'blocked-auth.json');
  await fs.writeFile(blockedFile, JSON.stringify({
    'google-vertex': { type: 'api_key', key: 'sentinel' },
  }), { encoding: 'utf8', mode: 0o600 });
  const blocked = await run([
    '--auth-file', blockedFile,
    '--project', 'project-example-01',
    '--location', 'us-central1',
    '--apply',
    '--json',
  ]);
  assert.notEqual(blocked.code, 0);
  assert.equal(JSON.parse(blocked.stdout).errorCode, 'provider-secret-present');
  assert.match(await fs.readFile(blockedFile, 'utf8'), /sentinel/);

  process.stdout.write('google cloud vertex pi configure selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
