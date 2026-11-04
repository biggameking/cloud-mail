import fs from 'node:fs/promises';
import path from 'node:path';
import { readVersions, versionContext } from './product-version-control-repository.mjs';

import { inspectGitRepository, isExactGitWorktree } from './git-repository.mjs';
import { listWorkflowLivenessWaits } from '../../hooks/workflow-liveness-core.mjs';
import { auditProjectTruth } from './project-truth.mjs';
import { formatActiveSnapshotWait, parseActiveSnapshotWaits, parseProjectTruthActiveSnapshot } from './project-truth-active-snapshot.mjs';
import {
  defaultAgentThreadStateFile,
  readAgentThreadRegistry,
} from './agent-thread-orchestration.mjs';
import {
  defaultLifecyclePhaseHandoffStateFile,
  readLifecyclePhaseHandoffRegistry,
} from './lifecycle-phase-handoff-orchestration.mjs';
import {
  LIFECYCLE_OVERVIEW_SCHEMA_VERSION,
  validLifecycleOverview,
} from './lifecycle-overview-contract.mjs';

const WORK_STATES = [
  'queued',
  'active',
  'awaiting-decision',
  'completed-pending-review',
  'blocked-pending-review',
  'accepted',
  'rejected',
  'cancelled',
];

function source(id, status, detail = '') {
  return { id, status, detail: String(detail || '') };
}

function normalizedRepo(value) {
  return path.resolve(String(value || ''));
}

function workCounts(items = []) {
  return Object.fromEntries(WORK_STATES.map((state) => [
    state.replaceAll('-', '_'),
    items.filter((item) => item.state === state).length,
  ]));
}

function latestHandoff(records) {
  return [...records].sort((left, right) => (
    Date.parse(right.createdAt || '') - Date.parse(left.createdAt || '')
  ))[0] || null;
}

function phaseFromHandoff(handoff) {
  if (!handoff) return null;
  const value = handoff.state === 'entered' ? handoff.nextPhaseId : handoff.currentPhaseId;
  return value ? { value, source: `lifecycle-handoff:${handoff.id}` } : null;
}

function phaseSummary(candidates) {
  const unique = [];
  for (const candidate of candidates.filter(Boolean)) {
    if (!unique.some((item) => item.value === candidate.value)) unique.push(candidate);
  }
  if (unique.length === 0) return { status: 'unknown', value: '', source: '', candidates: [] };
  if (unique.length === 1) return { status: 'known', ...unique[0], candidates: unique };
  return { status: 'conflict', value: '', source: '', candidates: unique };
}

function relevantInitiatives(repo, registry) {
  return (registry?.initiatives || []).filter((initiative) => normalizedRepo(initiative.repo) === repo);
}

function chooseInitiative(repo, threadState, requestedId) {
  if (!threadState.available) {
    return { initiative: null, id: requestedId, status: 'invalid', detail: threadState.error };
  }
  const candidates = relevantInitiatives(repo, threadState.registry);
  if (requestedId) {
    const exact = candidates.find((candidate) => candidate.id === requestedId) || null;
    if (exact) return { initiative: exact, id: requestedId, status: 'available', detail: '' };
    const conflicting = (threadState.registry?.initiatives || []).find((candidate) => candidate.id === requestedId);
    if (conflicting || candidates.length) {
      return { initiative: null, id: requestedId, status: 'unresolved', detail: 'requested initiative conflicts with the managed Agent registry for this repository' };
    }
    return { initiative: null, id: requestedId, status: 'not-applicable', detail: 'the selected lifecycle initiative has no managed Agent thread' };
  }
  if (candidates.length === 1) {
    return { initiative: candidates[0], id: candidates[0].id, status: 'available', detail: '' };
  }
  if (candidates.length > 1) {
    return { initiative: null, id: '', status: 'ambiguous', detail: 'multiple initiatives are registered for this repository; pass --initiative' };
  }
  return { initiative: null, id: '', status: 'not-applicable', detail: 'no managed Agent initiative is registered for this repository' };
}

