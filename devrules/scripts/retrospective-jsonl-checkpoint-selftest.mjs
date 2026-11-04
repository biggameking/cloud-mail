#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { parseJsonl } from './devrules-lib/retrospective-sources.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-jsonl-checkpoint-'));
const file = path.join(root, 'events.jsonl');
try {
  const first = `${JSON.stringify({ id: 1 })}\n${JSON.stringify({ id: 2 })}\n`;
  await fs.writeFile(file, `${first}{"id":`, 'utf8');
  const initial = [];
  const parsed = await parseJsonl(file, (record) => initial.push(record));
  assert.deepEqual(initial.map(({ id }) => id), [1, 2]);
  assert.equal(parsed.checkpointOffset, Buffer.byteLength(first));

  await fs.appendFile(file, '3}\n', 'utf8');
  const appended = [];
  const delta = await parseJsonl(file, (record, index) => appended.push({ record, index }), {
    startOffset: parsed.checkpointOffset,
    startRecordIndex: parsed.recordCount,
  });
  assert.deepEqual(appended, [{ record: { id: 3 }, index: 2 }]);
  assert.equal(delta.bytesRead, Buffer.byteLength('{"id":3}\n'));
  assert.equal(delta.checkpointOffset, (await fs.stat(file)).size);
  assert(delta.bytesRead < (await fs.stat(file)).size, 'the unchanged prefix must not be reread');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('retrospective JSONL checkpoint selftest: PASS');
