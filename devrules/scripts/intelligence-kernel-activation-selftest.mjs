#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { assessDevRulesFeature, evaluateFeatureActivation, intelligenceDigest, runIntelligenceKernelCli } from './devrules-lib/intelligence-kernel/index.mjs';
import { FIXED_TIME, createIntelligenceFixture, removeIntelligenceFixture, writeFixtureJson } from './intelligence-kernel-test-support.mjs';

const root = await createIntelligenceFixture({ git: true });
const action = { risk: 'low', reversible: true, normativeMutation: false, createsOwner: false, globalMutation: false, irreversible: false, localOnly: false, fallbackOwner: 'scripts/routing-owner.mjs', scopeRefs: ['test:bounded-context-extension'], specialistOwners: [] };
async function requestFor(selectedAction = action, metadata = {}, activationLevel = 'L2') {
  const { decisionPacket } = await assessDevRulesFeature({ root, activationLevel, now: FIXED_TIME, proposal: {
    request: 'Improve bounded prompt context discovery while preserving route ownership.',
    problem: 'The existing route omits one required discovery behavior.', expectedOutcomes: ['Expose bounded discovery.'],
    rollback: 'Revert the owner-local extension.', metadata: { ...metadata, activationActionDigest: intelligenceDigest(selectedAction) },
    evidence: [{ id: 'ev-observed-feature', kind: 'runtime-observation', ref: 'test:observed-feature', claim: 'One bounded discovery case is missing.', freshness: 'fresh', observedAt: FIXED_TIME }],
  } });
  return { proposal: decisionPacket.proposal, decisionPacket, activationLevel, now: FIXED_TIME, action: selectedAction,
    currentAuthority: { repository: decisionPacket.systemSnapshot.repository, commitSha: decisionPacket.systemSnapshot.commitSha, authorityDigest: decisionPacket.systemSnapshot.authorityDigest, commitVerified: true, authorityWorktreeStatus: 'clean', workingTreeDigest: decisionPacket.systemSnapshot.workingTreeDigest } };
}
try {
  const input = await requestFor();
  const passed = evaluateFeatureActivation(input);
  assert.equal(passed.status, 'pass'); assert.equal(passed.executionAllowed, true);
  assert.equal(passed.implementationDecision, 'EXTEND_EXISTING');
  assert.equal(passed.authorityScope, 'routing-only'); assert.equal(passed.actionDigest, intelligenceDigest(action));
  const missing = evaluateFeatureActivation({ ...input, decisionPacket: undefined });
  assert.ok(missing.blockers.includes('decision-packet-missing'));
  const tamperedPacket = structuredClone(input.decisionPacket); tamperedPacket.decision.rationale = 'tampered';
  assert.ok(evaluateFeatureActivation({ ...input, decisionPacket: tamperedPacket }).blockers.includes('packet-digest-mismatch'));
  const local = { activationLevel: 'L1', kernelAvailable: false, action: { ...action, localOnly: true }, now: FIXED_TIME };
  assert.equal(evaluateFeatureActivation(local).status, 'degraded');
  assert.equal(evaluateFeatureActivation({ ...local, action: { ...local.action, risk: 'high', createsOwner: true } }).executionAllowed, false);
  assert.equal(evaluateFeatureActivation({ ...local, kernelAvailable: true, activationLevel: 'L0' }).status, 'not-required');

  const reviewed = await requestFor({ ...action, specialistOwners: ['security-governance'] });
  assert.ok(evaluateFeatureActivation(reviewed).blockers.includes('specialist-receipt-missing:security-governance'));
  const specialistReceipt = { owner: 'security-governance', status: 'pass', evidenceRefs: ['test:security-review'], packetDigest: reviewed.decisionPacket.packetDigest, actionDigest: intelligenceDigest(reviewed.action) };
  assert.equal(evaluateFeatureActivation({ ...reviewed, specialistReceipts: [specialistReceipt] }).executionAllowed, true);
  for (const receipt of [{ ...specialistReceipt, packetDigest: input.decisionPacket.packetDigest }, { ...specialistReceipt, actionDigest: intelligenceDigest(action) }, { ...specialistReceipt, evidenceRefs: [] }, { ...specialistReceipt, status: 'fail' }]) {
    assert.equal(evaluateFeatureActivation({ ...reviewed, specialistReceipts: [receipt] }).executionAllowed, false);
  }
  assert.equal(evaluateFeatureActivation({ ...reviewed, specialistReceipts: [specialistReceipt, { ...specialistReceipt, evidenceRefs: ['test:other-review'] }] }).executionAllowed, false);

  const systemic = await requestFor({ ...action, normativeMutation: true }, { systemic: true, systemicUpgrade: true }, 'L3');
  const bound = { packetDigest: systemic.decisionPacket.packetDigest, actionDigest: intelligenceDigest(systemic.action), evidenceRefs: ['test:exact-user-decision'] };
  const specialists = [{ owner: 'architecture-governance', status: 'pass', ...bound }];
  assert.equal(evaluateFeatureActivation({ ...systemic, specialistReceipts: specialists, userOverride: true }).executionAllowed, false);
  const overrideReceipt = { actor: 'user', decision: 'approved', ...bound };
  assert.equal(evaluateFeatureActivation({ ...systemic, specialistReceipts: specialists, overrideReceipt }).executionAllowed, true);
  for (const changed of [{ actor: 'agent' }, { decision: 'denied' }, { actionDigest: intelligenceDigest(action) }, { evidenceRefs: [] }]) {
    assert.equal(evaluateFeatureActivation({ ...systemic, specialistReceipts: specialists, overrideReceipt: { ...overrideReceipt, ...changed } }).executionAllowed, false);
  }
  const noAction = await requestFor(action, { problemResolved: true });
  assert.equal(evaluateFeatureActivation(noAction).executionAllowed, false);

  const file = await writeFixtureJson(root, '.git/activation.json', input);
  const beforeInput = await fs.readFile(file);
  let output = '';
  const cli = await runIntelligenceKernelCli(['gate','--repo',root,'--input',file,'--json'], { stdout: (value) => { output += value; } });
  assert.equal(cli.exitCode, 0); assert.equal(JSON.parse(output).executionAllowed, true);
  await fs.appendFile(path.join(root, 'rules/architecture-governance.md'), '\nPending authority change.\n');
  output = '';
  const stale = await runIntelligenceKernelCli(['gate','--repo',root,'--input',file,'--json'], { stdout: (value) => { output += value; } });
  assert.equal(stale.exitCode, 2); assert.ok(JSON.parse(output).blockers.includes('current-repository-authority-mismatch'));
  assert.deepEqual(await fs.readFile(file), beforeInput);
  assert.match(await fs.readFile(path.join(root, 'rules/architecture-governance.md'), 'utf8'), /Pending authority change/);
  process.stdout.write('intelligence-kernel activation selftest: PASS\n');
} finally { await removeIntelligenceFixture(root); }