function handoffSelection(handoffState, initiativeId) {
  if (!handoffState.available) {
    return { records: [], latest: null, status: 'invalid', detail: handoffState.error };
  }
  if (!initiativeId) {
    return { records: [], latest: null, status: 'not-applicable', detail: 'no exact initiative identity is available' };
  }
  const records = (handoffState.registry?.handoffs || []).filter((handoff) => handoff.initiativeId === initiativeId);
  return records.length
    ? { records, latest: latestHandoff(records), status: 'available', detail: '' }
    : { records: [], latest: null, status: 'not-applicable', detail: 'no lifecycle handoff exists for the selected initiative' };
}

function waitingFromWork(initiative) {
  if (!initiative) return [];
  const mainOwner = initiative.main.threadId;
  return initiative.workItems.flatMap((item) => {
    if (item.state === 'awaiting-decision') {
      return [{ kind: 'decision', owner: mainOwner, target: item.id, source: `agent-thread:${initiative.id}/${item.id}` }];
    }
    if (['completed-pending-review', 'blocked-pending-review'].includes(item.state)) {
      return [{ kind: 'review', owner: mainOwner, target: item.id, source: `agent-thread:${initiative.id}/${item.id}` }];
    }
    if (item.state !== 'queued') return [];
    const incomplete = item.dependencies.filter((dependency) => (
      initiative.workItems.find((candidate) => candidate.id === dependency)?.state !== 'accepted'
    ));
    if (!incomplete.length) return [];
    return [{
      kind: 'dependency',
      owner: item.laneId,
      target: item.id,
      detail: incomplete.join(', '),
      source: `agent-thread:${initiative.id}/${item.id}`,
    }];
  });
}

function waitingFromHandoff(handoff) {
  if (!handoff || handoff.state === 'entered') return [];
  const kinds = {
    'awaiting-host-confirmation': 'host-confirmation',
    confirmed: 'successor-entry',
    'continuation-only': 'manual-continuation',
  };
  return [{
    kind: kinds[handoff.state] || 'handoff',
    owner: handoff.state === 'confirmed' ? handoff.successorTaskId : handoff.currentTaskId,
    target: handoff.id,
    source: `lifecycle-handoff:${handoff.id}`,
  }];
}

// Waits admitted through the workflow liveness protocol in any earlier session.
function waitingFromLiveness(waits) {
  return (waits || []).map((wait) => ({
    kind: wait.status === 'awaiting-user' ? 'user-decision' : 'external-change',
    owner: wait.ownerId,
    target: wait.resumeId,
    detail: `${wait.authorityClass}:${wait.reasonId}`,
    source: `workflow-liveness:${wait.host}/${String(wait.sessionRef).slice(0, 12)}`,
  }));
}

// Waits recorded in the Git-tracked Active Snapshot, from any device. A wait
// this device also holds locally is shown once, from the local record.
function waitingFromSnapshot(snapshotWaits, localWaits) {
  const local = new Set((localWaits || []).map((wait) => `${wait.reasonId} ${wait.resumeId}`));
  return snapshotWaits
    .filter((wait) => !local.has(`${wait.reasonId} ${wait.resumeId}`))
    .map((wait) => ({
      kind: wait.status === 'awaiting-user' ? 'user-decision' : 'external-change',
      owner: wait.ownerId,
      target: wait.resumeId,
      detail: `${wait.authorityClass}:${wait.reasonId}`,
      source: 'project-truth:active-snapshot',
    }));
}

// A local wait that the Active Snapshot does not record yet is invisible to
// other devices; name the exact line to record so it survives a device switch.
function unrecordedWaitActions(localWaits, snapshotWaits) {
  const recorded = new Set(snapshotWaits.map((wait) => `${wait.reasonId} ${wait.resumeId}`));
  return (localWaits || [])
    .filter((wait) => !recorded.has(`${wait.reasonId} ${wait.resumeId}`))
    .map((wait) => ({
      kind: 'record-wait-in-active-snapshot',
      owner: 'current-agent',
      target: formatActiveSnapshotWait(wait),
      source: `workflow-liveness:${wait.host}/${String(wait.sessionRef).slice(0, 12)}`,
    }));
}

