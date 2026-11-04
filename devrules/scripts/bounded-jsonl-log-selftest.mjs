#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { rotateBoundedJsonlLog } from './devrules-lib/bounded-jsonl-log.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bounded-jsonl-log-selftest-'));
try {
  const filePath = path.join(root, 'watchdog.jsonl');
  const records = Array.from({ length: 40 }, (_, index) => JSON.stringify({ index, payload: 'x'.repeat(20) }));
  await fs.writeFile(filePath, `${records.join('\n')}\n`);
  const result = await rotateBoundedJsonlLog(filePath, 256);
  assert.equal(result.rotated, true);
  assert.ok(result.retainedBytes <= 256);
  assert.equal(await fs.readFile(filePath, 'utf8'), '');
  const rotated = await fs.readFile(`${filePath}.1`, 'utf8');
  assert.doesNotThrow(() => rotated.trim().split('\n').map((line) => JSON.parse(line)));
  assert.match(rotated, /"index":39/);

  await fs.writeFile(filePath, '{"small":true}\n');
  const unchanged = await rotateBoundedJsonlLog(filePath, 256);
  assert.equal(unchanged.rotated, false);
  assert.equal(await fs.readFile(filePath, 'utf8'), '{"small":true}\n');
  process.stdout.write('bounded-jsonl-log-selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
