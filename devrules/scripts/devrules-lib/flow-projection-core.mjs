import crypto from 'node:crypto';

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, stable(value[key])]]
  )));
}

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(stable(value))).digest('hex')}`;
}

function unique(values) {
  return [...new Set((values || []).filter(Boolean))];
}

function gitEvidence(lifecycle) {
  return lifecycle?.currentBrief?.evidence?.find(({ kind }) => kind === 'git') || {};
}

function primaryActivation(plan) {
  return plan?.activations?.find(({ dependency }) => dependency !== true)
    || plan?.activations?.[0]
    || null;
}

function obligationRecord(obligation) {
  return {
    id: obligation.obligationId,
    routeId: obligation.routeId,
    target: String(obligation.target || obligation.id || ''),
    requiredAt: obligation.requiredAt,
    state: obligation.state,
    proofKinds: [...(obligation.proofKinds || [])],
  };
}

function groupedObligations(plan, boundary, routing) {
  const obligations = plan?.obligations || [];
  const canonicalCapabilities = plan?.host?.capabilitySlice?.capabilities || [];
  const boundaryCapabilities = boundary?.hostSupport?.capabilities || [];
  return {
    requiredReads: obligations.filter(({ kind }) => kind === 'read').map(obligationRecord),
    requiredConsiderations: (routing?.routes || [])
      .filter(({ invocationPolicy }) => invocationPolicy === 'default_standard')
      .map(({ id, target }) => ({ id, target })),
    requiredSkills: obligations.filter(({ kind }) => kind === 'skill').map(obligationRecord),
    requiredCapabilities: [
      ...canonicalCapabilities.map((entry) => ({
        id: entry.capability.identity,
        mode: entry.mode,
        limitations: [...(entry.limitations || [])],
      })),
      ...boundaryCapabilities.map((entry) => ({
        id: entry.id,
        mode: entry.mode,
        limitations: [...(entry.limitations || [])],
      })),
    ],
    requiredEvidence: obligations
      .filter(({ kind }) => ['action', 'artifact', 'evidence'].includes(kind))
      .map((entry) => ({ ...obligationRecord(entry), kind: entry.kind })),
    authorityGates: obligations.filter(({ kind }) => kind === 'decision').map((entry) => ({
      ...obligationRecord(entry),
      fact: String(entry.fact || ''),
      allowedOutcomes: [...(entry.allowedOutcomes || [])],
    })),
  };
}

function action(id, kind, owner, reason, value, protectedAction = false) {
  return { id, kind, owner, reason, value, protected: protectedAction };
}

function recommendedActions({ mode, routing, plan, lifecycle, session, boundary, obligations, primary }) {
  const actions = [];
  if (boundary?.outcome && boundary.outcome !== 'continue-current') {
    actions.push(action(
      `context-boundary:${boundary.outcome}`,
      boundary.requiredAction.kind,
      boundary.owner.id,
      boundary.reasonCodes.join(', '),
      boundary.requiredAction.value,
      boundary.outcome === 'authority-handoff',
    ));
  }
  if (['ambiguous', 'unresolved', 'no-match'].includes(routing.status)) {
    const candidate = routing.recovery?.[0];
    actions.push(action(
      'routing-recovery',
      'inspect',
      'fractal-routing',
      `routing is ${routing.status}`,
      candidate ? `inspect route ${candidate.id} -> ${candidate.target}` : 'inspect the routing receipt and smallest matching domain',
    ));
  }
  const hostMissing = [
    ...(plan?.host?.missingCapabilities || []),
    ...(plan?.host?.missingCanonicalCapabilities || []),
  ];
  if (plan?.status === 'blocked' || plan?.status === 'degraded') {
    actions.push(action(
      'resolve-host-capabilities',
      'inspect',
      'workflow-activation',
      `workflow activation is ${plan.status}`,
      hostMissing.length ? `resolve or use the documented fallback for ${hostMissing.join(', ')}` : 'inspect the degraded workflow capability slice',
    ));
  }
  const pendingRead = obligations.requiredReads.find(({ state }) => state === 'pending');
  if (pendingRead) {
    actions.push(action(
      pendingRead.id,
      'read',
      pendingRead.routeId,
      'required workflow read is pending at activation',
      pendingRead.target,
    ));
  }
  const pendingSkill = obligations.requiredSkills.find(({ state }) => state === 'pending');
  if (pendingSkill) {
    actions.push(action(
      pendingSkill.id,
      'inspect',
      pendingSkill.routeId,
      'required governed Skill is pending',
      `resolve Skill ${pendingSkill.target || pendingSkill.id} through the live catalog`,
    ));
  }
  const lifecycleRelevant = mode === 'map'
    || Boolean(lifecycle?.initiativeId)
    || Boolean(lifecycle?.currentBrief?.phase?.value);
  if (lifecycleRelevant) {
    for (const item of lifecycle?.currentBrief?.nextActions || []) {
      actions.push(action(
        `lifecycle:${item.kind}:${item.target}`,
        item.kind.includes('review') ? 'verify' : item.kind.includes('decide') ? 'decide' : 'execute',
        item.owner,
        `lifecycle overview recommends ${item.kind}`,
        item.target,
        item.kind.includes('decide'),
      ));
    }
  }
  const executionAdmitted = boundary?.outcome === 'continue-current'
    && ['direct', 'uncertain'].includes(routing.status)
    && plan?.status === 'active';
  if (!actions.length || (executionAdmitted
    && !actions.some(({ kind }) => ['decide', 'handoff', 'wait', 'stop'].includes(kind)))) {
    actions.push(action(
      'execute-current-owner',
      'execute',
      primary?.routeId || boundary?.owner?.id || 'current-agent',
      'no protected boundary or unmet activation prerequisite requires another transition',
      primary?.target || boundary?.requiredAction?.value || 'continue the current bounded task',
    ));
  }
  const seen = new Set();
  return actions.filter((entry) => {
    if (seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  }).slice(0, 8);
}

function flowPath({ routing, plan, lifecycle, obligations, boundary }) {
  const path = [];
  const routeRecords = [
    ...(routing.routes || []),
    ...(plan.activations || []).map(({ routeId, domain, target, dependency }) => ({
      id: routeId, domain, target, dependency,
    })),
  ].filter((route, index, values) => values.findIndex(({ id }) => id === route.id) === index);
  for (const route of routeRecords) {
    path.push({
      id: route.id,
      role: route.dependency ? 'discipline' : 'entry',
      status: route.dependency ? 'conditional' : 'current',
      target: route.target,
    });
  }
  const phase = lifecycle?.currentBrief?.phase;
  if (phase?.value) {
    path.push({ id: phase.value, role: 'coordinator', status: 'current', target: phase.source || '' });
  }
  if (obligations.requiredEvidence.length) {
    path.push({
      id: 'workflow-evidence',
      role: 'evidence',
      status: obligations.requiredEvidence.some(({ state }) => state === 'pending') ? 'next' : 'conditional',
      target: obligations.requiredEvidence.map(({ id }) => id).join(', '),
    });
  }
  if (boundary?.outcome && boundary.outcome !== 'continue-current') {
    path.push({
      id: boundary.outcome,
      role: 'handoff',
      status: boundary.status === 'waiting' ? 'protected' : 'next',
      target: boundary.owner.target,
    });
  }
  return path;
}

function projectionStatus({ routing, plan, lifecycle, boundary }) {
  if (routing.status === 'ambiguous') return 'ambiguous';
  if (['unresolved', 'no-match'].includes(routing.status)) return 'indeterminate';
  if (plan?.status === 'blocked' || lifecycle?.status === 'indeterminate') return 'indeterminate';
  if (plan?.status === 'degraded' || boundary?.status === 'degraded' || lifecycle?.status === 'partial') return 'degraded';
  return 'report';
}

export function buildFlowProjection({
  mode = 'explain',
  scope = 'current',
  repoName = '',
  routing,
  plan,
  lifecycle,
  session,
  boundary,
  generatedAt = new Date().toISOString(),
} = {}) {
  if (!routing || !plan || !lifecycle || !session || !boundary) {
    throw new Error('flow projection requires routing, workflow, lifecycle, session, and boundary inputs');
  }
  const git = gitEvidence(lifecycle);
  const primary = primaryActivation(plan);
  const obligations = groupedObligations(plan, boundary, routing);
  const recommended = recommendedActions({
    mode,
    routing,
    plan,
    lifecycle,
    session,
    boundary,
    obligations,
    primary,
  });
  const alternatives = (routing.recovery || []).slice(0, 2).map(({ id, target }) => ({
    id,
    when: `select when fresh routing evidence supports ${id}`,
    target,
  }));
  const limitations = unique([
    'read-only-projection',
    'routing-workflow-lifecycle-session-authorities-remain-canonical',
    'does-not-resolve-or-install-skills',
    'does-not-authorize-protected-actions',
    'does-not-execute-handoff-compaction-wait-or-new-task',
    ...(routing.status === 'not-requested' ? ['routing-not-evaluated-with-task-evidence'] : []),
    ...(plan.status === 'no-match' ? ['workflow-activation-plan-has-no-selected-route'] : []),
    ...(lifecycle.status === 'fail' ? ['lifecycle-overview-unavailable'] : []),
    ...(session.status === 'none' ? ['durable-workflow-session-not-active'] : []),
    ...(session.status === 'ambiguous' ? ['multiple-active-workflow-sessions'] : []),
    ...(obligations.requiredSkills.length ? ['required-skills-listed-but-live-resolution-not-run'] : []),
    ...(plan.host?.missingCapabilities || []).map((id) => `missing-workflow-capability:${id}`),
    ...(plan.host?.missingCanonicalCapabilities || []).map((id) => `missing-canonical-capability:${id}`),
    ...(boundary.limitations || []),
  ]);
  const current = {
    domainIds: unique((plan.activations || []).map(({ domain }) => domain)),
    routeIds: unique([
      ...(routing.routes || []).map(({ id }) => id),
      ...(plan.routing?.selectedRoutes || []),
      ...(session.routes || []),
    ]),
    primaryOwner: primary
      ? { id: primary.routeId, target: primary.target, domain: primary.domain }
      : { id: boundary.owner.id, target: boundary.owner.target, domain: '' },
    phaseId: lifecycle.currentBrief?.phase?.value || '',
    initiativeId: lifecycle.initiativeId || '',
    lifecycleState: lifecycle.currentBrief?.state || 'unknown',
    workflowSessionId: session.sessionId || '',
  };
  const semantic = {
    mode,
    scope,
    repository: { name: repoName, revision: git.head || '' },
    requestDigest: routing.inputProvenance?.interpretedPromptDigest || '',
    current,
    planId: plan.planId || '',
    boundaryId: boundary.decisionId,
    lifecycleState: current.lifecycleState,
    sessionState: session.attempt?.state || '',
  };
  const result = {
    schemaVersion: 1,
    command: 'flow',
    mode,
    scope,
    projectionId: digest(semantic),
    generatedAt,
    status: projectionStatus({ routing, plan, lifecycle, boundary }),
    repository: {
      name: repoName,
      identity: git.head ? `${git.branch || 'detached'}@${git.head.slice(0, 12)}` : 'unavailable',
      revision: git.head || '',
      dirty: Boolean(git.dirty),
    },
    request: {
      digest: routing.inputProvenance?.interpretedPromptDigest || '',
      interpretationStatus: routing.status,
      normalizationStatus: routing.interpretation?.status || 'unavailable',
      readOnly: true,
      effects: ['none'],
    },
    entry: {
      id: current.primaryOwner.id,
      kind: primary ? 'workflow' : current.primaryOwner.id ? 'direct' : 'unknown',
      why: routing.assessment?.reason || boundary.reasonCodes.join(', '),
      invocation: mode === 'explain' ? 'devrules flow explain' : 'devrules flow map',
    },
    current,
    path: flowPath({ routing, plan, lifecycle, obligations, boundary }),
    obligations,
    automaticSupports: [
      ...unique([
        ...(routing.routes || []).filter(({ dependency }) => dependency).map(({ id }) => id),
        ...(plan.activations || []).filter(({ dependency }) => dependency).map(({ routeId }) => routeId),
      ]).map((id) => ({ id, reason: 'routing dependency closure' })),
      ...(plan.host?.capabilitySlice?.capabilities || [])
        .filter(({ mode: capabilityMode }) => ['native', 'devrules-adapter'].includes(capabilityMode))
        .map(({ capability, mode: capabilityMode }) => ({ id: capability.identity, reason: `host support mode ${capabilityMode}` })),
    ],
    protectedActions: obligations.authorityGates.map(({ id, routeId }) => ({
      id,
      owner: routeId,
      requiredEvidence: [id],
    })),
    recommendedActions: recommended,
    nextAction: recommended[0] || null,
    alternatives,
    contextBoundary: {
      outcome: boundary.outcome,
      status: boundary.status,
      owner: boundary.owner,
      reasonCodes: boundary.reasonCodes,
      hostSupport: boundary.hostSupport,
    },
    receipts: {
      routing: routing.receiptId || null,
      workflow: plan.planId || null,
      session: session.sessionId ? `workflow-session:${session.sessionId}` : null,
      contextBoundary: boundary.decisionId,
    },
    limitations,
  };
  if (!validFlowProjection(result)) throw new Error('flow projection violates its schema');
  return result;
}

export function validFlowProjection(value) {
  return value?.schemaVersion === 1
    && value.command === 'flow'
    && ['explain', 'map'].includes(value.mode)
    && ['report', 'degraded', 'ambiguous', 'indeterminate'].includes(value.status)
    && typeof value.projectionId === 'string'
    && value.request?.readOnly === true
    && Array.isArray(value.request.effects)
    && value.current?.primaryOwner?.id
    && Array.isArray(value.path)
    && value.obligations
    && Array.isArray(value.recommendedActions)
    && Array.isArray(value.alternatives)
    && value.contextBoundary?.outcome
    && Array.isArray(value.limitations);
}

function compactValues(values, limit = 4) {
  const selected = values.slice(0, limit);
  const hidden = values.length - selected.length;
  return `${selected.join(', ') || '-'}${hidden > 0 ? `, +${hidden}` : ''}`;
}

export function renderFlowProjection(result) {
  const required = [
    ...result.obligations.requiredReads.map(({ target }) => target),
    ...result.obligations.requiredSkills.map(({ target, id }) => target || id),
    ...result.obligations.requiredEvidence.map(({ id }) => id),
  ];
  const lines = [
    `Flow ${result.mode}: ${result.status}`,
    `Owner: ${result.current.primaryOwner.id} -> ${result.current.primaryOwner.target}`,
    `Phase: ${result.current.phaseId || result.current.lifecycleState}`,
    `Routes: ${compactValues(result.current.routeIds)}`,
    `Required: ${compactValues(required)}`,
    `Next: ${result.nextAction?.value || 'inspect current evidence'}`,
  ];
  if (result.alternatives.length) lines.push(`Alternatives: ${compactValues(result.alternatives.map(({ id }) => id), 2)}`);
  if (result.limitations.length) lines.push(`Limits: ${compactValues(result.limitations, 3)}`);
  return lines.join('\n');
}