function nextActionsFor({ truth, initiative, handoff, waiting }) {
  const actions = [];
  const truthConflict = truth.entries?.some((entry) => entry.state === 'conflict');
  const truthVerification = truth.entries?.filter((entry) => (
    entry.state === 'active' && entry.freshness === 'verify-before-use'
  )) || [];
  if (truthConflict) {
    actions.push({ kind: 'reconcile-project-truth', owner: 'project-owner', target: 'conflicting truth entries', source: 'project-truth:ledger' });
  }
  for (const item of waiting.filter((entry) => ['decision', 'review'].includes(entry.kind))) {
    actions.push({ kind: item.kind === 'decision' ? 'decide-work-item' : 'review-work-item', owner: item.owner, target: item.target, source: item.source });
  }
  for (const item of waiting.filter((entry) => ['user-decision', 'external-change'].includes(entry.kind))) {
    actions.push({ kind: item.kind === 'user-decision' ? 'ask-recorded-user-decision' : 'recheck-external-condition', owner: item.owner, target: item.target, source: item.source });
  }
  if (handoff?.state === 'awaiting-host-confirmation') {
    actions.push({ kind: 'confirm-or-defer-handoff', owner: handoff.currentTaskId, target: handoff.id, source: `lifecycle-handoff:${handoff.id}` });
  } else if (handoff?.state === 'confirmed') {
    actions.push({ kind: 'enter-successor-task', owner: handoff.successorTaskId, target: handoff.id, source: `lifecycle-handoff:${handoff.id}` });
  } else if (handoff?.state === 'continuation-only') {
    actions.push({ kind: 'continue-from-handoff-artifact', owner: handoff.currentTaskId, target: handoff.id, source: `lifecycle-handoff:${handoff.id}` });
  }
  if (truthVerification.length) {
    actions.push({ kind: 'verify-project-truth', owner: 'current-agent', target: truthVerification.map(({ id }) => id).join(', '), source: 'project-truth:ledger' });
  }
  for (const item of initiative?.workItems || []) {
    if (item.state === 'active') {
      actions.push({ kind: 'continue-active-work', owner: item.laneId, target: item.id, source: `agent-thread:${initiative.id}/${item.id}` });
    }
    if (item.state === 'queued') {
      const lane = initiative.lanes.find((candidate) => candidate.id === item.laneId);
      const ready = lane?.state === 'idle' && item.dependencies.every((dependency) => (
        initiative.workItems.find((candidate) => candidate.id === dependency)?.state === 'accepted'
      ));
      if (ready) actions.push({ kind: 'dispatch-ready-work', owner: initiative.main.threadId, target: item.id, source: `agent-thread:${initiative.id}/${item.id}` });
    }
  }
  if (!actions.length) {
    actions.push({ kind: 'inspect-current-phase', owner: initiative?.main.threadId || 'current-agent', target: truth.snapshot?.currentOutcome || 'current phase acceptance boundary', source: truth.snapshot?.currentOutcome ? 'project-truth:active-snapshot' : 'lifecycle-overview:data-quality' });
  }
  return actions;
}

function evidenceFor({ truth, initiative, handoff, git }) {
  const currentTruth = truth.entries?.filter((entry) => ['active', 'clarified', 'satisfied'].includes(entry.state)) || [];
  const receipts = initiative?.workItems.reduce((count, item) => count + (item.receipts?.length || 0), 0) || 0;
  return [
    {
      kind: 'project-truth',
      status: truth.status,
      currentEntries: currentTruth.length,
      verificationRequired: currentTruth.filter((entry) => entry.freshness === 'verify-before-use').length,
      conflicts: truth.entries?.filter((entry) => entry.state === 'conflict').length || 0,
      source: 'project-truth:ledger',
    },
    {
      kind: 'git',
      status: git.head ? 'observed' : 'unavailable',
      branch: git.branch || '',
      head: git.head || '',
      dirty: Boolean(git.dirty),
      dirtyCount: Number(git.dirtyCount || 0),
      source: 'git:working-tree',
    },
    {
      kind: 'agent-work',
      status: initiative ? 'observed' : 'not-applicable',
      accepted: initiative?.workItems.filter((item) => item.state === 'accepted').length || 0,
      receipts,
      source: initiative ? `agent-thread:${initiative.id}` : 'agent-thread:none',
    },
    {
      kind: 'phase-handoff',
      status: handoff ? handoff.acceptance?.status || 'observed' : 'not-applicable',
      evidenceCount: handoff?.acceptance?.evidence?.length || 0,
      acceptedAt: handoff?.acceptance?.acceptedAt || '',
      source: handoff ? `lifecycle-handoff:${handoff.id}` : 'lifecycle-handoff:none',
    },
  ];
}

