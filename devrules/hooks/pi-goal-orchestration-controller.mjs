import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  PI_ORCHESTRATION_SCOPED_TOOLS,
  scopedPath,
  scopedToolDefinitions,
} from './pi-declarative-orchestration-controller.mjs';
import {
  createGitWorktreeAdapter,
  orchestrationDigest,
} from './orchestration/index.mjs';
import {
  STRICT_GATE_ACTOR_ID,
  compileUiAcceptanceMatrix,
  createGoalEditedEvent,
  createStrictCandidatePromotedEvent,
  createStrictClaimsRegisteredEvent,
  evaluateGoalCompletion,
  evaluateVerifiedUiAcceptanceEvidence,
} from './goal/index.mjs';
import { createGoalOrchestrator } from './goal/orchestrator.mjs';
import { createGoalRoundControl } from './pi-goal-round-control.mjs';

export const PI_GOAL_ROUND_TOOL = 'run_goal_round';
export const PI_GOAL_CONFIGURE_TOOL = 'configure_goal_acceptance';
export const PI_GOAL_OBSERVE_FILE_TOOL = 'devrules_goal_observe_file';
export const PI_GOAL_OBSERVE_UI_TOOL = 'devrules_goal_observe_ui';

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: options.env, stdio: ['pipe', 'pipe', 'pipe'] });
    const stdout = [];
    const stderr = [];
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.once('error', reject);
    child.stdin.on('error', (error) => {
      if (error?.code !== 'EPIPE') reject(error);
    });
    child.once('close', (code, signal) => resolve({
      code,
      signal,
      stdout: Buffer.concat(stdout).toString('utf8'),
      stderr: Buffer.concat(stderr).toString('utf8'),
    }));
    child.stdin.end(options.input ?? '');
  });
}

function toolResult(value, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    details: value,
    ...(isError ? { isError: true } : {}),
  };
}

function evidenceFileTool({ workspace, node, state, contextId, observations, claimIds }) {
  return {
    name: PI_GOAL_OBSERVE_FILE_TOOL,
    label: 'Observe strict Goal file evidence',
    description: 'Read one exact scoped file as independent static-analysis evidence for one strict claim. Returns a runtime-owned receipt ID; it cannot accept the claim.',
    parameters: {
      type: 'object', additionalProperties: false, required: ['criterion_id', 'path'],
      properties: {
        criterion_id: { type: 'string', minLength: 1, maxLength: 100 },
        path: { type: 'string', minLength: 1, maxLength: 512 },
      },
    },
    execute: async (_id, params) => {
      try {
        const claim = state.strict?.contractsByCriterion?.[params.criterion_id];
        if (!claim) throw new Error(`unknown strict claim: ${params.criterion_id}`);
        if (!claimIds.includes(params.criterion_id)) throw new Error(`strict claim is outside the manager-selected closure: ${params.criterion_id}`);
        const target = await scopedPath(workspace.path, params.path, node.allowedPaths);
        const stat = await fs.stat(target.absolute);
        if (stat.size > 512 * 1024) throw new Error('strict Goal file observation exceeds 524288 bytes');
        const content = await fs.readFile(target.absolute);
        const contentDigest = orchestrationDigest(content.toString('base64'));
        const receiptId = `pi-file-${crypto.createHash('sha256').update(`${contextId}\0${claim.criterionId}\0${target.relative}\0${contentDigest}`).digest('hex').slice(0, 24)}`;
        const observation = {
          receiptId,
          criterionId: claim.criterionId,
          status: 'pass',
          modality: 'static-analysis',
          summary: `independent Pi file readback observed ${target.relative}`,
          bindings: claim.bindings,
          artifact: { kind: 'file-readback', locator: target.relative, digest: contentDigest },
          producer: { role: 'producer', actorId: 'pi-goal-file-observer', contextId: `${contextId}-producer` },
        };
        if (!observations.some(({ receiptId: current }) => current === receiptId)) observations.push(observation);
        return toolResult({ receiptId, criterionId: claim.criterionId, modality: 'static-analysis', path: target.relative, contentDigest, content: content.toString('utf8') });
      } catch (error) {
        return toolResult({ error: { code: 'GOAL_FILE_OBSERVATION_FAILED', message: error instanceof Error ? error.message : String(error) } }, true);
      }
    },
  };
}

