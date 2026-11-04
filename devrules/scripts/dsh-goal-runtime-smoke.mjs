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
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-dsh-goal-runtime.'));
const dshHome = path.join(temp, 'home');
const environment = { ...process.env, DSH_HOME: dshHome, DEVRULES_TEMPLATE_ROOT: ROOT };

async function moduleFrom(root, name) {
  const packageRoot = path.join(root, ...name.split('/'));
  const manifest = JSON.parse(await fs.readFile(path.join(packageRoot, 'package.json'), 'utf8'));
  return import(pathToFileURL(path.join(packageRoot, manifest.main)).href);
}

function rawTool(name) {
  return {
    name,
    description: `Real-runtime smoke tool ${name}`,
    parameters: name === 'update_goal'
      ? {
        type: 'object', additionalProperties: true,
        properties: { action: { type: 'string' } }, required: ['action'],
      }
      : { type: 'object', additionalProperties: true, properties: {} },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async () => ({ accepted: true }),
  };
}

try {
  await execFileAsync('npx', ['-y', PACKAGE, '--profile', 'headless', '--dump-config'], {
    env: environment, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  await execFileAsync(process.execPath, [path.join(ROOT, 'scripts', 'global-devrules.mjs'), 'install', '--surface', 'dsh', '--dsh-home', dshHome, '--apply', '--json'], {
    env: environment, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });

  const modules = path.join(dshHome, 'profiles', 'node_modules');
  const [{ Context }, agentPackage, goalPackage, llmPackage, sessionPackage, skillPackage, systemPromptPackage, toolsPackage] = await Promise.all([
    moduleFrom(modules, '@deepseek-ai/cordis'),
    moduleFrom(modules, '@deepseek-ai/dsh-agent'),
    moduleFrom(modules, '@deepseek-ai/dsh-goal'),
    moduleFrom(modules, '@deepseek-ai/dsh-llm'),
    moduleFrom(modules, '@deepseek-ai/dsh-session'),
    moduleFrom(modules, '@deepseek-ai/dsh-skill'),
    moduleFrom(modules, '@deepseek-ai/dsh-system-prompt'),
    moduleFrom(modules, '@deepseek-ai/dsh-tools'),
  ]);
  const adapter = await import(pathToFileURL(path.join(dshHome, '.devrules', 'dsh-bundle', 'src', 'index.mjs')).href);
  const { foldGoalSession } = await import(pathToFileURL(path.join(dshHome, '.devrules', 'dsh-bundle', 'src', 'goal-policy-core.mjs')).href);
  const { goalContractDigest } = await import(pathToFileURL(path.join(dshHome, '.devrules', 'dsh-bundle', 'lib', 'goal', 'contract.mjs')).href);
  const { default: AgentRegistry, Inbox } = agentPackage;
  const { default: GoalService } = goalPackage;
  const { CallId, createUserMessage } = llmPackage;
  const { Session, SessionId } = sessionPackage;
  const { default: SkillRegistry } = skillPackage;
  const { default: SystemPrompt } = systemPromptPackage;
  const { default: ToolRuntime } = toolsPackage;

  const ctx = new Context();
  await ctx.plugin(SystemPrompt);
  await ctx.plugin(AgentRegistry);
  await ctx.plugin(ToolRuntime);
  await ctx.plugin(GoalService);
  await ctx.plugin(SkillRegistry);
  if (typeof ctx.start === 'function') await ctx.start();
  if (!ctx.tools) throw new Error(`real ToolRuntime service did not publish (Context keys: ${Object.keys(ctx).join(', ')})`);
  ctx.tools.register(rawTool('update_goal'));
  ctx.tools.register(rawTool('bash'));
  const fiber = await ctx.plugin(adapter, { command: 'devrules', timeoutMs: 10_000 });

  function stubAgent(id, seed) {
    const session = Session.create(SessionId(id), seed);
    const inbox = new Inbox(session, { inserted() {}, discarded() {}, claimed() {} });
    const agent = {
      id: session.id, options: {}, session, inbox, ctx: new Context(), status: 'running',
      send() {}, followup() {}, steer() { return { outcome: Promise.resolve({ status: 'rejected' }) }; },
      inject(input) { inbox.append('next-step', input); }, cancel() {},
      runMaintenance: (task) => task(new AbortController().signal),
      whenIdle: () => Promise.resolve(),
    };
    ctx.agents.register(agent);
    return agent;
  }

  const agent = stubAgent('devrules-dsh-goal-runtime');
  const nativeGoal = ctx.goals.create(agent, { objective: 'prove real DSH Goal composition', maxGoalRounds: 8 });
  for (let round = 1; round <= 3; round += 1) {
    agent.session.append('turn/start', { turn: round });
    agent.session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: `native goal round ${round}` }],
      source: { kind: 'goal', goalId: nativeGoal.id, revision: nativeGoal.revision, round },
    }), { surfaceOp: 'append' });
    agent.session.append('turn/end', { turn: round, reason: { kind: 'completed' } });
  }
  assert.equal(ctx.goals.get(agent).roundsStarted, 3);

  let call = 0;
  const execute = (name, args) => ctx.tools.execute({
    signal: new AbortController().signal, callId: CallId(`devrules-smoke-${++call}`), name, arguments: args, agent,
  });
  assert.equal((await execute('update_goal', { action: 'complete' })).isError, true);
  assert.equal((await execute('devrules_goal_contract', { acceptance_criteria: ['real DSH services verified'] })).isError, false);
  assert.equal((await execute('devrules_goal_proof', {
    receipt_id: 'real-runtime-1', kind: 'runtime-smoke', summary: 'real services composed', success: true,
  })).isError, false);
  const alignmentDigest = goalContractDigest(foldGoalSession(agent.session).goal);
  assert.equal((await execute('devrules_goal_checkpoint', {
    phase: 'verification', summary: 'three native rounds and real service calls passed', turn_id: 'runtime-turn-3',
    alignment: {
      objective_digest: alignmentDigest, phase_id: 'verification', criterion_ids: ['criterion-1'],
      planned_action: 'Complete the verified runtime smoke', scope_delta: 'none',
    },
    acceptance_evidence: [{
      criterion_id: 'criterion-1', receipt_id: 'real-runtime-1', summary: 'services passed', verifier: 'dsh-goal-runtime-smoke',
    }],
  })).isError, false);
  assert.equal((await execute('update_goal', { action: 'complete' })).isError, false);

  const activeSeed = agent.session.events;
  const restored = stubAgent('devrules-dsh-goal-restored', activeSeed);
  assert.equal(ctx.goals.get(restored).activation, 'disarmed');
  await fiber.dispose();
  assert.equal(ctx.tools.get('devrules_goal_status'), undefined);

  process.stdout.write(`${JSON.stringify({
    status: 'pass', runtime: '0.1.0-rc.6', nativeRounds: 3,
    completionGate: 'deny-before-proof/allow-after-proof', restoreActivation: 'disarmed',
  }, null, 2)}\n`);
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
