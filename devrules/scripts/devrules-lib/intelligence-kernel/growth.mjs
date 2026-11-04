import { assertDecisionPacket, intelligenceDigest, exact, string, stringArray, array, assertIntelligencePublicSafe } from './contract.mjs';
import { evaluateFeatureActivation } from './activation.mjs';
import { assertActivationInput } from './activation-input.mjs';
import { inspectDevRulesRepository } from './repository.mjs';
import {
  INTELLIGENCE_GROWTH_SCHEMA_VERSION,
  GROWTH_STATE_SCHEMA_VERSION,
  assertGrowthCycle,
  assertMigrationReceipt,
  growthRecordId,
} from './growth-contract.mjs';
import { auditGrowthState, mutateGrowthState, readGrowthState } from './growth-store.mjs';
import { collectLegacyGrowthSignals } from './legacy-growth-adapter.mjs';
import { normalizeGrowthSignal } from './growth-signal.mjs';
import { refreshLearningCandidates } from './learning.mjs';

const IMPLEMENTATION_DECISIONS = new Set([
  'REUSE_EXISTING',
  'MERGE_INTO_EXISTING',
  'EXTEND_EXISTING',
  'RUN_EXPERIMENT',
  'CREATE_NEW_CAPABILITY',
  'SYSTEMIC_UPGRADE',
]);

function compact(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

async function assertActivationBinding(root, packet, receipt, request) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) {
    throw new Error('growth cycle requires a Phase 3 Activation Receipt');
  }
  const { receiptDigest, ...semantic } = receipt;
  if (!receiptDigest || intelligenceDigest(semantic) !== receiptDigest) {
    throw new Error('growth cycle Activation Receipt digest is missing or invalid');
  }
  if (receipt.status !== 'pass' || receipt.executionAllowed !== true) {
    throw new Error('growth cycle requires a passing Activation Receipt');
  }
  if (receipt.packetDigest !== packet.packetDigest) throw new Error('growth cycle Activation Receipt packet digest mismatch');
  if (receipt.decisionId !== packet.decisionId) throw new Error('growth cycle Activation Receipt decision mismatch');
  if (receipt.proposalId !== packet.proposal.proposalId) throw new Error('growth cycle Activation Receipt proposal mismatch');
  if (receipt.implementationDecision !== packet.decision.type) throw new Error('growth cycle Activation Receipt decision type mismatch');
  assertActivationInput(request);
  if (request.decisionPacket && intelligenceDigest(request.decisionPacket) !== intelligenceDigest(packet)) throw new Error('Growth activation request packet mismatch');
  const observed = await inspectDevRulesRepository(root);
  const currentAuthority = Object.fromEntries(['repository','commitSha','authorityDigest','commitVerified','authorityWorktreeStatus','workingTreeDigest'].filter((key) => observed[key] !== undefined).map((key) => [key, observed[key]]));
  const replayed = evaluateFeatureActivation({ ...request, now: receipt.createdAt, decisionPacket: packet, currentAuthority });
  if (replayed.status !== 'pass' || replayed.receiptDigest !== receipt.receiptDigest) {
    throw new Error('Growth activation receipt does not match fresh action, review and repository authority');
  }
  return receipt;
}

export async function recordGrowthSignal(root, input = {}, options = {}) {
  const signal = normalizeGrowthSignal(input, options);
  return mutateGrowthState(root, async (state) => {
    const existing = state.signals.find((entry) => entry.dedupeKey === signal.dedupeKey);
    if (existing) return { changed: false, result: { status: 'duplicate', signal: existing } };
    state.signals.push(signal);
    return { changed: true, result: { status: 'recorded', signal } };
  }, options);
}

