import { actor, choice, list, object, RESULTS, text, unique } from './contract.mjs';

export function negativeResults(round) {
  if (round.review) return round.review.results.filter((item) => item.status !== 'passed');
  if (!round.invalidated || !round.observation) return [];
  return round.criteria.filter((criterion) => round.observation.journeys.some((journey) => journey.outcomeId === criterion.outcomeId && journey.result === 'failed'))
    .map((criterion) => ({ criterionId: criterion.id, outcomeId: criterion.outcomeId, blocking: criterion.blocking, status: 'failed', reasons: ['interrupted-first-use-counterevidence'] }));
}

export function validateFirstUse(input, round, contract) {
  object(input, ['roundId', 'observer', 'journeys'], 'observation');
  if (input.roundId !== round.id) throw new Error('observation round mismatch');
  actor(input.observer, round.producerId, 'observer');
  const expected = new Set(round.packet.outcomes.map((item) => item.id));
  list(input.journeys, 'journeys').forEach((journey) => {
    object(journey, ['outcomeId', 'result', 'actions', 'observed', 'artifacts'], 'journey');
    if (!expected.has(journey.outcomeId)) throw new Error('observation references an outcome outside this phase');
    choice(journey.result, RESULTS, 'journey.result');
    text(journey.observed, 'journey.observed');
    list(journey.actions, 'journey.actions').forEach((action) => text(action, 'action'));
    list(journey.artifacts, 'journey.artifacts', { empty: journey.result === 'not-observed' });
  });
  unique(input.journeys, 'outcomeId', 'journeys');
  if (input.journeys.length !== expected.size) throw new Error('first-use observation must account for every assigned outcome');
  return structuredClone(input);
}

export function evaluateReview(input, round, state) {
  object(input, ['roundId', 'reviewer', 'criteria', 'resolutions'], 'review');
  if (input.roundId !== round.id || !round.observation) throw new Error('review requires the sealed first-use observation for this round');
  actor(input.reviewer, round.producerId, 'reviewer');
  const expected = state.contract.phases.find((phase) => phase.id === round.phaseId).criterionIds;
  const judgments = list(input.criteria, 'review.criteria');
  unique(judgments, 'criterionId', 'review.criteria');
  if (judgments.length !== expected.length || judgments.some((item) => !expected.includes(item.criterionId))) throw new Error('review must cover exactly the phase criteria');
  const results = judgments.map((item) => {
    object(item, ['criterionId', 'validity', 'counterexample', 'reason', 'result'], 'judgment');
    choice(item.validity, ['adequate', 'inadequate', 'unresolved'], 'criterion validity');
    choice(item.result, RESULTS, 'criterion result');
    text(item.counterexample, 'counterexample challenge'); text(item.reason, 'judgment reason');
    const criterion = round.criteria.find((entry) => entry.id === item.criterionId);
    const journey = round.observation.journeys.find((entry) => entry.outcomeId === criterion.outcomeId);
    const capable = journey.artifacts.some((entry) => entry.kind === criterion.method);
    const reasons = [];
    if (item.validity !== 'adequate') reasons.push('criterion-not-established');
    if (journey.result === 'failed') reasons.push('first-use-counterevidence');
    if (journey.result === 'not-observed') reasons.push('outcome-not-observed');
    if (!capable) reasons.push('missing-capable-evidence');
    // A UI agent cannot mint a human-study result just by naming a file.
    if (criterion.method === 'user-study') reasons.push('real-user-evidence-owner-required');
    if (item.result !== 'passed') reasons.push(item.result === 'failed' ? 'criterion-failed' : 'criterion-not-observed');
    const status = reasons.length ? (item.result === 'failed' || journey.result === 'failed' ? 'failed' : 'not-observed') : 'passed';
    return { ...item, outcomeId: criterion.outcomeId, blocking: criterion.blocking, status, reasons };
  });
  const resolutions = list(input.resolutions, 'resolutions', { empty: true });
  for (const resolution of resolutions) {
    object(resolution, ['roundId', 'criterionId', 'change'], 'resolution');
    text(resolution.change, 'resolution.change');
    const prior = state.rounds.find((entry) => entry.id === resolution.roundId);
    if (!prior || !negativeResults(prior).some((entry) => entry.criterionId === resolution.criterionId)) throw new Error('resolution must name an actual prior negative observation');
    if (!results.some((entry) => entry.criterionId === resolution.criterionId && entry.status === 'passed')) throw new Error('resolution requires current capable passing reobservation');
    const before = prior.observation.journeys.find((entry) => entry.outcomeId === state.contract.criteria.find((item) => item.id === resolution.criterionId).outcomeId);
    const after = round.observation.journeys.find((entry) => entry.outcomeId === before.outcomeId);
    const previousBytes = new Set(before.artifacts.map((artifact) => artifact.sha256));
    const method = round.criteria.find((criterion) => criterion.id === resolution.criterionId).method;
    if (!after.artifacts.some((artifact) => artifact.kind === method && !previousBytes.has(artifact.sha256))) throw new Error('relabeling or supplementing the same evidence without fresh capable bytes cannot resolve a negative observation');
  }
  return { input: structuredClone(input), results, resolutions: structuredClone(resolutions) };
}

