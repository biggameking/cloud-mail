import crypto from 'node:crypto';
import { assessContextCapacity } from './context-management/capacity.mjs';

export const CONTEXT_BOUNDARY_OUTCOMES = Object.freeze([
  'continue-current',
  'compact-current',
  'isolate-side-inquiry',
  'same-phase-recovery-handoff',
  'lifecycle-phase-handoff',
  'await-external-change',
  'authority-handoff',
  'start-bounded-new-task',
  'stop-after-current-phase',
]);

const DEFAULT_OWNER = Object.freeze({
  id: 'product-development-lifecycle',
  kind: 'workflow',
  target: 'workflows/product-development-lifecycle.md',
});

const OUTCOME_CONTRACTS = Object.freeze({
  'continue-current': {
    owner: DEFAULT_OWNER,
    capabilities: [],
    action: { kind: 'execute', value: 'continue the current bounded work under its current owner' },
  },
  'compact-current': {
    owner: DEFAULT_OWNER,
    capabilities: [],
    action: { kind: 'compact', value: 'compact in place without changing phase, goal, evidence, or authority identity' },
  },
  'isolate-side-inquiry': {
    owner: { id: 'side-inquiry', kind: 'workflow', target: 'workflows/side-inquiry.md' },
    capabilities: [
      'conversation.snapshot@1',
      'conversation.isolated-thread@1',
      'conversation.selective-transfer@1',
    ],
    action: { kind: 'handoff', value: 'open a read-only isolated inquiry and transfer back only an explicit result' },
  },
  'same-phase-recovery-handoff': {
    owner: { id: 'error-continue', kind: 'workflow', target: 'workflows/error-continue.md' },
    capabilities: ['goal.continuation@1'],
    action: { kind: 'handoff', value: 'prepare the existing same-phase recovery handoff with compact context pointers' },
  },
  'lifecycle-phase-handoff': {
    owner: DEFAULT_OWNER,
    capabilities: ['goal.continuation@1'],
    action: { kind: 'handoff', value: 'dispatch the accepted phase through the existing lifecycle handoff contract' },
  },
  'await-external-change': {
    owner: { id: 'goal-kernel', kind: 'module', target: 'modules/goal-kernel/module.json' },
    capabilities: ['goal.external-wait@1'],
    action: { kind: 'wait', value: 'suspend only the unchanged attempt until materially new external or resource evidence exists' },
  },
  'authority-handoff': {
    owner: { id: 'safety-bottom-line', kind: 'rule', target: 'rules/safety-bottom-line.md' },
    capabilities: [],
    action: { kind: 'decision', value: 'hand the exact protected decision or presence-bound action to its authority owner' },
  },
  'start-bounded-new-task': {
    owner: { id: 'governed-orchestration', kind: 'workflow', target: 'workflows/governed-orchestration.md' },
    capabilities: ['orchestration.isolation@1'],
    action: { kind: 'handoff', value: 'start one independently owned bounded task without changing the current phase authority' },
  },
  'stop-after-current-phase': {
    owner: DEFAULT_OWNER,
    capabilities: ['goal.continuation@1'],
    action: { kind: 'stop', value: 'finish the accepted current phase and emit only the existing continuation artifact' },
  },
});

const HOST_STATES = new Set(['available', 'degraded', 'unavailable', 'unknown']);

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

function boolean(value, fallback = false) {
  return value === true ? true : value === false ? false : fallback;
}

function hostState(value) {
  if (value === true) return 'available';
  if (value === false) return 'unavailable';
  const normalized = String(value || 'unknown');
  return HOST_STATES.has(normalized) ? normalized : 'unknown';
}

function unique(values) {
  return [...new Set((values || []).filter(Boolean))];
}

function currentOwner(value) {
  if (!value || typeof value !== 'object') return DEFAULT_OWNER;
  const id = String(value.id || '');
  const target = String(value.target || '');
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || !target) return DEFAULT_OWNER;
  return { id, kind: String(value.kind || 'workflow'), target };
}

function contractFor(outcome, input) {
  const contract = OUTCOME_CONTRACTS[outcome];
  if (outcome === 'continue-current') return { ...contract, owner: currentOwner(input.currentOwner) };
  if (outcome === 'authority-handoff' && input.authorityOwner) {
    return { ...contract, owner: currentOwner(input.authorityOwner) };
  }
  return contract;
}

