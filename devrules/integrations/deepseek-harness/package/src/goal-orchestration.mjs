import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  STRICT_GATE_ACTOR_ID,
  applyGoalEvent,
  compileUiAcceptanceMatrix,
  createGoalCreatedEvent,
  createGoalEditedEvent,
  createStrictCandidatePromotedEvent,
  createStrictClaimsRegisteredEvent,
  evaluateGoalCompletion,
  evaluateVerifiedUiAcceptanceEvidence,
} from '../lib/goal/index.mjs';
import { createGoalOrchestrator } from '../lib/goal/orchestrator.mjs';
import {
  createGitWorktreeAdapter,
  createMemoryOrchestrationStore,
  orchestrationDigest,
} from '../lib/orchestration/index.mjs';
import {
  appendGoalEvent,
  defineGoalTool,
  executionAgent,
  goalStatusValue,
} from './goal-policy.mjs';
import { nextGoalTimestamp } from './goal-policy-core.mjs';

const READ_TOOL = 'devrules_goal_role_read_file';
const WRITE_TOOL = 'devrules_goal_role_write_file';
const OBSERVE_TOOL = 'devrules_goal_role_observe_file';
const OBSERVE_UI_TOOL = 'devrules_goal_role_observe_ui';

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    const stdout = [];
    const stderr = [];
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.once('error', reject);
    child.stdin.on('error', (error) => {
      if (error?.code !== 'EPIPE') reject(error);
    });
    child.once('close', (code) => resolve({
      code,
      stdout: Buffer.concat(stdout).toString('utf8'),
      stderr: Buffer.concat(stderr).toString('utf8'),
    }));
    child.stdin.end(options.input || '');
  });
}

function jsonOutput() {
  return {
    schema: { type: 'object', additionalProperties: true },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
  };
}

function message(text) {
  return Object.freeze({
    id: crypto.randomUUID(),
    role: 'user',
    content: Object.freeze([{ type: 'text', text }]),
    source: Object.freeze({ kind: 'plugin', plugin: 'devrules/dsh-goal-orchestration' }),
  });
}

function assistantText(session) {
  const event = [...session.events].reverse().find(({ type }) => type === 'assistant/message');
  const content = event?.data?.message?.content || event?.data?.content || [];
  return content.filter(({ type }) => type === 'text').map(({ text }) => text).join('\n').trim();
}

function parseJson(text, role) {
  const trimmed = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(trimmed); } catch (error) {
    throw new Error(`${role} returned invalid JSON: ${error.message}`);
  }
}

function allowed(relative, allowedPaths) {
  return allowedPaths.some((scope) => relative === scope || relative.startsWith(`${scope}/`));
}

