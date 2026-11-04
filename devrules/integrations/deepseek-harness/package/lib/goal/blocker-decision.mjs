import crypto from 'node:crypto';

import {
  GOAL_AUTHORITY_CLASSES,
  GOAL_CRITERION_ACTOR_KINDS,
  goalCriterionPolicy,
} from './constraint-admission.mjs';

export const GOAL_BLOCKER_DECISION_SCHEMA_VERSION = 3;
export const GOAL_BLOCKER_CLASSIFICATIONS = Object.freeze([
  'repairable-local',
  'repairable-delegatable',
  'user-presence-required',
  'transient-external',
  'resource-queued',
  'platform-unavailable-proxyable',
  'downstream-deferred',
  'already-authorized',
  'protected-authority',
  'safety-hard-stop',
  'truly-unresolved',
]);
export const GOAL_BLOCKER_DISPOSITIONS = Object.freeze([
  'repair', 'delegate', 'adapt-evidence', 'defer-criterion', 'execute-authorized',
  'continue-independent', 'await-user-presence', 'await-external-change', 'await-resource', 'request-authority',
  'reject-blocker', 'blocked',
]);

const NON_HUMAN_ROLES = new Set(['agent-role', 'workflow-role', 'fictional-role']);
const TERMINAL_AUTHORITY_CLASSES = new Set([
  'production', 'public-release', 'destructive', 'financial', 'credential', 'legal',
  'privacy', 'external-contact', 'material-product', 'ambiguous-target',
]);

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function requiredText(value, label, max = 1000) {
  const normalized = String(value ?? '').trim();
  if (!normalized) throw new Error(`${label} is required`);
  if (normalized.length > max) throw new Error(`${label} exceeds ${max} characters`);
  return normalized;
}

function optionalText(value, max = 1000) {
  const normalized = String(value ?? '').trim();
  if (normalized.length > max) throw new Error(`text exceeds ${max} characters`);
  return normalized;
}

function uniqueStrings(value, label, maximum = 64) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maximum) throw new Error(`${label} must be an array of at most ${maximum} strings`);
  const result = value.map((item, index) => requiredText(item, `${label}[${index}]`, 500));
  if (new Set(result).size !== result.length) throw new Error(`${label} must not contain duplicates`);
  return result;
}

function normalizeWorkItems(value, label, allowedStatuses) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 32) throw new Error(`${label} must be an array of at most 32 items`);
  const result = value.map((item, index) => {
    if (!isRecord(item)) throw new Error(`${label}[${index}] must be an object`);
    const status = requiredText(item.status, `${label}[${index}].status`, 100);
    if (!allowedStatuses.includes(status)) throw new Error(`${label}[${index}].status is unsupported`);
    return {
      id: requiredText(item.id, `${label}[${index}].id`, 200),
      status,
      evidenceRef: optionalText(item.evidenceRef, 500),
    };
  });
  if (new Set(result.map(({ id }) => id)).size !== result.length) throw new Error(`${label} ids must be unique`);
  return result;
}

function normalizeAlternatives(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 32) throw new Error('alternatives must be an array of at most 32 items');
  const statuses = ['available', 'attempted-failed', 'not-applicable', 'rejected-protected'];
  const result = value.map((item, index) => {
    if (!isRecord(item)) throw new Error(`alternatives[${index}] must be an object`);
    const status = requiredText(item.status, `alternatives[${index}].status`, 100);
    if (!statuses.includes(status)) throw new Error(`alternatives[${index}].status is unsupported`);
    return {
      id: requiredText(item.id, `alternatives[${index}].id`, 200),
      kind: requiredText(item.kind, `alternatives[${index}].kind`, 100),
      status,
      evidenceRef: optionalText(item.evidenceRef, 500),
    };
  });
  if (new Set(result.map(({ id }) => id)).size !== result.length) throw new Error('alternative ids must be unique');
  return result;
}

