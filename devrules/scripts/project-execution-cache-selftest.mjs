#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  checkProjectExecutionCache,
  computeProjectExecutionFingerprint,
  recordProjectExecutionCache,
  resolveProjectDirectoryContract,
} from './devrules-lib/project-directory-contract.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-execution-cache-'));
try {
  await fs.mkdir(path.join(root, 'src'));
  await fs.writeFile(path.join(root, 'src/a.txt'), 'first');
  await fs.writeFile(path.join(root, 'src/b.txt'), 'second');
  const contract = await resolveProjectDirectoryContract(root);
  const options = { contract, inputs: ['src'], maxFiles: 2 };
  const first = await computeProjectExecutionFingerprint(root, options);
  assert.equal(first.files.length, 2, 'an exact file limit remains supported');
  await assert.rejects(
    computeProjectExecutionFingerprint(root, { ...options, maxFiles: 1 }),
    /fingerprint file limit exceeded/,
    'a truncated fingerprint must never certify unchanged inputs',
  );
  for (const maxFiles of [0, -1, 1.5, NaN, Infinity, 'invalid']) {
    await assert.rejects(computeProjectExecutionFingerprint(root, { ...options, maxFiles }), /maxFiles/);
  }
  await fs.writeFile(path.join(root, 'src/b.txt'), 'changed');
  const changed = await computeProjectExecutionFingerprint(root, options);
  assert.notEqual(changed.fingerprint, first.fingerprint);
  await assert.rejects(
    computeProjectExecutionFingerprint(root, { ...options, inputs: ['src/a.txt', 'src/b.txt'], maxFiles: 1 }),
    /fingerprint file limit exceeded/,
    'limits must also apply across separately declared inputs',
  );

  await fs.writeFile(path.join(root, 'result.json'), '{}');
  await fs.writeFile(path.join(root, 'extra.json'), '{}');
  await recordProjectExecutionCache(root, 'unit', {
    success: true, fingerprint: changed.fingerprint, outputs: ['result.json'],
  }, true);
  assert.equal((await checkProjectExecutionCache(root, 'unit', changed.fingerprint)).hit, true);
  assert.equal((await checkProjectExecutionCache(root, 'unit', changed.fingerprint, ['extra.json'])).hit, true);
  await fs.rm(path.join(root, 'result.json'));
  for (const outputs of [[], ['extra.json']]) {
    const missing = await checkProjectExecutionCache(root, 'unit', changed.fingerprint, outputs);
    assert.equal(missing.hit, false, 'callers cannot omit a missing output declared by the successful receipt');
    assert.ok(missing.outputs.some((output) => output.path === 'result.json' && !output.present));
  }
  assert.equal((await checkProjectExecutionCache(root, 'unit', first.fingerprint)).hit, false);
  const receipt = path.join(root, 'devrules/runtime/cache/executions/unit.json');
  const validRecord = JSON.parse(await fs.readFile(receipt, 'utf8'));
  for (const outputs of [null, false, {}, 'result.json']) {
    await fs.writeFile(receipt, JSON.stringify({ ...validRecord, outputs }));
    const malformed = await checkProjectExecutionCache(root, 'unit', changed.fingerprint);
    assert.equal(malformed.hit, false, 'malformed persisted outputs cannot erase the receipt requirements');
    assert.equal(malformed.reason, 'invalid-record');
  }
  console.log('project execution cache selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
