#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGE = '@deepseek-ai/dsh@0.1.0-rc.6';
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-dsh-strict-goal.'));
const dshHome = path.join(temp, 'home');
const repo = path.join(temp, 'repo');
const environment = {
  ...process.env,
  DSH_HOME: dshHome,
  DEVRULES_TEMPLATE_ROOT: ROOT,
  DEVRULES_GOAL_ORCHESTRATION_WORKTREE_ROOT: path.join(temp, 'worktrees'),
};

async function moduleFrom(root, name) {
  const packageRoot = path.join(root, ...name.split('/'));
  const manifest = JSON.parse(await fs.readFile(path.join(packageRoot, 'package.json'), 'utf8'));
  return import(pathToFileURL(path.join(packageRoot, manifest.main)).href);
}

function updateGoalTool(ctx) {
  return {
    name: 'update_goal',
    description: 'Complete the native DSH Goal only after devrules strict acceptance passes.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: { action: { type: 'string', enum: ['complete'] } }, required: ['action'],
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(_args, exec) {
      const goal = ctx.goals.get(exec.agent);
      const updated = ctx.goals.complete(exec.agent, { id: goal.id, revision: goal.revision });
      return { phase: updated.phase, revision: updated.revision };
    },
  };
}

function chunks(CallId, action, sequence) {
  if (action.text !== undefined) return {
    block: { type: 'text', text: action.text },
    finish: { kind: 'stop' },
  };
  return {
    block: {
      type: 'tool-call', id: CallId(`strict-goal-${sequence}`),
      name: action.tool, arguments: JSON.stringify(action.args),
    },
    finish: { kind: 'tool-calls' },
  };
}

async function waitForCompletion(ctx, agent, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await agent.whenIdle();
    const goal = ctx.goals.get(agent);
    if (goal?.phase === 'complete') return goal;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`strict DSH Goal did not complete: ${JSON.stringify(ctx.goals.get(agent))}`);
}

