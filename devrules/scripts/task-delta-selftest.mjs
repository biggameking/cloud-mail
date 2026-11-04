#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'task-delta.mjs');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-task-delta-'));
const run = (command, args = []) => execFileSync(command, args, { cwd: temp, encoding: 'utf8' });
run('git', ['init', '-q']);
run('git', ['config', 'user.email', 'test@example.com']);
run('git', ['config', 'user.name', 'Test']);
await fs.mkdir(path.join(temp, 'src'));
await fs.writeFile(path.join(temp, 'src', 'one.js'), 'export const one = 1;\n');
run('git', ['add', '.']);
run('git', ['commit', '-qm', 'base']);
await fs.writeFile(path.join(temp, 'src', 'preexisting.js'), 'export const preexisting = 1;\n');
await fs.writeFile(path.join(temp, 'src', 'one.js'), 'export const one = 1; // user draft\n');
const dryRun = JSON.parse(run(process.execPath, [script, 'start', '--repo', temp, '--id', 'selftest', '--json']));
assert.equal(dryRun.applied, false, 'start without --apply must be a dry-run');
assert.deepEqual(dryRun.startingWorktree.observedPaths, ['src/one.js', 'src/preexisting.js']);
let dryRunWrote = true;
try {
  execFileSync(process.execPath, [script, 'status', '--repo', temp, '--json'], {
    cwd: temp,
    stdio: 'ignore',
  });
} catch {
  dryRunWrote = false;
}
assert.equal(dryRunWrote, false, 'dry-run start must not record a baseline');
run(process.execPath, [script, 'start', '--repo', temp, '--id', 'selftest', '--apply']);
const unchanged = JSON.parse(run(process.execPath, [script, 'status', '--repo', temp, '--json']));
assert.deepEqual(unchanged.ownership.taskChangedPaths, [], 'an unchanged dirty starting worktree is not assigned to the new task');
assert.deepEqual(unchanged.ownership.preexistingUnchangedPaths, ['src/one.js', 'src/preexisting.js']);
await fs.writeFile(path.join(temp, 'src', 'one.js'), 'export const one = 2;\n');
run('git', ['add', 'src/one.js']);
run('git', ['commit', '-qm', 'phase one']);
await fs.writeFile(path.join(temp, 'src', 'two.js'), 'export const two = 2;\n');

const report = JSON.parse(run(process.execPath, [script, 'audit', '--repo', temp, '--json']));
const trackedEntry = report.currentWorktree.entries.find(({ path: relative }) => relative === 'src/one.js');
assert.equal(trackedEntry.headOid, run('git', ['rev-parse', 'HEAD:src/one.js']).trim(), 'batched HEAD identity must preserve tracked blobs');
assert.deepEqual(report.verification.files, ['src/one.js', 'src/preexisting.js', 'src/two.js']);
assert.equal(report.verification.tier, 'focused');
assert.deepEqual(report.codeHealth.files, ['src/one.js', 'src/preexisting.js', 'src/two.js']);
assert.deepEqual(report.ownership.taskChangedPaths, ['src/one.js', 'src/two.js']);
assert.deepEqual(report.ownership.preexistingChangedPaths, ['src/one.js']);
assert.deepEqual(report.ownership.preexistingUnchangedPaths, ['src/preexisting.js']);
assert.deepEqual(report.ownership.newTaskPaths, ['src/two.js']);
const gitDir = run('git', ['rev-parse', '--path-format=absolute', '--git-dir']).trim();
await fs.writeFile(path.join(gitDir, 'devrules', 'task-baseline.json'), `${JSON.stringify({
  schemaVersion: 1,
  id: 'legacy-selftest',
  baseSha: report.baseSha,
  startedAt: report.startedAt,
}, null, 2)}\n`);
const legacy = JSON.parse(run(process.execPath, [script, 'status', '--repo', temp, '--json']));
assert.equal(legacy.ownership.status, 'legacy-unscoped');
assert.match(legacy.ownership.limitation, /cannot be distinguished/);

