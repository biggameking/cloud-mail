import { ACTIONABLE_TASK_STATES, AUTHORITY_CLASSES, DIMENSIONS } from './constants.mjs';
import { nowIso, stableFingerprint } from './format.mjs';
import { latestReceiptsByCapability, receiptUsability } from './receipts.mjs';

function matchesKind(allowedKinds, productKinds) {
  return allowedKinds.includes('any') || productKinds.some((kind) => allowedKinds.includes(kind));
}

function closureForTarget(target, capabilities) {
  const result = new Set();
  function add(id) {
    if (result.has(id)) return;
    const capability = capabilities.get(id);
    if (!capability) throw new Error(`target references missing capability: ${id}`);
    for (const dependency of capability.dependencies || []) add(dependency);
    result.add(id);
  }
  for (const requirement of target.requirements) add(requirement.capabilityId);
  return [...result];
}

function topological(ids, capabilities) {
  const selected = new Set(ids);
  const remaining = new Set(ids);
  const ordered = [];
  while (remaining.size) {
    const ready = [...remaining]
      .filter((id) => (capabilities.get(id)?.dependencies || []).filter((dep) => selected.has(dep)).every((dep) => !remaining.has(dep)))
      .sort();
    if (!ready.length) throw new Error('capability dependency graph cannot be topologically ordered');
    for (const id of ready) {
      remaining.delete(id);
      ordered.push(id);
    }
  }
  return ordered;
}

function requirementFor(target, capabilityId) {
  return target.requirements.find((item) => item.capabilityId === capabilityId) || null;
}

function taskState({ capability, requirement, receipt, usability, dependencyStates, approvedDecision }) {
  const acceptedStatuses = requirement?.acceptedStatuses || ['passed'];
  if (dependencyStates.some((state) => state !== 'satisfied')) return 'blocked_by_dependency';
  if (usability.usable && acceptedStatuses.includes(receipt.status)) return 'satisfied';
  if (usability.usable && receipt.status === 'failed' && ['A0', 'A1', 'A2'].includes(capability.authorityClass)) return 'repair_required';
  if (usability.usable && receipt.status === 'blocked' && ['A0', 'A1', 'A2'].includes(capability.authorityClass)) return 'diagnosis_required';
  if (usability.usable && ['failed', 'blocked'].includes(receipt.status)) return 'blocked_current_failure';
  if (capability.authorityClass === 'A4' && !approvedDecision) return 'awaiting_user_decision';
  return 'runnable';
}

function dimensionRank(status) {
  return {
    not_started: 0,
    in_progress: 1,
    stale: 2,
    blocked: 3,
    evidence_ready: 4,
    not_applicable: 0,
  }[status] ?? 0;
}

function updateDimension(current, nextStatus, capabilityId, receipt) {
  const next = { ...current, evidencePaths: [...(current.evidencePaths || [])], completionEvidence: [...(current.completionEvidence || [])] };
  if (dimensionRank(nextStatus) >= dimensionRank(next.status)) next.status = nextStatus;
  next.confidence = 'observed';
  next.completionEvidence.push({ capabilityId, receiptId: receipt.id, status: receipt.status });
  return next;
}

