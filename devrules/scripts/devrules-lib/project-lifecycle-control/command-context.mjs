import path from 'node:path';
import { currentExperienceDecision } from '../product-experience/store.mjs';
import { applyExperienceDecision } from '../product-experience/lifecycle.mjs';

import { DEFAULT_STATE_DIR } from './constants.mjs';
import { buildLifecyclePlan } from './planner.mjs';
import { reconcileReceipts, verifyReceiptArtifacts } from './receipts.mjs';
import {
  capabilityMap,
  loadLifecycleRegistry,
  targetMap,
  validateLifecycleRegistry,
} from './registry.mjs';
import { scanRepository } from './scanner.mjs';
import {
  appendLifecycleEvents,
  readLifecycleState,
  resolveStatePaths,
  writeLifecycleState,
} from './state.mjs';
import { eventRecord, option, targetDocument } from './command-options.mjs';

export async function baseContext(repo, options = {}, extraEvents = []) {
  const templateRoot = option(options, 'templateRoot', 'template-root') || undefined;
  const registry = await loadLifecycleRegistry(templateRoot);
  const registryAudit = await validateLifecycleRegistry(registry);
  if (registryAudit.status !== 'pass') throw new Error(`project lifecycle registry is invalid: ${registryAudit.errors.join('; ')}`);
  const paths = await resolveStatePaths(repo, option(options, 'stateDir', 'state-dir') || DEFAULT_STATE_DIR);
  const state = await readLifecycleState(paths);
  const snapshot = await scanRepository(repo, state.snapshot);
  const capabilities = capabilityMap(registry);

  const events = (snapshot.changes?.events || []).map((type) => eventRecord(type, {
    source: snapshot.changes.evidence,
    paths: snapshot.changes.paths,
    reason: snapshot.changes.broad ? 'source changed without a complete precise forward path diff' : 'repository path change classified by lifecycle event rules',
  }));
  const oldIdentity = state.snapshot?.repository?.remoteIdentity || state.snapshot?.repository?.canonicalRoot || '';
  const newIdentity = snapshot.repository.remoteIdentity || snapshot.repository.canonicalRoot || '';
  if (state.snapshot && oldIdentity !== newIdentity) {
    events.push(eventRecord('repository_identity_changed', { reason: 'canonical repository identity changed' }));
  }
  events.push(...extraEvents);
  const uniqueEvents = [...new Map(events.map((item) => [item.id, item])).values()];

  const verified = await verifyReceiptArtifacts(repo, paths.root, state.receiptIndex);
  const reconciled = reconcileReceipts(verified.index, capabilities, snapshot, uniqueEvents);
  const selectedTargetId = option(options, 'target') || state.target?.id || registry.defaultTarget;
  const targets = targetMap(registry);
  const selectedTarget = targets.get(selectedTargetId);
  if (!selectedTarget) throw new Error(`unknown lifecycle target: ${selectedTargetId}`);
  const nextTarget = targetDocument(
    state.target,
    selectedTargetId,
    registry,
    option(options, 'target') ? 'explicit' : state.target?.selectedBy || 'default',
  );
  const experienceDecision = await currentExperienceDecision(repo);
  const plan = applyExperienceDecision(buildLifecyclePlan({
    registry,
    target: selectedTarget,
    snapshot,
    receiptIndex: reconciled.index,
    decisions: state.decisions,
  }), experienceDecision, capabilities);
  return {
    repo: path.resolve(repo),
    registry,
    registryAudit,
    capabilities,
    targets,
    paths,
    state,
    snapshot,
    events: uniqueEvents,
    receiptIndex: reconciled.index,
    receiptIntegrityChanges: verified.changed,
    receiptReconciliationChanges: reconciled.changed,
    target: nextTarget,
    selectedTarget,
    plan,
    experienceDecision,
    decisions: state.decisions,
    attempts: state.attempts,
  };
}

export function rebuildContextPlan(context, overrides = {}) {
  return applyExperienceDecision(buildLifecyclePlan({
    registry: context.registry,
    target: context.selectedTarget,
    snapshot: context.snapshot,
    receiptIndex: context.receiptIndex,
    decisions: context.decisions,
    ...overrides,
  }), context.experienceDecision, context.capabilities);
}

export async function persistContext(context, overrides = {}) {
  await writeLifecycleState(context.paths, {
    snapshot: overrides.snapshot || context.snapshot,
    target: overrides.target || context.target,
    receiptIndex: overrides.receiptIndex || context.receiptIndex,
    plan: overrides.plan || context.plan,
    decisions: overrides.decisions || context.decisions,
    attempts: overrides.attempts || context.attempts,
  });
  await appendLifecycleEvents(context.paths, overrides.events || context.events);
}

export function summary(context) {
  return {
    target: context.plan.target,
    lifecycleStatus: context.plan.status,
    complete: context.plan.complete,
    sourceCommit: context.snapshot.source.headCommit,
    sourceFingerprint: context.snapshot.source.sourceFingerprint,
    productKinds: context.snapshot.product.kinds,
    dimensions: context.plan.dimensions,
    nextTaskIds: context.plan.nextTaskIds,
    decisionTaskIds: context.plan.decisionTaskIds,
    blockingTaskIds: context.plan.blockingTaskIds,
    planFingerprint: context.plan.planFingerprint,
  };
}
