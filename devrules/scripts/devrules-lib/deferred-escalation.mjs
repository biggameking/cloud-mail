/**
 * Deferred-episode age classification for the device commit ledger.
 *
 * A deferred authority state is a state to inspect, not a resting state. The
 * ledger already recorded such states on every run; nothing turned "how long
 * has this been deferred" into a level, so a divergence could rest for weeks
 * while every run faithfully re-reported it verbatim. This module supplies that
 * missing dimension.
 *
 * It classifies only. It never mutates Git, and it deliberately does not block:
 * detection is safe to automate, while blocking a publication remains an
 * explicit, authorized decision.
 */

export const DEFERRED_STATUS_PREFIX = 'deferred-';
export const ESCALATED_LEVELS = Object.freeze(['overdue', 'blocking']);
const HOUR_MS = 3_600_000;

/**
 * Compiled defaults. Changing these changes how soon an unowned divergence
 * becomes visible; they are intentionally generous so that the escalation
 * channel is not ignored for crying wolf.
 */
export const DEFAULT_DEFERRED_ESCALATION_THRESHOLDS = Object.freeze({
  agingHours: 24,
  overdueHours: 24 * 7,
  blockingHours: 24 * 14,
});

function environment(options = {}) {
  return options.env || process.env;
}

export function parseInstant(value) {
  const milliseconds = Date.parse(String(value || ''));
  return Number.isFinite(milliseconds) ? milliseconds : null;
}

function positiveHours(value, fallback) {
  const hours = Number(value);
  return Number.isFinite(hours) && hours > 0 ? hours : fallback;
}

export function isDeferredStatus(status) {
  return String(status || '').startsWith(DEFERRED_STATUS_PREFIX);
}

/**
 * Resolve the deferred-age thresholds. Explicit options win over the
 * environment override, which wins over the compiled defaults. Malformed input
 * never widens the window: an unusable value falls back to the previous tier
 * instead of silently disabling escalation.
 */
export function deferredEscalationThresholds(options = {}) {
  const env = environment(options);
  let fromEnvironment = {};
  const raw = env.DEVRULES_DEFERRED_ESCALATION;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) fromEnvironment = parsed;
    } catch {
      fromEnvironment = {};
    }
  }
  const explicit = options.deferredEscalation && typeof options.deferredEscalation === 'object'
    ? options.deferredEscalation : {};
  const defaults = DEFAULT_DEFERRED_ESCALATION_THRESHOLDS;
  const agingHours = positiveHours(explicit.agingHours ?? fromEnvironment.agingHours, defaults.agingHours);
  const overdueHours = Math.max(agingHours, positiveHours(explicit.overdueHours ?? fromEnvironment.overdueHours, defaults.overdueHours));
  const blockingHours = Math.max(overdueHours, positiveHours(explicit.blockingHours ?? fromEnvironment.blockingHours, defaults.blockingHours));
  return { agingHours, overdueHours, blockingHours };
}

/**
 * Classify how long a `deferred-*` authority state has persisted.
 *
 * Fail-closed applies to *visibility*, not to a synthesized age: a deferred
 * state with no usable first-observed timestamp is reported as `unclassified`
 * rather than silently treated as fresh or as overdue. Inventing either answer
 * would trade a false negative for a false positive, and an escalation channel
 * that cries wolf is one that gets ignored.
 */
