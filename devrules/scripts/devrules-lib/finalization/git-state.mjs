import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { runGit } from '../git-repository.mjs';
import { finalizationDigest, safeRelativePath } from './contract.mjs';

function parseStatus(output) {
  const records = String(output || '').split('\0').filter(Boolean);
  return records.map((record) => ({
    index: record[0],
    worktree: record[1],
    status: record.slice(0, 2),
    path: safeRelativePath(record.slice(3), 'git status path'),
  }));
}

function hunkIdentity(relativePath, lines) {
  const semanticLines = lines.slice(1).join('\n');
  return `hunk-${crypto.createHash('sha256').update(`${relativePath}\n${semanticLines}`).digest('hex').slice(0, 24)}`;
}

function parseTextDiff(relativePath, diff) {
  const lines = String(diff || '').split('\n');
  const firstHunk = lines.findIndex((line) => line.startsWith('@@ '));
  if (firstHunk < 0) return { header: diff, hunks: [] };
  const header = lines.slice(0, firstHunk).filter((line) => !line.startsWith('index ')).join('\n');
  const hunks = [];
  let current = [];
  for (const line of lines.slice(firstHunk)) {
    if (line.startsWith('@@ ') && current.length) {
      hunks.push({ id: hunkIdentity(relativePath, current), header: current[0], lines: current });
      current = [];
    }
    current.push(line);
  }
  if (current.length && current.some((line) => line !== '')) {
    if (current.at(-1) === '') current.pop();
    hunks.push({ id: hunkIdentity(relativePath, current), header: current[0], lines: current });
  }
  return { header: `${header}\n`, hunks };
}

async function hashUntracked(repo, relativePath) {
  const target = path.join(repo, relativePath);
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`unsupported untracked object: ${relativePath}`);
  return `sha256:${crypto.createHash('sha256').update(await fs.readFile(target)).digest('hex')}`;
}

async function inspectChangedFile(repo, record) {
  if (record.status === '??') {
    return {
      path: record.path,
      status: record.status,
      kind: 'untracked',
      contentDigest: await hashUntracked(repo, record.path),
      diffDigest: '',
      patchHeader: '',
      hunks: [],
    };
  }
  const observed = await runGit(repo, [
    'diff', '--no-ext-diff', '--no-color', '--no-renames', '--binary', '--full-index', '--unified=3',
    'HEAD', '--', record.path,
  ], { trimOutput: false });
  const diff = observed.stdout;
  const binary = /(?:^|\n)(?:GIT binary patch|Binary files )/.test(diff);
  const parsed = binary ? { header: diff, hunks: [] } : parseTextDiff(record.path, diff);
  return {
    path: record.path,
    status: record.status,
    kind: binary ? 'binary' : parsed.hunks.length ? 'text' : 'whole-file',
    contentDigest: '',
    diffDigest: finalizationDigest(diff),
    patchHeader: parsed.header,
    hunks: parsed.hunks.map((hunk) => ({
      id: hunk.id,
      header: hunk.header,
      digest: finalizationDigest(hunk.lines.slice(1)),
      patch: `${parsed.header}${hunk.lines.join('\n')}\n`,
    })),
  };
}

async function repositoryRelation(repo, upstream) {
  if (!upstream) return { ahead: 0, behind: 0, relation: 'missing-upstream' };
  const counts = await runGit(repo, ['rev-list', '--left-right', '--count', `HEAD...${upstream}`], { allowFailure: true });
  if (!counts.ok) return { ahead: 0, behind: 0, relation: 'invalid' };
  const [ahead, behind] = counts.stdout.split(/\s+/).map(Number);
  return {
    ahead,
    behind,
    relation: ahead && behind ? 'diverged' : ahead ? 'ahead' : behind ? 'behind' : 'equal',
  };
}

export async function inspectFinalizationGitState(repoPath) {
  const resolved = path.resolve(repoPath);
  const top = await runGit(resolved, ['rev-parse', '--show-toplevel']);
  const [repo, requested] = await Promise.all([
    fs.realpath(path.resolve(top.stdout)),
    fs.realpath(resolved),
  ]);
  if (repo !== requested) throw new Error('finalization --repo must be the exact Git worktree root');
  const [headResult, branchResult, upstreamResult, statusResult] = await Promise.all([
    runGit(repo, ['rev-parse', 'HEAD']),
    runGit(repo, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { allowFailure: true }),
    runGit(repo, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], { allowFailure: true }),
    runGit(repo, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames'], { trimOutput: false }),
  ]);
  const records = parseStatus(statusResult.stdout);
  const files = [];
  for (const record of records) files.push(await inspectChangedFile(repo, record));
  const branch = branchResult.ok ? branchResult.stdout : '';
  const upstream = upstreamResult.ok ? upstreamResult.stdout : '';
  const upstreamHeadResult = upstream
    ? await runGit(repo, ['rev-parse', '--verify', `${upstream}^{commit}`], { allowFailure: true })
    : { ok: false, stdout: '' };
  const upstreamHead = upstreamHeadResult.ok ? upstreamHeadResult.stdout : '';
  const relation = await repositoryRelation(repo, upstream);
  const stagedPaths = records.filter(({ index }) => index !== ' ' && index !== '?').map(({ path: item }) => item);
  const semantic = {
    head: headResult.stdout,
    branch,
    upstream,
    upstreamHead,
    relation,
    files: files.map(({ patchHeader: _header, patch: _patch, hunks, ...file }) => ({
      ...file,
      hunks: hunks.map(({ patch: _hunkPatch, ...hunk }) => hunk),
    })),
  };
  return {
    schemaVersion: 1,
    kind: 'devrules-finalization-git-state',
    repo,
    head: headResult.stdout,
    branch,
    upstream,
    upstreamHead,
    ...relation,
    detached: !branch,
    stagedPaths,
    files,
    changedPaths: files.map(({ path: item }) => item),
    fingerprint: finalizationDigest(semantic),
  };
}

export function publicFinalizationGitState(state) {
  return {
    ...state,
    files: state.files.map(({ patchHeader: _header, hunks, ...file }) => ({
      ...file,
      hunks: hunks.map(({ patch: _patch, ...hunk }) => hunk),
    })),
  };
}

export function selectedHunkPatch(state, hunkIds) {
  const wanted = new Set(hunkIds);
  const patches = [];
  for (const file of state.files) {
    const selected = file.hunks.filter(({ id }) => wanted.has(id));
    if (!selected.length) continue;
    patches.push(`${file.patchHeader}${selected.map(({ patch }) => patch.slice(file.patchHeader.length)).join('')}`);
    for (const hunk of selected) wanted.delete(hunk.id);
  }
  if (wanted.size) throw new Error(`unknown current hunk ids: ${[...wanted].join(', ')}`);
  return patches.join('');
}