function selection(outcome, reasonCodes, input, limitations = [], options = {}) {
  const contract = contractFor(outcome, input);
  const semantic = {
    outcome,
    reasonCodes: unique(reasonCodes),
    owner: contract.owner,
    phaseId: String(input.phaseId || ''),
    sessionStatus: String(input.session?.status || 'unknown'),
    attemptState: String(input.session?.attempt?.state || 'unknown'),
  };
  return {
    schemaVersion: 1,
    decisionId: digest(semantic),
    outcome,
    reasonCodes: semantic.reasonCodes,
    phase: {
      id: String(input.phaseId || ''),
      accepted: boolean(input.phaseAccepted),
      sameMacroPhase: input.sameMacroPhase !== false,
    },
    sourceValue: {
      nextNeedsPrimaryContext: input.nextNeedsPrimaryContext !== false,
      settledArtifactsAvailable: boolean(input.settledArtifactsAvailable),
    },
    portability: {
      newRepository: boolean(input.newRepository),
      newHarness: boolean(input.newHarness),
      newOwner: boolean(input.newOwner),
    },
    host: {
      id: String(input.host || 'generic'),
      freshTask: hostState(input.freshTask),
      subagent: hostState(input.subagent),
      compact: hostState(input.compact),
    },
    owner: contract.owner,
    requiredCapabilityIds: [...contract.capabilities],
    requiredAction: { ...(options.action || contract.action) },
    automatic: false,
    capacityAssessment: input.capacityAssessment || null,
    limitations: unique([
      'read-only-projection',
      'no-task-context-or-lifecycle-mutation',
      'token-count-alone-is-not-transition-authority',
      ...limitations,
    ]),
  };
}

export function selectContextBoundary(input = {}) {
  if (input.capacity) {
    const capacityAssessment = assessContextCapacity(input.capacity);
    input = { ...input, capacityAssessment,
      contextPressure: input.contextPressure === true || ['prepare-handoff', 'handoff-at-boundary'].includes(capacityAssessment.recommendation) };
  }
  const session = input.session || {};
  const attemptState = String(session.attempt?.state || 'unknown');
  const routeIds = unique(input.routeIds || []);
  const identityLost = input.goalIdentityIntact === false || input.phaseIdentityIntact === false;
  const explicitAuthorityWait = boolean(input.authorityGate)
    || boolean(input.userPresenceRequired)
    || attemptState === 'awaiting-user-presence';
  if (explicitAuthorityWait) {
    return selection('authority-handoff', [
      attemptState === 'awaiting-user-presence' ? 'awaiting-user-presence' : 'authority-gate-active',
    ], input);
  }
  const externalWait = boolean(input.externalWait)
    || attemptState === 'awaiting-external-change'
    || attemptState === 'queued-resource';
  if (externalWait) {
    return selection('await-external-change', [
      attemptState === 'queued-resource' ? 'queued-resource' : 'awaiting-external-change',
    ], input);
  }
  if (boolean(input.phaseAccepted) && (boolean(input.explicitStopAfterPhase) || !boolean(input.nextPhaseAuthorized))) {
    return selection('stop-after-current-phase', [
      boolean(input.explicitStopAfterPhase) ? 'explicit-stop-after-phase' : 'next-phase-not-authorized',
    ], input);
  }
  if (input.capacityAssessment?.recommendation === 'diagnose-current') return selection('continue-current', ['unchanged-failure-survives-context-rotation'], input, [], {
    action: { kind: 'inspect', value: 'diagnose the unchanged failed attempt before considering a new context or task' },
  });
  if (input.capacityAssessment?.recommendation === 'prepare-handoff') return selection('continue-current', ['context-pressure-before-safe-boundary'], input, [], {
    action: { kind: 'prepare', value: 'prepare structured continuation and finish the current atomic work before compaction or handoff' },
  });
  if (boolean(input.phaseAccepted)) {
    if (hostState(input.freshTask) === 'unavailable') {
      return selection('stop-after-current-phase', [
        'phase-accepted',
        'next-phase-authorized',
        'fresh-task-unavailable',
      ], input, ['host-cannot-create-fresh-successor']);
    }
    return selection('lifecycle-phase-handoff', [
      'phase-accepted',
      'next-phase-authorized',
    ], input);
  }
  if (boolean(input.samePhaseRecovery) || identityLost || boolean(input.ownerChangeRequired)) {
    return selection('same-phase-recovery-handoff', [
      boolean(input.samePhaseRecovery) ? 'same-phase-recovery-requested' : '',
      identityLost ? 'goal-or-phase-identity-lost' : '',
      boolean(input.ownerChangeRequired) ? 'owner-change-required' : '',
    ], input);
  }
  const isolated = boolean(input.isolatedQuestion) || routeIds.includes('side-inquiry');
  if (isolated && !boolean(input.affectsMain)) {
    return selection('isolate-side-inquiry', ['isolated-question', 'main-context-not-required'], input);
  }
  if (boolean(input.contextPressure)) {
    if (hostState(input.compact) !== 'unavailable') {
      return selection('compact-current', [
        'same-phase',
        'context-pressure',
        'goal-and-phase-identity-intact',
      ], input);
    }
    if (hostState(input.freshTask) !== 'unavailable') {
      return selection('same-phase-recovery-handoff', [
        'same-phase',
        'context-pressure',
        'compact-unavailable',
      ], input);
    }
    return selection('continue-current', [
      'same-phase',
      'context-pressure',
      'compact-and-fresh-task-unavailable',
    ], input, ['host-cannot-compact-or-create-recovery-task']);
  }
  const distinctTask = boolean(input.independentOutcome)
    && (boolean(input.distinctOwner)
      || boolean(input.distinctProof)
      || boolean(input.newRepository)
      || boolean(input.newHarness)
      || boolean(input.newOwner));
  if (distinctTask) {
    return selection('start-bounded-new-task', [
      'independent-outcome',
      boolean(input.distinctOwner) || boolean(input.newOwner) ? 'distinct-owner' : '',
      boolean(input.distinctProof) ? 'distinct-proof' : '',
      boolean(input.newRepository) ? 'new-repository' : '',
      boolean(input.newHarness) ? 'new-harness' : '',
    ], input);
  }
  const reasons = ['same-boundary', 'current-owner-retained'];
  if (attemptState === 'blocked') {
    reasons.push('blocked-attempt-remains-with-current-owner');
    return selection(
      'continue-current',
      reasons,
      input,
      ['blocked-attempt-is-not-handoff-authority'],
      { action: { kind: 'inspect', value: 'resolve the exact blocker under the current owner and rerun its original gate' } },
    );
  }
  if (attemptState === 'failed') {
    reasons.push('failed-attempt-needs-current-owner-diagnosis');
    return selection(
      'continue-current',
      reasons,
      input,
      ['failed-attempt-is-not-new-task-authority'],
      { action: { kind: 'inspect', value: 'diagnose the failed attempt under the current owner before selecting another boundary' } },
    );
  }
  if (Number.isFinite(input.tokenCount)) reasons.push('token-count-advisory-only');
  if (boolean(input.explicitStopAfterPhase)) reasons.push('stop-applies-after-acceptance');
  return selection('continue-current', reasons, input);
}