const legacyBytes = await fs.readFile(path.join(gitDir, 'devrules', 'task-baseline.json'));
run(process.execPath, [script, 'start', '--repo', temp, '--task', 'parallel-a', '--apply']);
run(process.execPath, [script, 'start', '--repo', temp, '--task', 'parallel-b', '--apply']);
run(process.execPath, [script, 'clear', '--repo', temp, '--task', 'parallel-a', '--apply']);
assert.deepEqual(await fs.readFile(path.join(gitDir, 'devrules', 'task-baseline.json')), legacyBytes);
assert.ok(await fs.stat(path.join(gitDir, 'devrules', 'task-baselines', 'parallel-b.json')));
assert.throws(() => run(process.execPath, [script, 'start', '--repo', temp, '--task', '../escape', '--apply']), /safe task identity/);

const bulk = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-task-delta-bulk-'));
const runBulk = (command, args = []) => execFileSync(command, args, {
  cwd: bulk,
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
});
runBulk('git', ['init', '-q']);
runBulk('git', ['config', 'user.email', 'test@example.com']);
runBulk('git', ['config', 'user.name', 'Test']);
await fs.mkdir(path.join(bulk, 'bulk'));
await Promise.all(Array.from({ length: 300 }, (_, index) => fs.writeFile(
  path.join(bulk, 'bulk', `${String(index).padStart(3, '0')}.txt`),
  `base ${index}\n`,
)));
runBulk('git', ['add', '.']);
runBulk('git', ['commit', '-qm', 'bulk base']);
await Promise.all(Array.from({ length: 300 }, (_, index) => fs.writeFile(
  path.join(bulk, 'bulk', `${String(index).padStart(3, '0')}.txt`),
  `changed ${index}\n`,
)));
const bulkStart = JSON.parse(runBulk(process.execPath, [script, 'start', '--repo', bulk, '--json']));
assert.equal(bulkStart.startingWorktree.entries.length, 300, 'identity batching must cover more than one batch');
assert.equal(bulkStart.startingWorktree.entries.every(({ headOid }) => headOid !== 'absent'), true, 'every batched tracked path keeps its HEAD identity');

const large = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-task-delta-large-'));
const runLarge = (command, args = []) => execFileSync(command, args, {
  cwd: large,
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
});
runLarge('git', ['init', '-q']);
runLarge('git', ['config', 'user.email', 'test@example.com']);
runLarge('git', ['config', 'user.name', 'Test']);
runLarge('git', ['commit', '--allow-empty', '-qm', 'large-list base']);
const largeDir = path.join(large, 'generated');
await fs.mkdir(largeDir);
for (let offset = 0; offset < 5000; offset += 500) {
  await Promise.all(Array.from({ length: 500 }, (_, batchIndex) => {
    const index = offset + batchIndex;
    const name = `untracked-${String(index).padStart(4, '0')}-${'x'.repeat(220)}.txt`;
    return fs.writeFile(path.join(largeDir, name), 'generated\n');
  }));
}
const largeStart = JSON.parse(runLarge(process.execPath, [script, 'start', '--repo', large, '--task', 'large-selftest', '--apply', '--json']));
assert.equal(largeStart.startingWorktree.observedPaths.length, 5000, 'streamed untracked path listing must exceed the default child-process buffer');
assert.equal(largeStart.startingWorktree.entries.length, 5000, 'every large untracked path must retain an identity');
const largeStatus = JSON.parse(runLarge(process.execPath, [script, 'status', '--repo', large, '--task', 'large-selftest', '--json']));
assert.equal(largeStatus.verification.files.length, 5000, 'status must read a verification plan larger than the default child-process buffer');
assert.equal(largeStatus.ownership.preexistingUnchangedPaths.length, 5000, 'large pre-existing worktree paths must remain unassigned to the new task');

await fs.rm(temp, { recursive: true, force: true });
await fs.rm(bulk, { recursive: true, force: true });
await fs.rm(large, { recursive: true, force: true });
console.log('task delta selftest: PASS');
