// Shared local repository and CLI fixtures for portfolio scenarios.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { runProjectPortfolioCli } from './devrules-lib/project-portfolio-command.mjs';
import { runGit } from './devrules-lib/git-repository.mjs';

export async function run(root, args) {
  let stdout = '';
  const execution = await runProjectPortfolioCli([...args, '--source-root', root, '--json'], {
    stdout: (value) => { stdout += value; },
  });
  assert.deepEqual(JSON.parse(stdout), execution.result, 'JSON output must match the returned command result');
  return execution;
}

export async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

export async function initializeRepository(repo, remoteUrl, documents = {}) {
  await fs.mkdir(repo, { recursive: true });
  await runGit(repo, ['init']);
  await runGit(repo, ['remote', 'add', 'origin', remoteUrl]);
  for (const [relativePath, content] of Object.entries(documents)) {
    const filePath = path.join(repo, ...relativePath.split('/'));
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content, 'utf8');
  }
}