export async function openGrowthCycle(root, input = {}, options = {}) {
  exact(input, ['decisionPacket','activationReceipt','activationRequest','signalIds','actionPlan','cycleId','priority','contextKey'], ['decisionPacket','activationReceipt','activationRequest','signalIds'], '$.growthCycleInput');
  assertIntelligencePublicSafe(input);
  stringArray(input.signalIds, '$.signalIds', { min: 1, max: 128 });
  for (const key of ['cycleId','priority','contextKey']) if (input[key] !== undefined) string(input[key], `$.${key}`);
  if (input.actionPlan !== undefined) array(input.actionPlan, '$.actionPlan', { max: 128 }).forEach((entry, index) => {
    exact(entry, ['id','summary','owner','status','evidenceRefs'], ['summary'], `$.actionPlan[${index}]`);
    for (const key of ['id','summary','owner','status']) if (entry[key] !== undefined) string(entry[key], `$.actionPlan[${index}].${key}`);
    if (entry.evidenceRefs !== undefined) stringArray(entry.evidenceRefs, `$.actionPlan[${index}].evidenceRefs`);
  });
  const packet = assertDecisionPacket(structuredClone(input.decisionPacket));
  if (!IMPLEMENTATION_DECISIONS.has(packet.decision.type)) {
    throw new Error(`growth cycle cannot open for non-implementation decision: ${packet.decision.type}`);
  }
  const activationReceipt = await assertActivationBinding(root, packet, structuredClone(input.activationReceipt), input.activationRequest);
  const signalIds = [...new Set(input.signalIds || [])];
  if (!signalIds.length) throw new Error('growth cycle requires at least one signalId');

  return mutateGrowthState(root, async (state, context) => {
    const signals = signalIds.map((id) => state.signals.find((entry) => entry.signalId === id));
    if (signals.some((entry) => !entry)) throw new Error('growth cycle references an unknown signal');
    const problemKeys = [...new Set(signals.map((entry) => entry.problemKey))];
    if (problemKeys.length !== 1) throw new Error('growth cycle signals must describe one problem');
    const problemKey = problemKeys[0];
    const existing = state.cycles.find((entry) => (
      entry.problemKey === problemKey && ['open', 'observing'].includes(entry.state)
    ));
    if (existing) return { changed: false, result: { status: 'existing', cycle: existing } };

    const actionPlan = (input.actionPlan || []).map((entry, index) => ({
      id: String(entry.id || `action-${index + 1}`),
      summary: compact(entry.summary),
      owner: compact(entry.owner || packet.routing.owner),
      status: entry.status || 'planned',
      evidenceRefs: [...new Set(entry.evidenceRefs || [])],
    }));
    const cycle = {
      schemaVersion: GROWTH_STATE_SCHEMA_VERSION,
      cycleId: String(input.cycleId || growthRecordId('cycle', {
        problemKey,
        signalIds,
        decisionId: packet.decisionId,
        packetDigest: packet.packetDigest,
      })),
      createdAt: context.now,
      updatedAt: context.now,
      state: 'open',
      priority: input.priority || ({ L3: 'critical', L2: 'high', L1: 'medium', L0: 'low' }[packet.activationLevel] || 'medium'),
      problemKey,
      contextKey: String(input.contextKey || signals[0].contextKey),
      signalIds,
      decisionId: packet.decisionId,
      snapshotId: packet.systemSnapshot.snapshotId,
      decisionPacketDigest: packet.packetDigest,
      activationReceiptDigest: activationReceipt.receiptDigest,
      selectedOption: packet.decision.selectedOptionId,
      expectedOutcomes: [...packet.validationContract.expectedOutcomes],
      successIndicators: [...packet.validationContract.successIndicators],
      failureThresholds: [...packet.validationContract.failureThresholds],
      observationWindow: packet.validationContract.observationWindow,
      observationOwner: packet.validationContract.observationOwner,
      rollbackPlan: packet.validationContract.rollbackPlan,
      actionPlan,
      outcomeObservationId: '',
      outcomeClassification: '',
      lessonKey: '',
      episodeId: '',
      closeReason: '',
      closeEvidence: [],
    };
    assertGrowthCycle(cycle);
    state.cycles.push(cycle);
    refreshLearningCandidates(state, context.now);
    return { changed: true, result: { status: 'opened', cycle } };
  }, options);
}

