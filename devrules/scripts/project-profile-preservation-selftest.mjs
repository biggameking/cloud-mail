#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { registerGitHubFixtureRepository } from './devrules-lib/selftest-github-repository.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(SCRIPT_DIR, 'devrules.mjs');
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-project-profile-'));
const repo = path.join(root, 'project');

async function run(command, args) {
  const result = await execFileAsync(command, args, {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
    env: { ...process.env, DEVRULES_TEMPLATE_ROOT: TEMPLATE_ROOT },
  });
  return result.stdout.trim();
}

try {
  await fs.mkdir(repo, { recursive: true });
  await run('git', ['-C', repo, 'init', '-b', 'main']);
  await fs.writeFile(path.join(repo, 'package.json'), '{"name":"profile-preservation","private":true}\n');
  registerGitHubFixtureRepository(repo);
  await run(process.execPath, [CLI, 'init', '--repo', repo, '--profile', 'full', '--apply', '--json']);

  const profilePath = path.join(repo, 'devrules', 'memory', 'project-profile.md');
  const initialized = await fs.readFile(profilePath, 'utf8');
  const populated = initialized
    .replace('- Main stack: node', '- Main stack: Node.js with repository-native integration tests')
    .replace(
      /## Commands To Fill\n[\s\S]*?(?=\n## Anchor Maintenance)/,
      `## Project Commands

| Task | Command |
| --- | --- |
| Install | \`npm ci\` |
| Test | \`npm test\` |
| Build | \`npm run build\` |`,
    );
  await fs.writeFile(profilePath, populated);

  await run(process.execPath, [CLI, 'init', '--repo', repo, '--profile', 'full', '--apply', '--json']);
  const refreshed = await fs.readFile(profilePath, 'utf8');
  assert.match(refreshed, /- Main stack: Node\.js with repository-native integration tests/);
  assert.match(refreshed, /## Project Commands/);
  assert.match(refreshed, /\| Test \| `npm test` \|/);
  console.log('project profile preservation selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
