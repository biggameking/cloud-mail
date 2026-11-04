import { assertNoKnownSecrets } from '../retrospective-privacy.mjs';

// An advisory working-set decision, never a task creation or Goal authority.
export function assessContextCapacity(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !['schemaVersion', 'effectiveTokens', 'windowTokens', 'nextWorkTokens', 'handoffReserveTokens',
      'safeBoundary', 'contextRelatedRegression', 'unchangedFailure', 'calibration'].includes(key))) throw new Error('capacity observation has an invalid shape');
  if (input.schemaVersion !== 1) throw new Error('capacity schemaVersion must be 1');
  const keys = ['effectiveTokens', 'windowTokens', 'nextWorkTokens', 'handoffReserveTokens'];
  for (const key of keys) {
    if (input[key] !== null && (!Number.isSafeInteger(input[key]) || input[key] < 0)) throw new Error(`capacity.${key} must be a nonnegative integer or null`);
  }
  for (const key of ['safeBoundary', 'contextRelatedRegression', 'unchangedFailure']) {
    if (typeof input[key] !== 'boolean') throw new Error(`capacity.${key} must be boolean`);
  }
  if (input.windowTokens === 0) throw new Error('capacity.windowTokens must be positive or null');
  const calibration = input.calibration ?? null;
  if (calibration !== null && (!Number.isSafeInteger(calibration.efficientLimitTokens) || calibration.efficientLimitTokens <= 0
    || typeof calibration.evidenceRef !== 'string' || !calibration.evidenceRef.trim())) throw new Error('capacity calibration requires an explicit limit and evidence reference');
  if (calibration && (calibration.evidenceRef.length > 256 || /[\r\n\0]/.test(calibration.evidenceRef)
    || assertNoKnownSecrets(calibration.evidenceRef).length)) throw new Error('capacity calibration reference is invalid');
  const limits = [input.windowTokens, calibration?.efficientLimitTokens].filter(Number.isFinite);
  const ceiling = limits.length ? Math.min(...limits) : null;
  const projectedTokens = keys.filter(key => key !== 'windowTokens').every(key => input[key] !== null)
    ? input.effectiveTokens + input.nextWorkTokens + input.handoffReserveTokens : null;
  if (projectedTokens !== null && !Number.isSafeInteger(projectedTokens)) throw new Error('projected capacity exceeds safe integer range');
  const pressure = projectedTokens !== null && ceiling !== null && projectedTokens >= ceiling;
  const needsRefresh = pressure || input.contextRelatedRegression;
  const recommendation = input.unchangedFailure ? 'diagnose-current'
    : needsRefresh ? input.safeBoundary ? 'handoff-at-boundary' : 'prepare-handoff' : 'continue-current';
  return {
    schemaVersion: 1, command: 'context capacity', status: 'report', recommendation,
    pressure, projectedTokens, ceilingTokens: ceiling,
    observationStatus: projectedTokens === null || ceiling === null ? 'unknown' : 'observed',
    calibrationRef: calibration?.evidenceRef ?? null,
    reason: input.unchangedFailure ? 'unchanged failure needs a changed causal attempt; context rotation cannot reset it'
      : input.contextRelatedRegression ? 'observed context-related regression'
        : pressure ? 'next work and handoff reserve reach the supplied capacity ceiling'
          : projectedTokens === null || ceiling === null ? 'capacity is not fully observed; no length-only handoff is justified' : 'next work fits the supplied capacity ceiling',
    automatic: false, nativeGoalTransferred: false,
  };
}
