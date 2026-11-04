// Shared temporary Git/template fixture operations; importing this module runs no tests.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createRunExpectFailureJson } from './devrules-lib/selftest-utils.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const CLI = path.join(SCRIPT_DIR, 'devrules.mjs');
export const SOURCE_TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
export async function run(command, args, options = {}) {
  const result = await execFileAsync(command, args, {
    cwd: options.cwd, encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, DEVRULES_TEMPLATE_ROOT: SOURCE_TEMPLATE_ROOT, ...(options.env || {}) },
  });
  return result.stdout.trim();
}

export const runExpectFailureJson = createRunExpectFailureJson(run);

export async function git(repo, ...args) { return run('git', ['-C', repo, ...args]); }

export async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
}

export async function read(filePath) { return fs.readFile(filePath, 'utf8'); }

export async function configureRepository(repo) {
  await git(repo, 'config', 'user.name', 'devrules selftest');
  await git(repo, 'config', 'user.email', 'devrules-selftest@example.invalid');
}

export async function commitAll(repo, message) {
  await git(repo, 'add', '-A');
  await git(repo, 'commit', '-m', message);
}

export async function setTemplateRevision(template, revision, files = {}, sourceRepository = undefined) {
  const version = `1.0.${revision}`;
  let declaredRepository = sourceRepository;
  if (declaredRepository === undefined) {
    const previousManifest = JSON.parse(await read(path.join(template, 'template.json')).catch(() => '{}'));
    declaredRepository = previousManifest.sourceRepository || '';
  }
  await write(path.join(template, 'template.json'), `${JSON.stringify({
    schemaVersion: 1,
    templateId: 'selftest/devrules',
    version,
    revision,
    sourceRepository: declaredRepository,
  }, null, 2)}\n`);
  await write(path.join(template, 'scripts', 'devrules.mjs'), `const VERSION = '${version}';\n`);
  await write(path.join(template, 'CHANGELOG.md'), `# Changelog\n\n## [${version}] - 2026-07-14\n`);
  for (const [relPath, content] of Object.entries(files)) {
    await write(path.join(template, relPath), content);
  }
}

export async function tagTemplateRevision(template, revision) {
  const tag = `v1.0.${revision}`;
  if (!(await git(template, 'tag', '--list', tag))) {
    await git(template, 'tag', '-a', tag, '-m', `devrules ${tag}`);
  }
}

export async function publishTemplate(template, revision, files, message = `template revision ${revision}`) {
  await setTemplateRevision(template, revision, files);
  await commitAll(template, message);
  await tagTemplateRevision(template, revision);
  await git(template, 'push', '--follow-tags');
}

export async function expectFileSet(repo, relPaths) {
  return Promise.all(relPaths.map(async (relPath) => [
    relPath,
    await fs.readFile(path.join(repo, relPath)).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error)),
  ])).then(Object.fromEntries);
}

export function syncOptions(template, target, apply = true) {
  return {
    repoPath: target,
    templateRoot: template,
    directoryNames: ['rules', 'workflows', 'hooks'],
    rootFiles: ['template.json', 'always-readme.md'],
    apply,
  };
}
