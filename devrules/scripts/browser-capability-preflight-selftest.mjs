#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { grantAuthorizationReceipt } from '../hooks/authorization-receipt-core.mjs';
import {
  browserCapabilityPreflightStatus,
  consumeBrowserCapabilityPreflight,
  initializeBrowserCapabilityPreflight,
  observeBrowserCapabilityPreflight,
} from '../hooks/browser-capability-preflight.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-browser-preflight-'));
const repo = path.join(root, 'repo');
const dataRoot = path.join(root, 'preflight-private');
const authorizationDataRoot = path.join(root, 'authorization-private');
const now = Date.parse('2026-08-18T06:00:00.000Z');
const request = {
  targetType: 'provider-account',
  targetRef: 'apple-account-primary',
  environment: 'provider',
  action: 'browser.exact-profile-fallback',
  boundaries: ['external'],
};

try {
  await fs.mkdir(repo);
  const initialized = await initializeBrowserCapabilityPreflight({
    operationRef: 'apple-api-key-one-time-download',
    capability: 'persisted-secret-download',
    targetType: 'provider-account',
    targetRef: 'apple-account-primary',
    environment: 'provider',
    custodyDestinationRef: 'credential-store:apple-api-key',
  }, { repo, dataRoot, now, apply: true });
  assert.equal(initialized.status, 'initialized');
  const id = initialized.preflight.operationId;
  const early = await consumeBrowserCapabilityPreflight('credential.create:key-1', {
    repo, dataRoot, operationId: id, now, apply: true,
  });
  assert.equal(early.status, 'blocked');
  assert.equal(early.reason, 'capability-preflight-not-ready');

  const failed = await observeBrowserCapabilityPreflight({
    event: 'probe-failed', lane: 'in-app-browser', failureClass: 'capability-gap',
  }, { repo, dataRoot, operationId: id, now, apply: true });
  assert.equal(failed.status, 'fallback-required');
  const retry = await observeBrowserCapabilityPreflight({
    event: 'probe-failed', lane: 'in-app-browser', failureClass: 'capability-gap',
  }, { repo, dataRoot, operationId: id, now, apply: true });
  assert.equal(retry.status, 'unchanged-retry-blocked');

  const noAuthority = await observeBrowserCapabilityPreflight({
    event: 'select-fallback', lane: 'exact-profile-chrome', authorizationRequest: request,
  }, { repo, dataRoot, authorizationDataRoot, operationId: id, now, apply: true });
  assert.equal(noAuthority.status, 'fresh-authority-required');
  assert.equal(noAuthority.reason, 'no-receipt');

  const wrongScope = await observeBrowserCapabilityPreflight({
    event: 'select-fallback', lane: 'exact-profile-chrome', authorizationRequest: {
      ...request, targetRef: 'apple-account-secondary',
    },
  }, { repo, dataRoot, authorizationDataRoot, operationId: id, now, apply: true });
  assert.equal(wrongScope.status, 'fresh-authority-required');
  assert.equal(wrongScope.reason, 'fallback-scope-mismatch');

  const authorization = await grantAuthorizationReceipt({
    issuedAt: '2026-08-18T05:00:00.000Z',
    expiresAt: '2026-08-18T07:00:00.000Z',
    source: 'user-explicit',
    scope: {
      targetType: request.targetType,
      targetRef: request.targetRef,
      environment: request.environment,
      actions: [request.action],
    },
    boundaries: request.boundaries,
  }, { repo, dataRoot: authorizationDataRoot, apply: true });
  const selected = await observeBrowserCapabilityPreflight({
    event: 'select-fallback', lane: 'exact-profile-chrome', authorizationRequest: request,
  }, { repo, dataRoot, authorizationDataRoot, operationId: id, now, apply: true });
  assert.equal(selected.status, 'fallback-selected');
  assert.equal(selected.preflight.authorizationReceiptId, authorization.receipt.receiptId);

  const missingPath = await observeBrowserCapabilityPreflight({
    event: 'probe-succeeded', lane: 'exact-profile-chrome', adapterRef: 'adapter:download-v1',
  }, { repo, dataRoot, operationId: id, now, apply: true });
  assert.equal(missingPath.status, 'blocked');
  assert.equal(missingPath.reason, 'persisted-path-proof-required');
  const ready = await observeBrowserCapabilityPreflight({
    event: 'probe-succeeded',
    lane: 'exact-profile-chrome',
    adapterRef: 'adapter:download-v1',
    persistedArtifactRef: 'artifact:persisted-download-probe',
  }, { repo, dataRoot, operationId: id, now, apply: true });
  assert.equal(ready.status, 'ready');
  assert.equal(ready.preflight.state, 'ready');

  const consumed = await consumeBrowserCapabilityPreflight('credential.create:key-1', {
    repo, dataRoot, operationId: id, now, apply: true,
  });
  assert.equal(consumed.status, 'consumed');
  const duplicate = await consumeBrowserCapabilityPreflight('credential.create:key-1', {
    repo, dataRoot, operationId: id, now, apply: true,
  });
  assert.equal(duplicate.status, 'duplicate-blocked');
  const reloaded = await browserCapabilityPreflightStatus({ repo, dataRoot, operationId: id });
  assert.equal(reloaded.preflight.state, 'consumed');
  assert.equal(reloaded.preflight.history.filter(({ event }) => event === 'consume').length, 1);
  assert.doesNotMatch(JSON.stringify(reloaded), new RegExp(repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  const routeFailure = await initializeBrowserCapabilityPreflight({
    operationRef: 'route-failure-probe',
    capability: 'persisted-secret-download',
    targetType: 'provider-account',
    targetRef: 'apple-account-primary',
    environment: 'provider',
    custodyDestinationRef: 'credential-store:apple-api-key',
  }, { repo, dataRoot, now, apply: true });
  const blocked = await observeBrowserCapabilityPreflight({
    event: 'probe-failed', lane: 'in-app-browser', failureClass: 'route-failure',
  }, { repo, dataRoot, operationId: routeFailure.preflight.operationId, now, apply: true });
  assert.equal(blocked.preflight.state, 'blocked');
  const blockedRetry = await observeBrowserCapabilityPreflight({
    event: 'probe-failed', lane: 'in-app-browser', failureClass: 'route-failure',
  }, { repo, dataRoot, operationId: routeFailure.preflight.operationId, now, apply: true });
  assert.equal(blockedRetry.status, 'unchanged-retry-blocked');
  await assert.rejects(
    () => initializeBrowserCapabilityPreflight({
      operationRef: 'unsafe', capability: 'persisted-secret-download', targetType: 'provider-account',
      targetRef: 'apple-account-primary', environment: 'provider', custodyDestinationRef: '/tmp/private.p8',
    }, { repo, dataRoot }),
    /privacy-safe stable reference/,
  );
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('browser capability preflight selftest: PASS');