function normalizeAuthority(value = {}) {
  if (!isRecord(value)) throw new Error('authority must be an object');
  const actorKind = value.actorKind || 'none';
  const authorityClass = value.authorityClass || 'none';
  if (!GOAL_CRITERION_ACTOR_KINDS.includes(actorKind)) throw new Error(`authority.actorKind is unsupported: ${actorKind}`);
  if (!GOAL_AUTHORITY_CLASSES.includes(authorityClass)) throw new Error(`authority.authorityClass is unsupported: ${authorityClass}`);
  return {
    actorKind,
    authorityClass,
    alreadyAuthorized: value.alreadyAuthorized === true,
    evidenceRef: optionalText(value.evidenceRef, 500),
    goalId: optionalText(value.goalId, 200),
    actionDigest: optionalText(value.actionDigest, 100),
  };
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}

export function goalBlockerDecisionDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}

export function normalizeGoalObstacle(value) {
  if (!isRecord(value)) throw new Error('obstacle must be an object');
  const classification = requiredText(value.classification, 'obstacle.classification', 100);
  if (!GOAL_BLOCKER_CLASSIFICATIONS.includes(classification)) {
    throw new Error(`obstacle.classification is unsupported: ${classification}`);
  }
  return Object.freeze({
    obstacleId: requiredText(value.obstacleId || value.id, 'obstacle.obstacleId', 200),
    blockedAction: requiredText(value.blockedAction, 'obstacle.blockedAction', 1000),
    reason: requiredText(value.reason, 'obstacle.reason', 1000),
    classification,
    criterionId: optionalText(value.criterionId, 100),
    owner: optionalText(value.owner, 300),
    resumeCondition: optionalText(value.resumeCondition, 1000),
    diagnosticEvidenceRefs: uniqueStrings(value.diagnosticEvidenceRefs, 'obstacle.diagnosticEvidenceRefs'),
    independentWork: normalizeWorkItems(value.independentWork, 'obstacle.independentWork', ['available', 'completed', 'not-applicable', 'exhausted']),
    alternatives: normalizeAlternatives(value.alternatives),
    authority: normalizeAuthority(value.authority),
  });
}

function decisionBase(obstacle, disposition, explanation, extras = {}) {
  const decision = {
    schemaVersion: 1,
    obstacleId: obstacle.obstacleId,
    classification: obstacle.classification,
    criterionId: obstacle.criterionId,
    blockedAction: obstacle.blockedAction,
    disposition,
    recommendedAction: extras.recommendedAction || disposition,
    explanation,
    terminalEligible: extras.terminalEligible === true,
    protectedActionOnly: extras.protectedActionOnly === true,
    owner: obstacle.owner,
    resumeCondition: obstacle.resumeCondition,
  };
  return Object.freeze({ ...decision, digest: goalBlockerDecisionDigest(decision) });
}

