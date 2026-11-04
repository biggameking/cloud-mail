import { assertDecisionPacket, assertFeatureProposal, intelligenceDigest } from './contract.mjs';
import { classifyActivationLevel } from './proposal.mjs';
import { replayDecisionPacket } from './engine.mjs';
import { assertActivationInput, actionLevel, actionIsSpecified, safeLocalDegradation } from './activation-input.mjs';
import { requiresSecurityCostReview } from './decision-engine.mjs';

export const ACTIVATION_RECEIPT_SCHEMA_VERSION = 1;
const LEVEL_RANK = Object.freeze({ L0: 0, L1: 1, L2: 2, L3: 3 });
const IMPLEMENTATION_DECISIONS = new Set(['REUSE_EXISTING','MERGE_INTO_EXISTING','EXTEND_EXISTING','RUN_EXPERIMENT','CREATE_NEW_CAPABILITY','SYSTEMIC_UPGRADE']);

function boundReview(entry, packetDigest, actionDigest) {
  return entry?.packetDigest === packetDigest && entry?.actionDigest === actionDigest
    && entry.evidenceRefs.length > 0 && entry.evidenceRefs.every((ref) => ref.trim());
}

function specialistBlockers(requiredOwners, receipts, packetDigest, actionDigest) {
  const blockers = [];
  for (const owner of requiredOwners) {
    const matches = receipts.filter((entry) => entry.owner === owner);
    if (matches.length === 0) blockers.push(`specialist-receipt-missing:${owner}`);
    else if (matches.length !== 1) blockers.push(`specialist-receipt-ambiguous:${owner}`);
    else if (matches[0].status !== 'pass') blockers.push(`specialist-receipt-not-pass:${owner}`);
    else if (!boundReview(matches[0], packetDigest, actionDigest)) blockers.push(`specialist-receipt-unbound:${owner}`);
  }
  return blockers;
}

function receipt(input) {
  const value = {
    schemaVersion: ACTIVATION_RECEIPT_SCHEMA_VERSION, createdAt: input.createdAt,
    activationLevel: input.activationLevel, status: input.status,
    decisionPacketRequired: input.decisionPacketRequired, executionAllowed: input.executionAllowed,
    authorityScope: 'routing-only', actionDigest: input.actionDigest,
    implementationDecision: input.implementationDecision || '', proposalId: input.proposalId || '',
    decisionId: input.decisionId || '', packetDigest: input.packetDigest || '', fallbackOwner: input.fallbackOwner || '',
    reason: input.reason, blockers: [...new Set(input.blockers || [])], evidenceRefs: [...new Set(input.evidenceRefs || [])],
  };
  value.receiptDigest = intelligenceDigest(value);
  return value;
}

