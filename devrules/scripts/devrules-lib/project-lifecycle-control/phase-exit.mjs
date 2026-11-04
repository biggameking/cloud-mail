import fs from 'node:fs/promises';
import { baseContext } from './command-context.mjs';
import { selectLifecycleDispatch } from './planner.mjs';
import { stableFingerprint } from './format.mjs';

function validateCard(card) {
  if (!card || card.schemaVersion !== 1) throw new Error('phase-exit requires a schema-v1 phase card');
  for (const key of ['initiativeId', 'terminalTargetId', 'planFingerprint', 'phaseId']) {
    if (typeof card[key] !== 'string' || !card[key].trim()) throw new Error(`phase-exit requires ${key}`);
  }
  if (!['cross_phase', 'current_phase_only'].includes(card.continuationIntent)) throw new Error('invalid continuationIntent');
  if (!['phase', 'initiative'].includes(card.goalScope)) throw new Error('invalid goalScope');
  if (!Array.isArray(card.capabilityIds) || !card.capabilityIds.length
    || card.capabilityIds.some((id) => typeof id !== 'string' || !id.trim())
    || new Set(card.capabilityIds).size !== card.capabilityIds.length) throw new Error('phase-exit requires unique nonempty capabilityIds');
}

// A projection of the existing evidence/attempt owners, not a new initiative
// state store or scheduler. The card maps a project-owned phase to this target;
// it does not import arbitrary project work items as capability receipts.
export function evaluateLifecyclePhaseExit(context, card) {
  validateCard(card);
  const { plan, attempts } = context;
  const result = {
    schemaVersion: 1,
    command: 'project lifecycle phase-exit',
    status: 'reconciliation-required',
    applied: false,
    initiativeId: card.initiativeId,
    phaseId: card.phaseId,
    target: plan.target,
    planFingerprint: plan.planFingerprint,
    phaseAccepted: false,
    initiativeCompleteEligible: false,
    nativeGoalCompletionEligible: false,
    goalScope: card.goalScope,
    nextTaskIds: [],
    suppressed: [],
    hostAction: null,
    authorityScope: 'read-only-projection',
    reason: '',
  };
  const finish = (fields) => {
    const projection = { ...result, ...fields };
    return { ...projection, decisionFingerprint: stableFingerprint({ card, projection }) };
  };
  if (context.target?.selectedBy !== 'explicit') return finish({ reason: 'an explicit terminal target is required; a default continuable target cannot establish initiative completion' });
  if (card.terminalTargetId !== plan.target.id) return finish({ reason: 'selected target does not cover the initiative terminal contract; reconcile the target through its existing owner' });
  if (card.planFingerprint !== plan.planFingerprint) return finish({ reason: 'plan or evidence changed; refresh the phase mapping before consuming this decision' });
  const tasks = new Map(plan.tasks.map((task) => [task.capabilityId, task]));
  const unmapped = card.capabilityIds.filter((id) => !tasks.has(id));
  if (unmapped.length) return finish({ unmappedCapabilityIds: unmapped, reason: 'phase has no exact mapping in the current target; reconcile project-native work and evidence first' });
  const unmet = card.capabilityIds.filter((id) => tasks.get(id).state !== 'satisfied');
  if (unmet.length) return finish({ status: 'phase-unverified', unmetCapabilityIds: unmet, reason: 'native Goal status cannot substitute for current phase acceptance evidence' });
  const phase = { phaseAccepted: true, nativeGoalCompletionEligible: card.goalScope === 'phase' };
  if (plan.complete && plan.requirements.length > 0 && plan.requirements.every((item) => item.state === 'satisfied')) {
    return finish({ ...phase, status: 'initiative-complete-eligible', initiativeCompleteEligible: true,
      nativeGoalCompletionEligible: true, reason: 'all requirements of the explicitly bound terminal target have current accepted evidence' });
  }
  if (card.continuationIntent === 'current_phase_only') return finish({ ...phase, status: 'phase-complete', reason: 'current-phase authority ends here; the initiative remains incomplete' });
  const { selected, suppressed } = selectLifecycleDispatch(plan, attempts, { limit: 1 });
  const nextTaskIds = selected.map((task) => task.id);
  return finish({ ...phase, status: nextTaskIds.length ? 'continue' : 'waiting', nextTaskIds, suppressed,
    decisionTaskIds: plan.decisionTaskIds, blockingTaskIds: plan.blockingTaskIds,
    reason: nextTaskIds.length
      ? 'revalidate latest user intent and phase boundaries, then use existing advance; keep an initiative-scoped Goal active'
      : 'no legal dispatch is currently available; retain unfinished initiative and inspect dependencies, authority or unchanged-attempt suppression' });
}

export async function commandPhaseExit(repo, options) {
  if (options.apply) throw new Error('phase-exit is read-only; use existing record/reconcile/advance for writes');
  if (!options.input) throw new Error('phase-exit requires --input <phase-card.json>');
  const stat = await fs.lstat(options.input);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 64 * 1024) throw new Error('phase card must be a bounded regular JSON file');
  const card = JSON.parse(await fs.readFile(options.input, 'utf8'));
  validateCard(card);
  const context = await baseContext(repo, options);
  return evaluateLifecyclePhaseExit(context, card);
}