function evaluateLegacyGoalBlockerDecision({ goal, obstacle: value }) {
  if (!goal) throw new Error('goal is required');
  const obstacle = normalizeGoalObstacle(value);
  const criterion = obstacle.criterionId
    ? (goal.acceptanceCriteria || []).find(({ id }) => id === obstacle.criterionId)
    : null;
  const policy = criterion ? goalCriterionPolicy(goal, criterion.id) : null;
  const availableIndependent = obstacle.independentWork.some(({ status }) => status === 'available');
  const availableAlternative = obstacle.alternatives.some(({ status }) => status === 'available');
  const nonHumanApproval = NON_HUMAN_ROLES.has(obstacle.authority.actorKind);

  const policyClass = policy?.authorityClass || 'none';
  const authorityClass = TERMINAL_AUTHORITY_CLASSES.has(policyClass) ? policyClass : obstacle.authority.authorityClass;
  const protectedBoundary = TERMINAL_AUTHORITY_CLASSES.has(authorityClass);
  const safetyHardStop = obstacle.classification === 'safety-hard-stop';
  const authorityObstacle = protectedBoundary || ['protected-authority', 'already-authorized', 'safety-hard-stop'].includes(obstacle.classification);
  const exactAuthority = !safetyHardStop && !nonHumanApproval
    && obstacle.authority.alreadyAuthorized && Boolean(obstacle.authority.evidenceRef)
    && obstacle.authority.goalId === goal.id
    && obstacle.authority.authorityClass === authorityClass
    && (!protectedBoundary || ['human', 'external-organization'].includes(obstacle.authority.actorKind))
    && obstacle.authority.actionDigest === goalBlockerDecisionDigest({ goalId: goal.id, blockedAction: obstacle.blockedAction, authorityClass });
  if (exactAuthority) {
    return decisionBase(obstacle, 'execute-authorized', 'Current authority evidence is bound to this goal, exact action and retained authority class.', {
      recommendedAction: 'execute only the scoped action under its existing authority and read back the result',
    });
  }
  if (nonHumanApproval && !protectedBoundary && !safetyHardStop && obstacle.classification === 'protected-authority') {
    return decisionBase(obstacle, 'delegate', 'Explicit internal review roles have no human consent requirement for this unprotected action.', {
      recommendedAction: 'delegate only the internal review and continue within existing task authority',
    });
  }
  if (authorityObstacle) {
    if (availableIndependent) {
      return decisionBase(obstacle, 'continue-independent', 'Pause the protected action; explicitly named independent work remains available.', {
        recommendedAction: 'continue only the named independent work; do not execute the protected action', protectedActionOnly: true,
      });
    }
    return decisionBase(obstacle, 'request-authority', safetyHardStop
      ? 'An active safety hard stop cannot be waived by an authority flag or role label.'
      : 'This action lacks current, exact scoped authority; an unknown owner remains unresolved.', {
      recommendedAction: safetyHardStop
        ? 'keep this action stopped; diagnose and resolve the safety condition without executing it'
        : 'finish safe preflight and resolve the exact authority or target before this action',
      protectedActionOnly: true,
    });
  }

  if (obstacle.classification === 'repairable-local') {
    return decisionBase(obstacle, 'repair', 'The obstacle is an in-scope repairable prerequisite.', {
      recommendedAction: 'diagnose the owning cause, make the smallest repair, rerun the original gate, and resume',
    });
  }
  if (obstacle.classification === 'repairable-delegatable') {
    return decisionBase(obstacle, 'delegate', 'The obstacle is bounded and can be solved without changing the parent goal.', {
      recommendedAction: 'delegate one bounded repair task and resume at the frozen parent checkpoint',
    });
  }
  if (obstacle.classification === 'platform-unavailable-proxyable') {
    if (!policy || ['user', 'safety'].includes(policy.source) || policy.verification !== 'proxy') {
      return decisionBase(obstacle, 'reject-blocker', 'The runtime cannot silently weaken a user or safety requirement; continue all independent work and preserve the exact unverified platform claim.', {
        recommendedAction: 'continue independent implementation and request only the exact protected evidence when it becomes the next required action',
      });
    }
    return decisionBase(obstacle, 'adapt-evidence', 'The current environment cannot observe the full platform claim, but a bounded proxy can prove a declared subset.', {
      recommendedAction: 'run the strongest available proxy, limit the claim to what it observes, and defer only final target evidence',
    });
  }
  if (obstacle.classification === 'downstream-deferred') {
    if (!criterion || !policy || ['user', 'safety'].includes(policy.source) || policy.applicability === 'current' || (goal.acceptanceCriteria || []).length <= 1) {
      return decisionBase(obstacle, 'reject-blocker', 'A required current, user/safety or sole objective criterion cannot be deferred autonomously.', {
        recommendedAction: 'continue independent work and preserve the requirement for its exact protected stage',
      });
    }
    return decisionBase(obstacle, 'defer-criterion', 'The criterion belongs to a later platform, release, or operational phase and does not define current completion.', {
      recommendedAction: 'move only this criterion to the downstream evidence backlog and continue the current phase',
    });
  }
  if (availableIndependent) {
    return decisionBase(obstacle, 'continue-independent', 'Independent in-scope work remains runnable, so the whole goal cannot be blocked.', {
      recommendedAction: 'continue the named independent work while pausing only the affected action',
    });
  }
  if (availableAlternative) {
    return decisionBase(obstacle, 'repair', 'A safe alternative remains available, so terminal blocking is premature.', {
      recommendedAction: 'execute the highest-information safe alternative and re-evaluate the original action',
    });
  }

  if (obstacle.classification === 'user-presence-required') {
    return decisionBase(obstacle, 'await-user-presence', 'The blocked action requires deliberate foreground human presence and cannot be retried autonomously.', {
      recommendedAction: 'pause the goal and resume only after the named human action changes authoritative state',
      protectedActionOnly: true,
    });
  }
  if (obstacle.classification === 'transient-external') {
    return decisionBase(obstacle, 'await-external-change', 'The next action depends on external state that has not changed.', {
      recommendedAction: 'pause only the affected action and resume on one concrete external change event',
      protectedActionOnly: true,
    });
  }
  if (obstacle.classification === 'resource-queued') {
    return decisionBase(obstacle, 'await-resource', 'A task-owned resource is currently unavailable or owned elsewhere.', {
      recommendedAction: 'preserve the operation and resume only from a machine resource-ready reservation',
      protectedActionOnly: true,
    });
  }
  if (obstacle.classification === 'truly-unresolved') {
    const allIndependentExhausted = obstacle.independentWork.every(({ status }) => ['completed', 'not-applicable', 'exhausted'].includes(status));
    const allAlternativesExhausted = obstacle.alternatives.length > 0
      && obstacle.alternatives.every(({ status, evidenceRef }) => status !== 'available' && (status === 'not-applicable' || Boolean(evidenceRef)));
    const evidenceClosed = obstacle.diagnosticEvidenceRefs.length > 0 && allIndependentExhausted && allAlternativesExhausted;
    const currentBlockingCriterion = Boolean(criterion && policy?.blocking !== false);
    if (currentBlockingCriterion && evidenceClosed && obstacle.owner && obstacle.resumeCondition) {
      return decisionBase(obstacle, 'blocked', 'The admitted current requirement is unreachable after evidence-backed remediation and no authorized alternative remains.', {
        recommendedAction: 'suspend the goal and resume only when the named condition changes',
        terminalEligible: true,
        protectedActionOnly: true,
      });
    }
    return decisionBase(obstacle, 'reject-blocker', 'Terminal blocking lacks an admitted current criterion, closed diagnostic evidence, exhausted alternatives, an owner, or a concrete resume condition.', {
      recommendedAction: 'collect bounded read-only diagnostic evidence and classify the obstacle; keep the original action paused',
      protectedActionOnly: true,
    });
  }

  return decisionBase(obstacle, 'reject-blocker', 'The obstacle did not establish a blocking disposition.', {
    recommendedAction: 'continue the smallest safe evidence-bearing action',
  });
}

