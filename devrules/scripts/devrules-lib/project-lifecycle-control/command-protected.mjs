import { DEFAULT_STATE_DIR } from './constants.mjs';
import { nowIso, nonEmpty, stableFingerprint } from './format.mjs';
import { atomicWrite } from './safe-files.mjs';
import { resolveStatePaths, withStateLock } from './state.mjs';
import { baseContext, persistContext, rebuildContextPlan } from './command-context.mjs';
import { handoffMarkdown } from './command-handoff.mjs';
import { eventRecord, option } from './command-options.mjs';

export async function commandApprove(repo, options) {
  const capabilityId = option(options, 'capability');
  const confirmedBy = option(options, 'confirmedBy', 'confirmed-by');
  const authorityRef = option(options, 'authorityRef', 'authority-ref');
  if (!capabilityId || confirmedBy !== 'user' || !nonEmpty(authorityRef)) {
    throw new Error('approve requires --capability <A4-id> --confirmed-by user --authority-ref <logical-ref>');
  }
  const execute = async () => {
    const context = await baseContext(repo, options);
    const task = context.plan.tasks.find((item) => item.capabilityId === capabilityId);
    if (!task) throw new Error(`capability ${capabilityId} is not part of target ${context.plan.target.id}`);
    if (task.authorityClass !== 'A4') throw new Error(`capability ${capabilityId} is not an A4 protected action`);
    if (!['awaiting_user_decision', 'runnable'].includes(task.state)) {
      throw new Error(`capability ${capabilityId} cannot be approved while task state is ${task.state}`);
    }
    const decision = {
      schemaVersion: 1,
      recordType: 'project-lifecycle-protected-decision',
      targetId: context.plan.target.id,
      capabilityId,
      status: 'approved',
      confirmedBy: 'user',
      authorityRef,
      sourceFingerprint: context.snapshot.source.sourceFingerprint,
      registryFingerprint: context.registry.fingerprint,
      bindingFingerprint: task.decisionBindingFingerprint,
      confirmedAt: nowIso(),
    };
    decision.id = stableFingerprint({
      targetId: decision.targetId,
      capabilityId,
      authorityRef,
      bindingFingerprint: decision.bindingFingerprint,
    });
    const existing = (context.decisions.decisions || []).find((item) => item.id === decision.id);
    const decisions = existing ? context.decisions : {
      schemaVersion: 1,
      recordType: 'project-lifecycle-decisions',
      decisions: [...(context.decisions.decisions || []), decision],
    };
    const plan = rebuildContextPlan(context, { decisions });
    if (options.apply) await persistContext(context, {
      decisions,
      plan,
      events: [...context.events, eventRecord('protected_decision_recorded', { reason: capabilityId })],
    });
    return {
      schemaVersion: 1,
      command: 'project lifecycle approve',
      status: options.apply ? existing ? 'unchanged' : 'recorded' : 'dry-run',
      apply: options.apply === true,
      decision,
      nextPlanStatus: plan.status,
      nextTaskState: plan.tasks.find((item) => item.capabilityId === capabilityId)?.state || 'missing',
    };
  };
  const paths = await resolveStatePaths(repo, option(options, 'stateDir', 'state-dir') || DEFAULT_STATE_DIR);
  return options.apply ? withStateLock(paths, execute) : execute();
}

export async function commandDecisions(repo, options) {
  const context = await baseContext(repo, options);
  const taskByCapability = new Map(context.plan.tasks.map((item) => [item.capabilityId, item]));
  return {
    schemaVersion: 1,
    command: 'project lifecycle decisions',
    status: 'observed',
    decisions: (context.decisions.decisions || []).map((decision) => ({
      ...decision,
      current: taskByCapability.get(decision.capabilityId)?.decisionBindingFingerprint === decision.bindingFingerprint,
    })),
    pending: context.plan.tasks
      .filter((item) => item.state === 'awaiting_user_decision')
      .map((item) => ({
        capabilityId: item.capabilityId,
        bindingFingerprint: item.decisionBindingFingerprint,
        authorityMeaning: item.authorityMeaning,
      })),
  };
}

export async function commandHandoff(repo, options) {
  const execute = async () => {
    const context = await baseContext(repo, options);
    const markdown = handoffMarkdown(context);
    if (options.apply) {
      await persistContext(context);
      await atomicWrite(context.paths.handoff, markdown);
    }
    return {
      schemaVersion: 1,
      command: 'project lifecycle handoff',
      status: options.apply ? 'written' : 'dry-run',
      apply: options.apply === true,
      path: `${context.paths.relative}/HANDOFF.md`,
      markdown,
    };
  };
  const paths = await resolveStatePaths(repo, option(options, 'stateDir', 'state-dir') || DEFAULT_STATE_DIR);
  return options.apply ? withStateLock(paths, execute) : execute();
}

export async function commandAuditState(repo, options) {
  const context = await baseContext(repo, options);
  const errors = [];
  const warnings = [];
  if (!context.state.snapshot) errors.push('project has not been adopted; snapshot.json is missing');
  if (!context.state.target) errors.push('target.json is missing');
  if (!context.state.plan) errors.push('plan.json is missing');
  if (context.receiptIntegrityChanges) errors.push(`${context.receiptIntegrityChanges} receipt artifact(s) became stale because bytes or paths changed`);
  if (context.state.plan && context.state.plan.planFingerprint !== context.plan.planFingerprint) {
    errors.push('persisted plan is stale relative to current source, receipts, target, decisions, or registry');
  }
  if (context.snapshot.inventory.truncated) warnings.push('repository inventory was truncated; no complete inventory claim is permitted');
  if (!context.snapshot.source.dirtyBoundaryComplete) warnings.push('dirty-boundary hashing was incomplete; source-sensitive completion remains conservative');
  for (const decision of context.decisions.decisions || []) {
    if (decision.status === 'approved' && decision.confirmedBy !== 'user') errors.push(`protected decision ${decision.id} is not user-confirmed`);
  }
  return {
    schemaVersion: 1,
    recordType: 'project-lifecycle-state-audit',
    command: 'project lifecycle audit-state',
    status: errors.length ? 'fail' : 'pass',
    currentPlanFingerprint: context.plan.planFingerprint,
    persistedPlanFingerprint: context.state.plan?.planFingerprint || '',
    errors,
    warnings,
  };
}
