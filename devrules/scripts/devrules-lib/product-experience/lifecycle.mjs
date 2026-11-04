import { stableFingerprint } from '../project-lifecycle-control/format.mjs';
import { ACTIONABLE_TASK_STATES } from '../project-lifecycle-control/constants.mjs';

// Decorate the existing lifecycle plan; do not create another Goal or scheduler.
export function applyExperienceDecision(plan, decision, capabilities = new Map(plan.tasks.map((task) => [task.capabilityId, task]))) {
  if (!decision) return plan;
  const { contract, ...publicDecision } = decision;
  for (const item of contract.phases) {
    const registeredOwner = capabilities.get(item.repairCapabilityId);
    if (!registeredOwner || !['A0', 'A1', 'A2'].includes(registeredOwner.authorityClass)) throw new Error('experience contract requires a registered safe lifecycle repair owner');
    if (item.expansionCapabilityIds.some((id) => !capabilities.has(id))) throw new Error('experience contract references an unknown expansion capability');
  }
  const phase = contract.phases.find((item) => item.id === (decision.openFindings[0]?.phaseId || decision.phaseId)) || contract.phases[0];
  const result = structuredClone(plan);
  result.experience = publicDecision;
  const owner = result.tasks.find((task) => task.capabilityId === phase.repairCapabilityId);
  const unresolvedPhases = new Set([phase.id, decision.phaseId, ...decision.openFindings.map((item) => item.phaseId)]);
  const affected = new Set(contract.phases.filter((item) => unresolvedPhases.has(item.id)).flatMap((item) => item.expansionCapabilityIds));
  if (decision.status === 'accepted' || !result.tasks.some((task) => affected.has(task.capabilityId))) {
    result.planFingerprint = stableFingerprint({ original: plan.planFingerprint, experience: publicDecision });
    return result;
  }
  if (!owner) throw new Error('experience-dependent target is missing its repair prerequisite');
  if (!['A0', 'A1', 'A2'].includes(owner.authorityClass)) throw new Error('experience correction cannot replace a protected lifecycle authority');
  // Existing tasks are topologically ordered by their canonical planner.
  for (const task of result.tasks) {
    if (task.dependencies.some((id) => affected.has(id))) affected.add(task.capabilityId);
  }
  const repair = { ...structuredClone(owner), id: 'lifecycle:product.experience-review', capabilityId: 'product.experience-review', dependencies: [owner.capabilityId], receipt: null, decisionId: '', state: 'blocked_by_dependency' };
  if (owner.state === 'satisfied') {
    repair.state = decision.action === 'repair' ? 'repair_required' : 'diagnosis_required';
    repair.title = decision.action === 'repair' ? 'Repair the observed user journey before dependent expansion' : 'Independently observe and review the current user journey';
    repair.workflow = decision.action === 'repair' ? 'workflows/product-development-lifecycle.md' : 'workflows/product-experience-review.md';
    repair.experience = publicDecision;
    // Reworded reports, new candidate IDs, source churn and hypothesis names do
    // not issue a fresh repair budget. Only changed observed outcome state does.
    repair.attemptFingerprint = stableFingerprint({
      contract: contract.initiativeId,
      capability: repair.capabilityId,
      action: decision.action,
      regressionEpoch: decision.progress.regressionEpoch || 0,
      proven: [...(decision.progress.proven || [])].sort(),
      failures: [...new Set(decision.openFindings.map((finding) => `${finding.criterionId}:${finding.status}`))].sort(),
    });
  }
  for (const task of result.tasks) if (affected.has(task.capabilityId)) {
    task.state = 'blocked_by_dependency';
    task.dependencies = [...new Set([...task.dependencies, repair.capabilityId])];
  }
  result.tasks.splice(result.tasks.indexOf(owner) + 1, 0, repair);
  result.requirements = result.requirements.map((item) => ({ ...item, state: result.tasks.find((task) => task.capabilityId === item.capabilityId)?.state || item.state }));
  result.complete = false;
  result.nextTaskIds = result.tasks.filter((task) => ACTIONABLE_TASK_STATES.has(task.state)).map((task) => task.id);
  result.blockingTaskIds = [...new Set([...result.blockingTaskIds, repair.id])];
  result.status = result.nextTaskIds.length ? 'actionable' : 'blocked';
  result.planFingerprint = stableFingerprint({ original: plan.planFingerprint, experience: publicDecision, tasks: result.tasks });
  return result;
}

export function createExperienceDispatchPacket(plan, task, createBasePacket) {
  const packet = createBasePacket(plan, { ...task, state: 'runnable' });
  return {
    ...packet,
    executionIntent: task.experience.action === 'repair' ? 'repair' : 'experience-review',
    experience: task.experience,
    instruction: [
      'Read workflows/product-experience-review.md and the current project-owned .devrules/product-experience/state.json.',
      ...(task.experience.action === 'repair'
        ? ['Reproduce the recorded user obstacle and repair its bounded cause under the existing product-development-lifecycle owner.']
        : ['Prepare the current runnable candidate and dispatch only its first-use packet to a fresh independent observer.']),
      'Use experience prepare, observe and review to obtain fresh capable observations and an independent criterion challenge.',
      'Resolve prior negative findings explicitly; keep unrelated work progressing and preserve the original product anchor.',
      'This derived task returns through experience state. Do not import a generic lifecycle pass receipt for product.experience-review.',
      'A caller-authored actor label is not independent provenance. Verify the actual native observer transport through the host.',
    ],
  };
}
