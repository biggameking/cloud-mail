import { assertExperienceEpisode } from './experience.mjs';
import { intelligenceDigest } from './contract-core.mjs';
import {
  GROWTH_STATE_SCHEMA_VERSION,
  assertOutcomeObservation,
  growthRecordId,
} from './growth-contract.mjs';
import { mutateGrowthState } from './growth-store.mjs';
import { adaptOutcomeEvent } from './outcome-adapters.mjs';
import { assertOutcomeInput, outcomeClaim } from './outcome-contract.mjs';
import { loadOutcomeVerification } from './outcome-verification.mjs';
import { refreshLearningCandidates } from './learning.mjs';

export async function recordOutcomeObservation(root, input = {}, options = {}) {
  assertOutcomeInput(input);
  return mutateGrowthState(root, async (state, context) => {
    const cycle = state.cycles.find((entry) => entry.cycleId === input.cycleId);
    if (!cycle) throw new Error(`unknown growth cycle: ${input.cycleId}`);
    if (!['open', 'observing'].includes(cycle.state)) {
      throw new Error(`growth cycle is already terminal: ${cycle.state}`);
    }

    const verification = await loadOutcomeVerification(root, input.verificationRef, outcomeClaim(input), cycle, context.now);
    const adapted = adaptOutcomeEvent(input, cycle, { now: context.now, verification });
    const lessonKey = adapted.lessonKey;
    const observation = {
      schemaVersion: GROWTH_STATE_SCHEMA_VERSION,
      observationId: String(input.observationId || growthRecordId('observation', {
        cycleId: cycle.cycleId,
        adapter: adapted.adapter,
        classification: adapted.classification,
        claim: outcomeClaim(input),
        verification,
      })),
      createdAt: context.now,
      cycleId: cycle.cycleId,
      decisionId: cycle.decisionId,
      contextKey: cycle.contextKey,
      adapter: adapted.adapter,
      sourceOwner: adapted.sourceOwner,
      sourceRef: adapted.sourceRef,
      classification: adapted.classification,
      direction: adapted.direction,
      realObserved: adapted.realObserved,
      synthetic: adapted.synthetic,
      testFixture: adapted.testFixture,
      actualOutcomes: adapted.actualOutcomes,
      unexpectedEffects: adapted.unexpectedEffects,
      userCorrection: adapted.userCorrection,
      regressionOrRework: adapted.regressionOrRework,
      costImpact: adapted.costImpact,
      qualityImpact: adapted.qualityImpact,
      causalAssessment: adapted.causalAssessment,
      reusableLesson: adapted.reusableLesson,
      lessonKey,
      applicability: adapted.applicability,
      counterexamples: adapted.counterexamples,
      evidence: adapted.evidence,
      candidateOnly: true,
      verification,
    };
    assertOutcomeObservation(observation);
    if (state.observations.some((entry) => entry.observationId === observation.observationId)) {
      throw new Error(`duplicate outcome observation: ${observation.observationId}`);
    }
    state.observations.push(observation);
    cycle.updatedAt = context.now;
    cycle.outcomeObservationId = observation.observationId;
    cycle.outcomeClassification = observation.classification;
    cycle.lessonKey = lessonKey;

    if (observation.classification === 'evidence-insufficient'
      || observation.synthetic
      || observation.testFixture
      || !observation.realObserved) {
      cycle.state = 'observing';
      refreshLearningCandidates(state, context.now);
      return {
        changed: true,
        result: {
          status: 'observing',
          cycle,
          observation,
          episode: null,
          reason: 'The observation cannot close a real learning loop.',
        },
      };
    }

    const signal = state.signals.find((entry) => entry.signalId === cycle.signalIds[0]);
    const episode = {
      schemaVersion: 1,
      episodeId: String(input.episodeId || growthRecordId('episode', {
        observationId: observation.observationId,
        cycleId: cycle.cycleId,
      })),
      createdAt: context.now,
      state: 'outcome-verified',
      sourceDecisionId: cycle.decisionId,
      contextSnapshotId: cycle.snapshotId,
      originalProblem: signal?.problem || cycle.problemKey,
      selectedOption: cycle.selectedOption,
      expectedOutcomes: [...cycle.expectedOutcomes],
      actualOutcomes: [...observation.actualOutcomes],
      unexpectedEffects: [...observation.unexpectedEffects],
      userCorrection: observation.userCorrection,
      regressionOrRework: observation.regressionOrRework,
      causalAssessment: observation.causalAssessment,
      reusableLesson: observation.reusableLesson,
      confidenceBefore: Number.isFinite(input.confidenceBefore) ? input.confidenceBefore : 0.5,
      // Calibration belongs to Phase 6; classification alone must not invent confidence.
      confidenceAfter: input.confidenceBefore ?? 0.5,
      evidence: structuredClone(observation.evidence),
      promotionRecommendation: observation.reusableLesson ? 'observe-more' : 'none',
      applicability: [...observation.applicability],
      counterexamples: [...observation.counterexamples],
    };
    assertExperienceEpisode(episode);
    if (state.episodes.some((entry) => entry.episodeId === episode.episodeId)) {
      throw new Error(`duplicate experience episode: ${episode.episodeId}`);
    }
    state.episodes.push(episode);
    cycle.state = 'closed';
    cycle.episodeId = episode.episodeId;
    refreshLearningCandidates(state, context.now);
    return {
      changed: true,
      result: {
        status: 'closed',
        cycle,
        observation,
        episode,
      },
    };
  }, options);
}