// Versions 1 and 2 are retained solely for deterministic replay of stored decisions.
// New checkpoints and role resolutions always enter the current version.
export function evaluateGoalBlockerDecision({ goal, obstacle: value, schemaVersion = GOAL_BLOCKER_DECISION_SCHEMA_VERSION }) {
  if (![1, 2, GOAL_BLOCKER_DECISION_SCHEMA_VERSION].includes(schemaVersion)) throw new Error('unsupported blocker decision version');
  const obstacle = normalizeGoalObstacle(value);
  let decision = evaluateLegacyGoalBlockerDecision({ goal, obstacle });
  if (schemaVersion === 1) return decision;
  if (obstacle.classification === 'user-presence-required') {
    const policy = goalCriterionPolicy(goal, obstacle.criterionId);
    const authorityClass = TERMINAL_AUTHORITY_CLASSES.has(policy?.authorityClass)
      ? policy.authorityClass : obstacle.authority.authorityClass;
    const protectedBoundary = TERMINAL_AUTHORITY_CLASSES.has(authorityClass);
    const availableIndependent = obstacle.independentWork.some(({ status }) => status === 'available');
    const alternativesClosed = obstacle.alternatives.length > 0
      && obstacle.alternatives.every(({ status, evidenceRef }) => status !== 'available' && Boolean(evidenceRef));
    const presenceProven = protectedBoundary
      && ['human', 'external-organization'].includes(obstacle.authority.actorKind)
      && policy?.blocking !== false && policy?.applicability === 'current'
      && obstacle.diagnosticEvidenceRefs.length > 0 && alternativesClosed
      && obstacle.owner && obstacle.resumeCondition;
    const authorityResolvesDecision = decision.disposition === 'execute-authorized'
      && !['credential', 'privacy'].includes(authorityClass);
    if (availableIndependent) {
      decision = decisionBase(obstacle, 'continue-independent', 'A presence claim pauses only its action; independent work remains available.', {
        recommendedAction: 'continue the named independent work and preserve the exact pending action', protectedActionOnly: true,
      });
    } else if (!protectedBoundary && NON_HUMAN_ROLES.has(obstacle.authority.actorKind)) {
      decision = decisionBase(obstacle, 'delegate', 'Internal testing and review do not require a natural person.', {
        recommendedAction: 'perform the internal test or review directly, or delegate when authorized; collect actual runtime evidence',
      });
    } else if (presenceProven && !authorityResolvesDecision) {
      decision = decisionBase(obstacle, 'await-user-presence', 'Current diagnostic evidence binds one genuinely human-only interaction to a current criterion.', {
        recommendedAction: 'pause only this action; request the named human interaction once and resume on its observed state change', protectedActionOnly: true,
      });
    } else if (!authorityResolvesDecision) {
      decision = decisionBase(obstacle, 'reject-blocker', 'A presence label has not established a current human-only dependency with diagnostic evidence, exhausted alternatives, an owner and a resume condition.', {
        recommendedAction: 'collect bounded read-only evidence; resolve ordinary tests through available runtime automation, retain any protected operation paused, and do not request generic manual acceptance',
        protectedActionOnly: true,
      });
    }
  }
  if (schemaVersion >= 3 && decision.disposition === 'request-authority'
    && obstacle.classification !== 'safety-hard-stop') {
    const policy = goalCriterionPolicy(goal, obstacle.criterionId);
    const authorityClass = TERMINAL_AUTHORITY_CLASSES.has(policy?.authorityClass)
      ? policy.authorityClass : obstacle.authority.authorityClass;
    if (!TERMINAL_AUTHORITY_CLASSES.has(authorityClass)) {
      decision = decisionBase(obstacle, 'reject-blocker', 'An approval label or unanswered agent question is not evidence of a retained authority boundary.', {
        recommendedAction: 'revalidate standing task authority and the exact protected boundary; perform ordinary preparation or review directly, or delegate only when supported and authorized; do not dispatch an unresolved protected action',
        protectedActionOnly: true,
      });
    }
  }
  const { digest: _digest, ...body } = decision;
  const current = { ...body, schemaVersion };
  return Object.freeze({ ...current, digest: goalBlockerDecisionDigest(current) });
}

