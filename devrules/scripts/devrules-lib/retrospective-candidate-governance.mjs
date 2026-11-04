const USER_DECISION_CATEGORIES = new Set([
  'user-correction',
  'durable-priority',
  'scope-feedback',
]);

const SHARED_BEHAVIOR_OWNERS = new Set([
  'agent-rule-or-workflow',
  'change-health',
  'root-cause-workflow-or-script',
  'routing-skill-or-tool',
  'script-workflow-or-template',
]);

const IMPORTANCE_RANK = new Map([
  ['informational', 0],
  ['routine', 1],
  ['important', 2],
]);

function validImportance(value) {
  return IMPORTANCE_RANK.has(value) ? value : null;
}

function validDecisionAuthority(value) {
  return value === 'user' || value === 'agent' ? value : null;
}

export function retrospectiveCandidateGovernance(candidate = {}) {
  if (candidate.category === 'verification-evidence') {
    return {
      importance: 'informational',
      decisionAuthority: 'agent',
      reason: 'positive verification evidence is retained for measurement and does not request a policy change',
    };
  }

  const crossProject = Number(candidate.projectCount || 0) > 1;
  const repeatedAcrossFamilies = Number(candidate.familyCount || 0) > 2;
  const sharedBehavior = SHARED_BEHAVIOR_OWNERS.has(candidate.owner);
  if (
    USER_DECISION_CATEGORIES.has(candidate.category)
    || crossProject
    || (sharedBehavior && repeatedAcrossFamilies)
  ) {
    return {
      importance: 'important',
      decisionAuthority: 'user',
      reason: USER_DECISION_CATEGORIES.has(candidate.category)
        ? 'the candidate changes behavior derived from explicit user governance'
        : 'the candidate may change shared behavior across projects or repeated task families',
    };
  }

  return {
    importance: 'routine',
    decisionAuthority: 'agent',
    reason: 'the candidate is bounded, reversible, and has no current evidence of cross-project policy impact',
  };
}

export function candidateGovernance(candidate = {}) {
  const classified = retrospectiveCandidateGovernance(candidate);
  const stored = candidate.governance || {};
  const storedImportance = validImportance(stored.importance);
  const importance = storedImportance
    && IMPORTANCE_RANK.get(storedImportance) > IMPORTANCE_RANK.get(classified.importance)
    ? storedImportance
    : classified.importance;
  const storedAuthority = validDecisionAuthority(stored.decisionAuthority);
  const decisionAuthority = importance === 'important'
    || classified.decisionAuthority === 'user'
    || storedAuthority === 'user'
    ? 'user'
    : 'agent';
  const storedControls = classified.decisionAuthority !== 'user'
    && (storedAuthority === 'user' || storedImportance === 'important');
  const reason = storedControls
    ? stored.reason || 'previously recorded stricter governance is retained'
    : classified.reason;
  return {
    importance,
    decisionAuthority,
    reason,
  };
}

export function assertRetrospectiveDecisionAuthority(candidate, actor) {
  const governance = candidateGovernance(candidate);
  if (governance.decisionAuthority === 'user' && actor !== 'user') {
    throw new Error(`candidate ${candidate.candidateId} is important and requires a user decision`);
  }
  return governance;
}

export function validateRetrospectiveDecisionRequest(options = {}) {
  const candidateId = String(options.candidate || '');
  const group = String(options.group || '');
  const decision = String(options.decision || '');
  const reason = String(options.reason || '').trim();
  const actor = String(options.actor || 'user').trim();
  if (Boolean(candidateId) === Boolean(group)) throw new Error('retrospective decide requires exactly one of --candidate <id> or --group <category>:<owner>');
  if (group && !/^[a-z0-9-]+:[a-z0-9-]+$/.test(group)) throw new Error('retrospective decide --group must be <category>:<owner>');
  if (!['reviewed', 'rejected', 'proven', 'revised'].includes(decision)) {
    throw new Error('retrospective decide requires --decision reviewed|rejected|proven|revised');
  }
  if (!reason) throw new Error('retrospective decide requires --reason <text>');
  if (!['user', 'agent'].includes(actor)) throw new Error('retrospective decide requires --actor user|agent');
  return { candidateId, group, decision, reason, actor };
}

const UNDECIDED_LIFECYCLES = new Set(['observed', 'corroborated']);

// Undecided candidates of one category and owner, decided together.
export function retrospectiveDecisionGroup(candidates, group) {
  const [category, owner] = String(group).split(':');
  return (candidates || []).flatMap((candidate, index) => (
    candidate.category === category && candidate.owner === owner && UNDECIDED_LIFECYCLES.has(candidate.lifecycle)
      ? [index] : []
  ));
}

export function recordRetrospectiveDecision(candidate, input) {
  const governance = assertRetrospectiveDecisionAuthority(candidate, input.actor);
  return {
    ...candidate,
    governance,
    lifecycle: input.decision,
    decisionAt: candidate.decisionAt || input.now,
    decisionReason: input.reason,
    decisionActor: input.actor,
    baselineCount: candidate.baselineCount ?? candidate.observationCount,
    decisionRuntime: candidate.decisionRuntime || input.runtime,
  };
}

export function assertRetrospectivePromotionAuthority(candidate) {
  const governance = candidateGovernance(candidate);
  const actor = candidate.decisionActor || (candidate.decisionAt ? 'user' : '');
  if (governance.decisionAuthority === 'user' && actor !== 'user') {
    throw new Error(`candidate ${candidate.candidateId} is important and requires a recorded user decision before promotion`);
  }
  return governance;
}

export function validateRetrospectivePromotionEvidence(options = {}) {
  const outcomeEvidence = String(options.outcomeEvidence || options['outcome-evidence'] || '').trim();
  const rollbackIdentity = String(options.rollbackIdentity || options['rollback-identity'] || '').trim();
  if (!outcomeEvidence) throw new Error('retrospective promote requires --outcome-evidence <reference>');
  if (!rollbackIdentity) throw new Error('retrospective promote requires --rollback-identity <id>');
  return { outcomeEvidence, rollbackIdentity };
}
