import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runGit } from './git-repository.mjs';
import { runSelftests } from './selftest-runner.mjs';

// Behavior evidence for a release candidate: a curated, bounded set of
// selftests over host hooks, template convergence, routing and the Skills
// channel, plus every selftest affected by the changes since the previous
// release tag, run against the exact committed candidate in a disposable
// worktree so uncommitted parallel work cannot pass or fail it. The curated
// set alone let v5.88.0 ship with two failing selftests outside it.
export const RELEASE_SMOKE_PATH = path.join('registry', 'release-smoke.json');

export function validateReleaseSmoke(value) {
  if (!value || value.schemaVersion !== 1) throw new Error('release smoke registry schemaVersion must be 1');
  const tests = value.tests;
  if (!Array.isArray(tests) || tests.length === 0 || tests.length > 40) throw new Error('release smoke must list 1-40 tests');
  for (const file of tests) {
    if (typeof file !== 'string' || !/^scripts\/[a-z0-9-]+-selftest\.mjs$/.test(file)) {
      throw new Error(`release smoke test must be scripts/<name>-selftest.mjs: ${file}`);
    }
  }
  if (new Set(tests).size !== tests.length) throw new Error('release smoke tests must be unique');
  const timeoutMs = value.timeoutMs === undefined ? 300_000 : Number(value.timeoutMs);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 10_000 || timeoutMs > 900_000) {
    throw new Error('release smoke timeoutMs must be 10000-900000');
  }
  return { tests: [...tests], timeoutMs };
}

const tail = (text) => String(text || '').trim().split('\n').slice(-6).join('\n');

// The previous release is the newest annotated version tag reachable from the
// candidate's first parent, so a candidate that is itself tagged still compares
// against the release before it. No tag means there is no release delta yet.
async function affectedSincePreviousRelease(tree, options) {
  const described = await runGit(tree, ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', 'HEAD^'], { allowFailure: true });
  if (!described.ok || !described.stdout) return { baseTag: '', files: [] };
  const baseTag = described.stdout.trim();
  const diff = await runGit(tree, ['diff', '--name-only', baseTag, 'HEAD'], { allowFailure: true });
  if (!diff.ok) throw new Error(`could not diff the candidate against ${baseTag}: ${diff.stderr}`);
  const changedFiles = diff.stdout.split('\n').map((line) => line.trim()).filter(Boolean);
  if (!changedFiles.length) return { baseTag, files: [] };
  const listed = await (options.runSelftests || runSelftests)({ root: tree, scope: 'source', changedFiles, list: true });
  return { baseTag, files: (listed.tests || []).map((test) => test.file || test) };
}

export async function runReleaseSmoke(sourceRoot, options = {}) {
  const head = await runGit(sourceRoot, ['rev-parse', 'HEAD'], { allowFailure: true });
  if (!head.ok) return { status: 'fail', reason: 'release candidate HEAD could not be read' };
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-release-smoke-'));
  const tree = path.join(temp, 'candidate');
  const added = await runGit(sourceRoot, ['worktree', 'add', '--detach', '--quiet', tree, head.stdout], { allowFailure: true });
  if (!added.ok) {
    await fs.rm(temp, { recursive: true, force: true });
    return { status: 'fail', commit: head.stdout, reason: `candidate worktree failed: ${added.stderr}` };
  }
  try {
    // The committed candidate declares its own smoke set.
    let declared;
    try {
      declared = validateReleaseSmoke(JSON.parse(await fs.readFile(path.join(tree, RELEASE_SMOKE_PATH), 'utf8')));
    } catch (error) {
      if (error?.code === 'ENOENT') return { status: 'not-declared', commit: head.stdout };
      return { status: 'fail', commit: head.stdout, reason: `release smoke registry is invalid: ${error.message}` };
    }
    const affected = options.affected === false
      ? { baseTag: '', files: [] }
      : await affectedSincePreviousRelease(tree, options);
    const files = [...new Set([...declared.tests, ...affected.files])].sort();
    const run = await (options.runSelftests || runSelftests)({
      root: tree, scope: 'source', files,
      concurrency: options.concurrency ?? 4, timeoutMs: declared.timeoutMs,
    });
    const failed = (run.tests || []).filter((test) => test.status !== 'pass')
      .map((test) => ({ file: test.file, status: test.status, output: tail(test.output) }));
    return {
      status: run.status === 'pass' && failed.length === 0 ? 'pass' : 'fail',
      commit: head.stdout,
      summary: run.summary,
      declaredCount: declared.tests.length,
      affectedSince: affected.baseTag,
      affectedCount: affected.files.length,
      failed,
    };
  } catch (error) {
    return { status: 'fail', commit: head.stdout, reason: error.message };
  } finally {
    await runGit(sourceRoot, ['worktree', 'remove', '--force', tree], { allowFailure: true });
    await runGit(sourceRoot, ['worktree', 'prune'], { allowFailure: true });
    await fs.rm(temp, { recursive: true, force: true });
  }
}
