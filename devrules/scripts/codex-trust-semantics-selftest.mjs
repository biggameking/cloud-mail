#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const codexBin = process.env.DEVRULES_CODEX_BIN || 'codex';

// This probe observes the real Codex client. A device without Codex cannot
// prove or disprove trust semantics, so it reports an explicit skip instead of
// failing every suite run on that device.
try {
  await execFileAsync(codexBin, ['--version'], { encoding: 'utf8' });
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
  console.log(JSON.stringify({ status: 'skipped', reason: 'codex-cli-unavailable', command: codexBin }, null, 2));
  process.exit(0);
}
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-codex-trust-'));
const codexHome = path.join(tempRoot, 'codex-home');
const parent = path.join(tempRoot, 'portfolio');
const repo = path.join(parent, 'exact-repo');
const marker = `DEVRULES_TRUST_MARKER_${Date.now()}`;

function tomlString(value) {
  return JSON.stringify(value);
}

async function renderWithTrust(trustedPath, trustLevel = 'trusted') {
  await fs.writeFile(path.join(codexHome, 'config.toml'), `[projects.${tomlString(trustedPath)}]\ntrust_level = ${tomlString(trustLevel)}\n`, 'utf8');
  const { stdout } = await execFileAsync(codexBin, ['-C', repo, 'debug', 'prompt-input', 'trust probe'], {
    env: { ...process.env, CODEX_HOME: codexHome },
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout;
}

try {
  await fs.mkdir(path.join(repo, '.git'), { recursive: true });
  await fs.mkdir(path.join(repo, '.codex'), { recursive: true });
  await fs.mkdir(codexHome, { recursive: true });
  await fs.writeFile(path.join(repo, '.codex', 'config.toml'), `developer_instructions = ${tomlString(marker)}\n`, 'utf8');

  const exact = await renderWithTrust(repo);
  const parentOnly = await renderWithTrust(parent);
  const untrustedExact = await renderWithTrust(repo, 'untrusted');
  const unrelated = await renderWithTrust(path.join(tempRoot, 'other'));

  assert.match(exact, new RegExp(marker), 'an exact trusted Git root must load its project-local Codex config');
  assert.doesNotMatch(untrustedExact, new RegExp(marker), 'an exact untrusted Git root must not load project-local Codex config');
  assert.doesNotMatch(unrelated, new RegExp(marker), 'an unrelated trusted path must not authorize the repository');

  const parentInherited = parentOnly.includes(marker);
  assert.equal(
    parentInherited,
    false,
    'Codex trust is expected to be exact-root scoped; update the projection policy if a future client introduces parent inheritance',
  );
  console.log(JSON.stringify({ status: 'pass', exactTrustedLoads: true, parentTrustInherited: parentInherited }, null, 2));
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
