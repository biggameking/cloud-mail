#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  completionCapabilityCoverage,
  hasEnforcedCompletionRoute,
  isSealedSkillReceipt,
  resolveCompletionGateMode,
} from '../hooks/workflow-completion-policy.mjs';

assert.equal(resolveCompletionGateMode({ enforcement: 'gate' }), 'enforced');
assert.equal(resolveCompletionGateMode({ enforcement: 'hard' }), 'enforced');
assert.equal(resolveCompletionGateMode({ enforcement: 'advisory' }), 'advisory');
assert.equal(resolveCompletionGateMode({ enforcement: 'gate', explicitMode: 'advisory' }), 'enforced');
assert.equal(resolveCompletionGateMode({ enforcement: 'hard', explicitMode: 'advisory' }), 'enforced');
assert.equal(resolveCompletionGateMode({
  enforcement: 'advisory', topLevelEnforcement: 'gate', explicitMode: 'advisory',
}), 'enforced');
assert.equal(resolveCompletionGateMode({ enforcement: 'advisory', explicitMode: 'enforced' }), 'enforced');

const skill = {
  obligationId: 'ui-design-standards:ui-visual-quality',
  routeId: 'ui-design-standards',
  id: 'ui-visual-quality',
  kind: 'skill',
  requirement: 'required',
  requiredAt: 'activation',
};
const basePlan = {
  activations: [{ routeId: 'ui-design-standards', governance: { completionGateMode: 'enforced' } }],
  obligations: [skill],
  host: {
    missingCapabilities: ['skill-dispatch'],
    missingCanonicalCapabilities: [],
    degradedCanonicalCapabilities: [],
    guarantees: { completionGate: true },
  },
};
assert.equal(hasEnforcedCompletionRoute(basePlan), true);
assert.equal(completionCapabilityCoverage(basePlan, { observations: [] }).status, 'blocked');
const receipt = {
  obligationId: skill.obligationId,
  status: 'satisfied',
  proofKind: 'skill-receipt',
  reference: 'receipt:skills-dispatch/ui-visual-quality',
  digest: `sha256:${'1'.repeat(64)}`,
};
assert.equal(isSealedSkillReceipt(receipt, skill), true);
const covered = completionCapabilityCoverage(basePlan, { observations: [receipt] });
assert.equal(covered.status, 'receipt-backed');
assert.deepEqual(covered.unresolved, []);

const noGate = structuredClone(basePlan);
noGate.host.guarantees.completionGate = false;
assert.equal(completionCapabilityCoverage(noGate, { observations: [receipt] }).status, 'blocked');
assert(completionCapabilityCoverage(noGate, { observations: [receipt] }).unresolved
  .some(({ capability }) => capability === 'completion-gate'));

const advisory = structuredClone(basePlan);
advisory.activations[0].governance.completionGateMode = 'advisory';
assert.equal(completionCapabilityCoverage(advisory, { observations: [] }).status, 'not-required');

console.log('workflow completion policy selftest: PASS');