export function projectBoundaryHostSupport(decision, capabilityResolution = null) {
  const explicitSurface = decision.outcome === 'compact-current'
    ? decision.host.compact
    : ['same-phase-recovery-handoff', 'lifecycle-phase-handoff', 'start-bounded-new-task'].includes(decision.outcome)
      ? decision.host.freshTask
      : decision.outcome === 'isolate-side-inquiry'
        ? decision.host.subagent
        : 'available';
  const capabilityStatus = capabilityResolution?.status || (decision.requiredCapabilityIds.length ? 'unknown' : 'pass');
  const status = explicitSurface === 'unavailable' || capabilityStatus === 'blocked'
    ? 'degraded'
    : explicitSurface === 'degraded' || capabilityStatus === 'degraded'
      ? 'degraded'
      : explicitSurface === 'unknown' || capabilityStatus === 'unknown'
        ? 'unknown'
        : 'pass';
  const capabilities = (capabilityResolution?.capabilities || []).map((entry) => ({
    id: entry.capability.identity,
    mode: entry.mode,
    adapter: entry.adapter?.id || '',
    limitations: [...(entry.limitations || [])],
    fallback: entry.fallback?.instruction || '',
  }));
  return {
    status,
    explicitSurface,
    registryStatus: capabilityStatus,
    sliceDigest: String(capabilityResolution?.sliceDigest || ''),
    capabilities,
    unknown: [...(capabilityResolution?.unknown || [])],
    limitations: unique([
      ...(explicitSurface === 'unavailable' ? ['required-host-surface-unavailable'] : []),
      ...(explicitSurface === 'unknown' ? ['required-host-surface-unproven'] : []),
      ...(capabilityStatus === 'blocked' ? ['canonical-capability-unavailable'] : []),
      ...(capabilityStatus === 'degraded' ? ['canonical-capability-degraded'] : []),
    ]),
  };
}

export function finalizeContextBoundary(decision, hostSupport, receiptRefs = []) {
  const status = ['await-external-change', 'authority-handoff'].includes(decision.outcome)
    ? 'waiting'
    : decision.outcome === 'stop-after-current-phase'
      ? 'stop'
      : ['degraded', 'unknown'].includes(hostSupport.status)
        ? 'degraded'
        : 'report';
  return {
    ...decision,
    command: 'session boundary',
    status,
    hostSupport,
    receiptRefs: unique(receiptRefs),
    limitations: unique([...decision.limitations, ...hostSupport.limitations]),
  };
}

export function validContextBoundary(value) {
  return value?.schemaVersion === 1
    && value.command === 'session boundary'
    && CONTEXT_BOUNDARY_OUTCOMES.includes(value.outcome)
    && typeof value.decisionId === 'string'
    && value.owner?.id
    && value.owner?.target
    && Array.isArray(value.reasonCodes)
    && Array.isArray(value.requiredCapabilityIds)
    && value.requiredAction?.kind
    && value.automatic === false
    && value.hostSupport?.status
    && Array.isArray(value.receiptRefs)
    && Array.isArray(value.limitations);
}
