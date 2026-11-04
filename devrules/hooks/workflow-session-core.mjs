import {
  evaluateWorkflowCompletionGate,
  mergeWorkflowActivationPlans,
  validateWorkflowActivationPlan,
  verifyWorkflowActivationPlan,
} from './workflow-activation-core.mjs';
import { workflowStableDigest } from './workflow-activation-contract.mjs';
import {
  WORKFLOW_SESSION_SCHEMA_VERSION,
  readSessionById,
  repoRef,
  safeRef,
  sessionId,
  sessionPath,
  validSession,
  writePrivateJson,
} from './workflow-session-store.mjs';

const ATTEMPT_STATES = new Set([
  'ready',
  'running',
  'awaiting-user-presence',
  'awaiting-external-change',
  'queued-resource',
  'blocked',
  'succeeded',
  'failed',
]);
const TERMINAL_ATTEMPT_STATES = new Set([
  'awaiting-user-presence',
  'awaiting-external-change',
  'queued-resource',
  'blocked',
  'succeeded',
]);
function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}


export async function initializeWorkflowSession(plan, options = {}) {
  const projectRef = repoRef(options.repo);
  const id = sessionId(options.sessionRef, projectRef);
  const planIssues = validateWorkflowActivationPlan(plan);
  if (planIssues.length) throw new Error(`workflow plan is invalid: ${planIssues[0]}`);
  const now = new Date(options.now || Date.now()).toISOString();
  const session = {
    schemaVersion: WORKFLOW_SESSION_SCHEMA_VERSION,
    recordType: 'devrules-workflow-session',
    sessionId: id,
    repoRef: projectRef,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    plan,
    evidence: { schemaVersion: 1, planId: plan.planId, observations: [] },
    authorizationReceiptIds: [],
    attempt: { key: '', state: 'ready', evidenceRef: '' },
    lastGate: {
      status: 'not-run',
      stage: '',
      reason: '',
      checkedAt: '',
    },
  };
  let current = null;
  try {
    current = (await readSessionById(projectRef, id, options)).value;
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  if (current && current.plan.planId !== plan.planId) {
    if (options.replaceActive !== true || current.status !== 'active') {
      throw new Error(`workflow session already exists with a different plan: ${id}`);
    }
    session.createdAt = current.createdAt;
    if (options.apply === true) await writePrivateJson(sessionPath(projectRef, id, options), session);
    return {
      schemaVersion: 1,
      command: 'workflow session init',
      status: options.apply === true ? 'replaced' : 'dry-run-replace',
      applied: options.apply === true,
      session,
    };
  }
  if (!current && options.apply === true) await writePrivateJson(sessionPath(projectRef, id, options), session);
  return {
    schemaVersion: 1,
    command: 'workflow session init',
    status: current ? 'current' : options.apply === true ? 'initialized' : 'dry-run',
    applied: options.apply === true && !current,
    session: current || session,
  };
}

function semanticObligation(obligation) {
  const semantic = structuredClone(obligation);
  delete semantic.state;
  return semantic;
}

export async function extendWorkflowSession(plan, options = {}) {
  const projectRef = repoRef(options.repo);
  const id = sessionId(options.sessionRef, projectRef);
  const planIssues = validateWorkflowActivationPlan(plan);
  if (planIssues.length) throw new Error(`workflow plan is invalid: ${planIssues[0]}`);
  let current;
  try {
    current = (await readSessionById(projectRef, id, options)).value;
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    return initializeWorkflowSession(plan, options);
  }
  if (current.status !== 'active') throw new Error('completed workflow session cannot accept a path-discovered plan');
  const mergedPlan = mergeWorkflowActivationPlans([current.plan, plan]);
  if (mergedPlan.planId === current.plan.planId) {
    return {
      schemaVersion: 1,
      command: 'workflow session extend',
      status: 'current',
      applied: false,
      session: current,
    };
  }
  const previousObligations = new Map(current.plan.obligations
    .map((item) => [item.obligationId, semanticObligation(item)]));
  const mergedObligations = new Map(mergedPlan.obligations
    .map((item) => [item.obligationId, semanticObligation(item)]));
  const retainedObservations = current.evidence.observations.filter((item) => {
    const previous = previousObligations.get(item.obligationId);
    const merged = mergedObligations.get(item.obligationId);
    return previous && merged && workflowStableDigest(previous) === workflowStableDigest(merged);
  });
  const now = new Date(options.now || Date.now()).toISOString();
  const next = {
    ...current,
    updatedAt: now,
    plan: mergedPlan,
    evidence: {
      ...current.evidence,
      planId: mergedPlan.planId,
      observations: retainedObservations,
    },
    lastGate: {
      status: 'not-run',
      stage: '',
      reason: 'workflow-plan-extended',
      checkedAt: '',
    },
    completionNotice: { fingerprint: '', notifiedAt: '' },
  };
  if (!validSession(next)) throw new Error('workflow session extension produced invalid state');
  if (options.apply === true) await writePrivateJson(sessionPath(projectRef, id, options), next);
  return {
    schemaVersion: 1,
    command: 'workflow session extend',
    status: options.apply === true ? 'extended' : 'dry-run-extend',
    applied: options.apply === true,
    session: next,
  };
}

function observation(input, plan) {
  if (!isObject(input)) throw new Error('workflow observation must be one object');
  const evidence = { schemaVersion: 1, planId: plan.planId, observations: [input] };
  const verification = verifyWorkflowActivationPlan(plan, evidence, { stage: 'activation' });
  const structuralIssues = verification.issues || [];
  if (structuralIssues.length) throw new Error(`workflow observation is invalid: ${structuralIssues[0]}`);
  return structuredClone(input);
}

async function mutateSession(options, mutate) {
  const projectRef = repoRef(options.repo);
  const id = String(options.sessionId || '');
  if (!/^workflow-session-[a-f0-9]{24}$/.test(id)) throw new Error('workflow session id is invalid');
  const { target, value } = await readSessionById(projectRef, id, options);
  const next = await mutate(structuredClone(value));
  next.updatedAt = new Date(options.now || Date.now()).toISOString();
  if (!validSession(next)) throw new Error('workflow session mutation produced invalid state');
  if (options.apply === true) await writePrivateJson(target, next);
  return next;
}

export async function observeWorkflowSession(input, options = {}) {
  const next = await mutateSession(options, (session) => {
    if (session.status !== 'active') throw new Error('completed workflow session cannot accept observations');
    const value = observation(input, session.plan);
    const existing = session.evidence.observations.findIndex(({ obligationId }) => obligationId === value.obligationId);
    if (existing >= 0) session.evidence.observations[existing] = value;
    else session.evidence.observations.push(value);
    return session;
  });
  return { schemaVersion: 1, command: 'workflow session observe', status: options.apply === true ? 'recorded' : 'dry-run', applied: options.apply === true, session: next };
}

export async function bindWorkflowAuthorization(receiptId, options = {}) {
  const value = String(receiptId || '');
  if (!/^authorization-[a-f0-9]{24}$/.test(value)) throw new Error('authorization receipt id is invalid');
  const next = await mutateSession(options, (session) => {
    session.authorizationReceiptIds = [...new Set([...session.authorizationReceiptIds, value])].sort();
    return session;
  });
  return { schemaVersion: 1, command: 'workflow session bind-authority', status: options.apply === true ? 'bound' : 'dry-run', applied: options.apply === true, session: next };
}

export async function updateWorkflowAttempt(input, options = {}) {
  if (!isObject(input)) throw new Error('workflow attempt input must be one object');
  const allowed = new Set(['key', 'state', 'evidenceRef']);
  const extras = Object.keys(input).filter((key) => !allowed.has(key));
  if (extras.length) throw new Error(`workflow attempt input has unsupported fields: ${extras.join(', ')}`);
  const key = safeRef(input.key, 'attempt key');
  const state = String(input.state || '');
  if (!ATTEMPT_STATES.has(state)) throw new Error(`attempt state must use: ${[...ATTEMPT_STATES].join(', ')}`);
  const evidenceRef = input.evidenceRef ? safeRef(input.evidenceRef, 'attempt evidenceRef') : '';
  let blocked = false;
  const next = await mutateSession(options, (session) => {
    if (session.attempt.key === key && TERMINAL_ATTEMPT_STATES.has(session.attempt.state)
      && state === 'running' && (!evidenceRef || evidenceRef === session.attempt.evidenceRef)) {
      blocked = true;
      return session;
    }
    session.attempt = { key, state, evidenceRef };
    return session;
  });
  return {
    schemaVersion: 1,
    command: 'workflow session attempt',
    status: blocked ? 'unchanged-retry-blocked' : options.apply === true ? 'updated' : 'dry-run',
    applied: options.apply === true && !blocked,
    blocked,
    session: next,
  };
}

export async function workflowSessionStatus(options = {}) {
  const projectRef = repoRef(options.repo);
  const id = String(options.sessionId || '');
  return { schemaVersion: 1, command: 'workflow session status', status: 'report', session: (await readSessionById(projectRef, id, options)).value };
}

export async function gateWorkflowSession(options = {}) {
  const stage = String(options.stage || 'before_completion');
  let gate;
  const next = await mutateSession(options, (session) => {
    const evidence = {
      ...session.evidence,
      observedAt: new Date(options.now || Date.now()).toISOString(),
      routingReceiptDigest: session.plan.routing.receiptDigest,
    };
    const hostGate = evaluateWorkflowCompletionGate(session.plan, evidence, {
      stage,
      now: options.now || Date.now(),
      completionScope: options.completionScope || 'all-obligations',
    });
    const verification = verifyWorkflowActivationPlan(session.plan, evidence, { stage });
    gate = session.plan.host?.guarantees?.completionGate === true
      ? hostGate
      : {
        ...hostGate,
        status: verification.status === 'pass' ? 'pass-instrumented' : 'blocked',
        blocked: verification.status !== 'pass',
        coverage: 'instrumented',
        reason: verification.status === 'pass' ? 'required-workflow-obligations-satisfied-without-host-stop-gate' : 'required-workflow-obligations-incomplete',
        verification,
      };
    session.lastGate = {
      status: gate.status,
      stage,
      reason: gate.reason,
      checkedAt: new Date(options.now || Date.now()).toISOString(),
    };
    return session;
  });
  return { schemaVersion: 1, command: 'workflow session gate', status: gate.status, blocked: gate.blocked,
    continuationAllowed: true, blockingScope: gate.blocked ? 'completion-claim' : '', coverage: gate.coverage, gate, session: next };
}

export async function completeWorkflowSession(options = {}) {
  let completed = false;
  const next = await mutateSession(options, (session) => {
    if (!['pass', 'pass-instrumented'].includes(session.lastGate.status)) {
      throw new Error('workflow session requires a current passing gate before completion');
    }
    session.status = 'completed';
    completed = true;
    return session;
  });
  return { schemaVersion: 1, command: 'workflow session complete', status: completed && options.apply === true ? 'completed' : 'dry-run', applied: completed && options.apply === true, session: next };
}

export async function activeWorkflowSessionContext(options = {}) {
  // Inventory is history, not authority for the current task. Explicit callers
  // may still inspect a retained session by its exact identity.
  if (!options.sessionId && !options.sessionRef) {
    return { status: 'none', context: '', sessionCount: 0, reason: 'exact-session-identity-required' };
  }
  const projectRef = repoRef(options.repo);
  let active;
  if (options.sessionId) {
    const id = String(options.sessionId);
    if (!/^workflow-session-[a-f0-9]{24}$/.test(id)) {
      throw new Error('sessionId must be an exact workflow-session ID');
    }
    let session;
    try {
      session = (await readSessionById(projectRef, id, options)).value;
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
      return {
        status: 'none', context: '', sessionCount: 0,
        sessionId: id, reason: 'selected-session-not-found',
      };
    }
    if (session.status !== 'active') {
      return {
        status: 'none', context: '', sessionCount: 0,
        sessionId: id, sessionStatus: session.status, reason: 'selected-session-not-active',
      };
    }
    active = [session];
  } else if (options.sessionRef) {
    const id = sessionId(options.sessionRef, projectRef);
    try {
      const session = (await readSessionById(projectRef, id, options)).value;
      active = session.status === 'active' ? [session] : [];
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
      active = [];
    }
  }
  if (active.length === 0) return { status: 'none', context: '', sessionCount: 0 };
  const session = active[0];
  const verification = verifyWorkflowActivationPlan(session.plan, session.evidence, { stage: 'before_completion' });
  const bounded = (values, limit = 8) => {
    const selected = values.slice(0, limit);
    const remaining = values.length - selected.length;
    return `${selected.join(',') || '-'}${remaining > 0 ? `,+${remaining}` : ''}`;
  };
  const context = [
    `<devrules-workflow-session id="${session.sessionId}" plan="${session.plan.planId}" status="${session.status}">`,
    `routes=${bounded(session.plan.routing.selectedRoutes)}`,
    `missing=${bounded(verification.missing.map(({ obligationId }) => obligationId))}`,
    `record-command="devrules workflow session observe --repo . --session ${session.sessionId} --input observation.json --apply --json"`,
    `authorizations=${bounded(session.authorizationReceiptIds)}`,
    `attempt=${session.attempt.key || '-'}:${session.attempt.state}`,
    `gate=${session.lastGate.status}:${session.lastGate.reason || '-'}`,
    '</devrules-workflow-session>',
  ].join(' ');
  return { status: 'active', context, sessionCount: 1, sessionId: session.sessionId };
}