export function evaluateFeatureActivation(input = {}) {
  assertActivationInput(input);
  const now = input.now || new Date().toISOString();
  const action = input.action || {};
  const actionDigest = intelligenceDigest(action);
  const proposal = input.proposal;
  if (proposal) assertFeatureProposal(proposal);
  let packet, packetError;
  if (input.decisionPacket !== undefined) {
    try { packet = assertDecisionPacket(structuredClone(input.decisionPacket)); }
    catch (error) {
      if (error?.name !== 'IntelligenceKernelContractError') throw error;
      packetError = error.code === 'decision-packet-digest-mismatch' ? 'packet-digest-mismatch'
        : error.code === 'decision-packet-digest-missing' ? 'packet-digest-missing' : `decision-packet-invalid:${error.code}`;
    }
  }
  const levels = [actionLevel(action), input.activationLevel || 'L0'];
  for (const candidate of [proposal, packet?.proposal].filter(Boolean)) levels.push(classifyActivationLevel(candidate).level);
  if (packet) levels.push(packet.activationLevel);
  const requiredLevel = levels.reduce((highest, item) => LEVEL_RANK[item] > LEVEL_RANK[highest] ? item : highest, 'L0');
  const packetRequired = requiredLevel !== 'L0';
  const base = { createdAt: now, activationLevel: requiredLevel, actionDigest, decisionPacketRequired: packetRequired, proposalId: proposal?.proposalId || packet?.proposal.proposalId };
  const reject = (blockers, reason) => receipt({ ...base, status: 'blocked', executionAllowed: false, blockers, reason });

  if (packetError) return reject([packetError], 'The supplied Decision Packet failed strict contract or integrity validation.');
  if (input.kernelAvailable === false) {
    if (['L0','L1'].includes(requiredLevel) && safeLocalDegradation(action)
      && !(action.specialistOwners || []).length && !packet) {
      return receipt({ ...base, status: 'degraded', executionAllowed: true, fallbackOwner: action.fallbackOwner,
        reason: 'Explicitly bounded low-risk local work may continue under its existing owner; missing Kernel review is recorded. Existing authority gates still apply.',
        evidenceRefs: ['runtime:intelligence-kernel-unavailable', ...action.scopeRefs] });
    }
    return reject(['kernel-unavailable-fail-closed'], 'Unavailable review cannot waive unknown action facts, a supplied packet, specialist gates, or a systemic boundary.');
  }
  if (!packetRequired && !packet) {
    if (!safeLocalDegradation(action) || (action.specialistOwners || []).length) return reject(['local-boundary-unproven'], 'L0 requires explicit low-risk reversible locality and an existing owner.');
    return receipt({ ...base, status: 'not-required', executionAllowed: true, fallbackOwner: action.fallbackOwner,
      reason: 'The supplied facts describe a bounded local detail; existing owner and authority gates still apply.', evidenceRefs: action.scopeRefs });
  }
  if (!packet) return reject(['decision-packet-missing'], 'A replayable Decision Packet is required before feature implementation.');

  const blockers = [];
  if (proposal && intelligenceDigest(proposal) !== intelligenceDigest(packet.proposal)) blockers.push('proposal-identity-mismatch');
  if (LEVEL_RANK[packet.activationLevel] < LEVEL_RANK[requiredLevel]) blockers.push('activation-level-downgrade');
  if (!actionIsSpecified(action)) blockers.push('action-boundary-unproven');
  if (packet.proposal.metadata?.activationActionDigest !== actionDigest) blockers.push('action-proposal-binding-mismatch');
  const current = input.currentAuthority;
  const contentBound = Boolean(packet.systemSnapshot.workingTreeDigest);
  const contentMatches = contentBound && current?.workingTreeDigest === packet.systemSnapshot.workingTreeDigest;
  if (!current || !current.commitVerified || (contentBound ? !contentMatches : current.authorityWorktreeStatus !== 'clean')
    || ['repository','commitSha','authorityDigest'].some((key) => current[key] !== packet.systemSnapshot[key])) blockers.push('current-repository-authority-mismatch');
  try { if (!replayDecisionPacket(packet).identical) blockers.push('decision-packet-replay-mismatch'); }
  catch (error) {
    if (error?.name !== 'IntelligenceKernelContractError') throw error;
    blockers.push('decision-packet-replay-invalid');
  }
  for (const gate of packet.hardGates) {
    if (gate.status === 'fail') blockers.push(`hard-gate-failed:${gate.id}`);
    if (gate.status === 'unknown' && ['L2','L3'].includes(requiredLevel)) blockers.push(`hard-gate-unknown:${gate.id}`);
  }
  for (const unknown of packet.unknowns) if (unknown.blocking) blockers.push(`blocking-unknown:${unknown.id}`);
  const specialists = [...new Set([...packet.routing.domainExperts, ...(action.specialistOwners || []),
    ...(requiresSecurityCostReview(packet.proposal) ? ['security-governance'] : [])])];
  blockers.push(...specialistBlockers(specialists, input.specialistReceipts || [], packet.packetDigest, actionDigest));
  const decisionType = packet.decision.type;
  if (!IMPLEMENTATION_DECISIONS.has(decisionType)) blockers.push(`non-implementation-decision:${decisionType}`);
  if (IMPLEMENTATION_DECISIONS.has(decisionType) && !packet.routing.owner) blockers.push('implementation-owner-missing');
  if (packet.decision.humanOverrideRequired && !(input.overrideReceipt?.actor === 'user'
    && input.overrideReceipt.decision === 'approved' && boundReview(input.overrideReceipt, packet.packetDigest, actionDigest))) blockers.push('explicit-user-override-required');
  return receipt({ ...base, status: blockers.length ? 'blocked' : 'pass', executionAllowed: blockers.length === 0,
    implementationDecision: decisionType, proposalId: packet.proposal.proposalId, decisionId: packet.decisionId, packetDigest: packet.packetDigest,
    reason: blockers.length ? 'The packet or bound evidence does not satisfy this routing boundary.'
      : 'The exact packet, action and current authority satisfy routing checks. This receipt does not grant execution authority or waive existing owner, safety, credential, financial or publication gates.',
    blockers, evidenceRefs: [...packet.proposal.evidence.map((entry) => entry.id), ...packet.hardGates.flatMap((entry) => entry.evidenceRefs),
      ...(input.specialistReceipts || []).flatMap((entry) => entry.evidenceRefs), ...(input.overrideReceipt?.evidenceRefs || [])],
  });
}
