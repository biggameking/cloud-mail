#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  buildFlowProjection,
  renderFlowProjection,
  validFlowProjection,
} from './devrules-lib/flow-projection-core.mjs';

const routing = {
  schemaVersion: 1,
  status: 'direct',
  assessment: { status: 'direct', reason: 'matched code change' },
  routes: [
    { id: 'code-health-change', domain: 'core-engineering', target: 'workflows/code-change.md', dependency: false },
    { id: 'git-multi-device-sync', domain: 'core-engineering', target: 'workflows/git-multi-device-sync.md', dependency: true },
  ],
  requiredReads: ['workflows/code-change.md'],
  unresolved: [],
  recovery: [{ id: 'debug-root-cause', target: 'workflows/debug-root-cause.md' }],
  receiptId: 'sha256:routing-fixture',
  inputProvenance: { interpretedPromptDigest: 'sha256:prompt-fixture' },
  interpretation: { status: 'unchanged', changed: false, ambiguities: [] },
};

const plan = {
  schemaVersion: 1,
  planId: 'sha256:plan-fixture',
  status: 'active',
  enforcement: 'instrumented',
  stage: 'activation',
  routing: { assessment: routing.assessment, receiptDigest: 'sha256:receipt', selectedRoutes: routing.routes.map(({ id }) => id) },
  host: {
    id: 'codex',
    missingCapabilities: [],
    missingCanonicalCapabilities: [],
    capabilitySlice: {
      capabilities: [{ capability: { identity: 'routing.context-injection@1' }, mode: 'native', limitations: [] }],
    },
  },
  activations: [
    { routeId: 'code-health-change', domain: 'core-engineering', target: 'workflows/code-change.md', dependency: false, activation: {} },
    { routeId: 'git-multi-device-sync', domain: 'core-engineering', target: 'workflows/git-multi-device-sync.md', dependency: true, activation: {} },
  ],
  obligations: [
    { obligationId: 'code-health-change:read-1', routeId: 'code-health-change', kind: 'read', target: 'workflows/code-change.md', requiredAt: 'activation', state: 'pending', proofKinds: ['read-receipt'] },
    { obligationId: 'code-health-change:proof', routeId: 'code-health-change', kind: 'evidence', id: 'proof', requiredAt: 'before_completion', state: 'deferred', proofKinds: ['test'] },
  ],
};

const lifecycle = {
  schemaVersion: 1,
  command: 'lifecycle overview',
  status: 'report',
  initiativeId: 'initiative-one',
  currentBrief: {
    state: 'active',
    phase: { status: 'known', value: 'P1', source: 'project-truth:active-snapshot', candidates: [] },
    outcome: { status: 'known', value: 'Deliver core loop', source: 'project-truth:active-snapshot' },
    responsible: { status: 'known', taskId: 'main-task' },
    work: { active: 1 },
    waiting: [],
    evidence: [{ kind: 'git', branch: 'main', head: 'a'.repeat(40), dirty: false }],
    nextActions: [{ kind: 'continue-active-work', owner: 'support', target: 'work-active' }],
    completionBoundary: { status: 'unavailable' },
  },
  flowSignals: [],
  dataQuality: { sources: [], conflicts: [] },
};

const session = {
  status: 'active',
  sessionId: 'workflow-session-fixture',
  routes: ['code-health-change'],
  missingObligationIds: ['code-health-change:proof'],
  authorizationReceiptIds: [],
  attempt: { key: 'implementation', state: 'running' },
  lastGate: { status: 'not-run', reason: '' },
};

const boundary = {
  schemaVersion: 1,
  command: 'session boundary',
  decisionId: 'sha256:boundary-fixture',
  outcome: 'continue-current',
  status: 'report',
  reasonCodes: ['same-boundary'],
  owner: { id: 'code-health-change', kind: 'workflow', target: 'workflows/code-change.md' },
  requiredCapabilityIds: [],
  requiredAction: { kind: 'execute', value: 'continue current work' },
  automatic: false,
  hostSupport: { status: 'pass', capabilities: [], limitations: [] },
  receiptRefs: [],
  limitations: ['read-only-projection'],
};

const result = buildFlowProjection({
  mode: 'explain',
  scope: 'current',
  repoName: 'fixture',
  routing,
  plan,
  lifecycle,
  session,
  boundary,
  generatedAt: '2026-08-22T00:00:00.000Z',
});
assert(validFlowProjection(result));
assert.equal(result.status, 'report');
assert.equal(result.repository.identity, `main@${'a'.repeat(12)}`);
assert.deepEqual(result.current.domainIds, ['core-engineering']);
assert.deepEqual(result.current.routeIds, ['code-health-change', 'git-multi-device-sync']);
assert.equal(result.current.primaryOwner.id, 'code-health-change');
assert.equal(result.current.phaseId, 'P1');
assert.equal(result.obligations.requiredReads[0].target, 'workflows/code-change.md');
assert(result.automaticSupports.some(({ id }) => id === 'git-multi-device-sync'));
assert.equal(result.receipts.routing, 'sha256:routing-fixture');
assert.equal(result.receipts.workflow, 'sha256:plan-fixture');
assert.equal(result.receipts.session, 'workflow-session:workflow-session-fixture');
assert(!JSON.stringify(result).includes('change code now'));
assert(renderFlowProjection(result).length < 900);

const same = buildFlowProjection({
  mode: 'explain',
  scope: 'current',
  repoName: 'fixture',
  routing,
  plan,
  lifecycle,
  session,
  boundary,
  generatedAt: '2027-01-01T00:00:00.000Z',
});
assert.equal(result.projectionId, same.projectionId);

const unresolved = buildFlowProjection({
  mode: 'explain',
  scope: 'current',
  repoName: 'fixture',
  routing: { ...routing, status: 'unresolved', routes: [], assessment: { status: 'unresolved', reason: 'no direct owner' } },
  plan: { ...plan, status: 'no-match', activations: [], obligations: [], routing: { selectedRoutes: [], assessment: { status: 'unresolved' } } },
  lifecycle,
  session: { ...session, status: 'none', sessionId: '', routes: [] },
  boundary,
});
assert.equal(unresolved.status, 'indeterminate');
assert.equal(unresolved.nextAction.id, 'routing-recovery');
assert(unresolved.limitations.includes('workflow-activation-plan-has-no-selected-route'));

const degraded = buildFlowProjection({
  mode: 'map',
  scope: 'product-development',
  repoName: 'fixture',
  routing: { ...routing, status: 'not-requested', routes: [], receiptId: '', inputProvenance: null, interpretation: { status: 'not-requested' } },
  plan: { ...plan, status: 'degraded', host: { ...plan.host, missingCapabilities: ['skill-dispatch'] } },
  lifecycle: { ...lifecycle, status: 'partial' },
  session: { ...session, status: 'ambiguous' },
  boundary: { ...boundary, status: 'degraded', hostSupport: { status: 'degraded', capabilities: [], limitations: ['canonical-capability-degraded'] } },
});
assert.equal(degraded.status, 'degraded');
assert(degraded.limitations.includes('routing-not-evaluated-with-task-evidence'));
assert(degraded.limitations.includes('multiple-active-workflow-sessions'));
assert(degraded.limitations.includes('missing-workflow-capability:skill-dispatch'));

const indeterminate = buildFlowProjection({
  mode: 'explain',
  scope: 'current',
  repoName: 'fixture',
  routing,
  plan: { ...plan, status: 'blocked' },
  lifecycle: { ...lifecycle, status: 'indeterminate' },
  session,
  boundary,
});
assert.equal(indeterminate.status, 'indeterminate');

console.log('flow projection selftest: PASS');