export function buildLifecyclePlan({ registry, target, snapshot, receiptIndex, decisions }) {
  const capabilities = new Map(registry.capabilities.map((item) => [item.id, item]));
  const productKinds = snapshot.product?.kinds || ['unknown'];
  if (!matchesKind(target.allowedKinds, productKinds)) {
    throw new Error(`target ${target.id} is incompatible with product kinds: ${productKinds.join(', ')}`);
  }
  const closure = closureForTarget(target, capabilities);
  const orderedIds = topological(closure, capabilities);
  const latest = latestReceiptsByCapability(receiptIndex);
  const decisionRecords = decisions?.decisions || [];
  const tasks = [];
  const stateById = new Map();

  for (const capabilityId of orderedIds) {
    const capability = capabilities.get(capabilityId);
    if (!matchesKind(capability.appliesTo, productKinds)) {
      throw new Error(`target ${target.id} requires inapplicable capability ${capabilityId}`);
    }
    const requirement = requirementFor(target, capabilityId);
    const receipt = latest.get(capabilityId) || null;
    const usability = receiptUsability(receipt, snapshot);
    const dependencyStates = (capability.dependencies || []).map((id) => stateById.get(id) || 'missing');
    const decisionBindingFingerprint = stableFingerprint({
      targetId: target.id,
      capabilityId,
      sourceFingerprint: snapshot.source.sourceFingerprint,
      registryFingerprint: registry.fingerprint,
      prerequisites: (capability.dependencies || []).map((id) => {
        const dependencyReceipt = latest.get(id);
        return { id, receiptId: dependencyReceipt?.id || '', status: dependencyReceipt?.status || 'missing' };
      }),
    });
    const approvedDecision = decisionRecords.find((item) => (
      item.status === 'approved'
      && item.targetId === target.id
      && item.capabilityId === capabilityId
      && item.bindingFingerprint === decisionBindingFingerprint
      && item.confirmedBy === 'user'
    )) || null;
    const state = taskState({ capability, requirement, receipt, usability, dependencyStates, approvedDecision });
    const task = {
      id: `lifecycle:${capabilityId}`,
      capabilityId,
      title: capability.title,
      owner: capability.owner,
      workflow: capability.workflow,
      dependencies: [...capability.dependencies].sort(),
      authorityClass: capability.authorityClass,
      authorityMeaning: AUTHORITY_CLASSES[capability.authorityClass],
      approvalGate: capability.approvalGate || '',
      autoDispatch: capability.autoDispatch,
      maxUnchangedAttempts: capability.maxUnchangedAttempts,
      acceptedStatuses: requirement?.acceptedStatuses || ['passed'],
      state,
      receipt: receipt ? {
        id: receipt.id,
        status: receipt.status,
        stale: receipt.stale === true,
        usability: usability.reason,
        artifactPath: receipt.artifact?.path || '',
      } : null,
      decisionId: approvedDecision?.id || '',
      decisionBindingFingerprint,
    };
    task.attemptFingerprint = stableFingerprint({
      capabilityId,
      targetId: target.id,
      sourceFingerprint: ['diagnosis_required', 'repair_required'].includes(state)
        ? snapshot.source.executionFingerprint || snapshot.source.sourceFingerprint
        : snapshot.source.sourceFingerprint,
      dependencyStates,
      // A rewritten report or a new receipt ID is not a changed repair input.
      // Relevant source/dependency changes or reconciled events open new work.
      receipt: ['diagnosis_required', 'repair_required'].includes(state)
        ? { status: task.receipt.status, usability: task.receipt.usability }
        : task.receipt,
      decisionId: task.decisionId,
    });
    tasks.push(task);
    stateById.set(capabilityId, state);
  }

  const targetRequirementStates = target.requirements.map((requirement) => ({
    capabilityId: requirement.capabilityId,
    acceptedStatuses: requirement.acceptedStatuses,
    state: stateById.get(requirement.capabilityId),
  }));
  const complete = targetRequirementStates.every((item) => item.state === 'satisfied');
  const runnable = tasks.filter((item) => ACTIONABLE_TASK_STATES.has(item.state));
  const awaitingDecision = tasks.filter((item) => item.state === 'awaiting_user_decision');
  const failed = tasks.filter((item) => ['blocked_current_failure', 'diagnosis_required', 'repair_required'].includes(item.state));
  const status = complete
    ? 'complete'
    : runnable.length
      ? 'actionable'
      : failed.length
        ? 'blocked'
        : awaitingDecision.length
          ? 'awaiting_user_decision'
          : 'waiting';

  let dimensions = Object.fromEntries(DIMENSIONS.map((id) => [id, {
    ...(snapshot.dimensions?.[id] || { id, status: 'not_started', confidence: 'unknown', evidencePaths: [], completionEvidence: [] }),
    completionEvidence: [...(snapshot.dimensions?.[id]?.completionEvidence || [])],
  }]));
  for (const task of tasks) {
    const capability = capabilities.get(task.capabilityId);
    const receipt = latest.get(task.capabilityId);
    if (task.state === 'satisfied' && receipt?.status === 'passed') {
      for (const [dimensionId, effect] of Object.entries(capability.dimensionEffects || {})) {
        dimensions[dimensionId] = updateDimension(dimensions[dimensionId], effect, capability.id, receipt);
      }
    } else if (['blocked_current_failure', 'diagnosis_required', 'repair_required'].includes(task.state)) {
      for (const dimensionId of Object.keys(capability.dimensionEffects || {})) {
        if (dimensions[dimensionId].status !== 'evidence_ready') dimensions[dimensionId].status = 'blocked';
      }
    } else if (receipt?.stale) {
      for (const dimensionId of Object.keys(capability.dimensionEffects || {})) {
        if (dimensions[dimensionId].status !== 'evidence_ready') dimensions[dimensionId].status = 'stale';
      }
    }
  }

  const stablePlan = {
    schemaVersion: 1,
    recordType: 'devrules-project-lifecycle-plan',
    target: { id: target.id, title: target.title },
    repository: {
      identity: snapshot.repository.remoteIdentity || snapshot.repository.canonicalRoot,
      sourceCommit: snapshot.source.headCommit,
      sourceFingerprint: snapshot.source.sourceFingerprint,
      productKinds,
    },
    registryFingerprint: registry.fingerprint,
    status,
    complete,
    requirements: targetRequirementStates,
    dimensions,
    tasks,
    nextTaskIds: runnable.map((item) => item.id),
    decisionTaskIds: awaitingDecision.map((item) => item.id),
    blockingTaskIds: failed.map((item) => item.id),
  };
  return {
    ...stablePlan,
    planFingerprint: stableFingerprint(stablePlan),
    generatedAt: nowIso(),
  };
}

