import { runtimeIsNewerThan } from './retrospective-runtime.mjs';

function timestampValue(value) {
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function calendarDaysBetween(start, end) {
  const startValue = timestampValue(start);
  const endValue = timestampValue(end);
  if (!startValue || !endValue || endValue < startValue) return 0;
  const startDate = new Date(startValue);
  const endDate = new Date(endValue);
  const startDay = Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate());
  const endDay = Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate());
  return Math.floor((endDay - startDay) / (24 * 60 * 60 * 1000));
}

export function mergeRetrospectiveCandidateLifecycle(candidate, previous, options = {}) {
  if (!previous) return candidate;
  const legacyStates = { accepted: 'reviewed', promoted: 'reviewed', monitored: 'reviewed', revise: 'revised', reported: candidate.lifecycle };
  const normalizedPrevious = legacyStates[previous.lifecycle] || previous.lifecycle;
  const preservedStates = new Set(['reviewed', 'rejected', 'proven', 'revised']);
  const lifecycle = preservedStates.has(normalizedPrevious) ? normalizedPrevious : candidate.lifecycle;
  const decisionAt = previous.decisionAt || null;
  const effectivenessAt = previous.promotion?.promotedAt || previous.promotedAt || decisionAt;
  const postDecisionSignals = decisionAt
    ? candidate.signals.filter((signal) => timestampValue(signal.timestamp) > timestampValue(decisionAt))
    : [];
  const effectivenessRuntime = previous.effectivenessRuntime || previous.promotedRuntime || null;
  const eligibleSignals = effectivenessRuntime
    ? postDecisionSignals.filter((signal) => (
        timestampValue(signal.timestamp) > timestampValue(effectivenessAt)
        && runtimeIsNewerThan(signal.devrulesRuntime, effectivenessRuntime)
      ))
    : [];
  const preEffectiveRuntimeCount = Math.max(0, postDecisionSignals.length - eligibleSignals.length);
  const runtimeAdvanced = effectivenessRuntime
    ? runtimeIsNewerThan(options.observedRuntime, effectivenessRuntime)
    : false;
  const observationDays = Math.max(7, Number(options.effectivenessObservationDays || 7));
  const observationWindowMature = calendarDaysBetween(effectivenessAt, options.observedAt) >= observationDays;
  let assessment = 'not-decided';
  if (decisionAt && eligibleSignals.length > 0) assessment = 'recurrence-observed';
  else if (decisionAt && !runtimeAdvanced) assessment = 'awaiting-effective-runtime';
  else if (decisionAt && !observationWindowMature) assessment = 'awaiting-observation-window';
  else if (decisionAt) assessment = 'no-recurrence-observed';
  return {
    ...candidate,
    lifecycle,
    decisionAt,
    decisionReason: previous.decisionReason || '',
    // Before the actor field existed, `decide` was explicitly user-owned.
    decisionActor: previous.decisionActor || (previous.decisionAt ? 'user' : ''),
    semanticReview: previous.semanticReview || null,
    promotedAt: previous.promotedAt || null,
    promotedRepoRef: previous.promotedRepoRef || '',
    decisionRuntime: previous.decisionRuntime || null,
    promotedRuntime: previous.promotedRuntime || null,
    promotion: previous.promotion || null,
    effectivenessRuntime,
    effectivenessAt,
    baselineCount: previous.baselineCount ?? candidate.observationCount,
    effectiveness: decisionAt
      ? {
          baselineCount: previous.baselineCount ?? candidate.observationCount,
          postDecisionCount: eligibleSignals.length,
          preEffectiveRuntimeCount,
          observationDays,
          observationWindowMature,
          assessment,
        }
      : {
          baselineCount: candidate.observationCount,
          postDecisionCount: 0,
          assessment: 'not-decided',
        },
  };
}

export function retrospectiveCandidateSortScore(candidate) {
  const categoryWeight = {
    'user-correction': 10,
    'scope-feedback': 9,
    'durable-priority': 8,
    'repeated-manual-work': 8,
    'route-or-capability-gap': 7,
    'verification-gap': 7,
    failure: 6,
    'verification-evidence': 0,
  };
  return (categoryWeight[candidate.category] || 1) * 1000
    + Math.min(candidate.familyCount, 100) * 5
    + Math.min(candidate.currentPeriodCount, 100)
    + Math.min(candidate.projectCount, 50);
}