try {
  await fs.mkdir(repo, { recursive: true });
  await fs.writeFile(path.join(repo, 'app.txt'), 'before\n', 'utf8');
  for (const args of [
    ['init', '-q'],
    ['config', 'user.email', 'dsh-goal@example.invalid'],
    ['config', 'user.name', 'DSH Goal'],
    ['add', 'app.txt'],
    ['commit', '-qm', 'base'],
  ]) await execFileAsync('git', args, { cwd: repo });
  const revision = (await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();

  await execFileAsync('npx', ['-y', PACKAGE, '--profile', 'headless', '--dump-config'], {
    env: environment, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  await execFileAsync(process.execPath, [
    path.join(ROOT, 'scripts', 'global-devrules.mjs'), 'install', '--surface', 'dsh',
    '--dsh-home', dshHome, '--apply', '--json',
  ], { env: environment, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });

  const modules = path.join(dshHome, 'profiles', 'node_modules');
  const [
    { Context }, agentPackage, agentLoopPackage, goalPackage, goalDriverPackage,
    llmPackage, sessionPackage, skillPackage, systemPromptPackage, toolsPackage,
  ] = await Promise.all([
    moduleFrom(modules, '@deepseek-ai/cordis'),
    moduleFrom(modules, '@deepseek-ai/dsh-agent'),
    moduleFrom(modules, '@deepseek-ai/dsh-agent-loop'),
    moduleFrom(modules, '@deepseek-ai/dsh-goal'),
    moduleFrom(modules, '@deepseek-ai/dsh-goal-round-driver'),
    moduleFrom(modules, '@deepseek-ai/dsh-llm'),
    moduleFrom(modules, '@deepseek-ai/dsh-session'),
    moduleFrom(modules, '@deepseek-ai/dsh-skill'),
    moduleFrom(modules, '@deepseek-ai/dsh-system-prompt'),
    moduleFrom(modules, '@deepseek-ai/dsh-tools'),
  ]);
  const adapter = await import(pathToFileURL(path.join(dshHome, '.devrules', 'dsh-bundle', 'src', 'index.mjs')).href);
  const { default: AgentRegistry } = agentPackage;
  const { default: AgentLoop } = agentLoopPackage;
  const { default: GoalService } = goalPackage;
  const { CallId, LlmAdapter, default: LlmRuntime } = llmPackage;
  const { SessionId, default: SessionRegistry } = sessionPackage;
  const { default: SkillRegistry } = skillPackage;
  const { default: SystemPrompt } = systemPromptPackage;
  const { default: ToolRuntime } = toolsPackage;

  const requests = [];
  let mainStep = 0;
  const roleSteps = new Map();
  const strictClaims = [{
    criterionId: 'criterion-1',
    statement: 'app.txt contains the accepted DSH runtime value',
    criticality: 'critical',
    requiredModalities: ['static-analysis'],
    dependencies: [{ kind: 'path', value: 'app.txt', match: 'exact' }],
    bindings: { project: repo, revision, candidate: 'dsh-runtime-candidate-1', environment: 'dsh-rc6-runtime', externalState: null },
    freshness: { mode: 'revision-bound', maxAgeSeconds: null },
  }];

  class ScriptedAdapter extends LlmAdapter {
    providerInfo(provider) { return { id: provider, name: 'Deterministic strict Goal provider' }; }
    async listModels() { return [{ provider: 'scripted', id: 'strict-goal', name: 'Strict Goal' }]; }
    async resolveModel(provider, model) { return { provider, id: model, name: 'Strict Goal', context: { contextWindow: 64_000 } }; }
    async *stream(options) {
      const serialized = JSON.stringify(options);
      const role = /DevRules strict Goal role: (manager|executor|evaluator)/.exec(serialized)?.[1];
      requests.push({ role: role || 'main', serialized, tools: (options.tools || []).map(({ name }) => name) });
      let action;
      if (role) {
        const step = (roleSteps.get(role) || 0) + 1;
        roleSteps.set(role, step);
        if (role === 'manager') {
          action = { text: JSON.stringify({
            action: 'execute', phase: 'implementation',
            instruction: 'Write the accepted DSH runtime value to app.txt.', claimIds: ['criterion-1'],
          }) };
        } else if (role === 'executor' && step === 1) {
          action = { tool: 'devrules_goal_role_write_file', args: { path: 'app.txt', content: 'accepted\n' } };
        } else if (role === 'executor') {
          action = { text: JSON.stringify({ status: 'changed', summary: 'candidate file changed' }) };
        } else if (step === 1) {
          action = { tool: 'devrules_goal_role_observe_file', args: { criterion_id: 'criterion-1', path: 'app.txt' } };
        } else {
          const receiptId = serialized.match(/dsh-file-[0-9a-f]{24}/)?.[0];
          assert.ok(receiptId, 'DSH evaluator must receive the runtime-owned receipt ID');
          action = { text: JSON.stringify({
            status: 'pass', summary: 'independent DSH candidate readback passed',
            verdicts: [{
              criterionId: 'criterion-1', status: 'pass', summary: 'runtime readback passed',
              receiptIds: [receiptId], counterevidenceReceiptIds: [],
            }],
          }) };
        }
      } else {
        mainStep += 1;
        if (mainStep === 1) action = { tool: 'devrules_goal_strict_contract', args: { strict_claims: strictClaims } };
        else if (mainStep === 2) action = { tool: 'devrules_goal_round', args: { round_id: 'dsh-runtime-round-1', allowed_paths: ['app.txt'], timeout_ms: 30_000 } };
        else if (mainStep === 3) action = { tool: 'update_goal', args: { action: 'complete' } };
        else action = { text: 'The DSH strict Goal completed after independent evaluation and exact promotion.' };
      }
      const { block, finish } = chunks(CallId, action, requests.length);
      yield { type: 'block-start', index: 0, blockType: block.type };
      yield { type: 'block-end', index: 0, block };
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } };
      yield { type: 'finish', reason: finish };
    }
  }

  const ctx = new Context();
  await ctx.plugin(SessionRegistry);
  await ctx.plugin(SystemPrompt);
  await ctx.plugin(AgentRegistry);
  await ctx.plugin(LlmRuntime);
  await ctx.plugin(ToolRuntime);
  await ctx.plugin(GoalService);
  await ctx.plugin(SkillRegistry);
  await ctx.plugin(AgentLoop, { agents: [] });
  await ctx.plugin(goalDriverPackage);
  ctx.llm.registerAdapter(['scripted'], new ScriptedAdapter());
  ctx.tools.register(updateGoalTool(ctx));
  await ctx.plugin(adapter, { command: 'devrules', timeoutMs: 10_000 });
  if (typeof ctx.start === 'function') await ctx.start();

  const observedToolResults = [];
  const handle = await ctx.agents.create({
    sessionId: SessionId('devrules-dsh-strict-goal-runtime'),
    meta: { cwd: repo },
    agentOptions: { provider: 'scripted', model: 'strict-goal' },
    setup(agentCtx) {
      agentCtx.on('tools/result', (exec) => { observedToolResults.push(exec.name); });
    },
  });
  const native = ctx.goals.create(handle.agent, { objective: 'prove strict DSH role isolation and promotion', maxGoalRounds: 4 });
  assert.equal(native.activation, 'armed');
  const completed = await waitForCompletion(ctx, handle.agent);
  assert.equal(completed.phase, 'complete');
  assert.equal(await fs.readFile(path.join(repo, 'app.txt'), 'utf8'), 'accepted\n');
  assert.deepEqual([...roleSteps.entries()].sort(), [['evaluator', 2], ['executor', 2], ['manager', 1]]);
  const first = Object.fromEntries(['manager', 'executor', 'evaluator'].map((role) => [role, requests.find((request) => request.role === role)]));
  assert.deepEqual(first.manager.tools, []);
  assert.deepEqual(first.executor.tools.sort(), ['devrules_goal_role_read_file', 'devrules_goal_role_write_file']);
  assert.deepEqual(first.evaluator.tools, ['devrules_goal_role_observe_file']);
  assert.equal(first.evaluator.serialized.includes('candidate file changed'), false);
  assert.equal(first.evaluator.serialized.includes('Write the accepted DSH runtime value'), false);
  const goalEvents = handle.agent.session.events.filter(({ type }) => type === 'devrules-goal/change').map(({ data }) => data.event);
  const round = goalEvents.find(({ kind }) => kind === 'strict_round_recorded').round;
  assert.equal(round.status, 'candidate-accepted');
  assert.equal(new Set(round.roleRuns.map(({ contextId }) => contextId)).size, 3);
  assert.ok(goalEvents.some(({ kind }) => kind === 'strict_candidate_promoted'));
  assert.ok(goalEvents.some(({ kind }) => kind === 'goal_status_changed'), JSON.stringify({
    goalEvents: goalEvents.map(({ kind }) => kind), observedToolResults,
    policyErrors: handle.agent.session.events.filter(({ type }) => type === 'devrules-goal/policy-error').map(({ data }) => data),
  }));
  await handle.dispose();
  process.stdout.write(`${JSON.stringify({
    status: 'pass', runtime: '0.1.0-rc.6', host: 'real DSH AgentLoop',
    roles: [...roleSteps.keys()], roleContexts: round.roleRuns.map(({ contextId }) => contextId),
    candidate: round.candidate.identity, finalPhase: completed.phase,
  }, null, 2)}\n`);
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
