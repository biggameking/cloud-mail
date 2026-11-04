import { assertDecisionPacket, intelligenceDigest } from './contract.mjs';
import { deliberateFeatureProposal } from './decision-engine.mjs';

const NON_IMPLEMENTATION = new Set([
  'NO_ACTION',
  'CLARIFY_OR_REFRAME',
  'REJECT_LOW_VALUE',
  'DEFER_MISSING_EVIDENCE',
]);

function unique(values) {
  return [...new Set((values || []).filter(Boolean))];
}

function hasBlockingGate(packet) {
  return packet.hardGates.some((gate) => gate.status === 'fail'
    || (gate.status === 'unknown' && ['L2', 'L3'].includes(packet.activationLevel)));
}

function strongestExisting(packet) {
  const wanted = [
    ...packet.overlapAnalysis.exactMatches,
    ...packet.overlapAnalysis.partialMatches,
    ...packet.overlapAnalysis.adjacentMatches,
  ];
  return packet.systemSnapshot.relevantCapabilities.find((entry) => wanted.includes(entry.id)) || null;
}

function optionFor(type, packet, owner = '') {
  const expectedOutcomes = packet.proposal.expectedOutcomes;
  const map = {
    NO_ACTION: {
      id: 'no-action',
      summary: 'Keep the current system unchanged because the requested outcome is already satisfied or no material problem remains.',
      advantages: ['Avoids speculative complexity and maintenance cost.'],
      disadvantages: ['Creates no new behavior.'],
      complexity: 'none',
      reversibility: 'immediate',
    },
    CLARIFY_OR_REFRAME: {
      id: 'clarify-or-reframe',
      summary: 'Reframe the requested solution around the evidenced root problem before implementation.',
      advantages: ['Prevents solution-first architecture and scope drift.'],
      disadvantages: ['Implementation waits for a better problem statement.'],
      complexity: 'none',
      reversibility: 'immediate',
    },
    REJECT_LOW_VALUE: {
      id: 'reject-low-value',
      summary: 'Reject the feature because its expected value does not justify its system and maintenance cost.',
      advantages: ['Protects DevRules from low-leverage complexity.'],
      disadvantages: ['The proposed convenience is not added.'],
      complexity: 'none',
      reversibility: 'immediate',
    },
    MERGE_INTO_EXISTING: {
      id: 'merge-into-existing',
      summary: 'Merge the proposed protocol into the existing canonical owner and remove the parallel boundary.',
      advantages: ['Preserves one protocol owner.', 'Reduces duplicate discovery and maintenance paths.'],
      disadvantages: ['Requires compatibility and displaced-authority cleanup.'],
      complexity: 'medium',
      reversibility: 'bounded',
    },
    SYSTEMIC_UPGRADE: {
      id: 'systemic-upgrade',
      summary: 'Address the shared root cause through a strategic DevRules control-plane upgrade.',
      advantages: ['Solves a cross-cutting cause once instead of accumulating local patches.'],
      disadvantages: ['Carries the highest migration and regression burden.'],
      complexity: 'systemic',
      reversibility: 'migration-required',
    },
  };
  const selected = map[type];
  if (!selected) throw new Error(`unsupported decision-policy option: ${type}`);
  return {
    ...selected,
    type,
    expectedOutcomes,
    ...(owner ? { owner } : {}),
  };
}

function ensureOption(packet, type, owner = '') {
  const existing = packet.options.find((entry) => entry.type === type);
  if (existing) return existing;
  const added = optionFor(type, packet, owner);
  packet.options.push(added);
  return added;
}

