export function supersedeParkedExecutionAttempt(registry, parkedEntry, identity, timestamp, terminalHistoryLimit) {
  const parkedTerminal = {
    lane: parkedEntry.lane,
    projectId: parkedEntry.projectId,
    taskId: parkedEntry.taskId,
    attemptKey: parkedEntry.attemptKey,
    ...(parkedEntry.attemptId ? { attemptId: parkedEntry.attemptId } : {}),
    ...(parkedEntry.dependencyDigest ? { dependencyDigest: parkedEntry.dependencyDigest } : {}),
    ...(parkedEntry.retryScope ? { retryScope: parkedEntry.retryScope } : {}),
    ...(parkedEntry.retryReason ? { retryReason: parkedEntry.retryReason } : {}),
    outcome: 'cancelled',
    finishedAt: timestamp,
    ...(identity.attemptId ? { supersededByAttemptId: identity.attemptId } : {}),
  };
  return {
    ...registry,
    entries: registry.entries.filter((entry) => entry !== parkedEntry),
    terminalAttempts: [...registry.terminalAttempts, parkedTerminal].slice(-terminalHistoryLimit),
    updatedAt: timestamp,
  };
}
