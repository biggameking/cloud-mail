import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createRunExpectFailureJson } from './devrules-lib/selftest-utils.mjs';
import { registerGitHubFixtureRepository } from './devrules-lib/selftest-github-repository.mjs';
import { syncTemplateRepository } from './devrules-lib/template-sync.mjs';

const execFileAsync = promisify(execFile);
export const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devrules.mjs');
export const DIRECTORIES = ['rules', 'scripts'];
export const ROOT_FILES = ['template.json', 'CHANGELOG.md', 'always-readme.md'];

export async function run(command, args, options = {}) {
  const result = await execFileAsync(command, args, {
    cwd: options.cwd,
    encoding: 'utf8',
    env: options.env || process.env,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
  return result.stdout.trim();
}

export const runExpectFailureJson = createRunExpectFailureJson(run);

export async function git(repo, ...args) {
  return run('git', ['-C', repo, ...args]);
}

export async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
}

export async function stageGitSymlink(repo, relPath, targetText) {
  const payloadPath = path.join(repo, '.devrules-selftest-symlink-target');
  await fs.writeFile(payloadPath, targetText, 'utf8');
  const blob = await git(repo, 'hash-object', '-w', payloadPath);
  await fs.rm(payloadPath);
  await git(repo, 'update-index', '--add', '--cacheinfo', `120000,${blob},${relPath}`);
}

export async function tryCreateFileSymlink(target, linkPath) {
  try {
    await fs.symlink(target, linkPath, 'file');
    return true;
  } catch (error) {
    if (process.platform === 'win32' && ['EPERM', 'EACCES', 'UNKNOWN'].includes(error?.code)) return false;
    throw error;
  }
}

export async function configure(repo) {
  await git(repo, 'config', 'user.name', 'template authority selftest');
  await git(repo, 'config', 'user.email', 'template-authority@example.invalid');
}

export async function writeRevision(repo, revision) {
  const version = `1.0.${revision}`;
  const sourceRepository = await git(repo, 'config', '--get', 'remote.origin.url');
  await write(path.join(repo, 'template.json'), `${JSON.stringify({
    schemaVersion: 1,
    templateId: 'selftest/template-authority',
    version,
    revision,
    sourceRepository,
  }, null, 2)}\n`);
  await write(path.join(repo, 'CHANGELOG.md'), `# Changelog\n\n## [${version}] - 2026-07-15\n`);
  await write(path.join(repo, 'scripts/devrules.mjs'), `const VERSION = '${version}';\n`);
  await write(path.join(repo, 'always-readme.md'), `# template ${revision}\n`);
  await write(path.join(repo, 'rules/rule.md'), `# rule ${revision}\n`);
}

export async function publishRevision(repo, revision) {
  await writeRevision(repo, revision);
  await git(repo, 'add', '-A');
  await git(repo, 'commit', '-m', `template revision ${revision}`);
  await git(repo, 'tag', '-a', `v1.0.${revision}`, '-m', `v1.0.${revision}`);
  await git(repo, 'push', '--follow-tags');
}

export function syncOptions(template, target, options = {}) {
  return {
    repoPath: target,
    templateRoot: template,
    directoryNames: DIRECTORIES,
    rootFiles: ROOT_FILES,
    apply: true,
    ...options,
  };
}

export async function targetSnapshot(target) {
  const paths = [
    'devrules/.template-sync.json',
    'devrules/template.json',
    'devrules/CHANGELOG.md',
    'devrules/always-readme.md',
    'devrules/scripts/devrules.mjs',
    'devrules/rules/rule.md',
  ];
  return Promise.all(paths.map(async (relPath) => [
    relPath,
    await fs.readFile(path.join(target, relPath)).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error)),
  ])).then(Object.fromEntries);
}

export async function createFixture(root) {
  const remote = path.join(root, 'template.git');
  const template = path.join(root, 'template');
  const target = path.join(root, 'target');
  await run('git', ['init', '--bare', remote]);
  await fs.mkdir(template, { recursive: true });
  await git(template, 'init', '-b', 'main');
  await configure(template);
  await git(template, 'remote', 'add', 'origin', remote);
  await writeRevision(template, 1);
  await git(template, 'add', '-A');
  await git(template, 'commit', '-m', 'template revision 1');
  await git(template, 'tag', '-a', 'v1.0.1', '-m', 'v1.0.1');
  await git(template, 'push', '-u', 'origin', 'main', '--follow-tags');

  await fs.mkdir(path.join(target, 'devrules'), { recursive: true });
  await git(target, 'init', '-b', 'main');
  await configure(target);
  await write(path.join(target, 'devrules/always-readme.md'), '# template 1\n');
  await write(path.join(target, 'devrules/manifest.json'), '{"schemaVersion":1,"projectId":"authority-target"}\n');
  await git(target, 'add', '-A');
  await git(target, 'commit', '-m', 'initialize adopted target');
  registerGitHubFixtureRepository(target);
  const initial = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(initial.applied, true);
  return { remote, template, target, initial };
}

