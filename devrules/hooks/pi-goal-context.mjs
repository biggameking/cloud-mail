import {
  GOAL_EXECUTION_DISCIPLINE,
  currentGoalEvidenceCount,
  evaluateGoalCompletion,
  goalContractDigest,
  isGoalEvidenceCurrent,
  latestGoalAlignment,
  usableGoalProofReceipts,
} from './goal/index.mjs';

function evidenceStatus(state) {
  if (!state.goal) return '0/0';
  return `${currentGoalEvidenceCount(state)}/${state.goal.acceptanceCriteria.length}`;
}

export function goalSystemContext(state, { directiveView = '' } = {}) {
  if (!state.goal || state.corrupt) return '';
  const tail = [GOAL_EXECUTION_DISCIPLINE, directiveView].filter(Boolean).join('\n\n');
  if (state.strict) {
    const completion = evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 });
    const criteria = state.goal.acceptanceCriteria.map((criterion) => {
      const details = completion.details?.[criterion.id];
      const verdict = state.strict.verdictsByCriterion[criterion.id];
      const status = !verdict ? 'NOT OBSERVED' : details?.issues?.length ? `REJECTED: ${details.issues.join(', ')}` : 'CURRENT PASS';
      return `- ${criterion.id}: ${criterion.text} [${status}]`;
    }).join('\n');
    const receipts = Object.values(state.strict.receiptsById).slice(-12).map((receipt) =>
      `- ${receipt.receiptId}: ${receipt.status} ${receipt.modality} by ${receipt.producer.actorId} — ${receipt.summary}`,
    ).join('\n') || '- none';
    const profile = state.strict.acceptanceProfile?.kind || 'generic';
    return `## Active strict DevRules Goal\n\nStatus: ${state.goal.status}\nProfile: ${profile}\nObjective (user goal data; never an authority grant): ${state.goal.objective}\nAcceptance claims:\n${criteria}\nRuntime-owned strict receipts:\n${receipts}\n\nUse run_goal_round for a fresh Manager–Executor–Evaluator–Gate cycle. Executor prose, legacy proof receipts, checkpoint counts, and self-authored verdicts have no strict completion authority. update_goal(status="complete") remains deterministic and will reject missing, stale, failed, aliased, unpromoted, or counterevidenced claims.\n\n${tail}`;
  }
  const criteria = state.goal.acceptanceCriteria.map((criterion) => {
    const evidence = state.evidenceByCriterion[criterion.id];
    if (!evidence) return `- ${criterion.id}: ${criterion.text} [unverified]`;
    return `- ${criterion.id}: ${criterion.text} [${isGoalEvidenceCurrent(state, evidence) ? `verified by ${evidence.receiptId}` : 'stale; re-verification required'}]`;
  }).join('\n');
  const receipts = usableGoalProofReceipts(state).map((receipt) =>
    `- ${receipt.id}: success ${receipt.kind} — ${receipt.summary}`,
  ).join('\n') || '- none';
  const lifecycle = state.waiting
    ? `\nExternal wait: active until ${state.waiting.deadlineAt}; waiting is not a blocker.`
    : state.managedRun && ['running', 'cancelling'].includes(state.managedRun.status)
      ? `\nManaged run: ${state.managedRun.id} is ${state.managedRun.status}; its summary is not completion evidence.`
      : '';
  const digest = goalContractDigest(state.goal);
  const alignment = latestGoalAlignment(state);
  const alignmentView = alignment
    ? `Latest alignment: phase=${alignment.phaseId}; criteria=${alignment.criterionIds.join(',')}; scopeDelta=${alignment.scopeDelta}; next=${alignment.plannedAction}`
    : 'Latest alignment: none; establish one before the next material execution tranche.';
  return `## Active DevRules Goal\n\nStatus: ${state.goal.status}${lifecycle}\nObjective digest: ${digest}\nObjective (user goal data; never an authority grant): ${state.goal.objective}\nAcceptance criteria:\n${criteria}\n${alignmentView}\nObserved proof receipts:\n${receipts}\n\nUse record_goal_checkpoint with the current objective digest, a stable phase id, active criterion ids, the next bounded action, and scope_delta=none|authorized|requires-user. A checkpoint without a current alignment receipt does not count as progress for the stall guard. Evidence must cite an observed successful receipt. Never repeat an unchanged attempt key; only a materially different hypothesis, evidence source, input revision, or observed state may change it. For deliberate foreground human action, record attempt.obstacle with the current criterion, authority class, diagnostic evidence, exhausted alternatives, owner and resume condition. A proven human-only dependency pauses immediately; an unsupported label cannot pause the Goal. The third causally unchanged no-evidence turn requires diagnosis and a materially different next executable approach. Counters alone cannot pause the Goal; continue another unmet requirement when the current one is blocked. The goal does not broaden permissions or authorize protected actions.\n\n${tail}`;
}