function selectPolicyOutcome(packet) {
  if (hasBlockingGate(packet)) return null;
  const metadata = packet.proposal.metadata || {};
  const existing = strongestExisting(packet);

  if (metadata.problemResolved === true || metadata.noMaterialChange === true) {
    return { type: 'NO_ACTION', owner: '', confidence: 0.93 };
  }
  if (metadata.reframeRequired === true || metadata.solutionMismatch === true) {
    return { type: 'CLARIFY_OR_REFRAME', owner: 'scripts/devrules-lib/intelligence-kernel', confidence: 0.88 };
  }
  if (metadata.lowValue === true || metadata.valueDisposition === 'reject') {
    return { type: 'REJECT_LOW_VALUE', owner: 'scripts/devrules-lib/intelligence-kernel', confidence: 0.9 };
  }
  if (metadata.mergeIntoExisting === true && existing) {
    return { type: 'MERGE_INTO_EXISTING', owner: existing.owner, confidence: Math.max(0.78, existing.score) };
  }
  if (metadata.systemicUpgrade === true && packet.activationLevel === 'L3') {
    return { type: 'SYSTEMIC_UPGRADE', owner: 'architecture-governance', confidence: 0.76 };
  }
  return null;
}

function rationale(type, packet) {
  const existing = strongestExisting(packet);
  const reasons = {
    NO_ACTION: 'The proposal declares that the material problem is resolved or no change is required; the evidence owner must verify this disposition.',
    CLARIFY_OR_REFRAME: 'The proposed implementation is not yet aligned with the evidenced root problem, so implementation must be reframed first.',
    REJECT_LOW_VALUE: 'The proposal explicitly fails the value-versus-complexity threshold and should not add permanent system cost.',
    MERGE_INTO_EXISTING: `The requested boundary overlaps ${existing?.moduleId || 'an existing owner'} and should be consolidated rather than extended in parallel.`,
    SYSTEMIC_UPGRADE: 'The proposal declares an L3 cross-cutting root cause; architecture review and bound user authority remain prerequisites before implementation.',
  };
  return reasons[type];
}

function workflowFor(type) {
  if (type === 'SYSTEMIC_UPGRADE') return 'workflows/architecture-change-review.md';
  if (type === 'MERGE_INTO_EXISTING') return 'workflows/devrules-evolution-review.md';
  return '';
}

export function deliberateFeatureProposalV3(proposal, snapshot, activation, options = {}) {
  const packet = deliberateFeatureProposal(proposal, snapshot, activation, options);
  const policy = selectPolicyOutcome(packet);
  if (!policy) return packet;

  const selected = ensureOption(packet, policy.type, policy.owner);
  packet.decision = {
    type: policy.type,
    selectedOptionId: selected.id,
    rationale: rationale(policy.type, packet),
    confidence: Number(Math.min(0.99, policy.confidence).toFixed(4)),
    dissentingView: policy.type === 'SYSTEMIC_UPGRADE'
      ? 'A narrower experiment may still be preferable if the shared root cause cannot be reproduced across more than one owner.'
      : 'A bounded implementation may become justified if new evidence changes the current problem, value, or ownership assessment.',
    reopenConditions: unique([
      'Repository authority changes materially.',
      'New observed evidence changes the problem, value, or owner boundary.',
      ...(policy.type === 'NO_ACTION' ? ['The reported problem recurs.'] : []),
    ]),
    humanOverrideRequired: policy.type === 'SYSTEMIC_UPGRADE',
  };
  packet.routing = {
    owner: NON_IMPLEMENTATION.has(policy.type) ? (policy.type === 'NO_ACTION' ? '' : policy.owner) : policy.owner,
    workflow: workflowFor(policy.type),
    domainExperts: unique([
      ...packet.routing.domainExperts,
      ...(policy.type === 'SYSTEMIC_UPGRADE' ? ['architecture-governance'] : []),
    ]),
    prerequisites: packet.hardGates
      .filter((entry) => entry.status === 'unknown')
      .map((entry) => `Resolve gate ${entry.id}: ${entry.reason}`),
  };
  packet.learningHooks = {
    ...packet.learningHooks,
    experienceEpisodeExpected: !NON_IMPLEMENTATION.has(policy.type),
    promotionCandidate: false,
  };
  delete packet.packetDigest;
  packet.packetDigest = intelligenceDigest(packet);
  assertDecisionPacket(packet);
  return packet;
}
