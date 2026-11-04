#!/usr/bin/env node
import assert from 'node:assert/strict';
import { assessDevRulesFeature, evaluateFeatureActivation, intelligenceDigest } from './devrules-lib/intelligence-kernel/index.mjs';
import { FIXED_TIME, createIntelligenceFixture, removeIntelligenceFixture } from './intelligence-kernel-test-support.mjs';

const root = await createIntelligenceFixture({ git: true });
const failures = [];
let checked = 0;
function check(name, run) { checked += 1; try { run(); } catch (error) { failures.push(`${name}: ${error.message}`); } }
function blocked(input) { assert.equal(evaluateFeatureActivation({ now: FIXED_TIME, ...input }).executionAllowed, false); }
function seal(packet) { delete packet.packetDigest; packet.packetDigest = intelligenceDigest(packet); return packet; }
const action = { risk: 'low', reversible: true, normativeMutation: false, createsOwner: false, globalMutation: false, irreversible: false, localOnly: false, fallbackOwner: 'hooks/context-injector.mjs', scopeRefs: ['test:bounded-context-extension'], specialistOwners: [] };
try {
  const { decisionPacket: packet } = await assessDevRulesFeature({ root, now: FIXED_TIME, activationLevel: 'L2', proposal: {
    request: 'Improve bounded prompt context discovery while preserving route ownership.',
    problem: 'The current route omits one required discovery behavior.', expectedOutcomes: ['Expose the bounded discovery behavior.'],
    rollback: 'Revert the bounded change.', metadata: { activationActionDigest: intelligenceDigest(action) },
    evidence: [{ id: 'ev-test', kind: 'runtime-observation', ref: 'test:reproduced-gap', claim: 'One bounded discovery case is missing.', freshness: 'fresh', observedAt: FIXED_TIME }],
  } });
  const currentAuthority = { repository: packet.systemSnapshot.repository, commitSha: packet.systemSnapshot.commitSha, authorityDigest: packet.systemSnapshot.authorityDigest, commitVerified: true, authorityWorktreeStatus: 'clean', workingTreeDigest: packet.systemSnapshot.workingTreeDigest };
  const valid = { proposal: packet.proposal, decisionPacket: packet, activationLevel: 'L2', action, currentAuthority };
  check('positive exact packet/action/current authority', () => assert.equal(evaluateFeatureActivation(valid).executionAllowed, true));
  for (const field of ['normativeMutation','globalMutation','irreversible','createsOwner']) {
    check(`L0 cannot bypass ${field}`, () => blocked({ activationLevel: 'L0', action: { ...action, localOnly: true, [field]: true } }));
    check(`unavailable L0 cannot bypass ${field}`, () => blocked({ activationLevel: 'L0', kernelAvailable: false, action: { ...action, localOnly: true, [field]: true } }));
  }
  check('no facts do not prove safe degradation', () => blocked({ activationLevel: 'L1', kernelAvailable: false }));
  check('explicit L0 alone is not locality proof', () => blocked({ activationLevel: 'L0' }));
  check('high risk cannot bypass L0', () => blocked({ activationLevel: 'L0', action: { ...action, localOnly: true, risk: 'high' } }));
  check('same proposal ID cannot hide changed constraints', () => blocked({ ...valid, proposal: { ...packet.proposal, constraints: ['Never change the original behavior.'] } }));
  check('packet proposal level is inferred even without separate proposal', () => {
    const changed = structuredClone(packet); changed.activationLevel = 'L1'; changed.proposal.metadata.normativeMutation = true;
    blocked({ ...valid, proposal: undefined, decisionPacket: seal(changed), activationLevel: 'L1' });
  });
  check('action must be bound to assessed proposal', () => blocked({ ...valid, action: { ...action, scopeRefs: ['test:different-target'] } }));
  check('missing current repository proof blocks packet use', () => blocked({ ...valid, currentAuthority: undefined }));
  check('changed current commit blocks old packet', () => blocked({ ...valid, currentAuthority: { ...currentAuthority, commitSha: 'a'.repeat(40) } }));
  check('dirty content bound to the reviewed snapshot may continue', () => assert.equal(evaluateFeatureActivation({ ...valid, currentAuthority: { ...currentAuthority, authorityWorktreeStatus: 'dirty' } }).executionAllowed, true));
  check('changed executable content blocks stale packet', () => blocked({ ...valid, currentAuthority: { ...currentAuthority, workingTreeDigest: 'sha256:' + 'a'.repeat(64) } }));
  check('missing content binding blocks new packet', () => { const { workingTreeDigest, ...legacyAuthority } = currentAuthority; blocked({ ...valid, currentAuthority: legacyAuthority }); });
  check('resealed altered hard gate cannot fabricate review', () => {
    const changed = structuredClone(packet); changed.hardGates[0].reason = 'Fabricated review'; blocked({ ...valid, decisionPacket: seal(changed) });
  });
  check('unbound specialist receipt does not pass', () => blocked({ ...valid, action: { ...action, specialistOwners: ['security-governance'] }, specialistReceipts: [{ owner: 'security-governance', status: 'pass', evidenceRefs: ['test:old-review'] }] }));
  for (const input of [{ ...valid, action: [] }, { ...valid, specialistReceipts: {} }, { ...valid, action: { ...action, reversible: 'yes' } }, { ...valid, unknownFlag: true }]) {
    check('malformed activation input fails closed', () => assert.throws(() => evaluateFeatureActivation(input), (error) => error.name === 'IntelligenceKernelContractError'));
  }
  check('explicit safe existing-owner local work degrades', () => {
    const result = evaluateFeatureActivation({ activationLevel: 'L1', kernelAvailable: false, action: { ...action, localOnly: true } });
    assert.equal(result.executionAllowed, true); assert.equal(result.status, 'degraded');
  });
  assert.deepEqual(failures, [], `${failures.length}/${checked} failed\n${failures.join('\n')}`);
  process.stdout.write(`intelligence-kernel activation intake selftest: PASS (${checked} cases)\n`);
} finally { await removeIntelligenceFixture(root); }
