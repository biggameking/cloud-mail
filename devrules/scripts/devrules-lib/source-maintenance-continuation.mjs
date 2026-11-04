// Stateless dispatch guidance over existing source observations. This module
// never executes an action, grants authority, or owns a queue/lifecycle.
function receipt(observation, phase, nextAction, owner = 'shared-source-safety') {
  const fingerprint = observation?.sourceFingerprint || observation?.source?.fingerprint;
  return {
    schemaVersion: 1,
    owner,
    workflow: `workflows/${owner}.md`,
    phase,
    nextAction,
    authorityScope: 'routing-only',
    executionLane: 'inherit-session',
    cloudWorkflow: 'workflows/cloud-github-development.md',
    localAssistance: 'DevSpace',
    localAssistanceWorkflow: 'workflows/devspace-chatgpt-mcp-setup.md',
    blocksIndependentProjectWork: false,
    sourceFingerprint: typeof fingerprint === 'string' && fingerprint ? fingerprint : null,
    retryPolicy: 'changed-evidence-only-after-disposition',
    resumeGoal: 'original-project-goal',
    resumeRequiresFreshPreflight: true,
  };
}

export function sourceSyncContinuation(observation) {
  if (observation?.status === 'preserved') {
    return receipt(observation, 'source-settlement', 'classify-and-finalize-owned-work');
  }
  if (!['current', 'applied'].includes(observation?.status)) {
    return receipt(observation, 'source-repair', 'inspect-preserve-and-route-cause');
  }
  const carryOver = observation.carryOver;
  if (observation.workSettlement === 'pending'
    || carryOver?.settlement === 'pending'
    || carryOver?.outstandingCount > 0) {
    return receipt(observation, 'work-disposition', 'classify-owned-and-active-work', 'git-multi-device-sync');
  }
  if (carryOver?.settlement !== 'observed-items-settled'
    || carryOver?.outstandingCount !== 0
    || !receipt(observation).sourceFingerprint) {
    return receipt(observation, 'work-verification', 'observe-carry-over-without-claiming-settlement', 'git-multi-device-sync');
  }
  // Only observed work is settled. Unknown devices remain unknown; this asks
  // for fresh runtime/project proof, it never marks the original goal complete.
  return receipt(observation, 'project-resumption', 'verify-runtime-and-resume-original-goal');
}

export function sourcePublishContinuation(observation) {
  switch (observation?.status) {
    case 'development':
      return receipt(observation, 'source-settlement', 'classify-and-finalize-owned-work');
    case 'needs-release-preparation':
      return receipt(observation, 'release-preparation', 'prepare-reviewed-release-metadata');
    case 'ready-for-push':
      return receipt(observation, 'publication', 'publish-accepted-owned-delta-through-session-lane');
    case 'ready-for-tag':
      return receipt(observation, 'publication', 'verify-upstream-before-authorized-tag-creation');
    case 'tagged':
      return receipt(observation, 'publication', 'verify-tag-before-authorized-publication');
    case 'released':
      return receipt(observation, 'project-resumption', 'apply-verified-runtime-and-adapt-project');
    default:
      return receipt(observation, 'source-repair', 'inspect-preserve-and-route-cause');
  }
}
