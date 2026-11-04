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
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-dsh-goal-automation.'));
const dshHome = path.join(temp, 'home');
const environment = { ...process.env, DSH_HOME: dshHome, DEVRULES_TEMPLATE_ROOT: ROOT };

async function moduleFrom(root, name) {
  const packageRoot = path.join(root, ...name.split('/'));
  const manifest = JSON.parse(await fs.readFile(path.join(packageRoot, 'package.json'), 'utf8'));
  return import(pathToFileURL(path.join(packageRoot, manifest.main)).href);
}

function toolDefinition(ctx) {
  return {
    name: 'update_goal',
    description: 'Update the native DSH Goal after policy guards allow the transition.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: { action: { type: 'string', enum: ['complete', 'blocked'] } },
      required: ['action'],
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      const goal = ctx.goals.get(exec.agent);
      if (!goal) throw new Error('native Goal is missing');
      if (args.action !== 'complete') throw new Error(`unsupported smoke transition: ${args.action}`);
      const updated = ctx.goals.complete(exec.agent, { id: goal.id, revision: goal.revision });
      return { phase: updated.phase, revision: updated.revision };
    },
  };
}

function scriptedResponses(CallId, alignmentDigest) {
  const actions = [
    { text: 'Round one inspected the objective; more work remains.' },
    { text: 'Round two verified the intermediate state; more work remains.' },
    { tool: 'devrules_goal_contract', args: { acceptance_criteria: ['the real automatic Goal loop completes three rounds'] } },
    { tool: 'devrules_goal_proof', args: { receipt_id: 'automatic-rounds', kind: 'runtime-smoke', summary: 'three automatic rounds entered the real AgentLoop', success: true } },
    {
      tool: 'devrules_goal_checkpoint',
      args: {
        phase: 'verification', summary: 'real GoalRoundDriver reached round three', turn_id: 'automatic-round-3',
        alignment: () => ({
          objective_digest: alignmentDigest(), phase_id: 'verification', criterion_ids: ['criterion-1'],
          planned_action: 'Complete the automatic verified Goal loop', scope_delta: 'none',
        }),
        acceptance_evidence: [{
          criterion_id: 'criterion-1', receipt_id: 'automatic-rounds',
          summary: 'three automatic rounds passed', verifier: 'dsh-goal-automation-smoke',
        }],
      },
    },
    { tool: 'update_goal', args: { action: 'complete' } },
    { text: 'The guarded native Goal is complete.' },
  ];
  let requestCount = 0;
  return {
    get requestCount() { return requestCount; },
    next() {
      const action = actions[requestCount++];
      if (!action) throw new Error(`scripted model received unexpected request ${requestCount}`);
      if (action.text) return {
        block: { type: 'text', text: action.text },
        finish: { kind: 'stop' },
      };
      return {
        block: {
          type: 'tool-call', id: CallId(`scripted-tool-${requestCount}`),
          name: action.tool, arguments: JSON.stringify({
            ...action.args,
            ...(typeof action.args?.alignment === 'function' ? { alignment: action.args.alignment() } : {}),
          }),
        },
        finish: { kind: 'tool-calls' },
      };
    },
  };
}

async function waitForGoalCompletion(ctx, agent, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await agent.whenIdle();
    const goal = ctx.goals.get(agent);
    if (goal?.phase === 'complete') return goal;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`automatic Goal did not complete: ${JSON.stringify(ctx.goals.get(agent))}`);
}

try {
  await execFileAsync('npx', ['-y', PACKAGE, '--profile', 'headless', '--dump-config'], {
    env: environment, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  await execFileAsync(process.execPath, [path.join(ROOT, 'scripts', 'global-devrules.mjs'), 'install', '--surface', 'dsh', '--dsh-home', dshHome, '--apply', '--json'], {
    env: environment, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });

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
  const { foldGoalSession } = await import(pathToFileURL(path.join(dshHome, '.devrules', 'dsh-bundle', 'src', 'goal-policy-core.mjs')).href);
  const { goalContractDigest } = await import(pathToFileURL(path.join(dshHome, '.devrules', 'dsh-bundle', 'lib', 'goal', 'contract.mjs')).href);
  const { default: AgentRegistry } = agentPackage;
  const { default: AgentLoop } = agentLoopPackage;
  const { default: GoalService } = goalPackage;
  const { CallId, LlmAdapter, default: LlmRuntime } = llmPackage;
  const { SessionId, default: SessionRegistry } = sessionPackage;
  const { default: SkillRegistry } = skillPackage;
  const { default: SystemPrompt } = systemPromptPackage;
  const { default: ToolRuntime } = toolsPackage;

  let activeAgent = null;
  const script = scriptedResponses(CallId, () => goalContractDigest(foldGoalSession(activeAgent.session).goal));
  class ScriptedAdapter extends LlmAdapter {
    providerInfo(provider) { return { id: provider, name: 'Deterministic smoke provider' }; }
    async listModels() { return [{ provider: 'scripted', id: 'goal-smoke', name: 'Goal smoke' }]; }
    async resolveModel(provider, model) { return { provider, id: model, name: 'Goal smoke', context: { contextWindow: 32_000 } }; }
    async *stream() {
      const { block, finish } = script.next();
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
  ctx.tools.register(toolDefinition(ctx));
  await ctx.plugin(adapter, { command: 'devrules', timeoutMs: 10_000 });
  if (typeof ctx.start === 'function') await ctx.start();

  const handle = await ctx.agents.create({
    sessionId: SessionId('devrules-dsh-goal-automation'),
    meta: { cwd: ROOT },
    agentOptions: { provider: 'scripted', model: 'goal-smoke' },
  });
  activeAgent = handle.agent;
  const created = ctx.goals.create(handle.agent, {
    objective: 'prove real automatic DSH Goal continuation', maxGoalRounds: 8,
  });
  assert.equal(created.activation, 'armed');
  const goal = await waitForGoalCompletion(ctx, handle.agent);
  assert.equal(goal.phase, 'complete');
  assert.equal(goal.roundsStarted, 3);
  assert.equal(goal.activation, 'disarmed');
  assert.equal(script.requestCount, 7);
  const turnStarts = handle.agent.session.events.filter((event) => event.type === 'turn/start');
  const goalMessages = handle.agent.session.events.filter((event) => event.type === 'user/message' && event.data?.source?.kind === 'goal');
  assert.equal(turnStarts.length, 3);
  assert.equal(goalMessages.length, 3);

  await handle.dispose();
  process.stdout.write(`${JSON.stringify({
    status: 'pass', runtime: '0.1.0-rc.6', scheduler: 'real AgentLoop + GoalRoundDriver',
    modelBoundary: 'deterministic keyless adapter', nativeRounds: goal.roundsStarted,
    modelRequests: script.requestCount, finalPhase: goal.phase, activation: goal.activation,
  }, null, 2)}\n`);
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