export function createDispatchPacket(plan, task) {
  const repair = task.state === 'repair_required';
  const diagnose = task.state === 'diagnosis_required';
  return {
    schemaVersion: 1,
    recordType: 'devrules-project-lifecycle-dispatch',
    taskId: task.id.replace(/^lifecycle:/, '').replace(/[^a-zA-Z0-9._-]/g, '-'),
    planFingerprint: plan.planFingerprint,
    targetId: plan.target.id,
    source: plan.repository,
    capabilityId: task.capabilityId,
    owner: task.owner,
    workflow: task.workflow,
    authorityClass: task.authorityClass,
    authorityMeaning: task.authorityMeaning,
    approvalGate: task.approvalGate,
    attemptFingerprint: task.attemptFingerprint,
    executionIntent: repair ? 'repair' : diagnose ? 'diagnose' : 'execute',
    instruction: [
      `Read ${task.workflow} as the specialist owner.`,
      ...(diagnose ? [
        `Inspect the blocked evidence at ${task.receipt.artifactPath} through bounded read-only diagnosis before deciding whether any repair is safe.`,
        'Classify a local defect, missing evidence, downstream criterion, or real protected/external wait; continue unaffected work and keep the original operation paused.',
        'Do not repeat the failed operation, invent approval, or regenerate an unchanged report to reset the attempt fuse.',
      ] : []),
      ...(repair ? [
        `Diagnose the current failed evidence at ${task.receipt.artifactPath} before repeating the original check.`,
        'Repair only its bounded, reversible, in-scope cause under the existing owner, then rerun the failed oracle and import fresh evidence.',
        'A failed receipt is not authority for a protected mutation or an unchanged retry; preserve dependent acceptance until the repair passes.',
      ] : []),
      ...(task.capabilityId === 'product.lifecycle-assessment' ? [
        'Reconcile inherited plan gates against actual product maturity, current user authority, and available runtime verification before selecting the next phase.',
        'Prioritize a runnable end-to-end core loop; relocate premature human research and release-only prerequisites through the existing product plan owner, without claiming those results passed.',
      ] : []),
      'Use current project truth and do not infer completion from file presence.',
      'Produce the owner-specific evidence artifact outside .devrules/project-lifecycle/.',
      `Record the resulting artifact with project-lifecycle-control record --capability ${task.capabilityId}.`,
      'Do not perform an A4 action without a current, explicit user approval bound to this exact plan and candidate.',
    ],
    expectedReceiptStatuses: task.acceptedStatuses,
    createdAt: nowIso(),
  };
}

export function attemptCount(attempts, task) {
  return (attempts?.attempts || []).filter((item) => (
    item.capabilityId === task.capabilityId && item.attemptFingerprint === task.attemptFingerprint
  )).length;
}

// Shared by actual dispatch and read-only phase-exit preview. A runnable task
// alone is insufficient: protected authority and unchanged attempts still gate it.
export function selectLifecycleDispatch(plan, attempts, { includeProtected = false, limit = 3 } = {}) {
  const selected = [];
  const suppressed = [];
  for (const task of plan.tasks) {
    if (!ACTIONABLE_TASK_STATES.has(task.state)) continue;
    let reason = '';
    if (task.authorityClass === 'A4' && !includeProtected) reason = 'protected dispatch requires --include-protected after exact user approval';
    else if (task.autoDispatch === false && task.authorityClass !== 'A4') reason = 'capability is not auto-dispatchable';
    else {
      const count = attemptCount(attempts, task);
      if (count >= task.maxUnchangedAttempts) reason = `unchanged-attempt fuse reached (${count}/${task.maxUnchangedAttempts})`;
    }
    if (reason) suppressed.push({ taskId: task.id, reason });
    else selected.push(task);
    if (selected.length >= limit) break;
  }
  return { selected, suppressed };
}

export function recordAttempt(attempts, task, packet) {
  return {
    schemaVersion: 1,
    recordType: 'project-lifecycle-attempts',
    attempts: [
      ...(attempts?.attempts || []),
      {
        id: stableFingerprint({ task: task.id, attemptFingerprint: task.attemptFingerprint, sequence: (attempts?.attempts || []).length }),
        capabilityId: task.capabilityId,
        taskId: task.id,
        attemptFingerprint: task.attemptFingerprint,
        packetTaskId: packet.taskId,
        createdAt: packet.createdAt,
      },
    ],
  };
}
