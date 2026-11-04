#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildWorkflowActivationPlan, evaluateWorkflowCompletionGate, validateActivationContract, verifyWorkflowActivationPlan } from '../hooks/workflow-activation-core.mjs';
import { workflowHostProfile } from '../hooks/workflow-host-adapters.mjs';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { resolveCompletionGateMode } from '../hooks/workflow-completion-policy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = JSON.parse(await fs.readFile(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
const byId = new Map(registry.hooks.map((route) => [route.id, route]));
const critical = [
  'before-edit-route',
  'git-multi-device-sync',
  'full-repository-audit',
  'security-privacy-review',
  'production-change-governance',
  'release-readiness',
  'shared-source-safety',
  'ui-design-standards',
];

for (const id of critical) {
  const route = byId.get(id);
  assert(route, `critical route missing: ${id}`);
  assert(route.activationContract, `critical route has no activation contract: ${id}`);
  assert.deepEqual(validateActivationContract(route.activationContract, { label: id }), []);
  if (id === 'before-edit-route') {
    assert.deepEqual(route.activationContract.requiredActions || [], []);
    assert.deepEqual(
      (route.activationContract.requiredEvidence || []).map(({ id: evidenceId }) => evidenceId),
      ['closest-change-proof'],
      'ordinary code edits keep one closest-proof obligation instead of a ceremonial activation checklist',
    );
    continue;
  }
  const obligations = [
    ...(route.activationContract.requiredActions || []),
    ...(route.activationContract.requiredArtifacts || []),
    ...(route.activationContract.requiredEvidence || []),
  ];
  assert(obligations.length >= 2, `${id} needs typed action and evidence obligations`);
  assert(obligations.some(({ requiredAt }) => requiredAt === 'activation'), `${id} needs an activation obligation`);
  assert(obligations.some(({ requiredAt }) => ['before_completion', 'pre_release'].includes(requiredAt)), `${id} needs a completion obligation`);
}

assert(
  byId.get('ui-design-standards').activationContract.requiredArtifacts
    .some(({ id }) => id === 'ui-standard-owner-registry'),
  'UI completion must retain a durable project-native standard and owner registry',
);

// Review quality and permission to end an analysis reply are separate. The
// real route retains evidence obligations without making missing bookkeeping
// a hard Stop gate. Protected release routes keep their independent gates.
assert.equal(byId.get('security-privacy-review').completionGate.mode, 'advisory');
const routedReview = routeFractalContext(root, { prompt: '请审查安全和隐私边界', maxRoutes: 6 });
const reviewRoute = routedReview.routes.find(({ id }) => id === 'security-privacy-review');
assert(reviewRoute);
const reviewPlan = buildWorkflowActivationPlan([reviewRoute], {
  routingReceipt: routedReview.receipt, hostProfile: workflowHostProfile('codex'),
});
const emptyEvidence = {
  schemaVersion: 1, planId: reviewPlan.planId, observations: [],
  observedAt: new Date().toISOString(), routingReceiptDigest: reviewPlan.routing.receiptDigest,
};
const fullReview = verifyWorkflowActivationPlan(reviewPlan, emptyEvidence);
assert(fullReview.missing.some(({ obligationId }) => obligationId === 'security-privacy-review:security-privacy-verification'));
assert.equal(evaluateWorkflowCompletionGate(reviewPlan, emptyEvidence, { completionScope: 'risk-scoped' }).blocked, false);

for (const id of ['git-multi-device-sync', 'production-change-governance', 'release-readiness', 'shared-source-safety']) {
  const source = byId.get(id);
  if (id !== 'git-multi-device-sync') {
    assert.equal(resolveCompletionGateMode({ enforcement: source.enforcement, explicitMode: source.completionGate?.mode }), 'enforced', `${id} must keep its protected gate`);
  }
  const contract = byId.get(id).activationContract;
  const obligations = [...(contract.requiredActions || []), ...(contract.requiredEvidence || [])];
  assert(obligations.some(({ requiredAt }) => requiredAt === 'pre_release'), `${id} needs a pre-release obligation`);
}

console.log(`workflow critical contracts selftest: PASS (${critical.length} routes)`);
