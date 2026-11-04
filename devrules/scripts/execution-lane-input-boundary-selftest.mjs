#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { emptyExecutionLaneRegistry, planExecutionLaneMutation, readExecutionLaneRegistry, runExecutionLaneCommand } from './devrules-lib/execution-lane-registry.mjs';
import { validExecutionLaneRegistry } from './devrules-lib/execution-lane-storage.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-lane-input-'));
const filePath = path.join(root, 'lanes.json');
const priorityFile = path.join(root, 'missing-priority.json');
const input = { lane: 'fixture', projectId: 'project', taskId: 'task', attemptKey: 'first', capacity: 1 };
const now = new Date('2026-09-20T00:00:00.000Z');
const invalid = [
  ...[1, -1, 2.5, NaN, Infinity, 'NaN', '2.5', Number.MAX_SAFE_INTEGER + 1].map((waiterPid) => ({ waiterPid, waiterExecutable: process.execPath })),
  { waiterProcessGroupId: NaN },
  { waitMode: 'misspelled' }, { waitMode: 'LOCAL' }, { waitMode: {} },
];
try {
  const registry = emptyExecutionLaneRegistry();
  const original = `${JSON.stringify(registry)}\n`;
  for (const fields of invalid) {
    assert.throws(() => planExecutionLaneMutation(registry, 'lane-claim', { ...input, ...fields }, now), /waiterPid|waiterProcessGroupId|waitMode/);
    assert.equal(JSON.stringify(registry), original.trim(), 'pure planner must preserve input');
    for (const existing of [false, true]) {
      if (existing) await fs.writeFile(filePath, original);
      else await fs.rm(filePath, { force: true });
      for (const apply of [false, true]) {
        const result = await runExecutionLaneCommand({ command: 'lane-claim', filePath, priorityFile, apply, now, ...input, ...fields });
        assert.equal(result.status, 'fail');
        assert.equal(result.applied, false);
        assert.equal(result.startAllowed, false);
        if (existing) assert.equal(await fs.readFile(filePath, 'utf8'), original);
        else await assert.rejects(fs.access(filePath), { code: 'ENOENT' });
      }
    }
  }
  for (const fields of [{}, { waiterPid: 0 }, { waiterPid: 2, waiterExecutable: process.execPath, waitMode: 'local' }, { waiterPid: '2', waiterExecutable: process.execPath, waitMode: 'dispatch' }]) {
    await fs.writeFile(filePath, original);
    const planned = planExecutionLaneMutation(registry, 'lane-claim', { ...input, ...fields }, now);
    assert.equal(validExecutionLaneRegistry(planned.registry), true);
    const result = await runExecutionLaneCommand({ command: 'lane-claim', apply: true, filePath, priorityFile, now, ...input, ...fields });
    assert.equal(result.startAllowed, true);
    assert.equal(result.applied, true);
    const readback = await readExecutionLaneRegistry({ filePath });
    assert.equal(readback.available, true);
    assert.equal(readback.registry.entries.length, 1);
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
console.log('execution lane input boundary selftest: PASS (12 invalid inputs; pure, missing/existing, dry-run/apply; 4 valid round trips)');