export function buildLifecycleOverview({
  repo,
  generatedAt = new Date().toISOString(),
  requestedInitiativeId = '',
  truth,
  threadState,
  handoffState,
  git,
  productVersions = { status: 'not-applicable', context: null, detail: 'project version ledger is not initialized' },
  livenessWaits = [],
}) {
  const normalized = normalizedRepo(repo);
  const selected = chooseInitiative(normalized, threadState, requestedInitiativeId);
  const handoffs = handoffSelection(handoffState, selected.id);
  const handoff = handoffs.latest;
  const phase = phaseSummary([
    truth.snapshot?.currentPhase
      ? { value: truth.snapshot.currentPhase, source: 'project-truth:active-snapshot' }
      : null,
    phaseFromHandoff(handoff),
  ]);
  const snapshotWaits = parseActiveSnapshotWaits(truth.snapshot?.openWaits);
  const waiting = [
    ...waitingFromWork(selected.initiative),
    ...waitingFromHandoff(handoff),
    ...waitingFromLiveness(livenessWaits),
    ...waitingFromSnapshot(snapshotWaits, livenessWaits),
  ];
  const work = workCounts(selected.initiative?.workItems || []);
  const conflicts = [];
  if (phase.status === 'conflict') conflicts.push({ kind: 'phase', candidates: phase.candidates });
  if (truth.entries?.some((entry) => entry.state === 'conflict')) {
    conflicts.push({ kind: 'project-truth', source: 'project-truth:ledger' });
  }
  if (productVersions.context?.initiativeId && selected.id && productVersions.context.initiativeId !== selected.id) conflicts.push({ kind: 'product-version-initiative', detail: 'association initiative differs from selected lifecycle initiative' });
  if (productVersions.status === 'invalid') conflicts.push({ kind: 'product-version-evidence', detail: productVersions.detail });
  if (selected.status === 'ambiguous') conflicts.push({ kind: 'initiative', detail: selected.detail });
  const invalidSource = [truth.status, selected.status, handoffs.status, git.head ? 'available' : 'invalid']
    .some((status) => ['invalid', 'ambiguous', 'unresolved'].includes(status));
  const state = conflicts.length || invalidSource
    ? 'indeterminate'
    : waiting.length
      ? 'waiting'
      : work.active > 0
        ? 'active'
        : work.queued > 0
          ? 'queued'
          : 'unknown';
  const dataSources = [
    source('project-truth', truth.status, truth.detail),
    source('git', git.head ? 'available' : 'invalid', git.head ? '' : (git.reasons || []).join('; ')),
    source('agent-thread', selected.status, selected.detail),
    source('lifecycle-handoff', handoffs.status, handoffs.detail),
    source('product-versions', productVersions.status, productVersions.detail),
  ];
  const missingCore = ['missing'].includes(truth.status);
  const status = conflicts.length || invalidSource
    ? 'indeterminate'
    : missingCore
      ? 'partial'
      : 'report';
  const result = {
    schemaVersion: LIFECYCLE_OVERVIEW_SCHEMA_VERSION,
    command: 'lifecycle overview',
    status,
    repo: normalized,
    generatedAt,
    initiativeId: selected.id,
    currentBrief: {
      state,
      phase,
      productVersions: productVersions.context,
      outcome: {
        status: truth.snapshot?.currentOutcome ? 'known' : 'unknown',
        value: truth.snapshot?.currentOutcome || '',
        source: truth.snapshot?.currentOutcome ? 'project-truth:active-snapshot' : '',
      },
      responsible: selected.initiative
        ? {
          status: 'known',
          kind: 'main-task',
          taskId: selected.initiative.main.threadId,
          role: selected.initiative.main.role,
          source: `agent-thread:${selected.initiative.id}`,
        }
        : { status: selected.status === 'ambiguous' ? 'ambiguous' : 'unassigned', kind: '', taskId: '', role: '', source: '' },
      work,
      waiting,
      evidence: evidenceFor({ truth, initiative: selected.initiative, handoff, git }),
      nextActions: [
        ...nextActionsFor({ truth, initiative: selected.initiative, handoff, waiting }),
        ...unrecordedWaitActions(livenessWaits, snapshotWaits),
      ],
      completionBoundary: {
        status: 'unavailable',
        value: '',
        source: '',
        detail: 'the current Phase Goal acceptance boundary is not stored in a machine-readable shared owner',
      },
    },
    flowSignals: [
      ...(phase.status === 'conflict' ? [{ kind: 'phase-state-disagreement', evidence: phase.candidates }] : []),
      ...(truth.entries?.some((entry) => entry.state === 'active' && entry.freshness === 'verify-before-use')
        ? [{ kind: 'truth-verification-required', evidence: ['project-truth:ledger'] }]
        : []),
    ],
    dataQuality: { sources: dataSources, conflicts },
  };
  if (!validLifecycleOverview(result)) throw new Error('lifecycle overview output violates its schema');
  return result;
}

