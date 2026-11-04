import crypto from 'node:crypto';

export const GOAL_NO_PROGRESS_TURN_LIMIT = 3;
export const GOAL_IMMEDIATE_WAIT_STATES = Object.freeze(['awaiting-user-presence']);

const IMMEDIATE_WAIT_STATES = new Set(GOAL_IMMEDIATE_WAIT_STATES);

function observationText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function compactFingerprint(value, fallback = '') {
  const normalized = observationText(value);
  return normalized
    ? crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24)
    : fallback;
}

function causalFingerprint(observation) {
  const attemptKey = observationText(observation?.attemptKey);
  const blockerKey = observationText(observation?.blockerKey);
  if (!attemptKey && !blockerKey) return 'legacy-default';
  return compactFingerprint(JSON.stringify({ attemptKey, blockerKey }));
}

function visibleSignature(value) {
  const normalized = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return normalized ? crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24) : 'empty';
}

export function emptyGoalProgressGuard() {
  return {
    noProgressTurnCount: 0,
    lastVisibleSignature: '',
    lastCausalFingerprint: '',
    lastAuthoritativeStateFingerprint: '',
    lastProductStateFingerprint: '',
    checkpointCount: 0,
    acceptanceEvidenceCount: 0,
    acceptanceEvidenceIds: [],
  };
}

export function normalizeGoalProgressGuard(value) {
  const current = value || emptyGoalProgressGuard();
  const noProgressTurnCount = Number.isSafeInteger(current.noProgressTurnCount) && current.noProgressTurnCount >= 0
    ? current.noProgressTurnCount
    : 0;
  const checkpointCount = Number.isSafeInteger(current.checkpointCount) && current.checkpointCount >= 0
    ? current.checkpointCount
    : 0;
  const acceptanceEvidenceCount = Number.isSafeInteger(current.acceptanceEvidenceCount) && current.acceptanceEvidenceCount >= 0
    ? current.acceptanceEvidenceCount
    : 0;
  const acceptanceEvidenceIds = [...new Set(Array.isArray(current.acceptanceEvidenceIds)
    ? current.acceptanceEvidenceIds.filter((id) => typeof id === 'string' && id.trim() !== '')
    : [])].sort();
  return {
    noProgressTurnCount,
    lastVisibleSignature: typeof current.lastVisibleSignature === 'string' ? current.lastVisibleSignature : '',
    lastCausalFingerprint: typeof current.lastCausalFingerprint === 'string' ? current.lastCausalFingerprint : '',
    lastAuthoritativeStateFingerprint: typeof current.lastAuthoritativeStateFingerprint === 'string'
      ? current.lastAuthoritativeStateFingerprint
      : '',
    lastProductStateFingerprint: typeof current.lastProductStateFingerprint === 'string'
      ? current.lastProductStateFingerprint
      : '',
    checkpointCount,
    acceptanceEvidenceCount,
    acceptanceEvidenceIds,
  };
}

export function reconcileGoalProgressGuard(previous, observation, { threshold = GOAL_NO_PROGRESS_TURN_LIMIT } = {}) {
  if (!Number.isSafeInteger(threshold) || threshold < 1) throw new Error('progress guard threshold must be a positive integer');
  const effectiveThreshold = Math.min(threshold, GOAL_NO_PROGRESS_TURN_LIMIT);
  const current = normalizeGoalProgressGuard(previous);
  const checkpointCount = Number.isSafeInteger(observation?.checkpointCount) ? observation.checkpointCount : 0;
  const acceptanceEvidenceCount = Number.isSafeInteger(observation?.acceptanceEvidenceCount)
    ? observation.acceptanceEvidenceCount
    : 0;
  const acceptanceEvidenceIds = [...new Set(Array.isArray(observation?.acceptanceEvidenceIds)
    ? observation.acceptanceEvidenceIds
    : [])].sort();
  const evidenceAdvanced = acceptanceEvidenceCount > current.acceptanceEvidenceCount
    || acceptanceEvidenceIds.some((id) => !current.acceptanceEvidenceIds.includes(id));
  const attemptedTool = Boolean(observation?.attemptedTool);
  const recordedCheckpoint = checkpointCount > current.checkpointCount;
  const signature = visibleSignature(observation?.visibleOutput);
  const repeated = signature === 'empty' || signature === current.lastVisibleSignature;
  const causal = causalFingerprint(observation);
  const causalChanged = current.lastCausalFingerprint !== '' && causal !== current.lastCausalFingerprint;
  const authoritativeStateFingerprint = compactFingerprint(observation?.authoritativeStateDigest);
  const authoritativeStateAdvanced = authoritativeStateFingerprint !== ''
    && current.lastAuthoritativeStateFingerprint !== ''
    && authoritativeStateFingerprint !== current.lastAuthoritativeStateFingerprint;
  // When the product files are observable, only a product change is progress.
  // Receipts, readbacks, evidence notes and governance commits move the
  // workspace and the evidence ids without changing what a user can run.
  const productStateFingerprint = compactFingerprint(observation?.productStateDigest);
  const productObserved = productStateFingerprint !== '' && current.lastProductStateFingerprint !== '';
  const productAdvanced = productObserved && productStateFingerprint !== current.lastProductStateFingerprint;
  const progressed = productObserved ? productAdvanced : evidenceAdvanced || authoritativeStateAdvanced;
  const waitState = observationText(observation?.waitState);
  const immediateWait = IMMEDIATE_WAIT_STATES.has(waitState);
  const noProgressTurnCount = progressed
    ? 0
    : causalChanged
      ? 1
      : current.noProgressTurnCount + 1;
  const paperworkOnly = productObserved && !productAdvanced && (evidenceAdvanced || authoritativeStateAdvanced);
  const reason = immediateWait
    ? waitState
    : productAdvanced
      ? 'product-state-advanced'
      : paperworkOnly
        ? 'paperwork-without-product-change'
        : evidenceAdvanced
          ? 'acceptance-evidence-advanced'
          : authoritativeStateAdvanced
            ? 'authoritative-state-advanced'
            : causalChanged
              ? 'causal-attempt-changed-without-acceptance-progress'
              : attemptedTool
                ? 'tool-attempt-without-acceptance-progress'
                : recordedCheckpoint
                  ? 'checkpoint-without-acceptance-progress'
                  : signature === 'empty'
                    ? 'empty-visible-output-without-acceptance-progress'
                    : repeated
                      ? 'identical-visible-output-without-acceptance-progress'
                      : 'different-visible-output-without-acceptance-progress';
  return {
    state: {
      noProgressTurnCount,
      lastVisibleSignature: signature,
      lastCausalFingerprint: causal,
      lastAuthoritativeStateFingerprint: authoritativeStateFingerprint || current.lastAuthoritativeStateFingerprint,
      lastProductStateFingerprint: productStateFingerprint || current.lastProductStateFingerprint,
      checkpointCount,
      acceptanceEvidenceCount,
      acceptanceEvidenceIds,
    },
    pause: immediateWait,
    requiresAdaptation: !immediateWait && noProgressTurnCount >= effectiveThreshold,
    waitState: immediateWait ? waitState : '',
    resumeCondition: immediateWait
      ? observationText(observation?.resumeCondition) || 'observe the required human-presence action and changed authoritative state'
      : '',
    reason,
  };
}