async function scopedFile(root, requested, allowedPaths, { write = false } = {}) {
  const relative = String(requested || '').replaceAll('\\', '/').replace(/^\.\//, '');
  if (!relative || relative.startsWith('/') || relative.split('/').some((part) => !part || part === '.' || part === '..') || !allowed(relative, allowedPaths)) {
    throw new Error(`Goal role path is outside its allowed closure: ${relative || '(empty)'}`);
  }
  const realRoot = await fs.realpath(root);
  const absolute = path.resolve(realRoot, ...relative.split('/'));
  const relation = path.relative(realRoot, absolute);
  if (!relation || relation === '..' || relation.startsWith(`..${path.sep}`) || path.isAbsolute(relation)) throw new Error('Goal role path escapes the workspace');
  let current = realRoot;
  const parts = relation.split(path.sep);
  for (const part of parts.slice(0, write ? -1 : undefined)) {
    current = path.join(current, part);
    const stat = await fs.lstat(current).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
    if (!stat) {
      if (write) break;
      throw new Error(`Goal role path is missing: ${relative}`);
    }
    if (stat.isSymbolicLink()) throw new Error(`Goal role path traverses a symlink: ${relative}`);
  }
  const final = await fs.lstat(absolute).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
  if (final?.isSymbolicLink() || (final && !final.isFile())) throw new Error(`Goal role target is unsafe: ${relative}`);
  if (!write && !final) throw new Error(`Goal role file is missing: ${relative}`);
  return { relative, absolute };
}

function roleTool({ name, description, parameters, execute }) {
  return { name, description, parameters, output: jsonOutput(), async execute(args) { return execute(args); } };
}

function roleTools({ role, workspace, node, state, contextId, observations, uiEvidenceAdapter, signal, claimIds }) {
  const definitions = [];
  if (role === 'manager') return definitions;
  if (role === 'executor') {
    definitions.push(roleTool({
      name: READ_TOOL,
      description: 'Read one UTF-8 file inside the exact isolated Goal candidate closure.',
      parameters: { type: 'object', additionalProperties: false, required: ['path'], properties: { path: { type: 'string' } } },
      execute: async ({ path: requested }) => {
        const target = await scopedFile(workspace.path, requested, node.allowedPaths);
        const stat = await fs.stat(target.absolute);
        if (stat.size > 262_144) throw new Error('Goal role read exceeds 262144 bytes');
        const content = await fs.readFile(target.absolute, 'utf8');
        return { path: target.relative, content, digest: orchestrationDigest(content) };
      },
    }));
    definitions.push(roleTool({
      name: WRITE_TOOL,
      description: 'Write one UTF-8 file inside the exact isolated Goal candidate closure.',
      parameters: {
        type: 'object', additionalProperties: false, required: ['path', 'content'],
        properties: { path: { type: 'string' }, content: { type: 'string' } },
      },
      execute: async ({ path: requested, content }) => {
        if (Buffer.byteLength(content, 'utf8') > 524_288) throw new Error('Goal role write exceeds 524288 bytes');
        const target = await scopedFile(workspace.path, requested, node.allowedPaths, { write: true });
        await fs.mkdir(path.dirname(target.absolute), { recursive: true, mode: 0o700 });
        await fs.writeFile(target.absolute, content, { encoding: 'utf8', mode: 0o600 });
        return { path: target.relative, bytes: Buffer.byteLength(content, 'utf8'), digest: orchestrationDigest(content) };
      },
    }));
    return definitions;
  }
  if (state.strict?.acceptanceProfile?.kind === 'ui-reference') {
    definitions.push(roleTool({
      name: OBSERVE_UI_TOOL,
      description: 'Execute the closed UI target/setup/interaction matrix in the configured runtime and return runtime-owned strict receipt IDs.',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      execute: async () => {
        if (!uiEvidenceAdapter || typeof uiEvidenceAdapter.capture !== 'function'
          || typeof uiEvidenceAdapter.resolveArtifact !== 'function' || typeof uiEvidenceAdapter.attestEvidence !== 'function') {
          throw new Error('UI_RUNTIME_ADAPTER_REQUIRED: DSH has no trusted executable UI evidence adapter');
        }
        const matrix = state.strict.acceptanceProfile.uiMatrix;
        const entries = matrix.entries.filter(({ criterionId }) => claimIds.includes(criterionId));
        const evidence = await uiEvidenceAdapter.capture({
          matrix, entries, criterionIds: claimIds, workspace: workspace.path, signal,
        });
        const runtime = typeof uiEvidenceAdapter.runtime === 'function'
          ? await uiEvidenceAdapter.runtime({ matrix, workspace: workspace.path })
          : uiEvidenceAdapter.runtime;
        const verified = await evaluateVerifiedUiAcceptanceEvidence({
          state,
          matrix,
          evidence,
          resolveArtifact: (request) => uiEvidenceAdapter.resolveArtifact({ ...request, workspace: workspace.path }),
          attestEvidence: (request) => uiEvidenceAdapter.attestEvidence({ ...request, workspace: workspace.path }),
          producer: { role: 'producer', actorId: 'dsh-goal-ui-runtime', contextId: `${contextId}-ui-producer` },
          runtime,
          criterionIds: claimIds,
        });
        observations.push(...verified.observations.filter((observation) => (
          !observations.some(({ receiptId }) => receiptId === observation.receiptId)
        )));
        return {
          ok: verified.ok,
          receiptIds: verified.observations.map(({ receiptId }) => receiptId),
          verdicts: verified.verdicts,
          audits: verified.audits,
          artifactAudits: verified.artifactAudits,
        };
      },
    }));
    return definitions;
  }
  definitions.push(roleTool({
    name: OBSERVE_TOOL,
    description: 'Independently read one exact candidate file and return a runtime-owned strict receipt ID.',
    parameters: {
      type: 'object', additionalProperties: false, required: ['criterion_id', 'path'],
      properties: { criterion_id: { type: 'string' }, path: { type: 'string' } },
    },
    execute: async ({ criterion_id: criterionId, path: requested }) => {
      const claim = state.strict?.contractsByCriterion?.[criterionId];
      if (!claim) throw new Error(`unknown strict claim: ${criterionId}`);
      if (!claimIds.includes(criterionId)) throw new Error(`strict claim is outside the manager-selected closure: ${criterionId}`);
      const target = await scopedFile(workspace.path, requested, node.allowedPaths);
      const content = await fs.readFile(target.absolute);
      const digest = orchestrationDigest(content.toString('base64'));
      const receiptId = `dsh-file-${crypto.createHash('sha256').update(`${contextId}\0${criterionId}\0${target.relative}\0${digest}`).digest('hex').slice(0, 24)}`;
      observations.push({
        receiptId,
        criterionId,
        status: 'pass',
        modality: 'static-analysis',
        summary: `independent DSH file readback observed ${target.relative}`,
        bindings: claim.bindings,
        artifact: { kind: 'file-readback', locator: target.relative, digest },
        producer: { role: 'producer', actorId: 'dsh-goal-file-observer', contextId: `${contextId}-producer` },
      });
      return { receiptId, criterionId, modality: 'static-analysis', path: target.relative, digest };
    },
  }));
  return definitions;
}

async function repositoryReadback(repository, changedPaths) {
  const hash = crypto.createHash('sha256');
  const perPath = {};
  for (const relative of [...changedPaths].sort()) {
    const absolute = path.resolve(repository, ...relative.split('/'));
    const content = await fs.readFile(absolute).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
    const digest = content ? `sha256:${crypto.createHash('sha256').update(content).digest('hex')}` : 'missing';
    perPath[relative] = digest;
    hash.update(`${relative}\0${digest}\0`);
  }
  return { digest: `sha256:${hash.digest('hex')}`, perPath };
}

async function promote(repository, candidatePatch, mutationCoordinator, agent) {
  const head = await run('git', ['-C', repository, 'rev-parse', 'HEAD']);
  if (head.code !== 0 || head.stdout.trim() !== candidatePatch.baseRevision) throw new Error('accepted DSH candidate base revision is stale');
  const check = await run('git', ['-C', repository, 'apply', '--check', '--binary', '--whitespace=nowarn', '-'], { input: candidatePatch.patch });
  if (check.code !== 0) throw new Error(`accepted DSH candidate no longer applies: ${check.stderr.trim()}`);
  const mutation = mutationCoordinator?.begin(agent, repository, candidatePatch.changedPaths);
  try {
    const applied = await run('git', ['-C', repository, 'apply', '--binary', '--whitespace=nowarn', '-'], { input: candidatePatch.patch });
    if (applied.code !== 0) throw new Error(`accepted DSH candidate promotion failed: ${applied.stderr.trim()}`);
    const readback = await repositoryReadback(repository, candidatePatch.changedPaths);
    mutation?.complete(readback.perPath);
    return readback.digest;
  } catch (error) {
    mutation?.cancel();
    throw error;
  }
}

export function registerGoalOrchestration(ctx, options = {}) {
  const store = options.store || createMemoryOrchestrationStore();
  const workspaceAdapter = options.workspaceAdapter || createGitWorktreeAdapter({
    dataRoot: options.worktreeRoot || process.env.DEVRULES_GOAL_ORCHESTRATION_WORKTREE_ROOT,
  });

  async function invokeRole(parent, { role, node, payload, workspace, signal }) {
    const contextId = `dsh-goal-${role}-${crypto.randomUUID()}`;
    const observations = [];
    const state = fold(parent.session);
    const claimIds = role === 'evaluator' ? payload.claims.map(({ criterionId }) => criterionId) : [];
    const tools = roleTools({
      role, workspace, node, state, contextId, observations,
      uiEvidenceAdapter: options.uiEvidenceAdapter,
      signal,
      claimIds,
    });
    const handle = await ctx.agents.create({
      sessionId: contextId,
      meta: { cwd: workspace.path, parentSession: parent.id, origin: 'subagent' },
      agentOptions: { ...parent.options, maxTokens: node.budget.maxTokens },
      signal,
      setup(childCtx) {
        childCtx.tools.restrict({ allow: [] });
        for (const definition of tools) childCtx.tools.register(definition);
      },
    });
    try {
      const resultSchema = node.outputSchema?.properties?.result || node.outputSchema;
      handle.agent.followup(message([
        `DevRules strict Goal role: ${role}`,
        'Return exactly one JSON value matching the output schema. Do not add Markdown.',
        `Output schema: ${JSON.stringify(resultSchema)}`,
        `Resolved input: ${JSON.stringify(payload)}`,
        role === 'manager'
          ? 'Select one bounded next action. Do not execute or evaluate.'
          : role === 'executor'
            ? 'Implement only in this isolated candidate. Never evaluate or claim completion.'
            : 'Blindly evaluate the exact candidate with the observation tool. Never mutate or rely on Executor prose.',
      ].join('\n\n')));
      await handle.agent.whenIdle();
      return {
        actorId: `dsh-goal-${role}`,
        contextId,
        output: parseJson(assistantText(handle.agent.session), role),
        usageTokens: handle.agent.session.events
          .filter(({ type }) => type === 'assistant/message')
          .reduce((sum, event) => sum + Number(event.data?.usage?.inputTokens || 0) + Number(event.data?.usage?.outputTokens || 0), 0),
        observations,
      };
    } finally {
      await handle.dispose();
    }
  }

  function fold(session) {
    let state = options.foldGoalSession(session);
    return state;
  }

  ctx.tools.register(defineGoalTool({
    name: 'devrules_goal_strict_contract',
    description: 'Replace free-text DSH Goal completion authority with a complete strict claim contract or compiled UI acceptance matrix.',
    parameters: {
      strict_claims: { type: 'array', items: { type: 'object', additionalProperties: true } },
      ui_acceptance: { type: 'object', additionalProperties: true },
    },
    output: jsonOutput(),
    execute(args, exec) {
      if (args.strict_claims && args.ui_acceptance) throw new Error('strict_claims and ui_acceptance are mutually exclusive');
      const agent = executionAgent(exec);
      let state = fold(agent.session);
      if (!state.goal) {
        const native = ctx.goals.get(agent);
        if (!native) throw new Error('create the native DSH Goal before its strict acceptance contract');
        const acceptanceCriteria = args.ui_acceptance
          ? compileUiAcceptanceMatrix(args.ui_acceptance).acceptanceCriteria
          : args.strict_claims?.map(({ statement }) => statement);
        if (!Array.isArray(acceptanceCriteria) || !acceptanceCriteria.length) throw new Error('strict_claims or ui_acceptance is required');
        appendGoalEvent(agent.session, createGoalCreatedEvent(state, {
          id: native.id,
          objective: native.objective,
          acceptanceCriteria,
          tokenBudget: null,
          at: Date.now(),
        }));
        state = fold(agent.session);
      }
      return Promise.resolve(goalStatusValue(configureStrictGoalAcceptance(agent.session, args, options.foldGoalSession)));
    },
  }));

  ctx.tools.register(defineGoalTool({
    name: 'devrules_goal_round',
    description: 'Run one bounded strict Goal Manager–Executor–Evaluator–Gate round using fresh DSH agents, isolated candidate work, blind observation, and exact patch promotion.',
    parameters: {
      allowed_paths: { type: 'array', required: true, items: { type: 'string' } },
      round_id: { type: 'string' },
      timeout_ms: { type: 'integer' },
    },
    output: jsonOutput(),
    async execute(args, exec) {
      const agent = executionAgent(exec);
      const initial = fold(agent.session);
      if (!initial.strict) throw new Error('configure strict devrules Goal acceptance before running a DSH Goal round');
      const uiProfile = initial.strict.acceptanceProfile.kind === 'ui-reference';
      if (uiProfile && !options.uiEvidenceAdapter && !evaluateGoalCompletion(initial, { at: initial.goal.updatedAt + 1 }).ok) {
        throw new Error('UI_RUNTIME_ADAPTER_REQUIRED: configure a trusted executable DSH UI evidence adapter before running a UI Goal round');
      }
      const orchestrator = createGoalOrchestrator({
        invokeRole: (input) => invokeRole(agent, input),
        store,
        workspaceAdapter,
        toolResolver: (node) => ({ status: 'pass', tools: [...node.requiredTools], missing: [], digest: orchestrationDigest(node.requiredTools) }),
        host: 'dsh',
      });
      const result = await orchestrator.runRound({
        state: initial,
        repository: path.resolve(agent.session.header.cwd),
        taskId: initial.goal.id,
        roundId: args.round_id,
        allowedPaths: args.allowed_paths,
        roleTools: { manager: [], executor: [READ_TOOL, WRITE_TOOL], evaluator: [uiProfile ? OBSERVE_UI_TOOL : OBSERVE_TOOL] },
        budgets: {
          manager: { timeoutMs: args.timeout_ms || 120_000, maxTokens: 4_000 },
          executor: { timeoutMs: args.timeout_ms || 120_000, maxTokens: 8_000 },
          evaluator: { timeoutMs: args.timeout_ms || 120_000, maxTokens: 4_000 },
        },
      });
      for (const event of result.events) appendGoalEvent(agent.session, event);
      if (result.round?.status === 'candidate-accepted') {
        let state = fold(agent.session);
        const repositoryDigest = await promote(
          path.resolve(agent.session.header.cwd),
          result.candidatePatch,
          options.mutationCoordinator,
          agent,
        );
        appendGoalEvent(agent.session, createStrictCandidatePromotedEvent(state, {
          promotion: {
            roundId: result.round.roundId,
            candidateIdentity: state.strict.pendingCandidate.identity,
            patchDigest: state.strict.pendingCandidate.patchDigest,
            changedPaths: state.strict.pendingCandidate.changedPaths,
            repositoryDigest,
            producer: { role: 'producer', actorId: 'dsh-goal-candidate-promoter', contextId: `dsh-promotion-${result.round.roundId}` },
          },
          at: nextGoalTimestamp(state),
        }));
      }
      const state = fold(agent.session);
      return { round: result.round, skipped: result.skipped || null, completion: evaluateGoalCompletion(state), state: goalStatusValue(state) };
    },
  }));
}

export function configureStrictGoalAcceptance(session, args, foldGoalSession) {
  let state = foldGoalSession(session);
  let claims;
  let acceptanceCriteria;
  let uiAcceptance = null;
  if (args.ui_acceptance) {
    const matrix = compileUiAcceptanceMatrix(args.ui_acceptance);
    claims = matrix.strictClaims;
    acceptanceCriteria = matrix.acceptanceCriteria;
    uiAcceptance = matrix.specification;
  } else {
    claims = args.strict_claims;
    acceptanceCriteria = claims?.map(({ statement }) => statement);
  }
  if (!Array.isArray(claims) || !claims.length) return state;
  if (JSON.stringify(state.goal.acceptanceCriteria.map(({ text }) => text)) !== JSON.stringify(acceptanceCriteria)) {
    appendGoalEvent(session, createGoalEditedEvent(state, { acceptanceCriteria, at: nextGoalTimestamp(state) }));
    state = foldGoalSession(session);
  }
  appendGoalEvent(session, createStrictClaimsRegisteredEvent(state, {
    claims,
    uiAcceptance,
    gateActor: { role: 'gate', actorId: STRICT_GATE_ACTOR_ID, contextId: `dsh-goal-gate-${state.goal.id}`.slice(0, 300) },
    at: nextGoalTimestamp(state),
  }));
  return foldGoalSession(session);
}