async function readTruthSource(repo) {
  const audited = await auditProjectTruth(repo);
  if (audited.issues.includes('project truth file is missing')) {
    return { status: 'missing', detail: 'project truth file is missing', snapshot: {}, entries: [], issues: audited.issues, warnings: [] };
  }
  let content = '';
  try {
    content = await fs.readFile(audited.path, 'utf8');
  } catch (error) {
    return { status: 'invalid', detail: error.message || String(error), snapshot: {}, entries: [], issues: audited.issues, warnings: audited.warnings };
  }
  const active = parseProjectTruthActiveSnapshot(content);
  const issues = [...audited.issues, ...active.issues];
  return {
    status: issues.length ? 'invalid' : 'available',
    detail: issues.join('; '),
    snapshot: active.snapshot,
    entries: audited.entries,
    issues,
    warnings: audited.warnings,
  };
}

export async function runLifecycleOverview(options = {}) {
  if (!options.repo) throw new Error('lifecycle overview requires --repo <dir>');
  const repo = normalizedRepo(options.repo);
  if (!(await isExactGitWorktree(repo))) {
    return {
      schemaVersion: LIFECYCLE_OVERVIEW_SCHEMA_VERSION,
      command: 'lifecycle overview',
      status: 'fail',
      repo,
      generatedAt: new Date().toISOString(),
      error: 'repository must be an exact Git worktree root',
      currentBrief: {
        state: 'indeterminate', phase: { status: 'unknown', value: '', source: '', candidates: [] },
        outcome: { status: 'unknown', value: '', source: '' }, responsible: {}, work: {}, waiting: [], evidence: [], nextActions: [], completionBoundary: {},
      },
      flowSignals: [],
      dataQuality: { sources: [], conflicts: [] },
    };
  }
  const dependencies = options.dependencies || {};
  const [truth, threadState, handoffState, git, productVersions, livenessWaits] = await Promise.all([
    dependencies.readTruth ? dependencies.readTruth(repo) : readTruthSource(repo),
    dependencies.readThread
      ? dependencies.readThread(repo)
      : readAgentThreadRegistry({ filePath: options.threadState || defaultAgentThreadStateFile() }),
    dependencies.readHandoff
      ? dependencies.readHandoff(repo)
      : readLifecyclePhaseHandoffRegistry({ filePath: options.handoffState || defaultLifecyclePhaseHandoffStateFile() }),
    dependencies.inspectGit ? dependencies.inspectGit(repo) : inspectGitRepository(repo),
    readProductVersionSource(repo),
    Promise.resolve(dependencies.readLivenessWaits
      ? dependencies.readLivenessWaits(repo)
      : listWorkflowLivenessWaits({ repo, dataRoot: options.livenessDataRoot })).catch(() => []),
  ]);
  return buildLifecycleOverview({
    repo,
    generatedAt: options.generatedAt || new Date().toISOString(),
    requestedInitiativeId: String(options.initiativeId || ''),
    truth,
    threadState,
    handoffState,
    git,
    productVersions,
    livenessWaits,
  });
}

async function readProductVersionSource(repo) {
  try {
    const { state } = await readVersions(repo);
    if (!state.initiativeId) return { status: 'not-applicable', context: null, detail: 'project version ledger is not initialized' };
    const context = await versionContext(repo, state);
    return { status: context.readiness === 'references-current' ? 'available' : 'invalid', context, detail: context.readiness };
  } catch { return { status: 'invalid', context: null, detail: 'product version ledger or authority is unavailable or invalid' }; }
}
