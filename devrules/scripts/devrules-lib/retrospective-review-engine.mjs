import {
  recordRetrospectiveReviewPass,
  retrospectiveReviewQueues,
} from './retrospective-ledger.mjs';

const PERSPECTIVES = Object.freeze([
  'candidate-owner-gap',
  'execution-outcome-recurrence',
  'saturation-and-counterexample',
]);

function candidatesByFamily(candidates) {
  const byFamily = new Map();
  for (const candidate of candidates || []) {
    for (const familyRef of candidate.familyRefs || []) {
      const values = byFamily.get(familyRef) || [];
      values.push(candidate);
      byFamily.set(familyRef, values);
    }
  }
  return byFamily;
}

function familyByConversation(families) {
  const byConversation = new Map();
  for (const family of families || []) {
    for (const conversationRef of family.conversationRefs || []) {
      byConversation.set(conversationRef, family.familyRef);
    }
  }
  return byConversation;
}

function priorFindingRefs(entry) {
  const active = (entry.epochs || []).find((epoch) => epoch.epochId === entry.activeEpochId);
  return new Set((active?.reviewPasses || []).flatMap((reviewPass) => reviewPass.findingRefs || []));
}

function actionableCandidates(values) {
  return (values || []).filter((candidate) => (
    candidate.category !== 'verification-evidence'
    && candidate.absorption?.action !== 'skip'
    && candidate.currentPeriodCount > 0
  ));
}

export function applyRetrospectiveReviewPasses(ledger, input = {}) {
  const now = input.now;
  const reviewQueues = retrospectiveReviewQueues(ledger, { now, policy: input.policy });
  const workRefs = new Set(reviewQueues.work.map((item) => item.unitRef));
  const conversationFamilies = familyByConversation(input.families);
  const familyCandidates = candidatesByFamily(input.candidates);
  const nextLedger = { ...(ledger || {}) };
  const passes = [];
  const deferred = [];

  for (const [unitRef, entry] of Object.entries(nextLedger)) {
    if (!workRefs.has(unitRef)) continue;
    const familyRef = conversationFamilies.get(entry.conversationRef);
    if (!familyRef) {
      deferred.push({ unitRef, reason: 'missing-family-analysis' });
      continue;
    }
    const activeCandidates = actionableCandidates(familyCandidates.get(familyRef));
    const findingRefs = [...new Set(activeCandidates.map((candidate) => candidate.candidateId))].sort();
    const previousFindings = priorFindingRefs(entry);
    const hasNewFinding = findingRefs.some((findingRef) => !previousFindings.has(findingRef));
    const passNumber = Number(entry.activeReviewPassCount || 0) + 1;
    const novelty = hasNewFinding ? 'new-gap' : 'no-new-gap';
    const perspective = PERSPECTIVES[Math.min(passNumber, PERSPECTIVES.length) - 1];
    const updated = recordRetrospectiveReviewPass(entry, {
      perspectiveId: `${perspective}-v${Number(input.pipelineSchemaVersion || 0)}`,
      reviewedAt: now,
      novelty,
      findingRefs,
      dispositions: [...new Set(activeCandidates.map((candidate) => (
        `${candidate.absorption?.action || 'review'}:${candidate.absorption?.reasonCode || 'unclassified'}`
      )))].sort(),
      pipelineSchemaVersion: input.pipelineSchemaVersion,
      runtime: input.runtime,
      policy: input.policy,
    });
    nextLedger[unitRef] = updated;
    for (const [replicaUnitRef, replica] of Object.entries(nextLedger)) {
      if (replicaUnitRef === unitRef
        || replica.conversationRef !== updated.conversationRef
        || replica.completion?.state !== 'terminal'
        || replica.activeEpochId !== updated.activeEpochId) continue;
      nextLedger[replicaUnitRef] = {
        ...replica,
        state: updated.state,
        queueState: updated.queueState,
        nextReviewAt: updated.nextReviewAt,
        activeReviewPassCount: updated.activeReviewPassCount,
        lifetimeReviewPassCount: updated.lifetimeReviewPassCount,
        epochs: updated.epochs,
      };
    }
    passes.push({
      unitRef,
      conversationRef: updated.conversationRef,
      reviewPassRef: updated.epochs.find((epoch) => epoch.epochId === updated.activeEpochId)
        ?.reviewPasses.at(-1)?.reviewPassRef || '',
      passNumber,
      novelty,
      findingCount: findingRefs.length,
      queueState: updated.queueState,
    });
  }

  return {
    ledger: nextLedger,
    passes,
    deferred,
    queueBefore: reviewQueues.summary,
  };
}
