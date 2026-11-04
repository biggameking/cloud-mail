#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  buildWorkflowActivationPlan,
  evaluateWorkflowCompletionGate,
  verifyWorkflowActivationPlan,
} from '../hooks/workflow-activation-core.mjs';

const route = {
  id: 'ui-design-standards',
  domain: 'product-design',
  target: 'workflows/ui-execution-contract.md',
  enforcement: 'gate',
  governs: 'product',
  sideEffects: 'local',
  activationContract: {
    schemaVersion: 1,
    requiredSkills: [{ id: 'ui-visual-quality', requiredAt: 'activation' }],
    requiredEvidence: [{ id: 'fresh-ui-render', requiredAt: 'before_completion', proofKinds: ['test-receipt'] }],
  },
};
const host = {
  id: 'codex',
  tier: 2,
  adapterStatus: 'integrated',
  limitations: ['no-tool-dispatch'],
  capabilities: ['prompt-routing', 'context-injection', 'receipt-verification', 'completion-gate'],
  events: ['onPrompt', 'injectContext', 'onTurnEnd'],
};
const plan = buildWorkflowActivationPlan([route], { hostProfile: host });
assert.equal(plan.activations[0].governance.completionGateMode, 'enforced');
assert(plan.host.missingCapabilities.includes('skill-dispatch'));
const conflictingPlan = buildWorkflowActivationPlan([{
  ...route,
  governance: { enforcement: 'advisory', completionGateMode: 'advisory' },
}], { hostProfile: host });
assert.equal(conflictingPlan.activations[0].governance.completionGateMode, 'enforced');
const baseEvidence = {
  schemaVersion: 1,
  planId: plan.planId,
  observedAt: '2026-08-26T08:00:00.000Z',
  routingReceiptDigest: plan.routing.receiptDigest,
  observations: [{
    obligationId: 'ui-design-standards:fresh-ui-render',
    status: 'satisfied',
    proofKind: 'test-receipt',
    reference: 'test:fresh-ui-render',
  }],
};
const missingSkill = evaluateWorkflowCompletionGate(plan, baseEvidence, {
  now: Date.parse('2026-08-26T08:01:00.000Z'),
  completionScope: 'risk-scoped',
});
assert.equal(missingSkill.status, 'blocked');
assert(missingSkill.verification.missing.some(({ obligationId }) => obligationId.endsWith(':ui-visual-quality')));
const completeEvidence = structuredClone(baseEvidence);
completeEvidence.observations.push({
  obligationId: 'ui-design-standards:ui-visual-quality',
  status: 'satisfied',
  proofKind: 'skill-receipt',
  reference: 'receipt:skills-dispatch/ui-visual-quality',
  digest: `sha256:${'2'.repeat(64)}`,
});
const verification = verifyWorkflowActivationPlan(plan, completeEvidence, {
  completionGateOnly: true,
});
assert.equal(verification.status, 'pass', JSON.stringify(verification));
assert.equal(verification.capabilityCoverage.status, 'receipt-backed');
const passed = evaluateWorkflowCompletionGate(plan, completeEvidence, {
  now: Date.parse('2026-08-26T08:01:00.000Z'),
  completionScope: 'risk-scoped',
});
assert.equal(passed.status, 'pass', JSON.stringify(passed));
assert.equal(passed.coverage, 'receipt-backed-enforced');

const noGateHost = { ...host, capabilities: host.capabilities.filter((item) => item !== 'completion-gate') };
const noGatePlan = buildWorkflowActivationPlan([route], { hostProfile: noGateHost });
const noGateEvidence = structuredClone(completeEvidence);
noGateEvidence.planId = noGatePlan.planId;
noGateEvidence.routingReceiptDigest = noGatePlan.routing.receiptDigest;
assert.equal(evaluateWorkflowCompletionGate(noGatePlan, noGateEvidence, {
  now: Date.parse('2026-08-26T08:01:00.000Z'),
  completionScope: 'risk-scoped',
}).blocked, true);

const advisoryPlan = buildWorkflowActivationPlan([{ ...route, enforcement: 'advisory' }], { hostProfile: noGateHost });
const advisoryEvidence = {
  schemaVersion: 1,
  planId: advisoryPlan.planId,
  observedAt: '2026-08-26T08:00:00.000Z',
  routingReceiptDigest: advisoryPlan.routing.receiptDigest,
  observations: [],
};
assert.equal(evaluateWorkflowCompletionGate(advisoryPlan, advisoryEvidence, {
  now: Date.parse('2026-08-26T08:01:00.000Z'),
  completionScope: 'risk-scoped',
}).blocked, false);

console.log('workflow activation core v2 selftest: PASS');
