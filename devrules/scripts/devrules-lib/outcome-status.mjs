export const OUTCOME_STATUSES = Object.freeze([
  'pass',
  'degraded',
  'blocked',
  'fail',
  'unknown',
]);

const OUTCOME_SET = new Set(OUTCOME_STATUSES);
const DEFAULT_EXIT_CODES = Object.freeze({
  pass: 0,
  degraded: 0,
  blocked: 75,
  fail: 1,
  unknown: 2,
});

export function validOutcomeStatus(status) {
  return OUTCOME_SET.has(String(status || ''));
}
export function createOutcome(status, { reason = '', evidence = [] } = {}) {
  if (!validOutcomeStatus(status)) {
    throw new Error(`unsupported outcome status: ${String(status || '')}`);
  }
  if (!Array.isArray(evidence) || evidence.some((item) => typeof item !== 'string')) {
    throw new Error('outcome evidence must be an array of stable string references');
  }
  return {
    status,
    ...(String(reason).trim() ? { reason: String(reason).trim() } : {}),
    ...(evidence.length ? { evidence: [...new Set(evidence)] } : {}),
  };
}

export function outcomeExitCode(value) {
  const status = typeof value === 'string' ? value : value?.status;
  if (!validOutcomeStatus(status)) {
    throw new Error(`unsupported outcome status: ${String(status || '')}`);
  }
  return DEFAULT_EXIT_CODES[status];
}

export function classifyOutcome({
  failed = false,
  blocked = false,
  unknown = false,
  degraded = false,
  reason = '',
  evidence = [],
} = {}) {
  const status = failed
    ? 'fail'
    : blocked
      ? 'blocked'
      : unknown
        ? 'unknown'
        : degraded
          ? 'degraded'
          : 'pass';
  return createOutcome(status, { reason, evidence });
}
