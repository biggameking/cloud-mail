#!/usr/bin/env node
import assert from 'node:assert/strict';

import { assessDevRulesFeature } from './devrules-lib/intelligence-kernel/index.mjs';
import {
  FIXED_TIME,
  createIntelligenceFixture,
  removeIntelligenceFixture,
} from './intelligence-kernel-test-support.mjs';

const root = await createIntelligenceFixture({ git: true });
const evidence = [{
  id: 'ev-real-case',
  kind: 'runtime-observation',
  ref: 'test:real-case',
  claim: 'A reproducible DevRules behavior requires a governed decision.',
  freshness: 'fresh',
  observedAt: FIXED_TIME,
}];

async function decide(request, metadata = {}, activationLevel = 'L2', extra = {}) {
  const result = await assessDevRulesFeature({
    root,
    proposal: {
      request,
      problem: extra.problem || request,
      expectedOutcomes: extra.expectedOutcomes || ['The selected disposition is observable and owner-safe.'],
      rollback: extra.rollback || 'Revert the selected bounded change.',
      evidence: extra.evidence === undefined ? evidence : extra.evidence,
      metadata,
    },
    activationLevel,
    now: FIXED_TIME,
  });
  return result.decisionPacket.decision.type;
}

try {
  assert.equal(await decide('Keep the current capability unchanged.', { problemResolved: true }, 'L1'), 'NO_ACTION');
  assert.equal(await decide('Add a solution that does not match the root problem.', { reframeRequired: true }, 'L1'), 'CLARIFY_OR_REFRAME');
  assert.equal(await decide('Add a low-leverage convenience owner.', { lowValue: true }, 'L1'), 'REJECT_LOW_VALUE');
  assert.equal(await decide('Add a new workflow owner without evidence.', {}, 'L2', { evidence: [], commitSha: '' }), 'DEFER_MISSING_EVIDENCE');
  assert.equal(await decide('Reuse routing.context-injection@1 for bounded context.'), 'REUSE_EXISTING');
  assert.equal(await decide('Consolidate routing.context-injection@1 into its current owner.', { mergeIntoExisting: true }), 'MERGE_INTO_EXISTING');
  assert.equal(await decide('Improve bounded prompt context discovery while preserving route ownership.'), 'EXTEND_EXISTING');
  assert.equal(await decide('Add quasar telemetry semantics for an unproven boundary.'), 'RUN_EXPERIMENT');
  assert.equal(await decide('Add quasar telemetry semantics for a stable independent boundary.', {
    stableCapabilityGap: true,
    newOwner: true,
  }), 'CREATE_NEW_CAPABILITY');
  assert.equal(await decide('Upgrade the shared decision plane for a reproduced cross-owner root cause.', {
    systemic: true,
    systemicUpgrade: true,
  }, 'L3'), 'SYSTEMIC_UPGRADE');

  process.stdout.write('intelligence-kernel decision semantics selftest: PASS\n');
} finally {
  await removeIntelligenceFixture(root);
}
