import assert from 'node:assert/strict';
import { assessDevRulesFeature, evaluateFeatureActivation, intelligenceDigest, replayDecisionPacket } from './devrules-lib/intelligence-kernel/index.mjs';
import { FIXED_TIME, createIntelligenceFixture, removeIntelligenceFixture } from './intelligence-kernel-test-support.mjs';

const root = await createIntelligenceFixture({ git: true });
try {
  for (const systemic of [false, true]) {
    const action = { risk: 'medium', reversible: true, normativeMutation: systemic, createsOwner: false, globalMutation: false, irreversible: false, localOnly: false, fallbackOwner: 'scripts/routing-owner.mjs', scopeRefs: ['test:specialist-routing'], specialistOwners: [] };
    const proposal = {
      request: 'Improve routing.context-injection@1 without reading credentials or publishing a release.',
      problem: 'Risk keywords currently make a reviewed implementation impossible to activate.',
      expectedOutcomes: ['Require the bound specialist review at activation without a circular assessment gate.'],
      rollback: 'Revert the bounded routing repair.',
      metadata: { activationActionDigest: intelligenceDigest(action), ...(systemic ? { normativeMutation: true, systemicUpgrade: true } : {}) },
      evidence: [{ id: 'ev-reproduction', kind: 'runtime-observation', ref: 'test:blocked-reviewed-request', claim: 'The specialist result has no admission path.', freshness: 'fresh', observedAt: FIXED_TIME }],
    };
    const { decisionPacket: packet } = await assessDevRulesFeature({ root, proposal, now: FIXED_TIME, activationLevel: systemic ? 'L3' : 'L2' });
    assert.notEqual(packet.decision.type, 'DEFER_MISSING_EVIDENCE');
    assert.ok(packet.routing.domainExperts.includes('security-governance'));
    assert.equal(replayDecisionPacket(packet).identical, true);
    const binding = { packetDigest: packet.packetDigest, actionDigest: intelligenceDigest(action) };
    const input = { proposal: packet.proposal, decisionPacket: packet, action, now: FIXED_TIME,
      currentAuthority: { repository: packet.systemSnapshot.repository, commitSha: packet.systemSnapshot.commitSha, authorityDigest: packet.systemSnapshot.authorityDigest, commitVerified: true, authorityWorktreeStatus: 'clean', workingTreeDigest: packet.systemSnapshot.workingTreeDigest },
      overrideReceipt: { actor: 'user', decision: 'approved', ...binding, evidenceRefs: ['test:scoped-user-authorization'] },
      specialistReceipts: systemic ? [{ owner: 'architecture-governance', status: 'pass', ...binding, evidenceRefs: ['test:architecture-review'] }] : [],
    };
    assert.ok(evaluateFeatureActivation(input).blockers.includes('specialist-receipt-missing:security-governance'));
    const review = { owner: 'security-governance', status: 'pass', ...binding, evidenceRefs: ['test:actual-safety-review'] };
    assert.equal(evaluateFeatureActivation({ ...input, specialistReceipts: [...input.specialistReceipts, review] }).executionAllowed, true);
    for (const changed of [{ status: 'fail' }, { evidenceRefs: [] }, { actionDigest: `sha256:${'a'.repeat(64)}` }, { packetDigest: `sha256:${'b'.repeat(64)}` }]) {
      assert.equal(evaluateFeatureActivation({ ...input, specialistReceipts: [...input.specialistReceipts, { ...review, ...changed }] }).executionAllowed, false);
    }
    const legacy = await assessDevRulesFeature({ root, proposal, now: FIXED_TIME, activationLevel: 'L2' }, { policyVersion: '2' });
    assert.equal(legacy.decisionPacket.decision.type, 'DEFER_MISSING_EVIDENCE');
    assert.equal(replayDecisionPacket(legacy.decisionPacket).identical, true);
  }
  console.log('intelligence-kernel specialist routing selftest: PASS');
} finally { await removeIntelligenceFixture(root); }
