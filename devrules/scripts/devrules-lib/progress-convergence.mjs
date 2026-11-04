const BLOCKER_STATES = Object.freeze({
  resource: 'queued-resource',
  'user-presence': 'awaiting-user-presence',
  'external-state': 'awaiting-external-change',
  authority: 'awaiting-authority',
  safety: 'blocked',
  unresolved: 'blocked',
});

function requiredText(value, name) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${name} is required`);
  return value.trim();
}

export function evaluateProgressContinuation({
  previousAttemptKey = '',
  attemptKey,
  blocker = 'none',
  runnableIndependentWork = false,
  resumeEvent = '',
} = {}) {
  const currentKey = requiredText(attemptKey, 'attemptKey');
  const previousKey = typeof previousAttemptKey === 'string' ? previousAttemptKey.trim() : '';
  if (blocker !== 'none' && !Object.hasOwn(BLOCKER_STATES, blocker)) {
    throw new Error(`unsupported blocker: ${blocker}`);
  }
  if (resumeEvent !== '' && resumeEvent !== 'resource-ready') {
    throw new Error(`unsupported resume event: ${resumeEvent}`);
  }

  const unchanged = previousKey !== '' && previousKey === currentKey;
  const resumedByResource = resumeEvent === 'resource-ready';
  if (resumedByResource && (blocker !== 'none' || !unchanged)) {
    throw new Error('resource-ready requires an unchanged, currently unblocked attempt');
  }
  const blockedState = blocker === 'none' && unchanged
    ? 'blocked'
    : BLOCKER_STATES[blocker];
  const executeBlockedAction = blocker === 'none' && (!unchanged || resumedByResource);
  const continueIndependentWork = !executeBlockedAction && Boolean(runnableIndependentWork);

  return {
    state: executeBlockedAction ? 'active' : blockedState,
    attemptKey: currentKey,
    attemptChanged: !unchanged,
    consumedResumeEvent: resumedByResource ? 'resource-ready' : '',
    executeBlockedAction,
    continueIndependentWork,
    suspendGoal: !executeBlockedAction && !continueIndependentWork,
    resumeCondition: executeBlockedAction
      ? ''
      : blocker === 'none'
        ? 'change the hypothesis, input, implementation, evidence source, or observed state'
        : blocker === 'resource'
          ? 'consume one machine-issued resource-ready reservation'
        : `observe a changed ${blocker} condition before deriving a new attempt key`,
  };
}