function evidenceUiTool({ workspace, state, contextId, observations, adapter, signal, claimIds }) {
  return {
    name: PI_GOAL_OBSERVE_UI_TOOL,
    label: 'Observe strict Goal UI evidence',
    description: 'Execute the closed UI target/setup/interaction matrix in the configured runtime and return only runtime-owned capture, diff, interaction, and readback receipts.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    execute: async () => {
      try {
        if (!adapter || typeof adapter.capture !== 'function'
          || typeof adapter.resolveArtifact !== 'function' || typeof adapter.attestEvidence !== 'function') {
          throw new Error('UI_RUNTIME_ADAPTER_REQUIRED: Pi has no trusted executable UI evidence adapter');
        }
        const matrix = state.strict?.acceptanceProfile?.uiMatrix;
        if (!matrix) throw new Error('strict Goal has no compiled UI acceptance matrix');
        const entries = matrix.entries.filter(({ criterionId }) => claimIds.includes(criterionId));
        const evidence = await adapter.capture({ matrix, entries, criterionIds: claimIds, workspace: workspace.path, signal });
        const runtime = typeof adapter.runtime === 'function'
          ? await adapter.runtime({ matrix, workspace: workspace.path })
          : adapter.runtime;
        const verified = await evaluateVerifiedUiAcceptanceEvidence({
          state,
          matrix,
          evidence,
          resolveArtifact: (request) => adapter.resolveArtifact({ ...request, workspace: workspace.path }),
          attestEvidence: (request) => adapter.attestEvidence({ ...request, workspace: workspace.path }),
          producer: {
            role: 'producer',
            actorId: 'pi-goal-ui-runtime',
            contextId: `${contextId}-ui-producer`,
          },
          runtime,
          criterionIds: claimIds,
        });
        for (const observation of verified.observations) {
          if (!observations.some(({ receiptId }) => receiptId === observation.receiptId)) observations.push(observation);
        }
        return toolResult({
          ok: verified.ok,
          receiptIds: verified.observations.map(({ receiptId }) => receiptId),
          verdicts: verified.verdicts,
          audits: verified.audits,
          artifactAudits: verified.artifactAudits,
        });
      } catch (error) {
        return toolResult({ error: { code: 'GOAL_UI_OBSERVATION_FAILED', message: error instanceof Error ? error.message : String(error) } }, true);
      }
    },
  };
}

async function repositoryReadbackDigest(repository, changedPaths) {
  const hash = crypto.createHash('sha256');
  for (const relativePath of [...changedPaths].sort()) {
    const absolute = path.resolve(repository, ...relativePath.split('/'));
    const relation = path.relative(repository, absolute);
    if (!relation || relation === '..' || relation.startsWith(`..${path.sep}`) || path.isAbsolute(relation)) {
      throw new Error(`promoted path escapes repository: ${relativePath}`);
    }
    const stat = await fs.lstat(absolute).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
    if (!stat) {
      hash.update(`missing\0${relativePath}\0`);
      continue;
    }
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`promoted path is not a regular file: ${relativePath}`);
    hash.update(`file\0${relativePath}\0`);
    hash.update(await fs.readFile(absolute));
    hash.update('\0');
  }
  return `sha256:${hash.digest('hex')}`;
}

async function applyAcceptedPatch(repository, candidatePatch, guard) {
  await guard.check();
  if (!candidatePatch?.patch || !candidatePatch.patchDigest) throw new Error('accepted candidate patch is unavailable');
  const head = await run('git', ['-C', repository, 'rev-parse', 'HEAD']);
  if (head.code !== 0) throw new Error(`candidate promotion could not read Git HEAD: ${head.stderr.trim()}`);
  if (head.stdout.trim() !== candidatePatch.baseRevision) throw new Error('candidate base revision is stale; rerun the Goal round');
  await guard.check();
  // Promote the accepted patch byte-exactly: git apply honours core.autocrlf
  // and text attributes, which would rewrite line endings on machines whose
  // Git configuration enables conversion and break the readback digest.
  const byteExact = ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '-C', repository, 'apply'];
  const check = await run('git', [...byteExact, '--check', '--binary', '--whitespace=nowarn', '-'], { input: candidatePatch.patch });
  if (check.code !== 0) throw new Error(`accepted candidate no longer applies cleanly: ${check.stderr.trim() || `exit ${check.code}`}`);
  await guard.check();
  const applied = await run('git', [...byteExact, '--binary', '--whitespace=nowarn', '-'], { input: candidatePatch.patch });
  if (applied.code !== 0) throw new Error(`accepted candidate promotion failed: ${applied.stderr.trim() || `exit ${applied.code}`}`);
  return repositoryReadbackDigest(repository, candidatePatch.changedPaths);
}

