#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readOutcomeArtifact } from './devrules-lib/intelligence-kernel/outcome-verification.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'outcome-credential-boundary-'));
const protectedPaths = [
  '.env', '.env.local', 'KeyFiles/review.p8', 'certs/review.p12',
  'certs/review.pfx', 'certs/review.pem', 'certs/review.key',
  'device.keychain-db', '.aws/credentials', '.ssh/id_ed25519',
];
const originalOpen = fs.open;
const opened = [];
try {
  for (const relative of [...protectedPaths, '.env.example', 'evidence/outcome.json']) {
    const target = path.join(root, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, 'owned dummy fixture, never a real credential');
  }
  const canonical = await fs.realpath(root);
  fs.open = async function(target, ...args) {
    opened.push(path.relative(canonical, String(target)));
    return originalOpen.call(this, target, ...args);
  };
  for (const relative of protectedPaths) {
    await assert.rejects(() => readOutcomeArtifact(root, `file:${relative}`),
      /credential|sensitive/, `${relative} must be rejected before opening`);
  }
  assert.deepEqual(opened, [], 'credential references must never reach fs.open');
  assert.ok((await readOutcomeArtifact(root, 'file:.env.example')).bytes.length);
  assert.ok((await readOutcomeArtifact(root, 'file:evidence/outcome.json')).bytes.length);
  assert.deepEqual(opened.map((value) => value.replaceAll('\\', '/')), ['.env.example', 'evidence/outcome.json']);
  console.log('outcome credential boundary: 10 protected paths never opened; safe examples and ordinary evidence remain readable PASS');
} finally {
  fs.open = originalOpen;
  await fs.rm(root, { recursive: true, force: true });
}
