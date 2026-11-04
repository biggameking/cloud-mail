import { createAgentAction } from './agent-execution-contract.mjs';

export const SUBMISSION_GATES = [
  'G0',
  'G1',
  'G2',
  'G3',
  'G4',
  'G5',
  'G6',
  'G7',
  'G8',
  'G9',
];

export const APPLE_LAUNCH_CAPABILITY_IDS = Object.freeze({
  localWorkflow: 'apple-launch.local-workflow',
  providerRead: 'apple-launch.provider-read',
  deviceInteraction: 'apple-launch.device-interaction',
  humanDecision: 'apple-launch.human-decision',
  providerWrite: 'apple-launch.provider-write',
});

export function isSubmissionPreflight(audit) {
  return ['submission', 'live'].includes(audit.stage?.stage);
}

function ownerWorkflowForIssue(issue) {
  if (issue.code === 'ASSURANCE_PRODUCT_ACCEPTANCE') return 'product-acceptance.md';
  if (issue.code === 'ASSURANCE_ASO') return 'apple-app-store-aso.md';
  if (issue.code === 'ASSURANCE_FULL_REPOSITORY_AUDIT') return 'full-repository-audit.md';
  if (issue.code === 'ASSURANCE_TESTFLIGHT_PHYSICAL') return 'apple-testflight-release-control.md';
  if (issue.code.startsWith('REVIEW_RISK_')) return 'apple-app-review-risk-audit.md';
  return 'apple-app-store-launch.md';
}

function resolutionForIssue(issue, ownerWorkflow, stage) {
  if (issue.state === 'awaiting_decision') {
    return `leave Apple Launch blocked, hand off to the named owner decision in ${ownerWorkflow}, refresh its evidence, then rerun Apple Launch at ${stage}`;
  }
  if (issue.code === 'ASSURANCE_TESTFLIGHT_PHYSICAL') {
    return 'leave Apple Launch blocked, hand off to TestFlight control, close exact-Build distribution and physical-device evidence, rerun its gate, then rerun Apple Launch';
  }
  return `leave Apple Launch blocked, hand off to ${ownerWorkflow}, close this item with current evidence and its original gate, then rerun Apple Launch at ${stage}`;
}

function actionAuthority(item) {
  if (
    item.state === 'awaiting_decision'
    || /(?:^|_)(APPROVAL|DECISION|PRICING|REGIONS?|LEGAL|RIGHTS)(?:_|$)/u.test(item.code)
  ) {
    return {
      kind: 'human-decision',
      capabilityId: APPLE_LAUNCH_CAPABILITY_IDS.humanDecision,
      actionKind: 'decision',
    };
  }
  if (item.code === 'ASSURANCE_TESTFLIGHT_PHYSICAL') {
    return {
      kind: 'device-interaction',
      capabilityId: APPLE_LAUNCH_CAPABILITY_IDS.deviceInteraction,
      actionKind: 'evidence',
    };
  }
  if (
    /(?:^|_)(UPLOAD|SUBMIT|PUBLIC_RELEASE|STORE_RELEASE|TESTER_INVITATION|PRICE_SAVE|REGION_SAVE)(?:_|$)/u
      .test(item.code)
  ) {
    return {
      kind: 'provider-write',
      capabilityId: APPLE_LAUNCH_CAPABILITY_IDS.providerWrite,
      actionKind: 'workflow',
    };
  }
  if (/(?:^|_)(PROVIDER|READBACK|APP_STORE_CONNECT)(?:_|$)/u.test(item.code)) {
    return {
      kind: 'provider-read',
      capabilityId: APPLE_LAUNCH_CAPABILITY_IDS.providerRead,
      actionKind: 'evidence',
    };
  }
  return {
    kind: item.code === 'SUBMISSION_PREFLIGHT_NOT_RUN'
      ? 'local-read'
      : 'task-scoped-local-write',
    capabilityId: APPLE_LAUNCH_CAPABILITY_IDS.localWorkflow,
    actionKind: 'workflow',
  };
}

function assuranceTrack(ownerWorkflow) {
  if (ownerWorkflow === 'product-acceptance.md') return 'product-acceptance';
  if (ownerWorkflow === 'apple-app-store-aso.md') return 'aso';
  if (ownerWorkflow === 'full-repository-audit.md') return 'full-repository-audit';
  return '';
}

function appleCommand(...args) {
  return { program: 'devrules', args: [...args, '--json'] };
}

