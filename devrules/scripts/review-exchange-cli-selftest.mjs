#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(templateRoot, 'scripts', 'devrules.mjs');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-review-cli-'));
try {
  const repo = path.join(temp, 'repo');
  const state = path.join(temp, 'state');
  const first = path.join(temp, 'plan-v1.md');
  const second = path.join(temp, 'plan-v2.md');
  await fs.mkdir(repo, { recursive: true });
  await fs.writeFile(first, '# Plan\n\n1. Inspect\n2. Verify\n');
  await fs.writeFile(second, '# Plan\n\n1. Inspect\n2. Implement\n3. Verify negative cases\n');
  const run = async (...args) => {
    const { stdout } = await execFileAsync(process.execPath, [cli, 'review', ...args, '--json'], {
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  };
  const common = ['--repo', repo, '--data-root', state];
  const dry = await run('create', ...common, '--review', 'review-cli-001', '--input', first, '--title', 'CLI plan');
  assert.equal(dry.status, 'dry-run');
  assert.equal(await fs.stat(state).then(() => true).catch(() => false), false, 'dry-run list/create must not create device state');
  let result = await run('create', ...common, '--review', 'review-cli-001', '--input', first, '--title', 'CLI plan', '--apply');
  assert.equal(result.status, 'created');
  assert.equal(result.record.approvalPolicy.mode, 'agent-review');
  result = await run('request', ...common, '--review', 'review-cli-001', '--apply');
  assert.equal(result.record.status, 'review_requested');
  result = await run('annotate', ...common, '--review', 'review-cli-001', '--start-line', '4', '--end-line', '4', '--severity', 'error', '--comment', 'Add negative cases', '--apply');
  const annotationId = result.record.annotations[0].annotationId;
  await run('request-revision', ...common, '--review', 'review-cli-001', '--apply');
  result = await run('revise', ...common, '--review', 'review-cli-001', '--input', second, '--apply');
  assert.equal(result.record.diffs[0].before.digest, result.record.revisions[0].digest);
  assert.equal(result.record.diffs[0].after.digest, result.record.revisions[1].digest);
  assert.equal(result.record.annotations[0].anchorState.stale, true);
  await run('resolve', ...common, '--review', 'review-cli-001', '--annotation', annotationId, '--disposition', 'superseded', '--comment', 'Addressed', '--apply');
  await run('request', ...common, '--review', 'review-cli-001', '--apply');
  result = await run('accept', ...common, '--review', 'review-cli-001', '--apply');
  assert.equal(result.record.status, 'accepted');
  result = await run('handoff', ...common, '--review', 'review-cli-001', '--owner-kind', 'external-executor', '--owner-id', 'cli:executor', '--apply');
  const handoffDigest = result.record.handoff.digest;
  await assert.rejects(
    () => run('claim', ...common, '--review', 'review-cli-001', '--handoff-digest', 'sha256:wrong', '--owner-kind', 'external-executor', '--owner-id', 'cli:executor', '--apply'),
    /Command failed|exact digest-bound handoff/,
  );
  result = await run('claim', ...common, '--review', 'review-cli-001', '--handoff-digest', handoffDigest, '--owner-kind', 'external-executor', '--owner-id', 'cli:executor', '--apply');
  assert.equal(result.record.status, 'executing');
  assert.equal((await run('recover', ...common, '--review', 'review-cli-001')).recovery.state, 'pending');
  await run('close', ...common, '--review', 'review-cli-001', '--apply');
  assert.equal((await run('recover', ...common, '--review', 'review-cli-001')).recovery.state, 'completed');
  assert.equal((await run('list', ...common)).records.length, 1);

  const help = await execFileAsync(process.execPath, [cli, 'review', '--help'], { encoding: 'utf8' });
  assert.match(help.stdout, /devrules review/);
  console.log('review exchange CLI selftest: PASS');
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
