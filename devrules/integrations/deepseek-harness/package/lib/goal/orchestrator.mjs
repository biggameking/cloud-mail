import {
  ORCHESTRATION_SCHEMA_VERSION,
  OrchestrationError,
  assertJsonValue,
  createGovernedOrchestrationRuntime,
  createMemoryOrchestrationStore,
  orchestrationDigest,
  orchestrationRunId,
} from '../orchestration/index.mjs';
import { goalSnapshot, requiredGoalText } from './contract.mjs';
import { evaluateGoalCompletion } from './evidence-gate.mjs';
import {
  createStrictReceiptObservedEvent,
  createStrictRoundRecordedEvent,
  createStrictVerdictRecordedEvent,
} from './state-machine.mjs';
import {
  applyGoalEvent,
  createGoalCheckpointEvent,
  createGoalStatusEvent,
} from './autonomy-events.mjs';
import {
  goalObstacleCheckpointInput,
  goalOrchestrationAcceptancePolicy,
  goalOrchestratorObstacleSchema,
  resolveGoalRoleObstacle,
} from './orchestrator-autonomy.mjs';
import { strictReceiptIsCurrent } from './strict-claims.mjs';

export const GOAL_ORCHESTRATOR_SCHEMA_VERSION = 2;
export const GOAL_ORCHESTRATOR_ROLES = Object.freeze(['manager', 'executor', 'evaluator']);

const actorSchema = (role) => ({
  type: 'object',
  additionalProperties: false,
  required: ['role', 'actorId', 'contextId'],
  properties: {
    role: { type: 'string', const: role },
    actorId: { type: 'string', minLength: 1, maxLength: 300 },
    contextId: { type: 'string', minLength: 1, maxLength: 300 },
  },
});

const managerResultSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['action', 'phase', 'instruction', 'claimIds'],
  properties: {
    action: { type: 'string', enum: ['execute', 'evaluate-only', 'wait', 'blocked'] },
    phase: { type: 'string', minLength: 1, maxLength: 300 },
    instruction: { type: 'string', minLength: 1, maxLength: 4000 },
    claimIds: { type: 'array', minItems: 1, maxItems: 32, items: { type: 'string', minLength: 1, maxLength: 100 } },
    obstacle: goalOrchestratorObstacleSchema,
  },
};

const executorResultSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'summary'],
  properties: {
    status: { type: 'string', enum: ['changed', 'no-change', 'blocked'] },
    summary: { type: 'string', minLength: 1, maxLength: 2000 },
    obstacle: goalOrchestratorObstacleSchema,
  },
};

const evaluatorVerdictSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['criterionId', 'status', 'summary', 'receiptIds', 'counterevidenceReceiptIds'],
  properties: {
    criterionId: { type: 'string', minLength: 1, maxLength: 100 },
    status: { type: 'string', enum: ['pass', 'fail', 'not-observed'] },
    summary: { type: 'string', minLength: 1, maxLength: 1000 },
    receiptIds: { type: 'array', maxItems: 64, items: { type: 'string', minLength: 1, maxLength: 300 } },
    counterevidenceReceiptIds: { type: 'array', maxItems: 64, items: { type: 'string', minLength: 1, maxLength: 300 } },
  },
};

const evaluatorResultSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'summary', 'verdicts'],
  properties: {
    status: { type: 'string', enum: ['pass', 'fail', 'not-observed'] },
    summary: { type: 'string', minLength: 1, maxLength: 2000 },
    verdicts: { type: 'array', minItems: 1, maxItems: 32, items: evaluatorVerdictSchema },
  },
};

function roleEnvelopeSchema(role, resultSchema) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['actor', 'result'],
    properties: { actor: actorSchema(role), result: resultSchema },
  };
}

function safeId(value, fallback) {
  const text = String(value || '');
  if (/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(text)) return text;
  return `${fallback}-${orchestrationDigest(text).slice(7, 31)}`;
}

function rolePrompt(role) {
  if (role === 'manager') {
    return [
      'Select the smallest next evidence-bearing action.',
      'Do not execute work, evaluate acceptance, invent completion conditions, or claim terminal blocking.',
      'A wait or blocked proposal must include one structured obstacle; the deterministic Goal kernel decides its disposition.',
    ].join(' ');
  }
  if (role === 'executor') {
    return [
      'Implement only the manager instruction in the isolated candidate.',
      'Report changed or no-change when the bounded action completes.',
      'If an obstacle prevents the action, return blocked with one structured obstacle; never evaluate, accept, or terminate the goal.',
    ].join(' ');
  }
  return [
    'Evaluate the exact candidate against only the supplied admitted current claims using fresh observations.',
    'Do not infer from executor prose, mutate the candidate, add new criteria, or close the goal.',
    'Proxy evidence proves only the target surface it can actually observe.',
  ].join(' ');
}

