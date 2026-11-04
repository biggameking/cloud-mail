#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  authorizationReceiptStatus,
  checkAuthorizationReceipts,
  formatAuthorizationContext,
  grantAuthorizationReceipt,
  revokeAuthorizationReceipt,
} from '../hooks/authorization-receipt-core.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-authorization-receipt-'));
const repo = path.join(root, 'repo');
const dataRoot = path.join(root, 'private');
const now = Date.parse('2026-08-18T01:00:00.000Z');
const grant = {
  issuedAt: '2026-08-18T00:00:00.000Z',
  expiresAt: '2026-08-18T02:00:00.000Z',
  source: 'user-explicit',
  scope: {
    targetType: 'project',
    targetRef: 'current-project',
    environment: 'provider',
    actions: ['browser.navigate', 'browser.exact-profile-fallback'],
  },
  boundaries: ['external'],
};

try {
  await fs.mkdir(repo);
  const dry = await grantAuthorizationReceipt(grant, { repo, dataRoot });
  assert.equal(dry.status, 'dry-run');
  await assert.rejects(fs.access(dataRoot));
  const recorded = await grantAuthorizationReceipt(grant, { repo, dataRoot, apply: true });
  assert.equal(recorded.status, 'granted');
  assert.doesNotMatch(JSON.stringify(recorded), new RegExp(repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(JSON.stringify(recorded), /全部授权|raw prompt|secret/i);
  const file = path.join(dataRoot, recorded.receipt.repoRef, `${recorded.receipt.receiptId}.json`);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
    assert.equal((await fs.stat(path.dirname(file))).mode & 0o777, 0o700);
  }
  assert.equal((await checkAuthorizationReceipts({
    targetType: 'project', targetRef: 'current-project', environment: 'provider',
    action: 'browser.navigate', boundaries: ['external'],
  }, { repo, dataRoot, now })).status, 'authorized');
  assert.equal((await checkAuthorizationReceipts({
    targetType: 'project', targetRef: 'different-project', environment: 'provider',
    action: 'browser.navigate', boundaries: ['external'],
  }, { repo, dataRoot, now })).reason, 'target-changed');
  assert.equal((await checkAuthorizationReceipts({
    targetType: 'project', targetRef: 'current-project', environment: 'production',
    action: 'browser.navigate', boundaries: ['external'],
  }, { repo, dataRoot, now })).reason, 'environment-changed');
  assert.equal((await checkAuthorizationReceipts({
    targetType: 'project', targetRef: 'current-project', environment: 'provider',
    action: 'credential.create', boundaries: ['credential'],
  }, { repo, dataRoot, now })).reason, 'action-changed');
  assert.equal((await checkAuthorizationReceipts({
    targetType: 'project', targetRef: 'current-project', environment: 'provider',
    action: 'browser.navigate', boundaries: ['credential'],
  }, { repo, dataRoot, now })).reason, 'boundary-expanded');
  assert.equal((await checkAuthorizationReceipts({
    targetType: 'project', targetRef: 'current-project', environment: 'provider',
    action: 'browser.navigate', boundaries: ['external'],
  }, { repo, dataRoot, now: Date.parse('2026-08-18T03:00:00.000Z') })).reason, 'expired');
  const status = await authorizationReceiptStatus({ repo, dataRoot, now });
  assert.equal(status.counts.active, 1);
  assert.match(formatAuthorizationContext(status), /browser\.exact-profile-fallback/);
  assert.doesNotMatch(formatAuthorizationContext(status), new RegExp(repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const revoked = await revokeAuthorizationReceipt(recorded.receipt.receiptId, { repo, dataRoot, now, apply: true });
  assert.equal(revoked.status, 'revoked');
  assert.equal((await checkAuthorizationReceipts({
    targetType: 'project', targetRef: 'current-project', environment: 'provider',
    action: 'browser.navigate', boundaries: ['external'],
  }, { repo, dataRoot, now })).reason, 'revoked');
  await assert.rejects(
    () => grantAuthorizationReceipt({ ...grant, rawPrompt: '全部授权给你' }, { repo, dataRoot }),
    /unsupported fields: rawPrompt/,
  );
  await assert.rejects(
    () => grantAuthorizationReceipt({ ...grant, scope: { ...grant.scope, targetRef: '/private/account/path' } }, { repo, dataRoot }),
    /privacy-safe stable reference/,
  );
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('authorization receipt selftest: PASS');
