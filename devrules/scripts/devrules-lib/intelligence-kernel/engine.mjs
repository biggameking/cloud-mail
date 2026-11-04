import {
  assertDecisionPacket,
  assertFeatureProposal,
  assertSystemSnapshot,
  intelligenceDigest,
} from './contract.mjs';
import { deliberateFeatureProposalV3 } from './decision-policy.mjs';
import { classifyActivationLevel, normalizeFeatureProposal } from './proposal.mjs';
import { assembleSystemSnapshot } from './snapshot.mjs';

export const INTELLIGENCE_ASSESSMENT_SCHEMA_VERSION = 1;

export async function assessDevRulesFeature(input = {}, options = {}) {
  const now = options.now || input.now || new Date().toISOString();
  const proposal = normalizeFeatureProposal(input.proposal ?? input.request, { now });
  const activation = classifyActivationLevel(proposal, {
    activationLevel: options.activationLevel || input.activationLevel,
  });
  const { snapshot, repository } = await assembleSystemSnapshot(
    input.root || options.root || process.cwd(),
    proposal,
    {
      now,
      activationLevel: activation.level,
      commitSha: options.commitSha || input.commitSha,
      repository: options.repository || input.repository,
      relevanceLimit: options.relevanceLimit || input.relevanceLimit,
    },
  );
  const decisionPacket = deliberateFeatureProposalV3(proposal, snapshot, activation, {
    now,
    engineVersion: options.engineVersion,
    policyVersion: options.policyVersion,
  });
  return {
    schemaVersion: INTELLIGENCE_ASSESSMENT_SCHEMA_VERSION,
    status: 'pass',
    operation: 'assess',
    activation,
    decisionPacket,
    repositorySummary: {
      repository: repository.repository,
      commitSha: repository.commitSha,
      authorityDigest: repository.authorityDigest,
      moduleCount: repository.modules.length,
      capabilityCount: repository.capabilityOwners.size,
      ruleCount: repository.rules.files.length,
      workflowCount: repository.workflows.files.length,
      duplicateCapabilityOwnerCount: repository.duplicateCapabilities.length,
    },
    assessmentDigest: intelligenceDigest({
      activation,
      packetDigest: decisionPacket.packetDigest,
      repositoryAuthority: repository.authorityDigest,
    }),
  };
}

export async function snapshotDevRulesFeature(input = {}, options = {}) {
  const now = options.now || input.now || new Date().toISOString();
  const proposal = normalizeFeatureProposal(input.proposal ?? input.request, { now });
  const activation = classifyActivationLevel(proposal, {
    activationLevel: options.activationLevel || input.activationLevel,
  });
  const { snapshot, repository } = await assembleSystemSnapshot(
    input.root || options.root || process.cwd(),
    proposal,
    {
      now,
      activationLevel: activation.level,
      commitSha: options.commitSha || input.commitSha,
      repository: options.repository || input.repository,
      relevanceLimit: options.relevanceLimit || input.relevanceLimit,
    },
  );
  return {
    schemaVersion: INTELLIGENCE_ASSESSMENT_SCHEMA_VERSION,
    status: 'pass',
    operation: 'snapshot',
    activation,
    proposal,
    snapshot,
    repositorySummary: {
      repository: repository.repository,
      commitSha: repository.commitSha,
      authorityDigest: repository.authorityDigest,
      moduleCount: repository.modules.length,
      capabilityCount: repository.capabilityOwners.size,
    },
  };
}

export function replayDevRulesDecision(input = {}, options = {}) {
  const proposal = structuredClone(input.proposal);
  const snapshot = structuredClone(input.snapshot);
  assertFeatureProposal(proposal);
  assertSystemSnapshot(snapshot);
  const activationLevel = options.activationLevel || input.activationLevel;
  if (!['L0', 'L1', 'L2', 'L3'].includes(activationLevel)) {
    throw new Error('Decision replay requires activationLevel L0, L1, L2, or L3');
  }
  const activation = classifyActivationLevel(proposal, { activationLevel });
  const now = options.now || input.now || snapshot.createdAt;
  const decisionPacket = deliberateFeatureProposalV3(
    proposal,
    snapshot,
    activation,
    {
      now,
      engineVersion: options.engineVersion || input.engineVersion,
      policyVersion: options.policyVersion || input.policyVersion,
    },
  );
  return {
    schemaVersion: INTELLIGENCE_ASSESSMENT_SCHEMA_VERSION,
    status: 'pass',
    operation: 'replay',
    activation,
    decisionPacket,
    replayDigest: intelligenceDigest({
      proposalId: proposal.proposalId,
      snapshotId: snapshot.snapshotId,
      activationLevel: activation.level,
      packetDigest: decisionPacket.packetDigest,
    }),
  };
}

export function replayDecisionPacket(packet) {
  const source = structuredClone(packet);
  assertDecisionPacket(source);
  const replay = replayDevRulesDecision({
    proposal: source.proposal,
    snapshot: source.systemSnapshot,
    activationLevel: source.activationLevel,
    now: source.createdAt,
    engineVersion: source.engineVersion,
    policyVersion: source.policyVersion,
  });
  return {
    ...replay,
    identical: intelligenceDigest(replay.decisionPacket) === intelligenceDigest(source),
    sourcePacketDigest: source.packetDigest,
    sourceIntegrity: 'verified',
  };
}