function normalizeBudget(value = {}) {
  const timeoutMs = Number.isSafeInteger(value.timeoutMs) ? value.timeoutMs : 120_000;
  const maxTokens = Number.isSafeInteger(value.maxTokens) ? value.maxTokens : 8_000;
  if (timeoutMs < 100 || timeoutMs > 86_400_000) throw new Error('role timeoutMs must be between 100 and 86400000');
  if (maxTokens < 1 || maxTokens > 10_000_000) throw new Error('role maxTokens must be between 1 and 10000000');
  return { timeoutMs, maxTokens };
}

function normalizeRoleResult(role, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${role} adapter returned no result object`);
  const actorId = requiredGoalText(value.actorId, `${role}.actorId`, 300);
  const contextId = requiredGoalText(value.contextId, `${role}.contextId`, 300);
  if (!value.output || typeof value.output !== 'object' || Array.isArray(value.output)) throw new Error(`${role}.output must be an object`);
  const usageTokens = value.usageTokens === undefined ? 0 : value.usageTokens;
  if (!Number.isSafeInteger(usageTokens) || usageTokens < 0) throw new Error(`${role}.usageTokens must be a non-negative integer`);
  const observations = value.observations === undefined ? [] : value.observations;
  if (!Array.isArray(observations)) throw new Error(`${role}.observations must be an array`);
  assertJsonValue(observations, `${role}.observations`, { maxBytes: 2 * 1024 * 1024 });
  return { actorId, contextId, output: structuredClone(value.output), usageTokens, observations: structuredClone(observations) };
}

function currentCounterevidence(state, at, claimIds = null) {
  const selected = claimIds ? new Set(claimIds) : null;
  return Object.values(state.strict?.receiptsById || {}).filter((receipt) => (
    (!selected || selected.has(receipt.criterionId))
    && receipt.status !== 'pass' && strictReceiptIsCurrent(state.strict, receipt, at)
  )).map((receipt) => ({
    receiptId: receipt.receiptId,
    criterionId: receipt.criterionId,
    status: receipt.status,
    modality: receipt.modality,
    summary: receipt.summary,
    bindings: receipt.bindings,
    artifact: receipt.artifact,
    observedAt: receipt.observedAt,
  }));
}

export function createBlindEvaluatorPayload({ state, roundId, candidate, claimIds = null, at = state.goal?.updatedAt || 0 }) {
  if (!state?.goal || !state.strict) throw new Error('blind evaluator payload requires an active strict goal');
  const selectedClaimIds = claimIds || state.goal.acceptanceCriteria.map(({ id }) => id);
  if (!Array.isArray(selectedClaimIds) || !selectedClaimIds.length || new Set(selectedClaimIds).size !== selectedClaimIds.length) {
    throw new Error('blind evaluator payload requires unique selected claim IDs');
  }
  const knownClaims = new Set(state.goal.acceptanceCriteria.map(({ id }) => id));
  if (selectedClaimIds.some((id) => !knownClaims.has(id))) throw new Error('blind evaluator payload selected an unknown claim');
  const payload = {
    schemaVersion: GOAL_ORCHESTRATOR_SCHEMA_VERSION,
    roundId: requiredGoalText(roundId, 'roundId', 200),
    objective: state.goal.objective,
    claims: selectedClaimIds.map((id) => structuredClone(state.strict.contractsByCriterion[id])),
    acceptancePolicy: goalOrchestrationAcceptancePolicy(state, selectedClaimIds),
    candidate: structuredClone(candidate),
    currentCounterevidence: currentCounterevidence(state, at, selectedClaimIds),
    evaluatorContract: {
      blindToExecutorNarrative: true,
      readOnly: true,
      allowedVerdicts: ['pass', 'fail', 'not-observed'],
      unresolvedCounterevidenceBlocks: true,
      selectedClaimsOnly: true,
      admittedCurrentClaimsOnly: true,
      proxyEvidenceCannotProveUnobservedTargets: true,
    },
  };
  assertJsonValue(payload, 'blind evaluator payload', { maxBytes: 2 * 1024 * 1024 });
  return Object.freeze(payload);
}

function managerPayload(state, roundId, priorGate) {
  return {
    schemaVersion: GOAL_ORCHESTRATOR_SCHEMA_VERSION,
    roundId,
    objective: state.goal.objective,
    claims: state.goal.acceptanceCriteria.map(({ id }) => structuredClone(state.strict.contractsByCriterion[id])),
    acceptancePolicy: goalOrchestrationAcceptancePolicy(state),
    priorGate: priorGate ? structuredClone(priorGate) : null,
    constraints: {
      selectOneBoundedAction: true,
      executorCannotAccept: true,
      evaluatorIsIndependent: true,
      inferredConditionsCannotBlock: true,
      waitOrBlockedRequiresStructuredObstacle: true,
      terminalBlockingOwnedByDeterministicKernel: true,
    },
  };
}

function executorPayload(state, roundId, managerResult) {
  return {
    schemaVersion: GOAL_ORCHESTRATOR_SCHEMA_VERSION,
    roundId,
    objective: state.goal.objective,
    claimIds: [...managerResult.claimIds],
    acceptancePolicy: goalOrchestrationAcceptancePolicy(state, managerResult.claimIds),
    instruction: managerResult.instruction,
    constraints: {
      mayMutateCandidate: true,
      mayEvaluate: false,
      mayClaimCompletion: false,
      mayDeclareTerminalBlocking: false,
      blockedRequiresStructuredObstacle: true,
    },
  };
}

function gateDigest(completion) {
  return orchestrationDigest({
    ok: completion.ok,
    missing: completion.missing || [],
    stale: completion.stale || [],
    failed: completion.failed || [],
    details: completion.details || {},
    reason: completion.reason,
  });
}

function currentClaimIds(state, requested) {
  const active = new Set(state.goal.acceptanceCriteria.map(({ id }) => id));
  const selected = requested.filter((id) => active.has(id));
  return selected.length ? selected : [...active];
}

export function createGoalOrchestrator(options = {}) {
  if (typeof options.invokeRole !== 'function') throw new Error('Goal orchestrator requires invokeRole');
  const invokeRole = options.invokeRole;
  const store = options.store || createMemoryOrchestrationStore();
  const workspaceAdapter = options.workspaceAdapter || null;
  const capabilityResolver = options.capabilityResolver;
  const toolResolver = options.toolResolver;
  const host = options.host || 'generic';
  const seenContextIds = new Set();

  async function executeRole({ role, payload, repository, taskId, allowedPaths, budget, requiredCapabilities, requiredTools, write }) {
    let adapterResult = null;
    const graphId = safeId(`${taskId}-${role}-${orchestrationDigest(payload).slice(7, 19)}`, `goal-${role}`);
    const roleBudget = normalizeBudget(budget);
    const resultSchema = role === 'manager' ? managerResultSchema : role === 'executor' ? executorResultSchema : evaluatorResultSchema;
    const graph = {
      schemaVersion: ORCHESTRATION_SCHEMA_VERSION,
      graphId,
      title: `Goal ${role} invocation`,
      task: { taskId, acceptanceOwner: { kind: 'agent', id: 'devrules-goal-gate-v2' } },
      input: { role, payloadDigest: orchestrationDigest(payload) },
      budget: { maxConcurrency: 1, maxNodes: 1, maxDurationMs: roleBudget.timeoutMs, maxTokens: roleBudget.maxTokens },
      nodes: [{
        id: role,
        kind: 'agent',
        dependsOn: [],
        effect: write ? 'workspace-write' : 'read-only',
        prompt: rolePrompt(role),
        modelRole: role === 'manager' ? 'synthesizer' : role === 'executor' ? 'worker' : 'verifier',
        requiredCapabilities: requiredCapabilities || [],
        requiredTools: requiredTools || [],
        allowedPaths,
        input: { role, payload },
        outputSchema: roleEnvelopeSchema(role, resultSchema),
        budget: roleBudget,
      }],
    };
    const runtime = createGovernedOrchestrationRuntime({
      store,
      ...(write ? { workspaceAdapter } : {}),
      ...(capabilityResolver ? { capabilityResolver } : {}),
      ...(toolResolver ? { toolResolver } : {}),
      handlers: {
        agent: async (input) => {
          adapterResult = normalizeRoleResult(role, await invokeRole({ role, payload, ...input }));
          if (seenContextIds.has(adapterResult.contextId)) throw new OrchestrationError('GOAL_ROLE_CONTEXT_REUSED', `${role} context was already used`);
          return {
            output: {
              actor: { role, actorId: adapterResult.actorId, contextId: adapterResult.contextId },
              result: adapterResult.output,
            },
            usageTokens: adapterResult.usageTokens,
            metadata: { goalRole: role },
          };
        },
      },
    });
    const sessionId = safeId(`goal-${role}-${orchestrationRunId().slice('orch-run-'.length)}`, `goal-${role}`);
    const execution = await runtime.start(graph, { repository, sessionId, taskId, host });
    if (execution.run.status !== 'succeeded') {
      throw new OrchestrationError('GOAL_ROLE_FAILED', `${role} role failed`, { runId: execution.run.runId, error: execution.run.error });
    }
    seenContextIds.add(adapterResult.contextId);
    const node = execution.run.nodes[role];
    return {
      actor: node.output.actor,
      result: node.output.result,
      observations: adapterResult.observations,
      run: execution.run,
      runReceipt: {
        role,
        actorId: node.output.actor.actorId,
        contextId: node.output.actor.contextId,
        runId: execution.run.runId,
        runDigest: execution.run.integrityDigest,
      },
    };
  }

  async function runRound(input) {
    if (!input?.state?.goal || !input.state.strict) throw new Error('Goal orchestrator requires an active strict goal state');
    if (input.state.goal.status !== 'active') throw new Error(`cannot run a Goal round while goal is ${input.state.goal.status}`);
    if (input.state.strict.pendingCandidate) throw new Error('accepted candidate must be promoted or rejected before another Goal round');
    const alreadyComplete = evaluateGoalCompletion(input.state, { at: input.state.goal.updatedAt + 1 });
    if (alreadyComplete.ok) {
      return Object.freeze({
        state: goalSnapshot(input.state),
        events: Object.freeze([]),
        round: null,
        completion: alreadyComplete,
        candidatePatch: null,
        autonomyDecision: input.state.autonomyDecision || null,
        skipped: 'completion-current',
      });
    }
    const repository = requiredGoalText(input.repository, 'repository', 2000);
    const allowedPaths = Array.isArray(input.allowedPaths) ? [...input.allowedPaths] : [];
    if (!allowedPaths.length) throw new Error('Goal orchestrator requires at least one allowed path');
    const taskId = safeId(input.taskId || input.state.goal.id, 'goal-task');
    const roundId = requiredGoalText(input.roundId || `round-${input.state.strict.nextRoundSequence}`, 'roundId', 200);
    const priorContextIds = input.state.strict.rounds.flatMap(({ roleRuns }) => roleRuns.map(({ contextId }) => contextId));
    for (const contextId of priorContextIds) seenContextIds.add(contextId);
    let state = goalSnapshot(input.state);
    const events = [];
    const commit = (event) => {
      state = applyGoalEvent(state, event);
      events.push(event);
      return state;
    };
    const roleRuns = [];
    let usageTokens = 0;
    let candidate = null;
    let candidateRecord = { mode: 'none', identity: '', patchDigest: '', changedPaths: [] };

    const recordAutonomyResult = (resolution) => {
      const completionBeforeStatus = evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 });
      const round = {
        roundId,
        status: resolution.roundStatus,
        roleRuns,
        candidate: candidateRecord,
        gate: {
          actorId: state.strict.gateActor.actorId,
          contextId: state.strict.gateActor.contextId,
          ok: false,
          reason: resolution.instruction.slice(0, 1000),
          digest: gateDigest(completionBeforeStatus),
        },
        usageTokens,
      };
      const roundEvent = createStrictRoundRecordedEvent(state, { round, at: state.goal.updatedAt + 1 });
      commit(roundEvent);
      if (resolution.nextAction === 'blocked') {
        const statusEvent = createGoalStatusEvent(state, {
          status: 'blocked',
          source: 'model',
          reason: resolution.decision.explanation,
          at: state.goal.updatedAt + 1,
        });
        commit(statusEvent);
      }
      const completion = evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 });
      return Object.freeze({
        state,
        events: Object.freeze(events),
        round: roundEvent.round,
        completion,
        candidatePatch: null,
        autonomyDecision: resolution.decision,
        nextAction: resolution.nextAction,
      });
    };

    const recordReconfiguration = (resolution) => Object.freeze({
      state,
      events: Object.freeze(events),
      round: null,
      completion: evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 }),
      candidatePatch: null,
      autonomyDecision: resolution.decision,
      nextAction: 'reconfigure-acceptance',
      reconfigurationRequired: true,
      roleRuns: Object.freeze([...roleRuns]),
      usageTokens,
    });

    try {
      const manager = await executeRole({
        role: 'manager',
        payload: managerPayload(state, roundId, input.priorGate),
        repository,
        taskId,
        allowedPaths,
        budget: input.budgets?.manager,
        requiredCapabilities: input.roleCapabilities?.manager,
        requiredTools: input.roleTools?.manager,
        write: false,
      });
      roleRuns.push(manager.runReceipt);
      usageTokens += manager.run.usage.tokens;
      const knownClaims = new Set(state.goal.acceptanceCriteria.map(({ id }) => id));
      if (manager.result.claimIds.some((id) => !knownClaims.has(id)) || new Set(manager.result.claimIds).size !== manager.result.claimIds.length) {
        throw new OrchestrationError('GOAL_MANAGER_CLAIMS_INVALID', 'manager selected unknown or duplicate claim IDs');
      }

      let managerResult = manager.result;
      const managerResolution = resolveGoalRoleObstacle({
        state,
        role: 'manager',
        result: manager.result,
        roundId,
        phase: manager.result.phase,
      });
      if (managerResolution) {
        const checkpoint = createGoalCheckpointEvent(state, goalObstacleCheckpointInput({
          resolution: managerResolution,
          role: 'manager',
          roundId,
          phase: manager.result.phase,
          at: state.goal.updatedAt + 1,
        }));
        commit(checkpoint);
        if (managerResolution.nextAction === 'reconfigure-acceptance') return recordReconfiguration(managerResolution);
        if (['wait', 'blocked', 'record-continue'].includes(managerResolution.nextAction)) return recordAutonomyResult(managerResolution);
        managerResult = {
          ...manager.result,
          action: managerResolution.nextAction,
          instruction: managerResolution.instruction,
          claimIds: currentClaimIds(state, manager.result.claimIds),
        };
      }

      let candidateDescriptor;
      let candidatePatch = null;
      if (managerResult.action === 'execute') {
        if (!workspaceAdapter?.createFromPatch) throw new OrchestrationError('GOAL_CANDIDATE_ADAPTER_MISSING', 'execute requires a candidate workspace adapter');
        const executor = await executeRole({
          role: 'executor',
          payload: executorPayload(state, roundId, managerResult),
          repository,
          taskId,
          allowedPaths,
          budget: input.budgets?.executor,
          requiredCapabilities: input.roleCapabilities?.executor,
          requiredTools: input.roleTools?.executor,
          write: true,
        });
        roleRuns.push(executor.runReceipt);
        usageTokens += executor.run.usage.tokens;
        const artifact = executor.run.nodes.executor.workspaceArtifact;
        if (!artifact) throw new OrchestrationError('GOAL_EXECUTOR_ARTIFACT_MISSING', 'executor produced no candidate artifact');

        if (executor.result.status === 'blocked') {
          const executorResolution = resolveGoalRoleObstacle({
            state,
            role: 'executor',
            result: executor.result,
            roundId,
            phase: managerResult.phase,
          });
          const checkpoint = createGoalCheckpointEvent(state, goalObstacleCheckpointInput({
            resolution: executorResolution,
            role: 'executor',
            roundId,
            phase: managerResult.phase,
            at: state.goal.updatedAt + 1,
          }));
          commit(checkpoint);
          if (executorResolution.nextAction === 'reconfigure-acceptance') return recordReconfiguration(executorResolution);
          return recordAutonomyResult(executorResolution);
        }

        const hasPatch = artifact.patchBytes > 0;
        if ((executor.result.status === 'changed') !== hasPatch) {
          throw new OrchestrationError('GOAL_EXECUTOR_STATUS_MISMATCH', 'executor status does not match the observed candidate patch');
        }
        candidatePatch = {
          patch: artifact.patch,
          patchDigest: artifact.patchDigest,
          changedPaths: artifact.changedPaths,
          baseRevision: executor.run.nodes.executor.workspace.baseRevision,
        };
        if (hasPatch) {
          candidate = await workspaceAdapter.createFromPatch({
            runId: orchestrationRunId(),
            nodeId: 'candidate',
            repository,
            allowedPaths,
            patch: artifact.patch,
            patchDigest: artifact.patchDigest,
          });
          candidateRecord = {
            mode: 'isolated-patch',
            identity: candidate.identity,
            patchDigest: artifact.patchDigest,
            changedPaths: [...artifact.changedPaths],
          };
          candidateDescriptor = {
            ...candidateRecord,
            baseRevision: candidate.baseRevision,
            repositoryReadOnly: true,
          };
        } else {
          candidateRecord = { mode: 'current-repository', identity: orchestrationDigest({ repository }), patchDigest: '', changedPaths: [] };
          candidateDescriptor = { ...candidateRecord, baseRevision: null, repositoryReadOnly: true };
        }
      } else {
        candidateRecord = { mode: 'current-repository', identity: orchestrationDigest({ repository }), patchDigest: '', changedPaths: [] };
        candidateDescriptor = { ...candidateRecord, baseRevision: null, repositoryReadOnly: true };
      }

      const evaluator = await executeRole({
        role: 'evaluator',
        payload: createBlindEvaluatorPayload({
          state,
          roundId,
          candidate: candidateDescriptor,
          claimIds: managerResult.claimIds,
        }),
        repository: candidate?.path || repository,
        taskId,
        allowedPaths,
        budget: input.budgets?.evaluator,
        requiredCapabilities: input.roleCapabilities?.evaluator,
        requiredTools: input.roleTools?.evaluator,
        write: false,
      });
      roleRuns.push(evaluator.runReceipt);
      usageTokens += evaluator.run.usage.tokens;
      if (new Set(roleRuns.map(({ actorId }) => actorId)).size !== roleRuns.length) {
        throw new OrchestrationError('GOAL_ROLE_ACTOR_ALIAS', 'manager, executor, and evaluator actor IDs must be role-separated');
      }
      const selectedClaims = new Set(managerResult.claimIds);
      const verdictClaims = evaluator.result.verdicts.map(({ criterionId }) => criterionId);
      if (new Set(verdictClaims).size !== verdictClaims.length
        || verdictClaims.some((criterionId) => !selectedClaims.has(criterionId))
        || evaluator.observations.some((observation) => !selectedClaims.has(observation?.criterionId))) {
        throw new OrchestrationError('GOAL_EVALUATOR_CLAIMS_INVALID',
          'evaluator verdicts must be unique and all verdicts and observations must belong to selected claims');
      }
      for (const observation of evaluator.observations) {
        const event = createStrictReceiptObservedEvent(state, { receipt: observation, at: state.goal.updatedAt + 1 });
        commit(event);
      }
      for (const verdict of evaluator.result.verdicts) {
        const event = createStrictVerdictRecordedEvent(state, {
          verdict: {
            ...verdict,
            evaluator: { role: 'evaluator', actorId: evaluator.actor.actorId, contextId: evaluator.actor.contextId },
          },
          at: state.goal.updatedAt + 1,
        });
        commit(event);
      }
      const candidateCompletion = evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 });
      const candidateAccepted = candidateCompletion.ok && candidateRecord.mode === 'isolated-patch';
      const round = {
        roundId,
        status: candidateAccepted ? 'candidate-accepted' : candidateCompletion.ok ? 'complete-eligible' : 'continue',
        roleRuns,
        candidate: candidateRecord,
        gate: {
          actorId: state.strict.gateActor.actorId,
          contextId: state.strict.gateActor.contextId,
          ok: candidateCompletion.ok,
          reason: candidateAccepted ? 'candidate claims pass; exact patch promotion is required before Goal completion' : candidateCompletion.reason,
          digest: gateDigest(candidateCompletion),
        },
        usageTokens,
      };
      const event = createStrictRoundRecordedEvent(state, { round, at: state.goal.updatedAt + 1 });
      commit(event);
      const completion = evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 });
      return Object.freeze({
        state,
        events: Object.freeze(events),
        round: event.round,
        candidateCompletion,
        completion,
        candidatePatch,
        autonomyDecision: state.autonomyDecision || null,
      });
    } finally {
      await candidate?.cleanup?.().catch(() => undefined);
    }
  }

  return Object.freeze({ store, runRound });
}