export function experienceDecision(state) {
  const round = state.rounds.at(-1);
  if (!round) return { status: 'not-started', action: 'review', openFindings: [], progress: { gained: [], lost: [], noGainRounds: 0 } };
  const open = new Map();
  const proven = new Set();
  const everProven = new Set();
  let noGainRounds = 0;
  let regressionEpoch = 0;
  let gained = []; let lost = [];
  for (const entry of state.rounds.filter((item) => item.review || item.invalidated)) {
    gained = []; lost = [];
    const results = entry.review?.results || negativeResults(entry);
    for (const result of results) {
      if (result.status !== 'passed') {
        if (proven.delete(result.criterionId)) lost.push(result.criterionId);
        if (result.blocking) open.set(`${entry.id}:${result.criterionId}`, { roundId: entry.id, phaseId: entry.phaseId, criterionId: result.criterionId, status: result.status, reasons: result.reasons });
      }
    }
    for (const resolution of entry.review?.resolutions || []) open.delete(`${resolution.roundId}:${resolution.criterionId}`);
    for (const result of results) {
      if (result.status === 'passed' && ![...open.values()].some((finding) => finding.criterionId === result.criterionId) && !proven.has(result.criterionId)) {
        proven.add(result.criterionId);
        if (!everProven.has(result.criterionId)) gained.push(result.criterionId);
        everProven.add(result.criterionId);
      }
    }
    if (lost.length) regressionEpoch += 1;
    if (gained.length) noGainRounds = 0;
    else noGainRounds += 1;
  }
  const required = round.review?.results.filter((item) => item.blocking) || [];
  const status = !round.review ? 'review-required'
    : open.size || required.some((item) => item.status !== 'passed') ? 'changes-required' : 'accepted';
  const failed = [...open.values()].some((item) => item.status === 'failed');
  const needsObservation = !round.review || round.review.results.some((item) => item.status === 'not-observed');
  const currentFailed = round.review?.results.some((item) => item.status === 'failed');
  return {
    status, action: status === 'accepted' ? 'continue' : needsObservation || !currentFailed ? 'review' : failed ? 'repair' : 'review',
    phaseId: round.phaseId, roundId: round.id, candidateId: round.candidate.id,
    acceptanceScope: 'current-phase-only',
    openFindings: [...open.values()],
    progress: { gained, lost, proven: [...proven], regressionEpoch, noGainRounds, driftReviewRequired: status !== 'accepted' && noGainRounds >= 2 },
    evidenceScope: 'observed synthetic or agent-operated journeys; no claim of human preference or host scheduler control',
    trustBoundary: 'The host must authenticate actor transport references and actual operations. Local hashes bind bytes; they do not authenticate an actor or establish semantic truth.',
  };
}
