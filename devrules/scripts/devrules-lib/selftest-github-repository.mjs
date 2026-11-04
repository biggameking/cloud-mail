import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function runGit(repo, args, options = {}) {
  try {
    return {
      ok: true,
      stdout: execFileSync('git', ['-C', repo, ...args], {
        encoding: 'utf8',
        maxBuffer: 8 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      }).trim(),
    };
  } catch (error) {
    if (options.allowFailure === true) {
      return { ok: false, stdout: String(error?.stdout || '').trim() };
    }
    throw error;
  }
}

function fixtureRepositoryName(repo, requested) {
  const candidate = String(requested || path.basename(repo) || 'repository')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return candidate || 'repository';
}

export function registerGitHubFixtureRepository(repoPath, options = {}) {
  const repo = fs.realpathSync(path.resolve(repoPath));
  const branch = runGit(repo, ['symbolic-ref', '--short', 'HEAD']).stdout;
  if (!runGit(repo, ['rev-parse', '--verify', 'HEAD'], { allowFailure: true }).ok) {
    runGit(repo, ['config', 'user.name', 'devrules selftest']);
    runGit(repo, ['config', 'user.email', 'devrules-selftest@example.invalid']);
    runGit(repo, ['commit', '--allow-empty', '--no-gpg-sign', '-m', 'initialize GitHub fixture']);
  }

  const gitDirectory = runGit(repo, ['rev-parse', '--absolute-git-dir']).stdout;
  const remoteRoot = path.join(gitDirectory, 'devrules-selftest-remotes');
  const repository = fixtureRepositoryName(repo, options.repository);
  const remotePath = path.join(remoteRoot, `${repository}.git`);
  const githubBase = 'https://github.com/devrules-selftest/';
  const githubUrl = `${githubBase}${repository}.git`;
  fs.mkdirSync(remoteRoot, { recursive: true });
  execFileSync('git', ['init', '--bare', `--initial-branch=${branch}`, remotePath], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const localRemoteBase = pathToFileURL(`${remoteRoot}${path.sep}`).href;
  runGit(repo, ['config', `url.${localRemoteBase}.insteadOf`, githubBase]);
  runGit(repo, ['remote', 'add', 'origin', githubUrl]);
  runGit(repo, ['push', '-u', 'origin', branch]);
  return { branch, githubUrl, remotePath };
}
