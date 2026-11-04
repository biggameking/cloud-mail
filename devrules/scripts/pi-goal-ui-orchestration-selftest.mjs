#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  STRICT_GATE_ACTOR_ID,
  applyGoalEvent,
  compileUiAcceptanceMatrix,
  createGoalCreatedEvent,
  createStrictClaimsRegisteredEvent,
  emptyGoalRuntimeState,
  evaluateGoalCompletion,
} from './devrules-lib/goal/index.mjs';
import { stageGoalExtension } from './pi-goal-test-harness.mjs';

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}

function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout, stderr }));
  });
}

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-goal-ui-orchestration-')));
try {
  const repo = path.join(root, 'repo');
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
    ['config', 'user.email', 'goal-ui-selftest@example.invalid'],
    ['config', 'user.name', 'Goal UI Selftest'],
    ['add', 'app.txt'],
    ['commit', '-qm', 'base'],
  ]) {
    const result = await run('git', args, repo);
    assert.equal(result.code, 0, result.stderr || result.stdout);
  }
  const revision = (await run('git', ['rev-parse', 'HEAD'], repo)).stdout.trim();
  const identity = { project: repo, revision, candidate: 'ui-candidate', environment: 'pi-ui-fixture' };
  const matrix = compileUiAcceptanceMatrix({
    ...identity,
    contractAt: 50,
    cases: [{
      caseId: 'home-wide',
      screenId: 'home',
      stateId: 'ready',
      target: { kind: 'url', locator: 'http://127.0.0.1:4173/' },
      setup: [{ action: 'wait', target: null, value: 'network-idle' }],
      viewport: { width: 1440, height: 900, dpr: 1 },
      reference: { locator: 'reference://home.png', digest: digest('reference') },
      dependencies: [{ kind: 'path', value: 'app.txt', match: 'exact' }],
      interactions: [],
    }],
  });
  let state = emptyGoalRuntimeState();
  state = applyGoalEvent(state, createGoalCreatedEvent(state, {
    id: 'pi-goal-ui-orchestration-selftest',
    objective: 'Implement and independently verify the executable UI matrix',
    acceptanceCriteria: matrix.acceptanceCriteria,
    at: 1,
  }));
  state = applyGoalEvent(state, createStrictClaimsRegisteredEvent(state, {
    claims: matrix.strictClaims,
    uiAcceptance: matrix.specification,
    gateActor: { role: 'gate', actorId: STRICT_GATE_ACTOR_ID, contextId: 'pi-ui-gate' },
    at: 2,
  }));
  const configuredUiState = structuredClone(state);

  const artifacts = new Map([
    ['reference://home.png', Buffer.from('reference')],
    ['capture://home.png', Buffer.from('current')],
    ['diff://home.png', Buffer.from('diff')],
  ]);
  let captureWorkspace = '';
  const uiEvidenceAdapter = {
    runtime: { kind: 'deterministic-capture-runtime', ...identity },
    async capture({ matrix: capturedMatrix, entries, criterionIds, workspace }) {
      captureWorkspace = workspace;
      assert.equal(capturedMatrix.entries[0].target.locator, 'http://127.0.0.1:4173/');
      assert.deepEqual(criterionIds, ['criterion-1']);
      assert.deepEqual(entries.map(({ criterionId }) => criterionId), ['criterion-1']);
      assert.equal(await fs.readFile(path.join(workspace, 'app.txt'), 'utf8'), 'accepted-ui\n');
      return [{
        schemaVersion: 1,
        evidenceId: 'pi-ui-home',
        criterionId: 'criterion-1',
        kind: 'visual',
        caseId: 'home-wide',
        screenId: 'home',
        stateId: 'ready',
        viewport: { width: 1440, height: 900, dpr: 1 },
        runtime: { kind: 'deterministic-capture-runtime', ...identity },
        reference: { kind: 'reference-image', locator: 'reference://home.png', digest: digest('reference') },
        current: { kind: 'runtime-capture', locator: 'capture://home.png', digest: digest('current') },
        diff: {
          kind: 'visual-diff', locator: 'diff://home.png', digest: digest('diff'), status: 'fail',
          metric: { name: 'untrusted-model-score', value: 0, threshold: 1 },
        },
        criticalDifferences: [{ zone: 'layout', status: 'fail', summary: 'untrusted placeholder' }],
        producer: { role: 'producer', actorId: 'untrusted-model', contextId: 'untrusted-model' },
        capturedAt: 0,
      }];
    },
    resolveArtifact: ({ locator }) => artifacts.get(locator),
    attestEvidence: async () => ({
      capturedAt: 60,
      diffStatus: 'pass',
      metric: { name: 'runtime-pixel-diff', value: 0, threshold: 0 },
      criticalDifferences: [{ zone: 'layout', status: 'pass', summary: 'runtime attester found no critical mismatch' }],
    }),
  };

  const orchestrationController = createPiDeclarativeOrchestrationController({}, {
    dataRoot: path.join(root, 'orchestration-data'),
    worktreeRoot: path.join(root, 'orchestration-worktrees'),
    createSession: async ({ node, input, toolDefinitions }) => {
      if (node.id === 'manager') {
        return { session: { dispose() {} }, output: {
          action: 'execute', phase: 'implementation', instruction: 'Implement the accepted UI candidate.', claimIds: ['criterion-1'],
        }, usageTokens: 3 };
      }
      if (node.id === 'executor') {
        const write = toolDefinitions.find(({ name }) => name === 'devrules_orch_write_file');
        await write.execute('write-ui', { path: 'app.txt', content: 'accepted-ui\n' });
        return { session: { dispose() {} }, output: { status: 'changed', summary: 'candidate changed' }, usageTokens: 3 };
      }
      assert.equal(JSON.stringify(input).includes('candidate changed'), false);
      assert.deepEqual(toolDefinitions.map(({ name }) => name), ['devrules_goal_observe_ui']);
      const observed = await toolDefinitions[0].execute('observe-ui', {});
      assert.equal(observed.isError, undefined, JSON.stringify(observed));
      return { session: { dispose() {} }, output: {
        status: 'pass',
        summary: 'runtime UI evidence passed',
        verdicts: observed.details.verdicts,
      }, usageTokens: 3 };
    },
  });
  const goalController = {
    getState: () => state,
    persist: (event) => { state = applyGoalEvent(state, event); },
    syncWorkspaceSignature: async () => {},
  };
  const bridge = createPiGoalOrchestrationBridge({}, {
    goalController,
    orchestrationController,
    uiEvidenceAdapter,
    worktreeRoot: path.join(root, 'goal-worktrees'),
  });
  const ctx = {
    cwd: repo,
    model: { provider: 'selftest', id: 'deterministic' },
    thinkingLevel: 'off',
    sessionManager: { getSessionId: () => 'pi-goal-ui-session' },
  };
  const result = await bridge.runRound({ round_id: 'ui-round-1', allowed_paths: ['app.txt'], timeout_ms: 10_000 }, ctx);
  assert.equal(result.round.status, 'candidate-accepted');
  assert.ok(captureWorkspace.includes('goal-worktrees'));
  assert.equal(await fs.readFile(path.join(repo, 'app.txt'), 'utf8'), 'accepted-ui\n');
  assert.equal(evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 }).ok, true);
  assert.ok(Object.values(state.strict.receiptsById).every(({ producer }) => producer.actorId === 'pi-goal-ui-runtime'));

  let missingAdapterState = configuredUiState;
  const missingAdapterController = {
    getState: () => missingAdapterState,
    persist: (event) => { missingAdapterState = applyGoalEvent(missingAdapterState, event); },
    syncWorkspaceSignature: async () => {},
  };
  const noAdapter = createPiGoalOrchestrationBridge({}, {
    goalController: missingAdapterController,
    orchestrationController,
    worktreeRoot: path.join(root, 'goal-worktrees-no-adapter'),
  });
  await assert.rejects(
    () => noAdapter.runRound({ round_id: 'ui-round-2', allowed_paths: ['app.txt'] }, ctx),
    /UI_RUNTIME_ADAPTER_REQUIRED/,
  );
  process.stdout.write('Pi Goal UI orchestration selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
