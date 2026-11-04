#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  authorizationReceiptStatus,
  checkAuthorizationReceipts,
  grantAuthorizationReceipt,
} from '../hooks/authorization-receipt-core.mjs';
import {
  consumeBrowserCapabilityPreflight,
  initializeBrowserCapabilityPreflight,
  observeBrowserCapabilityPreflight,
} from '../hooks/browser-capability-preflight.mjs';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { inspectTemplateDeployment } from '../hooks/template-deployment-integrity.mjs';
import { buildWorkflowActivationPlan } from '../hooks/workflow-activation-core.mjs';
import { workflowHostProfile } from '../hooks/workflow-host-adapters.mjs';
import {
  activeWorkflowSessionContext,
  bindWorkflowAuthorization,
  gateWorkflowSession,
  initializeWorkflowSession,
  observeWorkflowSession,
} from '../hooks/workflow-session-core.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-agent-harness-continuity-'));
const repo = path.join(root, 'repo');
const rules = path.join(repo, 'devrules');
const authorizationDataRoot = path.join(root, 'authorization');
const workflowDataRoot = path.join(root, 'workflow');
const preflightDataRoot = path.join(root, 'browser');
const now = Date.parse('2026-08-18T08:00:00.000Z');

try {
  await fs.mkdir(rules, { recursive: true });
  await fs.writeFile(path.join(rules, 'template.json'), `${JSON.stringify({
    schemaVersion: 1, templateId: 'fixture/devrules', version: '5.18.0', revision: 204,
  })}\n`);
  const deployment = await inspectTemplateDeployment(repo, { templateRoot });
  assert.equal(deployment.status, 'degraded');
  assert.equal(deployment.reason, 'project-template-version-behind-runtime');

  const routed = routeFractalContext(templateRoot, {
    prompt: 'App Store 审核拒绝后请分析 review 意见和 Resolution Center 的 Information Needed，修复并避免再次发生。',
  });
  const routeIds = routed.routes.map(({ id }) => id);
  for (const id of ['apple-app-store-launch', 'apple-app-review-risk-audit', 'apple-developer-api-automation']) {
    assert(routeIds.includes(id), `${id} missing from ${routeIds.join(', ')}`);
  }
  assert.equal(routed.receipt.assessment.status, 'direct');
  assert(!routeIds.includes('ui-design-standards'), `false-positive UI route in ${routeIds.join(', ')}`);
  const plan = buildWorkflowActivationPlan(routed.routes, {
    routingReceipt: routed.receipt,
    hostProfile: workflowHostProfile('codex'),
  });
  assert.equal(plan.host.guarantees.completionGate, true);
  // A static host profile is not session evidence; end-to-end needs an observed session.
  assert.equal(plan.host.guarantees.endToEndEnforced, false);
  assert.equal(plan.host.guarantees.enforcementLevel, 'registry-only');

  const session = await initializeWorkflowSession(plan, {
    repo, dataRoot: workflowDataRoot, sessionRef: 'long-running-review-task', now, apply: true,
  });
  const sessionId = session.session.sessionId;
  const request = {
    targetType: 'provider-account',
    targetRef: 'apple-account-primary',
    environment: 'provider',
    action: 'browser.exact-profile-fallback',
    boundaries: ['external'],
  };
  const granted = await grantAuthorizationReceipt({
    issuedAt: '2026-08-18T07:30:00.000Z',
    expiresAt: '2026-08-18T09:30:00.000Z',
    source: 'user-explicit',
    scope: {
      targetType: request.targetType,
      targetRef: request.targetRef,
      environment: request.environment,
      actions: [request.action],
    },
    boundaries: request.boundaries,
  }, { repo, dataRoot: authorizationDataRoot, apply: true });
  await bindWorkflowAuthorization(granted.receipt.receiptId, {
    repo, dataRoot: workflowDataRoot, sessionId, now, apply: true,
  });
  const firstAuthorization = await checkAuthorizationReceipts(request, { repo, dataRoot: authorizationDataRoot, now });
  const afterCompactionAuthorization = await checkAuthorizationReceipts(request, { repo, dataRoot: authorizationDataRoot, now });
  assert.equal(firstAuthorization.status, 'authorized');
  assert.equal(afterCompactionAuthorization.status, 'authorized');
  assert.equal(firstAuthorization.receiptId, afterCompactionAuthorization.receiptId);

  const preflight = await initializeBrowserCapabilityPreflight({
    operationRef: 'app-store-key-one-time-download',
    capability: 'persisted-secret-download',
    targetType: request.targetType,
    targetRef: request.targetRef,
    environment: request.environment,
    custodyDestinationRef: 'credential-store:apple-api-key',
  }, { repo, dataRoot: preflightDataRoot, now, apply: true });
  const operationId = preflight.preflight.operationId;
  assert.equal((await observeBrowserCapabilityPreflight({
    event: 'probe-failed', lane: 'in-app-browser', failureClass: 'capability-gap',
  }, { repo, dataRoot: preflightDataRoot, operationId, now, apply: true })).status, 'fallback-required');
  assert.equal((await observeBrowserCapabilityPreflight({
    event: 'select-fallback', lane: 'exact-profile-chrome', authorizationRequest: request,
  }, { repo, dataRoot: preflightDataRoot, authorizationDataRoot, operationId, now, apply: true })).status, 'fallback-selected');
  assert.equal((await observeBrowserCapabilityPreflight({
    event: 'probe-succeeded', lane: 'exact-profile-chrome',
    adapterRef: 'adapter:download-path-v1', persistedArtifactRef: 'artifact:download-probe-path',
  }, { repo, dataRoot: preflightDataRoot, operationId, now, apply: true })).status, 'ready');
  assert.equal((await consumeBrowserCapabilityPreflight('credential.create:key-once', {
    repo, dataRoot: preflightDataRoot, operationId, now, apply: true,
  })).status, 'consumed');
  assert.equal((await consumeBrowserCapabilityPreflight('credential.create:key-once', {
    repo, dataRoot: preflightDataRoot, operationId, now, apply: true,
  })).status, 'duplicate-blocked');

  const compactedContext = await activeWorkflowSessionContext({ repo, dataRoot: workflowDataRoot, sessionId });
  assert.equal(compactedContext.status, 'active');
  assert.match(compactedContext.context, new RegExp(granted.receipt.receiptId));
  assert.doesNotMatch(compactedContext.context, /App Store|Resolution Center|Information Needed/);
  assert.equal((await authorizationReceiptStatus({ repo, dataRoot: authorizationDataRoot, now })).counts.active, 1);

  const incomplete = await gateWorkflowSession({ repo, dataRoot: workflowDataRoot, sessionId, now, apply: true });
  assert.equal(incomplete.status, 'blocked');
  for (const obligation of plan.obligations) {
    await observeWorkflowSession({
      obligationId: obligation.obligationId,
      status: 'satisfied',
      proofKind: obligation.proofKinds[0],
      reference: `receipt:${obligation.routeId}.${obligation.id}`,
      ...(obligation.kind === 'decision' ? { outcome: obligation.allowedOutcomes[0] } : {}),
    }, { repo, dataRoot: workflowDataRoot, sessionId, now, apply: true });
  }
  const passing = await gateWorkflowSession({ repo, dataRoot: workflowDataRoot, sessionId, now, apply: true });
  assert.equal(passing.status, 'pass');
  assert.equal(passing.coverage, 'obligation-records');
  assert.equal(passing.gate.verification.status, 'pass');
  assert.equal(passing.gate.verification.guarantee.productOutcomeProof, 'not-evaluated');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('agent harness continuity selftest: PASS');
