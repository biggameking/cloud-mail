#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { normalizeAcquisitionReceipt } from './devrules-lib/external-acquisition-receipt.mjs';

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'scripts', 'external-acquisition-receipt.mjs');
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-acquisition-receipt-'));

function fixture(overrides = {}) {
  return {
    schemaVersion: 1,
    channel: 'github',
    provider: 'agent-reach',
    candidateBackends: ['GitHub CLI', 'GitHub API'],
    activeBackend: 'GitHub CLI',
    probeStatus: 'available',
    authBoundary: 'public',
    readOnly: true,
    fallbackUsed: false,
    limitations: [],
    retrievedAt: '2026-08-03T08:00:00.000Z',
    canonicalUrl: 'https://github.com/openai/codex',
    contentHash: `sha256:${'a'.repeat(64)}`,
    probe: {
      executed: true,
      method: 'doctor',
      checkedAt: '2026-08-03T08:00:00.000Z',
      evidenceRef: 'doctor-github-2026w32',
    },
    ...overrides,
  };
}

function unavailableFixture(overrides = {}) {
  return fixture({
    activeBackend: null,
    probeStatus: 'unavailable',
    authBoundary: 'none',
    fallbackUsed: false,
    limitations: ['No configured read-only backend responded to the bounded probe.'],
    canonicalUrl: null,
    contentHash: null,
    probe: {
      executed: false,
      method: 'doctor',
      checkedAt: '2026-08-03T08:00:00.000Z',
      evidenceRef: 'doctor-github-unavailable-2026w32',
    },
    ...overrides,
  });
}

try {
  const receipt = normalizeAcquisitionReceipt(fixture());
  assert.deepEqual(receipt, normalizeAcquisitionReceipt(fixture()), 'same input must be deterministic');
  assert.equal(receipt.recordType, 'external-acquisition-receipt');
  assert.match(receipt.receiptId, /^acquisition-[a-f0-9]{20}$/);
  assert.match(receipt.fingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.equal(receipt.probe.executed, true);
  assert.equal(receipt.readOnly, true);

  const fallback = normalizeAcquisitionReceipt(fixture({
    activeBackend: 'GitHub API',
    fallbackUsed: true,
    probeStatus: 'partial',
    limitations: ['Primary backend was unavailable; fallback omits authenticated-only metadata.'],
  }));
  assert.equal(fallback.activeBackend, 'GitHub API');
  assert.equal(fallback.fallbackUsed, true);

  const authRequired = normalizeAcquisitionReceipt(unavailableFixture({
    probeStatus: 'auth-required',
    authBoundary: 'explicit-user-auth',
    limitations: ['The selected channel requires explicit user authentication.'],
  }));
  assert.equal(authRequired.activeBackend, null);
  assert.equal(authRequired.authBoundary, 'explicit-user-auth');

  const rateLimited = normalizeAcquisitionReceipt(fixture({
    probeStatus: 'rate-limited',
    limitations: ['The active public endpoint reported a rate limit during the bounded probe.'],
    canonicalUrl: null,
    contentHash: null,
  }));
  assert.equal(rateLimited.probe.executed, true);

  assert.throws(() => normalizeAcquisitionReceipt(fixture({ readOnly: false })), /readOnly=true/);
  assert.throws(() => normalizeAcquisitionReceipt(fixture({ unknown: true })), /unsupported field/);
  assert.throws(() => normalizeAcquisitionReceipt(fixture({
    activeBackend: null,
  })), /available requires activeBackend/);
  assert.throws(() => normalizeAcquisitionReceipt(fixture({
    probe: { ...fixture().probe, executed: false },
  })), /requires a real executed probe/);
  assert.throws(() => normalizeAcquisitionReceipt(fixture({
    activeBackend: 'GitHub API',
    fallbackUsed: false,
  })), /non-primary activeBackend/);
  assert.throws(() => normalizeAcquisitionReceipt(fixture({
    activeBackend: 'GitHub CLI',
    fallbackUsed: true,
  })), /non-primary activeBackend/);
  assert.throws(() => normalizeAcquisitionReceipt(fixture({
    probeStatus: 'partial',
    limitations: [],
  })), /requires at least one limitation/);
  assert.throws(() => normalizeAcquisitionReceipt(fixture({
    canonicalUrl: 'https://user:pass@example.com/path',
  })), /must not contain credentials/);
  assert.throws(() => normalizeAcquisitionReceipt(fixture({
    canonicalUrl: 'https://example.com/path?token=redacted',
  })), /query parameters/);
  assert.throws(() => normalizeAcquisitionReceipt(fixture({
    canonicalUrl: null,
  })), /contentHash requires canonicalUrl/);
  assert.throws(() => normalizeAcquisitionReceipt(fixture({
    contentHash: 'sha256:not-a-valid-hash',
  })), /must contain 71-71 characters|must use sha256/);
  assert.throws(() => normalizeAcquisitionReceipt(fixture({
    limitations: ['Use Bearer abcdefghijklmnopqrstuvwxyz for the acquisition call.'],
  })), /privacy gate rejected/);

  const input = path.join(tempRoot, 'receipt-input.json');
  const output = path.join(tempRoot, 'receipt.json');
  await fs.writeFile(input, `${JSON.stringify(fixture(), null, 2)}\n`, 'utf8');
  const dryRun = JSON.parse((await run(process.execPath, [
    cli,
    '--repo', tempRoot,
    '--input', 'receipt-input.json',
    '--out', 'receipt.json',
    '--json',
  ])).stdout);
  assert.equal(dryRun.status, 'dry-run');
  await assert.rejects(fs.access(output), /ENOENT/, 'dry-run must not create output');

  const applied = JSON.parse((await run(process.execPath, [
    cli,
    '--repo', tempRoot,
    '--input', 'receipt-input.json',
    '--out', 'receipt.json',
    '--apply',
    '--json',
  ])).stdout);
  assert.equal(applied.status, 'written');
  assert.deepEqual(JSON.parse(await fs.readFile(output, 'utf8')), receipt);

  const current = JSON.parse((await run(process.execPath, [
    cli,
    '--repo', tempRoot,
    '--input', 'receipt-input.json',
    '--out', 'receipt.json',
    '--apply',
    '--json',
  ])).stdout);
  assert.equal(current.status, 'current', 'idempotent reapply must not rewrite');

  await fs.writeFile(input, `${JSON.stringify(unavailableFixture(), null, 2)}\n`, 'utf8');
  await assert.rejects(
    run(process.execPath, [cli, '--repo', tempRoot, '--input', 'receipt-input.json', '--out', 'receipt.json', '--apply', '--json']),
    /output exists with different content/,
  );
  await assert.rejects(
    run(process.execPath, [cli, '--repo', tempRoot, '--input', 'receipt-input.json', '--out', '../escape.json', '--json']),
    /must stay inside the repository/,
  );

  const schema = JSON.parse(await fs.readFile(path.join(
    root,
    'templates',
    'devrules',
    'external-acquisition-receipt.schema.json',
  ), 'utf8'));
  assert.equal(schema.properties.readOnly.const, true);
  assert.equal(schema.properties.probe.additionalProperties, false);
  assert.equal(schema.additionalProperties, false);
  console.log('external acquisition receipt selftest: PASS');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
