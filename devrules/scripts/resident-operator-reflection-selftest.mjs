#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { emptyResidentState, residentPaths } from './devrules-lib/resident/contract.mjs';
import { reflectionDue, runResidentReflection } from './devrules-lib/resident/reflect.mjs';
import { loadResidentState, saveResidentState } from './devrules-lib/resident/store.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-reflection-selftest-')));
const paths = residentPaths({ homeDir: path.join(root, 'home'), dataRoot: path.join(root, 'data'), configRoot: path.join(root, 'config') });
await fs.mkdir(path.dirname(paths.logPath), { recursive: true });
const today = new Date().toISOString().slice(0, 10);

// A log that is ahead of the state, a spinning repository and a stale lock.
await fs.writeFile(paths.logPath, `${[
  { ts: `${today}T05:00:00.000Z`, action: 'mission', status: 'completed', repo: 'alpha', summary: '做了什么：完成一步。' },
  { ts: `${today}T05:20:00.000Z`, action: 'mission', status: 'completed', repo: 'alpha', summary: '做了什么：又一步。' },
  { ts: `${today}T05:30:00.000Z`, action: 'mission', status: 'completed', repo: 'beta', summary: '判断：agent 侧无可推进项，停在决策等待点。' },
].map((row) => JSON.stringify(row)).join('\n')}\n`);
const seeded = emptyResidentState(new Date());
seeded.missions = {
  alpha: { day: today, runs: 1, lastRunAt: `${today}T05:00:00.000Z`, lastStatus: 'completed', lastSummary: '做了什么：完成一步。' },
  beta: { day: today, runs: 1, lastRunAt: `${today}T05:30:00.000Z`, lastStatus: 'completed', lastSummary: '判断：agent 侧无可推进项，停在决策等待点。' },
};
await saveResidentState(paths, seeded);
await fs.writeFile(`${paths.statePath}.lock`, 'stale\n');
const past = new Date(Date.now() - 45 * 60_000);
await fs.utimes(`${paths.statePath}.lock`, past, past);

// -- due, repairs and a note ----------------------------------------------------
assert.equal(reflectionDue({ reflection: { at: '' } }), true);
assert.equal(reflectionDue({ reflection: { at: new Date().toISOString() } }), false, 'once a day is enough');

const { state } = await loadResidentState(paths);
const reflection = await runResidentReflection({ paths, state, apply: true });
assert.ok(reflection.findings.some((finding) => finding.includes('运行台账落后')), JSON.stringify(reflection.findings));
assert.ok(reflection.findings.some((finding) => finding.includes('空转仓库')), JSON.stringify(reflection.findings));
assert.ok(reflection.findings.some((finding) => finding.includes('过期')), JSON.stringify(reflection.findings));

const record = (await loadResidentState(paths)).state;
assert.equal(record.missions.alpha.runs, 2, 'the run counter is reconciled from the log');
assert.equal(record.missions.alpha.lastRunAt, `${today}T05:20:00.000Z`);
assert.equal(record.missions.beta.lastOutcome, 'no-progress', 'a spinning repository is recognised');
assert.ok(Date.parse(record.missions.beta.holdUntil) > Date.now(), 'and put on a hold');
assert.ok(record.reflection.at, 'the reflection leaves a note');
assert.ok(record.reflection.actions.includes('reconcile-runs') && record.reflection.actions.includes('hold-no-progress') && record.reflection.actions.includes('clear-stale-lock'));
assert.equal(await fs.stat(`${paths.statePath}.lock`).then(() => true, () => false), false, 'the stale lock is gone');

// -- a clean device reports nothing and still records the pass ------------------
const second = await runResidentReflection({ paths, state: record, apply: true });
assert.deepEqual(second.findings, [], JSON.stringify(second.findings));
assert.equal(second.actions.length, 0);

await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-reflection-selftest: pass');
