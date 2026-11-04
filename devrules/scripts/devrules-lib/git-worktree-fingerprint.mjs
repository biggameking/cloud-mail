import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Content evidence, not ownership or permission. Executable bodies are included;
// ignored device data is excluded and suspected credential paths fail closed.
export async function fingerprintGitWorktree(repo) {
  const git = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', repo, ...args], {
    encoding: 'utf8', timeout: 10000, maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  async function capture() {
    const hash = createHash('sha256');
    const head = git('rev-parse', '--verify', 'HEAD');
    const index = git('ls-files', '--stage', '-z');
    const names = [...new Set(git('ls-files', '-c', '-o', '--exclude-standard', '-z').split('\0').filter(Boolean))].sort();
    hash.update(JSON.stringify({ head, index, names }));
    for (const name of names) {
      if (path.isAbsolute(name) || name.split('/').includes('..')) throw new Error('unsafe Git worktree path');
      if (/(^|\/)(\.env(?:\.(?!example$|sample$|template$).*)?|\.netrc|\.npmrc|\.git-credentials|id_rsa|id_ed25519|credentials\.json|auth\.json)$/.test(name)) {
        throw new Error('credential-like path is not eligible for source content binding');
      }
      const target = path.join(repo, name);
      let parent = repo;
      for (const segment of name.split('/').slice(0, -1)) {
        parent = path.join(parent, segment);
        let parentStat;
        try { parentStat = await fs.lstat(parent); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (!parentStat) break;
        if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) throw new Error('unsafe source parent path');
      }
      let stat;
      try { stat = await fs.lstat(target); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      hash.update(JSON.stringify([name, stat ? stat.mode : 'missing']));
      if (!stat) continue;
      if (stat.isSymbolicLink()) hash.update(await fs.readlink(target));
      else if (stat.isFile()) hash.update(createHash('sha256').update(await fs.readFile(target)).digest());
      else throw new Error('worktree contains an unsupported directory or filesystem object');
    }
    return `sha256:${hash.digest('hex')}`;
  }
  const first = await capture();
  if (first !== await capture()) throw new Error('worktree changed during content capture; inspect again before mutation');
  return first;
}