function closureCommand(item, candidateId, stage, { apply = false } = {}) {
  const track = assuranceTrack(item.ownerWorkflow);
  if (track) {
    return appleCommand(
      'assurance',
      'audit',
      '--repo',
      '.',
      '--track',
      track,
      '--candidate',
      candidateId,
      ...(apply ? ['--apply'] : []),
    );
  }
  if (item.ownerWorkflow === 'apple-app-review-risk-audit.md') {
    const reviewStage = ['submission', 'live'].includes(stage) ? 'submission' : 'candidate';
    return appleCommand(
      'apple',
      'review-risk',
      apply ? 'render' : 'audit',
      '--repo',
      '.',
      '--candidate',
      candidateId,
      '--stage',
      reviewStage,
      ...(apply ? ['--apply'] : []),
    );
  }
  if (item.ownerWorkflow === 'apple-testflight-release-control.md') {
    return appleCommand(
      'apple',
      'testflight',
      'audit',
      '--repo',
      '.',
      '--stage',
      'submission',
    );
  }
  return appleCommand(
    'apple',
    'launch',
    'audit',
    '--repo',
    '.',
    '--candidate',
    candidateId,
    '--stage',
    ['submission', 'live'].includes(stage) ? stage : 'submission',
  );
}

function expectedReceiptFor(item, candidateId) {
  const track = assuranceTrack(item.ownerWorkflow);
  if (track) {
    return {
      path: `docs/app-store/releases/${candidateId}/assurance/${track}-receipt.json`,
      recordType: 'devrules-release-assurance-receipt',
      freshness: 'current-candidate',
    };
  }
  if (item.ownerWorkflow === 'apple-app-review-risk-audit.md') {
    return {
      path: `docs/app-store/releases/${candidateId}/review-risk/generated/review-risk-receipt.json`,
      recordType: 'apple-app-review-risk-receipt',
      freshness: 'current-candidate',
    };
  }
  if (item.ownerWorkflow === 'apple-testflight-release-control.md') {
    return {
      path: 'docs/testflight/state.json',
      recordType: 'apple-testflight-release-control',
      freshness: 'current-candidate',
    };
  }
  return {
    path: `docs/app-store/releases/${candidateId}/generated/submission-readiness-receipt.json`,
    recordType: 'apple-app-store-submission-readiness-receipt',
    freshness: 'current-candidate',
  };
}

function closureAction(item, audit, sequence) {
  const candidateId = audit.release?.candidateId || 'unknown-candidate';
  const stage = audit.stage?.stage || 'materials';
  const authority = actionAuthority(item);
  const safeContinuation = ['local-read', 'task-scoped-local-write', 'provider-read']
    .includes(authority.kind);
  const machineCommand = item.code === 'SUBMISSION_PREFLIGHT_NOT_RUN';
  const executionMode = machineCommand
    ? 'machine-command'
    : (safeContinuation ? 'specialist-handoff' : 'authority-handoff');
  const canAutoRun = machineCommand && safeContinuation;
  const action = {
    id: `apple-launch:${item.gate.toLowerCase()}:${item.code.toLowerCase().replaceAll('_', '-')}:${sequence}`,
    capabilityId: authority.capabilityId,
    kind: authority.actionKind,
    target: item.ownerWorkflow,
    executionMode,
    canAutoRun,
    canAutoContinue: machineCommand ? canAutoRun : safeContinuation,
    authorityBoundary: authority.kind,
    reason: item.resolution,
    expectedReceipt: expectedReceiptFor(item, candidateId),
    rerunGate: {
      command: closureCommand(item, candidateId, stage),
      expectedStatus: 'pass',
      canAutoRun: true,
    },
  };
  if (machineCommand) action.command = closureCommand(item, candidateId, stage, { apply: true });
  return createAgentAction(action);
}

export function submissionClosureWorkItems(audit) {
  const stage = audit.stage?.stage || 'materials';
  const workItems = [];
  function addWorkItem(item) {
    workItems.push({
      ...item,
      action: closureAction(item, audit, workItems.length + 1),
    });
  }
  if (!isSubmissionPreflight(audit)) {
    addWorkItem({
      gate: 'G9',
      code: 'SUBMISSION_PREFLIGHT_NOT_RUN',
      state: 'blocked',
      ownerWorkflow: 'apple-app-store-launch.md',
      evidencePath: '',
      resolution: 'run Apple Launch at submission after the candidate binding is frozen; do not promote a materials-stage render to submission readiness',
    });
  }
  for (const issue of audit.issues.filter((item) => (
    SUBMISSION_GATES.includes(item.gate)
    && item.state !== 'passed'
  ))) {
    const ownerWorkflow = ownerWorkflowForIssue(issue);
    addWorkItem({
      gate: issue.gate,
      code: issue.code,
      state: issue.state,
      ownerWorkflow,
      evidencePath: issue.location || '',
      resolution: resolutionForIssue(issue, ownerWorkflow, stage),
    });
  }
  for (const gate of audit.gates.filter((item) => (
    SUBMISSION_GATES.includes(item.id)
    && !['passed', 'not_applicable'].includes(item.status)
    && !workItems.some((workItem) => workItem.gate === item.id)
  ))) {
    addWorkItem({
      gate: gate.id,
      code: `${gate.id}_GATE_NOT_PASSED`,
      state: gate.status,
      ownerWorkflow: 'apple-app-store-launch.md',
      evidencePath: '',
      resolution: `reconcile ${gate.id} findings in apple-app-store-launch.md, close its gate, then rerun Apple Launch at ${stage}`,
    });
  }
  return workItems;
}
