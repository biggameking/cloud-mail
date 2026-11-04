import {
  alignedGoalCheckpointCount,
  applyGoalEvent,
  createEvidenceStaleEvent,
  createGoalCheckpointEvent,
  createGoalCreatedEvent,
  createGoalEditedEvent,
  createGoalStatusEvent,
  createProofObservedEvent,
  createStrictEvidenceStaleEvent,
  evaluateGoalCompletion,
} from '../lib/goal/index.mjs';
import {
  GOAL_CHANGE_EVENT,
  foldGoalSession,
  goalGuardReason,
  nextGoalTimestamp,
} from './goal-policy-core.mjs';

const MUTATING_TOOL = /^(?:bash|pwsh|edit|write|apply_patch|tool_fs_write|tool_fs_edit|str_replace|run_code)$/i;

function append(session, event) {
  const durableEvent = JSON.parse(JSON.stringify(event));
  session.append(GOAL_CHANGE_EVENT, { event: durableEvent });
  return foldGoalSession(session);
}

const timestamp = nextGoalTimestamp;

const JSON_OUTPUT = {
  schema: { type: 'object', additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
};

function valueSchema(spec) {
  const result = { type: spec.type };
  for (const key of ['description', 'additionalProperties']) if (spec[key] !== undefined) result[key] = spec[key];
  if (spec.items) result.items = valueSchema(spec.items);
  return result;
}

function defineTool(options) {
  const required = [];
  const properties = {};
  for (const [name, spec] of Object.entries(options.parameters)) {
    properties[name] = valueSchema(spec);
    if (spec.required) required.push(name);
  }
  return {
    name: options.name,
    description: options.description,
    parameters: { type: 'object', additionalProperties: false, properties, ...(required.length ? { required } : {}) },
    output: options.output,
    async execute(args, exec) {
      for (const name of required) if (args?.[name] === undefined) throw new Error(`${name} is required`);
      return options.execute(args, exec);
    },
  };
}

function executionAgent(exec) {
  if (!exec.agent?.session) throw new Error('devrules Goal tools require an agent-owned DSH session');
  return exec.agent;
}

function statusValue(state) {
  return {
    goal: state.goal,
    completion: evaluateGoalCompletion(state),
    checkpointCount: state.checkpoints.length,
    alignedCheckpointCount: alignedGoalCheckpointCount(state),
    blocker: state.blocker,
    branchEpoch: state.branchEpoch,
    corrupt: state.corrupt,
  };
}

export function invalidateGoalEvidence(agent, reason = 'workspace changed outside the observed tool result', impact = null) {
  if (!agent?.session) return false;
  const state = foldGoalSession(agent.session);
  if (!state.goal || !['active', 'blocked'].includes(state.goal.status)) return false;
  if (state.strict) {
    const hasStrictEvidence = Object.keys(state.strict.receiptsById).length > 0
      || Object.values(state.strict.verdictsByCriterion).some(({ current }) => current);
    if (!hasStrictEvidence) return false;
    const event = createStrictEvidenceStaleEvent(state, {
      reason,
      impact: impact || { mode: 'unknown', paths: [], identities: [] },
      at: timestamp(state),
    });
    if (!event.invalidatedCriterionIds.length) return false;
    append(agent.session, event);
    return true;
  }
  const hasUsableProof = Object.values(state.proofReceipts).some((receipt) =>
    receipt.success
      && receipt.observedAt >= state.goal.acceptanceUpdatedAt
      && receipt.observedAt >= state.evidenceStaleAt);
  const hasCurrentEvidence = Object.values(state.evidenceByCriterion).some((evidence) => evidence.current);
  if (!hasUsableProof && !hasCurrentEvidence) return false;
  append(agent.session, createEvidenceStaleEvent(state, { reason, at: timestamp(state) }));
  return true;
}

export {
  append as appendGoalEvent,
  defineTool as defineGoalTool,
  executionAgent,
  statusValue as goalStatusValue,
};

export function registerGoalPolicy(ctx) {
  ctx.tools.guard(goalGuardReason);
  const boundAgents = new WeakSet();

  ctx.tools.register(defineTool({
    name: 'devrules_goal_status',
    description: 'Read the devrules acceptance, evidence, blocker, and budget truth for the current native DSH Goal.',
    parameters: {}, output: JSON_OUTPUT,
    execute(_args, exec) { return Promise.resolve(statusValue(foldGoalSession(executionAgent(exec).session))); },
  }));

  ctx.tools.register(defineTool({
    name: 'devrules_goal_contract',
    description: 'Create or revise the acceptance contract for the current native DSH Goal before attempting completion.',
    parameters: {
      acceptance_criteria: { type: 'array', required: true, items: { type: 'string' } },
      token_budget: { type: 'integer' },
    }, output: JSON_OUTPUT,
    execute(args, exec) {
      const agent = executionAgent(exec);
      const native = ctx.goals.get(agent);
      if (!native) throw new Error('create the native DSH Goal before its devrules acceptance contract');
      let state = foldGoalSession(agent.session);
      const event = state.goal
        ? createGoalEditedEvent(state, {
          objective: native.objective, acceptanceCriteria: args.acceptance_criteria,
          tokenBudget: args.token_budget, at: timestamp(state),
        })
        : createGoalCreatedEvent(state, {
          id: native.id, objective: native.objective, acceptanceCriteria: args.acceptance_criteria,
          tokenBudget: args.token_budget, at: Date.now(),
        });
      state = append(agent.session, event);
      return Promise.resolve(statusValue(state));
    },
  }));

  ctx.tools.register(defineTool({
    name: 'devrules_goal_proof',
    description: 'Record one freshly observed verification receipt. A successful tool call is not proof until explicitly recorded here.',
    parameters: {
      receipt_id: { type: 'string', required: true },
      kind: { type: 'string', required: true },
      summary: { type: 'string', required: true },
      artifact: { type: 'string' },
      success: { type: 'boolean', required: true },
    }, output: JSON_OUTPUT,
    execute(args, exec) {
      const session = executionAgent(exec).session;
      let state = foldGoalSession(session);
      state = append(session, createProofObservedEvent(state, {
        receiptId: args.receipt_id, kind: args.kind, summary: args.summary,
        artifact: args.artifact, success: args.success, at: timestamp(state),
      }));
      return Promise.resolve(statusValue(state));
    },
  }));

  ctx.tools.register(defineTool({
    name: 'devrules_goal_checkpoint',
    description: 'Checkpoint aligned progress with the current objective digest, phase, acceptance-criterion mapping, bounded next action, and scope delta. Bind successful proof receipts to criteria. Repeated blockers require distinct rounds.',
    parameters: {
      phase: { type: 'string', required: true },
      summary: { type: 'string', required: true },
      turn_id: { type: 'string', required: true },
      alignment: { type: 'object', required: true, additionalProperties: true },
      acceptance_evidence: { type: 'array', items: { type: 'object', additionalProperties: true } },
      attempt: { type: 'object', additionalProperties: true },
    }, output: JSON_OUTPUT,
    execute(args, exec) {
      const session = executionAgent(exec).session;
      let state = foldGoalSession(session);
      const evidence = (args.acceptance_evidence || []).map((entry) => ({
        criterionId: entry.criterion_id, receiptId: entry.receipt_id, summary: entry.summary,
        verifier: entry.verifier, artifact: entry.artifact, current: entry.current,
      }));
      const attempt = args.attempt ? {
        key: args.attempt.key, outcome: args.attempt.outcome,
        blockerKind: args.attempt.blocker_kind, blockerKey: args.attempt.blocker_key,
        reason: args.attempt.reason, runnableIndependentWork: args.attempt.runnable_independent_work,
      } : undefined;
      state = append(session, createGoalCheckpointEvent(state, {
        phase: args.phase, summary: args.summary, turnId: args.turn_id,
        alignment: {
          objectiveDigest: args.alignment?.objective_digest,
          phaseId: args.alignment?.phase_id,
          criterionIds: args.alignment?.criterion_ids,
          plannedAction: args.alignment?.planned_action,
          scopeDelta: args.alignment?.scope_delta,
        },
        requireAlignment: true,
        acceptanceEvidence: evidence, attempt, at: timestamp(state),
      }));
      return Promise.resolve(statusValue(state));
    },
  }));

  const observeResult = (exec, result) => {
    if (result.isError || !exec.agent?.session) return;
    const session = exec.agent.session;
    let state = foldGoalSession(session);
    if (exec.name === 'create_goal' && !state.goal) {
      const native = ctx.goals.get(exec.agent);
      if (!native) return;
      append(session, createGoalCreatedEvent(state, {
        id: native.id, objective: native.objective,
        acceptanceCriteria: ['The native Goal objective is satisfied with current, externally observed verification evidence.'],
        tokenBudget: null, at: Date.now(),
      }));
      return;
    }
    if (exec.name === 'update_goal' && ['complete', 'blocked'].includes(exec.arguments?.action)
      && state.goal && state.goal.status !== exec.arguments.action) {
      append(session, createGoalStatusEvent(state, {
        status: exec.arguments.action, source: 'model',
        reason: exec.arguments?.blocked_reason?.message || exec.arguments?.blocked_reason || '',
        blockerAudit: exec.arguments?.devrules_blocker_audit, at: timestamp(state),
      }));
      return;
    }
    if (state.goal && ['active', 'blocked'].includes(state.goal.status) && MUTATING_TOOL.test(exec.name)) {
      invalidateGoalEvidence(exec.agent, `workspace-mutating tool succeeded: ${exec.name}`);
    }
  };
  const bindAgent = (agent) => {
    if (!agent?.ctx?.on || boundAgents.has(agent)) return false;
    agent.ctx.on('tools/result', (exec, result) => {
      try {
        observeResult(exec, result);
      } catch (error) {
        agent.session.append('devrules-goal/policy-error', {
          tool: exec.name,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    });
    boundAgents.add(agent);
    return true;
  };
  ctx.on('agent/created', ({ agent }) => { bindAgent(agent); });
  for (const agent of ctx.agents?.list?.() || []) bindAgent(agent);
  return Object.freeze({ bindAgent });
}
