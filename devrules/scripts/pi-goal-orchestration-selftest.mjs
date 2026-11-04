#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  applyGoalEvent,
  createGoalCreatedEvent,
  createStrictClaimsRegisteredEvent,
  evaluateGoalCompletion,
  emptyGoalRuntimeState,
  STRICT_GATE_ACTOR_ID,
} from './devrules-lib/goal/index.mjs';
import { stageGoalExtension } from './pi-goal-test-harness.mjs';

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout, stderr }));
  });
}

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-goal-orchestration-')));
const repo = path.join(root, 'repo');
try {
  const staged = path.join(root, 'extension');
  await stageGoalExtension(staged);
  const { createPiDeclarativeOrchestrationController } = await import(pathToFileURL(path.join(staged, 'pi-declarative-orchestration-controller.mjs')).href);
  const { createPiGoalOrchestrationBridge } = await import(pathToFileURL(path.join(staged, 'pi-goal-orchestration-controller.mjs')).href);
  await fs.mkdir(repo, { recursive: true });
  await fs.writeFile(path.join(repo, 'app.txt'), 'before\n', 'utf8');
  for (const args of [
    ['init', '-q'],
    ['config', 'core.autocrlf', 'false'],
    ['config', 'core.eol', 'lf'],
    ['config', 'user.email', 'goal-selftest@example.invalid'],
    ['config', 'user.name', 'Goal Selftest'],
    ['add', 'app.txt'],
    ['commit', '-qm', 'base'],
  ]) {
    const result = await run('git', args, { cwd: repo });
    assert.equal(result.code, 0, result.stderr || result.stdout);
  }
  const revision = (await run('git', ['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();

  let state = emptyGoalRuntimeState();
  state = applyGoalEvent(state, createGoalCreatedEvent(state, {
    id: 'pi-goal-orchestration-selftest',
    objective: 'Change the exact candidate and independently verify it',
    acceptanceCriteria: ['app.txt contains the accepted runtime value'],
    at: 1,
  }));
  state = applyGoalEvent(state, createStrictClaimsRegisteredEvent(state, {
    claims: [{
      criterionId: 'criterion-1',
      statement: 'app.txt contains the accepted runtime value',
      criticality: 'critical',
      requiredModalities: ['static-analysis'],
      dependencies: [{ kind: 'path', value: 'app.txt', match: 'exact' }],
      bindings: {
        project: repo,
        revision,
        candidate: 'candidate-round-1',
        environment: 'pi-selftest',
        externalState: null,
      },
      freshness: { mode: 'revision-bound', maxAgeSeconds: null },
    }],
    gateActor: { role: 'gate', actorId: STRICT_GATE_ACTOR_ID, contextId: 'pi-selftest-gate' },
    at: 2,
  }));

  const observedRoles = [];
  const controller = createPiDeclarativeOrchestrationController({}, {
    dataRoot: path.join(root, 'orchestration-data'),
    worktreeRoot: path.join(root, 'orchestration-worktrees'),
    createSession: async ({ node, input, workspace, toolDefinitions }) => {
      observedRoles.push({
        role: node.id,
        workspace: workspace.path,
        tools: toolDefinitions.map(({ name }) => name),
        input: structuredClone(input),
        outputSchema: structuredClone(node.outputSchema),
      });
      let output;
      if (node.id === 'manager') {
        output = {
          action: 'execute',
          phase: 'implementation',
          instruction: 'Write the accepted runtime value to app.txt.',
          claimIds: ['criterion-1'],
        };
      } else if (node.id === 'executor') {
        const write = toolDefinitions.find(({ name }) => name === 'devrules_orch_write_file');
        assert.ok(write, 'executor must receive the scoped write tool');
        const result = await write.execute('write-app', { path: 'app.txt', content: 'accepted\n' });
        assert.equal(result.isError, undefined, JSON.stringify(result));
        output = { status: 'changed', summary: 'candidate file changed' };
      } else {
        assert.equal(JSON.stringify(input).includes('candidate file changed'), false, 'blind evaluator payload leaked executor narrative');
        const observe = toolDefinitions.find(({ name }) => name === 'devrules_goal_observe_file');
        assert.ok(observe, 'evaluator must receive only the runtime observation tool');
        const result = await observe.execute('observe-app', { criterion_id: 'criterion-1', path: 'app.txt' });
        assert.equal(result.isError, undefined, JSON.stringify(result));
        assert.equal(await fs.readFile(path.join(workspace.path, 'app.txt'), 'utf8'), 'accepted\n');
        output = {
          status: 'pass',
          summary: 'independent readback passed',
          verdicts: [{
            criterionId: 'criterion-1',
            status: 'pass',
            summary: 'runtime-owned file readback matches the candidate',
            receiptIds: [result.details.receiptId],
            counterevidenceReceiptIds: [],
          }],
        };
      }
      return { session: { dispose() {} }, output, usageTokens: 7 };
    },
  });
  const goalController = {
    getState: () => state,
    persist: (event) => { state = applyGoalEvent(state, event); },
    syncWorkspaceSignature: async () => {},
  };
  const bridge = createPiGoalOrchestrationBridge({}, {
    goalController,
    orchestrationController: controller,
    worktreeRoot: path.join(root, 'goal-worktrees'),
  });
  const result = await bridge.runRound({
    round_id: 'round-1',
    allowed_paths: ['app.txt'],
    timeout_ms: 10_000,
  }, {
    cwd: repo,
    model: { provider: 'selftest', id: 'deterministic' },
    thinkingLevel: 'off',
    sessionManager: { getSessionId: () => 'pi-goal-selftest-session' },
  });

  assert.equal(result.round.status, 'candidate-accepted');
  assert.ok(result.promotion, 'accepted candidate must be promoted by exact patch');
  assert.equal(await fs.readFile(path.join(repo, 'app.txt'), 'utf8'), 'accepted\n');
  assert.equal(evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 }).ok, true);
  assert.equal(state.strict.pendingCandidate, null);
  assert.deepEqual(observedRoles.map(({ role }) => role), ['manager', 'executor', 'evaluator']);
  assert.equal(new Set(state.strict.rounds[0].roleRuns.map(({ contextId }) => contextId)).size, 3);
  assert.deepEqual(observedRoles[0].tools, ['devrules_orch_read_file']);
  assert.deepEqual(observedRoles[1].tools.sort(), ['devrules_orch_read_file', 'devrules_orch_write_file']);
  assert.deepEqual(observedRoles[2].tools, ['devrules_goal_observe_file']);
  assert.equal(Object.hasOwn(observedRoles[0].outputSchema.properties, 'actor'), false, 'fresh role model must return only the role result; actor identity is runtime-owned');
  process.stdout.write('Pi Goal orchestration selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
