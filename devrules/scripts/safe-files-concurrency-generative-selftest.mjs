#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createSeededRandom } from './devrules-lib/generative-test-contract.mjs';
import { withFileLock } from './devrules-lib/safe-files.mjs';

const seed = process.env.DEVRULES_TEST_SEED || new Date().toISOString();
const random = createSeededRandom(seed);
const rounds = 3 + Math.floor(random() * 4);
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-lock-generative-'));

try {
  for (let round = 0; round < rounds; round += 1) {
    const lockPath = path.join(root, `round-${round}`, '.lock');
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let holderEntered = false;
    const holder = withFileLock(lockPath, async () => {
      holderEntered = true;
      await gate;
      return 'holder-complete';
    });
    for (let observation = 0; observation < 100 && !holderEntered; observation += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    assert(holderEntered, `lock holder must enter (seed=${seed}, round=${round})`);
    const contenderCount = 2 + Math.floor(random() * 7);
    const contenders = await Promise.allSettled(Array.from({ length: contenderCount }, () => (
      withFileLock(lockPath, async () => 'unexpected-contender')
    )));
    assert(
      contenders.every((result) => result.status === 'rejected' && /holds lock/.test(result.reason?.message || '')),
      `exactly one concurrent holder is allowed (seed=${seed}, round=${round})`,
    );
    release();
    assert.equal(await holder, 'holder-complete');
    assert.equal(await fs.stat(lockPath).then(() => true).catch(() => false), false);
    assert.equal(await withFileLock(lockPath, async () => 'next-owner'), 'next-owner');
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log(`safe files concurrency generative selftest: PASS (${rounds} rounds, seed=${seed})`);