export function legacyAttemptObstacle(state, attempt = {}) {
  const kind = String(attempt.blockerKind || 'unresolved');
  const reason = String(attempt.reason || 'The attempted action did not complete.');
  const explicitActor = attempt.actorKind || 'none';
  const explicitClass = attempt.authorityClass || 'none';
  const pseudoHumanApproval = NON_HUMAN_ROLES.has(explicitActor) && explicitClass === 'none' && kind === 'authority';
  const classification = pseudoHumanApproval
    ? 'repairable-delegatable'
    : kind === 'resource'
      ? 'resource-queued'
      : kind === 'user-presence'
        ? 'user-presence-required'
      : kind === 'external-state'
        ? 'transient-external'
        : kind === 'authority'
          ? 'protected-authority'
          : kind === 'safety'
            ? 'safety-hard-stop'
            : 'truly-unresolved';
  const authorityClass = attempt.authorityClass || (kind === 'authority'
    ? 'none' // Prose cannot establish a protected boundary; the current policy or explicit class must do so.
    : kind === 'safety'
      ? (/(?:payment|money|付款|资金)/i.test(reason) ? 'financial' : 'destructive')
      : 'none');
  return {
    obstacleId: String(attempt.blockerKey || attempt.key || 'legacy-obstacle'),
    blockedAction: reason,
    reason,
    classification,
    criterionId: String(attempt.criterionId || ''),
    owner: String(attempt.owner || ''),
    resumeCondition: String(attempt.resumeCondition || ''),
    diagnosticEvidenceRefs: attempt.diagnosticEvidenceRefs || [],
    independentWork: attempt.runnableIndependentWork
      ? [{ id: 'legacy-independent-work', status: 'available', evidenceRef: '' }]
      : [],
    alternatives: attempt.alternatives || [],
    authority: {
      actorKind: explicitActor,
      authorityClass: pseudoHumanApproval ? 'none' : authorityClass,
      alreadyAuthorized: attempt.alreadyAuthorized === true,
      evidenceRef: String(attempt.authorityEvidenceRef || ''),
      goalId: String(attempt.authorityGoalId || ''),
      actionDigest: String(attempt.authorityActionDigest || ''),
    },
  };
}