export function classifyDeferredEscalation(input = {}) {
  const thresholds = input.thresholds || DEFAULT_DEFERRED_ESCALATION_THRESHOLDS;
  const status = String(input.status || '');
  if (!isDeferredStatus(status)) {
    return {
      level: 'none', applicable: false, ageHours: null, deferredSince: '',
      deadline: '', overdueByHours: null, message: '',
    };
  }
  const nowMs = parseInstant(input.now);
  const sinceMs = parseInstant(input.deferredSince);
  if (sinceMs === null || nowMs === null || sinceMs > nowMs) {
    return {
      level: 'unclassified', applicable: true, ageHours: null,
      deferredSince: String(input.deferredSince || ''), deadline: '', overdueByHours: null,
      message: 'This deferred authority state has no usable first-observed timestamp, so its age cannot be classified; record the ledger at least once.',
    };
  }
  const ageHours = (nowMs - sinceMs) / HOUR_MS;
  const level = ageHours >= thresholds.blockingHours ? 'blocking'
    : ageHours >= thresholds.overdueHours ? 'overdue'
      : ageHours >= thresholds.agingHours ? 'aging' : 'fresh';
  const nextThresholdHours = level === 'fresh' ? thresholds.agingHours
    : level === 'aging' ? thresholds.overdueHours : thresholds.blockingHours;
  const deadlineMs = sinceMs + nextThresholdHours * HOUR_MS;
  const message = level === 'fresh'
    ? 'Deferred state is within its review window.'
    : level === 'aging'
      ? `Deferred state has exceeded ${thresholds.agingHours}h; review the authority clone before it becomes overdue.`
      : level === 'overdue'
        ? `Deferred state has exceeded ${thresholds.overdueHours}h without disposition; it must be integrated, explicitly abandoned, or escalated.`
        : `Deferred state has exceeded ${thresholds.blockingHours}h; remote publication from this authority is not defensible until convergence is restored.`;
  return {
    level, applicable: true, ageHours, deferredSince: new Date(sinceMs).toISOString(),
    deadline: new Date(deadlineMs).toISOString(),
    overdueByHours: ESCALATED_LEVELS.includes(level) ? (ageHours - thresholds.overdueHours) : null,
    message,
  };
}

/**
 * Determine when the current deferred episode began. Any `deferred-*` status
 * continues the same episode as the previous `deferred-*` status, because the
 * finding under review is "this authority is not convergent", not the specific
 * sub-reason; a change of sub-reason must not silently reset the clock.
 */
export function deferredEpisodeStart(previous, observationStatus, checkedAt) {
  if (!isDeferredStatus(observationStatus)) return '';
  if (isDeferredStatus(previous?.status) && parseInstant(previous?.deferredSince) !== null) {
    return previous.deferredSince;
  }
  if (isDeferredStatus(previous?.status)) return '';
  return checkedAt;
}

export function buildDeferredEscalation(state, checkedAt, thresholds) {
  const deferredSince = String(state.deferredSince || '');
  const escalation = classifyDeferredEscalation({
    status: state.status, deferredSince, now: checkedAt, thresholds,
  });
  return {
    repositoryKey: state.repositoryKey || '',
    id: state.id,
    label: state.label,
    status: state.status,
    deferredSince: escalation.deferredSince || deferredSince,
    level: escalation.level,
    applicable: escalation.applicable,
    ageHours: escalation.ageHours,
    deadline: escalation.deadline,
    overdueByHours: escalation.overdueByHours,
    message: escalation.message,
  };
}

export function escalationForLedgerEntry(entry, checkedAt, thresholds) {
  return buildDeferredEscalation({
    repositoryKey: entry.repositoryKey,
    id: entry.id,
    label: entry.label,
    status: entry.status,
    deferredSince: entry.deferredSince,
  }, checkedAt, thresholds);
}

export function summarizeEscalations(escalations) {
  const applicable = escalations.filter((entry) => entry.applicable && entry.level !== 'none');
  const escalated = applicable.filter((entry) => ESCALATED_LEVELS.includes(entry.level));
  const ranked = ['blocking', 'overdue', 'aging', 'fresh', 'unclassified'];
  const highestDeferredLevel = ranked
    .find((level) => applicable.some((entry) => entry.level === level)) || 'none';
  const aged = applicable
    .filter((entry) => Number.isFinite(entry.ageHours))
    .sort((left, right) => right.ageHours - left.ageHours);
  return {
    deferredEscalationCount: applicable.length,
    escalatedDeferredCount: escalated.length,
    unclassifiedDeferredCount: applicable.filter((entry) => entry.level === 'unclassified').length,
    highestDeferredLevel,
    oldestDeferredAgeHours: aged.length ? aged[0].ageHours : null,
    oldestDeferredSince: aged.length ? aged[0].deferredSince : '',
  };
}