export async function abandonGrowthCycle(root, input = {}, options = {}) {
  exact(input, ['cycleId','reason','evidence'], ['cycleId','reason'], '$.growthAbandonInput');
  string(input.cycleId, '$.cycleId'); string(input.reason, '$.reason');
  if (input.evidence !== undefined) array(input.evidence, '$.evidence');
  assertIntelligencePublicSafe(input);
  const cycleId = String(input.cycleId || '');
  const reason = compact(input.reason);
  if (!cycleId || !reason) throw new Error('growth cycle abandonment requires cycleId and reason');
  return mutateGrowthState(root, async (state, context) => {
    const cycle = state.cycles.find((entry) => entry.cycleId === cycleId);
    if (!cycle) throw new Error(`unknown growth cycle: ${cycleId}`);
    if (!['open', 'observing'].includes(cycle.state)) throw new Error(`growth cycle is already terminal: ${cycle.state}`);
    cycle.state = 'abandoned';
    cycle.updatedAt = context.now;
    cycle.closeReason = reason;
    cycle.closeEvidence = structuredClone(input.evidence || []);
    assertGrowthCycle(cycle);
    refreshLearningCandidates(state, context.now);
    return { changed: true, result: { status: 'abandoned', cycle } };
  }, options);
}

export async function importLegacyGrowthSignals(root, input = {}, options = {}) {
  const collected = await collectLegacyGrowthSignals(root, input, options);
  return mutateGrowthState(root, async (state, context) => {
    const previousRevision = state.revision;
    const imported = [];
    const skipped = [];
    for (const signal of collected.signals) {
      const existing = state.signals.find((entry) => entry.dedupeKey === signal.dedupeKey);
      if (existing) skipped.push(existing.signalId);
      else {
        state.signals.push(signal);
        imported.push(signal.signalId);
      }
    }
    const sourceDigest = intelligenceDigest(collected.sources);
    const receipt = {
      schemaVersion: INTELLIGENCE_GROWTH_SCHEMA_VERSION,
      receiptId: growthRecordId('migration', {
        sourceDigest,
        imported,
        skipped,
        previousRevision,
      }),
      createdAt: context.now,
      sourceKind: 'legacy-evolution',
      sourceOwner: 'memory-governance',
      sourceRef: collected.sources.map((entry) => entry.sourceRef).join(',') || 'memory/evolution-suggestions.md',
      sourceDigest,
      status: imported.length ? (context.apply ? 'applied' : 'planned') : 'no-op',
      importedSignalIds: imported,
      skippedSignalIds: skipped,
      previousRevision,
      nextRevision: imported.length ? previousRevision + 1 : previousRevision,
      rollbackRef: `growth-state-revision:${previousRevision}`,
      candidateOnly: true,
    };
    assertMigrationReceipt(receipt);
    if (state.migrationReceipts.some((entry) => entry.receiptId === receipt.receiptId)) {
      return { changed: false, result: { status: 'existing', collected, receipt } };
    }
    if (receipt.status !== 'no-op') state.migrationReceipts.push(receipt);
    return {
      changed: imported.length > 0 || receipt.status !== 'no-op',
      result: { status: receipt.status, collected, receipt },
    };
  }, options);
}

export async function growthStatus(root, options = {}) {
  const { paths, state, stateDigest } = await readGrowthState(root, options);
  return {
    schemaVersion: 1,
    rootDigest: paths.rootDigest,
    stateDigest,
    revision: state.revision,
    counts: {
      signals: state.signals.length,
      cycles: state.cycles.length,
      openCycles: state.cycles.filter((entry) => ['open', 'observing'].includes(entry.state)).length,
      migrationReceipts: state.migrationReceipts.length,
      observations: state.observations.length,
      episodes: state.episodes.length,
      learningCandidates: state.learningCandidates.length,
    },
    openCycles: state.cycles.filter((entry) => ['open', 'observing'].includes(entry.state)),
  };
}

export { auditGrowthState };
