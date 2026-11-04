#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DECISION_TYPES,
  IntelligenceKernelContractError,
  assertDecisionPacket,
  assertExperienceEpisode,
  assertFeatureProposal,
  assertSystemSnapshot,
  intelligenceDigest,
} from './devrules-lib/intelligence-kernel/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const observedAt = '2026-08-29T12:00:00.000Z';
const evidence = {
  id: 'ev-1',
  kind: 'repository-authority',
  ref: 'repo:modules/example/module.json',
  claim: 'The example module owns capability example.run@1.',
  freshness: 'fresh',
  observedAt,
};
const proposal = {
  schemaVersion: 1,
  proposalId: 'proposal-example',
  createdAt: observedAt,
  request: 'Add a system capability only when the repository lacks an owner.',
  intent: 'Avoid duplicate capability owners.',
  problem: 'Feature requests can create overlapping owners.',
  constraints: ['Preserve current authority boundaries.'],
  nonGoals: ['Do not auto-edit normative rules.'],
  evidence: [evidence],
  expectedOutcomes: ['A replayable decision packet is produced.'],
  rollback: 'Discard the proposal without repository mutation.',
};
const snapshot = {
  schemaVersion: 1,
  snapshotId: 'snapshot-example',
  createdAt: observedAt,
  repository: 'biggameking/devrules',
  commitSha: '2d418fb2c27deebfce66fa05ef2dc3196d31887e',
  authorityDigest: intelligenceDigest({ owner: 'example' }),
  moduleDigest: intelligenceDigest({ modules: ['example'] }),
  ruleDigest: intelligenceDigest({ rules: ['architecture-governance'] }),
  workflowDigest: intelligenceDigest({ workflows: ['code-change'] }),
  relevantCapabilities: [{
    id: 'example.run@1',
    moduleId: 'example',
    owner: 'scripts/example',
    match: 'partial',
    score: 0.7,
    summary: 'Example capability.',
  }],
  activeOwners: ['scripts/example'],
  dependencies: [],
  healthSignals: ['module manifest parsed'],
  relatedDecisions: [],
  validatedExperience: [],
  evidence: [evidence],
  staleSources: [],
  conflicts: [],
  unknowns: [],
};
const packet = {
  schemaVersion: 1,
  decisionId: 'decision-example',
  createdAt: observedAt,
  engineVersion: '0.1.0-contract',
  policyVersion: '1',
  activationLevel: 'L2',
  autonomyMode: 'advisory',
  proposal,
  systemSnapshot: snapshot,
  problemAssessment: {
    realProblem: true,
    rootCause: 'No uniform pre-feature overlap review.',
    frequency: 'recurring',
    impact: 'high',
    evidenceSufficient: true,
    rationale: 'Repository authority and a concrete overlap scenario are present.',
  },
  overlapAnalysis: {
    exactMatches: [],
    partialMatches: ['example.run@1'],
    adjacentMatches: [],
    ownerConflicts: [],
    capabilityGap: false,
  },
  options: [{
    id: 'extend-example',
    type: 'EXTEND_EXISTING',
    summary: 'Extend the existing owner instead of creating another module.',
    advantages: ['Preserves one owner.'],
    disadvantages: ['Requires a bounded contract change.'],
    complexity: 'medium',
    reversibility: 'bounded',
    expectedOutcomes: ['No duplicate owner is introduced.'],
    owner: 'scripts/example',
  }],
  hardGates: [{
    id: 'owner-uniqueness',
    status: 'pass',
    reason: 'The selected option retains the existing owner.',
    evidenceRefs: ['ev-1'],
  }],
  decision: {
    type: 'EXTEND_EXISTING',
    selectedOptionId: 'extend-example',
    rationale: 'An adjacent implementation already owns the protocol.',
    confidence: 0.86,
    dissentingView: 'A separate module could isolate release cadence, but no evidence requires it.',
    reopenConditions: ['The existing owner rejects the required protocol boundary.'],
    humanOverrideRequired: false,
  },
  routing: {
    owner: 'scripts/example',
    workflow: 'workflows/code-change.md',
    domainExperts: [],
    prerequisites: ['Review the existing owner contract.'],
  },
  validationContract: {
    expectedOutcomes: ['No duplicate owner is introduced.'],
    successIndicators: ['The module audit reports one capability owner.'],
    failureThresholds: ['A second owner provides example.run@1.'],
    observationWindow: 'Until the affected release is accepted.',
    observationOwner: 'project',
    rollbackPlan: 'Revert the bounded owner extension.',
  },
  opportunityLift: {
    status: 'optional',
    recommendation: 'Add an owner-overlap regression fixture.',
    additionalValue: 'Prevents recurrence.',
    addedScope: 'One focused fixture.',
    addedCost: 'Low.',
    risk: 'Low.',
  },
  learningHooks: {
    experienceEpisodeExpected: true,
    retrospectiveTriggers: ['owner conflict recurs', 'extension is reverted'],
    promotionCandidate: false,
  },
  unknowns: [],
};
packet.packetDigest = intelligenceDigest(packet);

