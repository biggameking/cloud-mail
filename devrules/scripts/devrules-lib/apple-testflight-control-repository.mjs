import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { canonicalJson } from './apple-testflight-control-state.mjs';
import { resolveRepositoryChild } from './repository-path.mjs';
import { atomicWriteFile } from './safe-files.mjs';

export const DEFAULT_TESTFLIGHT_STATE_PATH = 'docs/testflight/state.json';

export async function resolveTestFlightRepoPath(repo, requested, options = {}) {
  return resolveRepositoryChild(repo, requested, options);
}

export async function readTestFlightState(repo, requested = DEFAULT_TESTFLIGHT_STATE_PATH) {
  const resolved = await resolveTestFlightRepoPath(repo, requested, {
    label: 'TestFlight state',
    mustExist: true,
    file: true,
  });
  return { state: JSON.parse(await fs.readFile(resolved.target, 'utf8')), resolved };
}

export async function writeTestFlightState(resolved, state) {
  await atomicWriteFile(resolved.target, canonicalJson(state));
}

export function resolveGitCommit(repo, ref = 'HEAD') {
  try {
    return execFileSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }).trim();
  } catch {
    throw new Error(`Git commit cannot be resolved: ${ref}`);
  }
}

export function collectGitDelta(repo, fromRef, toRef = 'HEAD') {
  const fromCommit = resolveGitCommit(repo, fromRef);
  const toCommit = resolveGitCommit(repo, toRef);
  const commits = gitLines(repo, ['log', '--format=%H%x09%s', `${fromCommit}..${toCommit}`])
    .map((line) => {
      const [commit, ...summary] = line.split('\t');
      return { commit, summary: summary.join('\t') };
    });
  const changedFiles = gitLines(repo, ['diff', '--name-status', `${fromCommit}..${toCommit}`, '--', '.', ':(exclude)docs/testflight'])
    .map((line) => {
      const [status, ...paths] = line.split('\t');
      return { status, paths };
    });
  return { fromCommit, toCommit, commits, changedFiles };
}

export function assertReleaseWorktreeClean(repo) {
  const dirty = gitLines(repo, [
    'status',
    '--porcelain=v1',
    '--untracked-files=all',
    '--',
    '.',
    ':(exclude)devrules',
    ':(exclude)docs/testflight',
    ':(exclude)docs/app-store/releases',
  ]);
  if (dirty.length) throw new Error(`Release-relevant paths must be committed:\n- ${dirty.join('\n- ')}`);
}

export async function collectMaterialEvidence(repo, references) {
  const evidence = [];
  for (const reference of references ?? []) {
    if (/^https?:\/\//.test(reference)) {
      evidence.push({ reference, kind: 'url-reference', sha256: sha256(Buffer.from(reference)) });
      continue;
    }
    const resolved = await resolveTestFlightRepoPath(repo, reference, {
      label: 'release material',
      mustExist: true,
      file: true,
    });
    evidence.push({
      reference: resolved.normalized,
      kind: 'repository-file',
      sha256: sha256(await fs.readFile(resolved.target)),
    });
  }
  return evidence;
}

export async function readJsonInput(inputPath) {
  if (!inputPath) throw new Error('--input <json> is required');
  return JSON.parse(await fs.readFile(path.resolve(inputPath), 'utf8'));
}

function gitLines(repo, args) {
  const output = execFileSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  }).trim();
  return output ? output.split('\n').filter(Boolean) : [];
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}