export function createPiGoalOrchestrationBridge(pi, options = {}) {
  const goalController = options.goalController;
  const orchestrationController = options.orchestrationController;
  if (!goalController || typeof goalController.getState !== 'function' || typeof goalController.persist !== 'function') {
    throw new Error('Pi Goal orchestration bridge requires the Goal controller');
  }
  if (!orchestrationController || typeof orchestrationController.invokeFreshRole !== 'function') {
    throw new Error('Pi Goal orchestration bridge requires the governed-orchestration controller');
  }
  const workspaceAdapter = options.workspaceAdapter || createGitWorktreeAdapter({
    dataRoot: options.worktreeRoot || process.env.DEVRULES_GOAL_ORCHESTRATION_WORKTREE_ROOT,
    homeDir: options.homeDir,
  });
  const uiEvidenceAdapter = options.uiEvidenceAdapter || null;
  let activeRound = null;

  function configureAcceptance(params, ctx) {
    if (activeRound) throw new Error('cannot reconfigure acceptance during an active Goal round');
    let state = goalController.getState();
    if (!state.goal) throw new Error('no goal exists');
    if (params.profile === 'ui-reference') {
      if (!params.ui_acceptance || params.strict_claims) throw new Error('ui-reference profile requires ui_acceptance and forbids strict_claims');
      const matrix = compileUiAcceptanceMatrix(params.ui_acceptance);
      if (JSON.stringify(state.goal.acceptanceCriteria.map(({ text }) => text)) !== JSON.stringify(matrix.acceptanceCriteria)) {
        goalController.persist(createGoalEditedEvent(state, { acceptanceCriteria: matrix.acceptanceCriteria, at: state.goal.updatedAt + 1 }), ctx);
        state = goalController.getState();
      }
      goalController.persist(createStrictClaimsRegisteredEvent(state, {
        claims: matrix.strictClaims,
        uiAcceptance: matrix.specification,
        gateActor: { role: 'gate', actorId: STRICT_GATE_ACTOR_ID, contextId: `pi-goal-gate-${state.goal.id}`.slice(0, 300) },
        at: state.goal.updatedAt + 1,
      }), ctx);
    } else {
      if (!Array.isArray(params.strict_claims) || !params.strict_claims.length || params.ui_acceptance) {
        throw new Error('strict profile requires strict_claims and forbids ui_acceptance');
      }
      goalController.persist(createStrictClaimsRegisteredEvent(state, {
        claims: params.strict_claims,
        gateActor: { role: 'gate', actorId: STRICT_GATE_ACTOR_ID, contextId: `pi-goal-gate-${state.goal.id}`.slice(0, 300) },
        at: state.goal.updatedAt + 1,
      }), ctx);
    }
    return goalController.getState();
  }

  async function runRound(params, ctx, control = {}) {
    if (activeRound) throw new Error('another Goal round is still active or draining');
    const initial = goalController.getState();
    if (['running', 'cancelling'].includes(initial.managedRun?.status)
      && initial.managedRun.id !== control.managedRunId) throw new Error('Goal round belongs to another managed run');
    if (!initial.strict) throw new Error('run_goal_round requires configured strict Goal acceptance');
    const uiProfile = initial.strict.acceptanceProfile.kind === 'ui-reference';
    if (uiProfile && !uiEvidenceAdapter && !evaluateGoalCompletion(initial, { at: initial.goal.updatedAt + 1 }).ok) {
      throw new Error('UI_RUNTIME_ADAPTER_REQUIRED: configure a trusted executable Pi UI evidence adapter before running a UI Goal round');
    }
    const sessionId = ctx.sessionManager?.getSessionId?.();
    const repositoryPath = path.resolve(ctx.cwd);
    let physicalRoot = null;
    const guard = createGoalRoundControl({ getState: () => goalController.getState(), digest: orchestrationDigest,
      signal: control.signal, beforeEffect: async () => {
        if (path.resolve(ctx.cwd) !== repositoryPath) throw new Error('Goal round repository identity changed');
        const observedRoot = await fs.realpath(repositoryPath);
        if (physicalRoot !== null && observedRoot !== physicalRoot) {
          throw new Error('Goal round repository identity changed');
        }
        physicalRoot = observedRoot;
        await control.beforeEffect?.();
      },
      sessionCurrent: sessionId === undefined ? undefined : () => ctx.sessionManager.getSessionId() === sessionId });
    activeRound = guard;
    try {
      await guard.check();
      const roleToolNames = {
        manager: [PI_ORCHESTRATION_SCOPED_TOOLS.read],
        executor: [PI_ORCHESTRATION_SCOPED_TOOLS.read, PI_ORCHESTRATION_SCOPED_TOOLS.write],
        evaluator: [uiProfile ? PI_GOAL_OBSERVE_UI_TOOL : PI_GOAL_OBSERVE_FILE_TOOL],
      };
      const toolResolver = (node) => ({
        status: 'pass',
        tools: [...node.requiredTools],
        missing: [],
        digest: orchestrationDigest(node.requiredTools),
      });
      const invokeRole = async ({ role, node, workspace, signal: runtimeSignal, payload }) => guard.track(async () => {
        const signal = control.signal ? AbortSignal.any([runtimeSignal, control.signal]) : runtimeSignal;
        await guard.check();
        const observations = [];
        const roleState = goalController.getState();
        const selectedClaimIds = role === 'evaluator' ? payload.claims.map(({ criterionId }) => criterionId) : [];
        const result = await orchestrationController.invokeFreshRole(ctx, {
          role,
          taskId: params.task_id || roleState.goal.id,
          node,
          payload,
          workspace,
          signal,
          toolDefinitions: ({ contextId }) => {
            if (role === 'evaluator') return [uiProfile
              ? evidenceUiTool({
                workspace, state: roleState, contextId, observations, adapter: uiEvidenceAdapter, signal, claimIds: selectedClaimIds,
              })
              : evidenceFileTool({ workspace, node, state: roleState, contextId, observations, claimIds: selectedClaimIds })].map(guard.wrapTool);
            const definitions = scopedToolDefinitions(workspace, node);
            return node.requiredTools.map((name) => {
              const definition = definitions.get(name);
              if (!definition) throw new Error(`Pi Goal role tool definition is missing: ${name}`);
              return guard.wrapTool(definition);
            });
          },
        });
        await guard.check();
        return { ...result, observations };
      });
      const timeoutMs = params.timeout_ms || 120_000;
      const orchestrator = createGoalOrchestrator({
        invokeRole,
        store: orchestrationController.runtime.store,
        workspaceAdapter,
        toolResolver,
        host: 'pi',
      });
      const result = await orchestrator.runRound({
        state: initial,
        repository: path.resolve(ctx.cwd),
        taskId: params.task_id || initial.goal.id,
        roundId: params.round_id,
        allowedPaths: params.allowed_paths,
        roleTools: roleToolNames,
        budgets: {
          manager: { timeoutMs, maxTokens: params.manager_tokens || 4_000 },
          executor: { timeoutMs, maxTokens: params.executor_tokens || 8_000 },
          evaluator: { timeoutMs, maxTokens: params.evaluator_tokens || 4_000 },
        },
      });
      await guard.check();
      guard.commit(() => { for (const event of result.events) goalController.persist(event, ctx); });
      let promotion = null;
      if (result.round?.status === 'candidate-accepted') {
        const repository = await fs.realpath(path.resolve(ctx.cwd));
        const repositoryDigest = await guard.track(() => applyAcceptedPatch(repository, result.candidatePatch, guard));
        await guard.check();
        let state = goalController.getState();
        const event = createStrictCandidatePromotedEvent(state, {
          promotion: {
            roundId: result.round.roundId,
            candidateIdentity: state.strict.pendingCandidate.identity,
            patchDigest: state.strict.pendingCandidate.patchDigest,
            changedPaths: state.strict.pendingCandidate.changedPaths,
            repositoryDigest,
            producer: { role: 'producer', actorId: 'pi-goal-candidate-promoter', contextId: `pi-promotion-${result.round.roundId}` },
          },
          at: state.goal.updatedAt + 1,
        });
        guard.commit(() => goalController.persist(event, ctx));
        await goalController.syncWorkspaceSignature(ctx);
        await guard.check();
        promotion = event.promotion;
      }
      const state = goalController.getState();
      return {
        round: result.round,
        skipped: result.skipped || null,
        promotion,
        completion: evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 }),
        goal: state,
      };
    } finally {
      // A timeout/cancelled role may still have an in-flight tool. Do not allow
      // a second round or claim quiescence until those owned operations settle.
      await guard.drain();
      if (activeRound === guard) activeRound = null;
    }
  }

  return Object.freeze({ configureAcceptance, runRound });
}