assert.equal(assertFeatureProposal(proposal), proposal);
assert.equal(assertSystemSnapshot(snapshot), snapshot);
assert.equal(assertDecisionPacket(packet), packet);
assert.ok(DECISION_TYPES.includes(packet.decision.type));

const episode = {
  schemaVersion: 1,
  episodeId: 'episode-example',
  createdAt: observedAt,
  state: 'outcome-verified',
  sourceDecisionId: packet.decisionId,
  contextSnapshotId: snapshot.snapshotId,
  originalProblem: proposal.problem,
  selectedOption: packet.decision.selectedOptionId,
  expectedOutcomes: packet.validationContract.expectedOutcomes,
  actualOutcomes: ['The module audit reports one owner.'],
  unexpectedEffects: [],
  userCorrection: '',
  regressionOrRework: '',
  causalAssessment: 'The owner extension directly avoided a second capability provider.',
  reusableLesson: 'Prefer bounded owner extension when the protocol boundary remains stable.',
  confidenceBefore: 0.7,
  confidenceAfter: 0.9,
  evidence: [evidence],
  promotionRecommendation: 'observe-more',
  applicability: ['Stable protocol owner exists.'],
  counterexamples: ['Existing owner cannot accept the protocol boundary.'],
};
assert.equal(assertExperienceEpisode(episode), episode);

assert.throws(() => assertFeatureProposal({ ...proposal, unexpected: true }), (error) => (
  error instanceof IntelligenceKernelContractError && error.code === 'unknown-field'
));
const { packetDigest, ...packetWithoutDigest } = packet;
assert.throws(() => assertDecisionPacket(packetWithoutDigest), (error) => (
  error instanceof IntelligenceKernelContractError && error.code === 'decision-packet-digest-missing'
));
const tamperedPacket = structuredClone(packet);
tamperedPacket.decision.rationale = 'Tampered rationale without a new digest.';
assert.throws(() => assertDecisionPacket(tamperedPacket), (error) => (
  error instanceof IntelligenceKernelContractError && error.code === 'decision-packet-digest-mismatch'
));
const mismatchedDecision = structuredClone(packet);
mismatchedDecision.decision.type = 'CREATE_NEW_CAPABILITY';
assert.throws(() => assertDecisionPacket(mismatchedDecision), (error) => (
  error instanceof IntelligenceKernelContractError
));
const bypassedGate = structuredClone(packet);
bypassedGate.hardGates = [{ ...bypassedGate.hardGates[0], status: 'unknown' }];
const { packetDigest: ignoredDigest, ...bypassedSemantic } = bypassedGate;
bypassedGate.packetDigest = intelligenceDigest(bypassedSemantic);
assert.throws(() => assertDecisionPacket(bypassedGate), (error) => (
  error instanceof IntelligenceKernelContractError && error.code === 'blocking-gate-bypassed'
));
assert.throws(() => assertExperienceEpisode({
  ...episode,
  state: 'promoted',
  actualOutcomes: [],
  promotionRecommendation: 'promote',
}), (error) => error instanceof IntelligenceKernelContractError && error.code === 'verified-experience-without-outcome');

const registry = JSON.parse(fs.readFileSync(path.join(root, 'intelligence-kernel/schema-registry.json'), 'utf8'));
assert.equal(registry.schemaVersion, 1);
assert.deepEqual(Object.keys(registry.schemas).sort(), [
  'activation-receipt',
  'decision-packet',
  'experience-episode',
  'feature-proposal',
  'growth-cycle',
  'growth-migration-receipt',
  'growth-signal',
  'growth-state',
  'learning-candidate',
  'outcome-observation',
  'outcome-owner-verification',
  'system-snapshot',
]);
for (const [id, relPath] of Object.entries(registry.schemas)) {
  const schema = JSON.parse(fs.readFileSync(path.join(root, relPath), 'utf8'));
  assert.equal(schema.$id, `https://devrules.local/schemas/intelligence-kernel/${id}.schema.json`);
  assert.equal(schema.additionalProperties, false);
  if (id === 'decision-packet') assert.ok(schema.required.includes('packetDigest'));
}

process.stdout.write('intelligence-kernel contract selftest: PASS\n');
