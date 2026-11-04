#!/usr/bin/env node
// Real installed Pi SDK, persistent native sessions and actual Bash execution.
// A local deterministic provider isolates transport/state correctness from LLM
// judgment; no existing credentials or external model endpoint are consulted.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createPiContextRotationPort, piRotationGoalConfigurationDigest } from './devrules-lib/pi-context-rotation-port.mjs';
import { runContextRotationCycle } from './devrules-lib/lifecycle-phase-handoff-orchestration.mjs';
import * as goal from './devrules-lib/goal/index.mjs';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';
import { buildHostProjection } from './devrules-lib/modules/projection.mjs';
import { attachPiContextRotationSupervisor } from './devrules-lib/pi-context-rotation-supervisor.mjs';
import { createPiContextRotationRuntime } from './devrules-lib/pi-context-rotation-runtime.mjs';
import { createPiCliContinuationExecutor } from './devrules-lib/pi-context-rotation-cli.mjs';
import { rotationFixtureProvider } from './pi-context-rotation-runtime-fixture.mjs';

assert.ok(process.argv.slice(2).every(arg => arg === '--run'), 'Usage: pi-context-rotation-runtime-smoke.mjs --run');
if (!process.argv.includes('--run')) {
  console.log('Use --run to exercise installed Pi with temporary sessions, a local deterministic model and real tools.');
  process.exit(0);
}
const binary = execFileSync('which', [process.env.DEVRULES_PI_BINARY || 'pi'], { encoding: 'utf8' }).trim();
const packageRoot = path.resolve(path.dirname(await fs.realpath(binary)), '../..');
const packageJson = JSON.parse(await fs.readFile(path.join(packageRoot, 'package.json'), 'utf8'));
assert.equal(packageJson.name, '@earendil-works/pi-coding-agent');
const sdk = await import(pathToFileURL(path.join(packageRoot, 'dist/index.js')).href);
const { createAssistantMessageEventStream } = await import(pathToFileURL(path.join(packageRoot, 'node_modules/@earendil-works/pi-ai/dist/index.js')).href);
const temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-rotation-')));
const counters = { modelCalls: 0, toolCalls: 0, verificationCalls: 0 };
let currentGoalDigest = '', nativeCliRepairs = 0, forceFailure = false;
try {
  const projectionRoot = path.join(temp, 'projection');
  const projection = buildHostProjection(await compileModuleCatalog(path.resolve(new URL('..', import.meta.url).pathname)), { host: 'pi', channel: 'pi-extension' });
  assert.equal(projection.status, 'pass', projection.issues.join('; '));
  for (const file of projection.files) {
    const target = path.join(projectionRoot, file.target);
    await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, file.content);
  }
  const modelRuntime = await sdk.ModelRuntime.create({ authPath: path.join(temp, 'unused-auth.json'), modelsPath: null, refreshOnCreate: false, allowModelNetwork: false });
  modelRuntime.registerProvider('devrules-rotation-fixture', rotationFixtureProvider({
    createStream: createAssistantMessageEventStream, getGoalDigest: () => currentGoalDigest, counters, getForcedFailure: () => forceFailure,
  }));
  const model = modelRuntime.getModel('devrules-rotation-fixture', 'fixture');
  const resourceLoader = () => ({
    getExtensions: () => ({ extensions: [], errors: [], runtime: sdk.createExtensionRuntime() }),
    getSkills: () => ({ skills: [], diagnostics: [] }), getPrompts: () => ({ prompts: [], diagnostics: [] }),
    getThemes: () => ({ themes: [], diagnostics: [] }), getAgentsFiles: () => ({ agentsFiles: [] }),
    getSystemPrompt: () => 'Carry out the verified handoff and preserve user data.', getSystemPromptSource: () => undefined,
    getAppendSystemPrompt: () => [], getAppendSystemPromptSources: () => [], extendResources: () => {}, reload: async () => {},
  });
  const outcomes = [];
  for (const goalStatus of ['absent', 'large-source-history', 'active', 'paused', 'automatic', 'automatic-goal', 'automatic-pause-resume', 'native-model-error', 'native-bind-error', 'native-bind-user-stop', 'native-old-goal-kernel', 'native-controller-mismatch', 'lost-create', 'lost-continuation', 'lost-goal-import', 'authority-changed', 'successor-authority-changed', 'unreported-goal-carrier', 'foreign-goal-carrier', 'cli-absent', 'cli-active']) {
    currentGoalDigest = '';
    forceFailure = goalStatus === 'native-model-error';
    const hasGoal = ['active', 'automatic-goal', 'automatic-pause-resume', 'native-model-error', 'native-bind-error', 'native-bind-user-stop', 'native-old-goal-kernel', 'native-controller-mismatch', 'lost-goal-import', 'successor-authority-changed', 'cli-active'].includes(goalStatus);
    const automatic = goalStatus.startsWith('automatic');
    const nativeCli = goalStatus.startsWith('cli-');
    const repo = path.join(temp, goalStatus);
    await fs.mkdir(repo);
    const git = args => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
    git(['init', '-q', '-b', 'main']);
    await fs.writeFile(path.join(repo, 'plan.md'), 'Finish parser repair. Preserve existing user bytes.');
    await fs.writeFile(path.join(repo, 'user.txt'), 'user-owned bytes\n');
    await fs.writeFile(path.join(repo, 'parser.mjs'), 'export const parse = value => Number(value) + 1;\n');
    await fs.writeFile(path.join(repo, 'repair.mjs'), 'import fs from "node:fs";fs.writeFileSync("parser.mjs","export const parse = value => Number(value);\\n");\n');
    await fs.writeFile(path.join(repo, 'check.mjs'), 'import assert from "node:assert/strict";import fs from "node:fs";import {parse} from "./parser.mjs";assert.equal(parse("4"),4);assert.equal(fs.readFileSync("user.txt","utf8"),"user-owned bytes\\n");\n');
    git(['add', '.']); git(['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Existing authority']);
    const revision = git(['rev-parse', 'HEAD']);
    const sessionDir = path.join(temp, `${goalStatus}-sessions`);
    const manager = sdk.SessionManager.create(repo, sessionDir);
    manager.appendMessage({ role: 'user', content: 'OLD_RAW_TRANSCRIPT', timestamp: Date.now() });
    if (goalStatus === 'large-source-history') for (let n = 0; n < 512; n++)
      manager.appendCustomMessageEntry('old-history', 'OLD_RAW_TRANSCRIPT'.repeat(512), false);
    let previousGoal;
    if (hasGoal || goalStatus === 'paused') {
      let state = goal.emptyGoalRuntimeState();
      const persist = event => { manager.appendCustomEntry('devrules-goal', event); state = goal.applyGoalEvent(state, event); };
      persist(goal.createGoalCreatedEvent(state, { id: 'existing-goal', objective: 'Finish parser repair.', acceptanceCriteria: ['Parser and existing user data pass checks.'], tokenBudget: automatic ? 10000 : 1000, at: 10 }));
      persist(goal.createGoalSessionGenerationEvent(state, { sessionId: manager.getSessionId(), reason: 'existing executor', at: 11 }));
      persist(goal.usageEventForTurn(state, { usage: { input: 70, output: 30 }, elapsedSeconds: 12, at: 12 }));
      persist(goal.createGoalProgressObservedEvent(state, { guard: { ...state.continuationProgressGuard, noProgressTurnCount: 2 }, reason: 'prior failures', at: 13 }));
      if (['paused', 'automatic-pause-resume'].includes(goalStatus)) persist(goal.createGoalStatusEvent(state, { status: 'paused', source: 'user', reason: 'user pause', at: 14 }));
      previousGoal = state;
      currentGoalDigest = goal.goalContractDigest(state.goal);
    }
    const settingsManager = sdk.SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
    const goalLoader = async () => {
      const loader = new sdk.DefaultResourceLoader({ cwd: repo, agentDir: path.join(temp, 'agent'), settingsManager,
        noExtensions: true, noSkills: true, noContextFiles: true, noPromptTemplates: true, noThemes: true,
        additionalExtensionPaths: [path.join(projectionRoot, 'pi-global-goal-extension.ts')] });
      await loader.reload();
      assert.equal(loader.getExtensions().errors.length, 0, JSON.stringify(loader.getExtensions().errors));
      return loader;
    };
    const { session: sourceSession } = await sdk.createAgentSession({ cwd: repo, agentDir: path.join(temp, 'agent'),
      modelRuntime, model, thinkingLevel: 'off', resourceLoader: hasGoal ? await goalLoader() : resourceLoader(), settingsManager,
      tools: hasGoal ? ['bash', 'get_goal', 'record_goal_checkpoint', 'update_goal'] : ['bash'], sessionManager: manager,
      sessionStartEvent: { type: 'session_start', reason: 'new' } });
    const targetRef = `pi-session-dir:${createHash('sha256').update(sessionDir).digest('hex')}`;
    const sourceTaskId = manager.getSessionId();
    const originalUserEntryId = manager.getBranch().filter(entry => entry.type === 'message' && entry.message?.role === 'user').at(-1)?.id;
    if (goalStatus === 'native-old-goal-kernel') {
      const reader = sourceSession.agent.state.tools.find(tool => tool.name === 'get_goal'), execute = reader.execute;
      reader.execute = async (...args) => {
        const result = await execute(...args); delete result.details.executionTransfer; return result;
      };
    }
    if (goalStatus === 'large-source-history') {
      assert.ok((await fs.stat(manager.getSessionFile())).size > 4 * 1024 * 1024);
      manager.getBranch = () => { throw new Error('Unbounded source-history traversal is forbidden at the transfer boundary.'); };
    }
    const cliProbe = path.join(temp, 'native-cli-provider.ts');
    if (nativeCli) await fs.writeFile(cliProbe, `
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import { rotationFixtureProvider } from ${JSON.stringify(new URL('./pi-context-rotation-runtime-fixture.mjs', import.meta.url).pathname)};
import { goalContractDigest, replayGoalEvents, goalEventsFromBranch } from ${JSON.stringify(path.join(projectionRoot, 'goal/index.mjs'))};
export default function probe(pi) {
  let context;
  const counters = { modelCalls: 0, toolCalls: 0, verificationCalls: 0 };
  pi.on('session_start', (_event, ctx) => { context = ctx; });
  pi.registerProvider('devrules-rotation-fixture', rotationFixtureProvider({ createStream: createAssistantMessageEventStream,
    counters, getGoalDigest: () => { const state = replayGoalEvents(goalEventsFromBranch(context.sessionManager.getBranch()), { strict: true }).state; return state.goal ? goalContractDigest(state.goal) : ''; } }));
}
`);
    const successorSdk = goalStatus.startsWith('native-bind-') || goalStatus === 'native-controller-mismatch' ? { ...sdk, createAgentSession: async options => {
      const created = await sdk.createAgentSession(options);
      if (goalStatus === 'native-controller-mismatch') {
        const reader = created.session.agent.state.tools.find(tool => tool.name === 'get_goal'), execute = reader.execute;
        reader.execute = async (...args) => {
          const result = await execute(...args); result.details.goal.id = 'foreign-controller-goal'; return result;
        };
      } else created.session.bindExtensions = async () => {
        if (goalStatus === 'native-bind-user-stop') sdk.SessionManager.open(options.sessionManager.getSessionFile())
          .appendMessage({ role: 'user', content: 'Stop during successor preparation.', timestamp: Date.now() });
        throw new Error('probe: native runtime binding failed');
      };
      return created;
    } } : sdk;
    const nativeHost = createPiContextRotationPort({ sdk: successorSdk, sourceSession, sessionDir, agentDir: path.join(temp, 'agent'),
      goalCarrierCoverage: goalStatus === 'unreported-goal-carrier' ? undefined : () => ({ complete: true, sourceTaskId,
        configurationDigest: piRotationGoalConfigurationDigest(sourceSession), evidenceRef: 'host-receipt:fixture-goal-coverage',
        carriers: goalStatus === 'foreign-goal-carrier' ? ['foreign-plugin'] : hasGoal || goalStatus === 'paused' ? ['devrules-adapter'] : [] }),
      authority: () => ({ authorized: true, sourceTaskId, initiativeId: 'parser', targetRef,
        sourceUserEntryId: ['authority-changed', 'large-source-history'].includes(goalStatus) ? originalUserEntryId : manager.getBranch().filter(entry => entry.type === 'message' && entry.message?.role === 'user').at(-1)?.id }),
      nativeCliContinuation: nativeCli ? createPiCliContinuationExecutor({ binary, noExtensions: true, noContextFiles: true, timeoutMs: 30000,
        extensionPaths: [cliProbe, ...(hasGoal ? [path.join(projectionRoot, 'pi-global-goal-extension.ts')] : [])],
        env: { PI_OFFLINE: '1', PI_TELEMETRY: '0' } }) : undefined,
      sessionOptions: async () => {
        if (!hasGoal) return { resourceLoader: resourceLoader() };
        return { resourceLoader: await goalLoader() };
      } });
    let creates = 0, goalTransfers = 0, continuationEffects = 0;
    const host = { ...nativeHost,
      createSuccessor: async action => {
        creates++;
        const created = await nativeHost.createSuccessor(action);
        if (goalStatus === 'lost-create') throw new Error('probe: creation reply lost');
        return created;
      },
      observeSuccessor: async request => {
        const observation = await nativeHost.observeSuccessor(request);
        if (goalStatus === 'authority-changed') manager.appendMessage({ role: 'user', content: 'Stop the current task.', timestamp: Date.now() });
        if (goalStatus === 'successor-authority-changed') {
          const native = await sdk.SessionManager.list(repo, path.join(sessionDir, 'devrules-rotation', createHash('sha256').update(request.dispatchAttemptKey).digest('hex')));
          sdk.SessionManager.open(native[0].path).appendMessage({ role: 'user', content: 'Stop this successor.', timestamp: Date.now() });
        }
        return observation;
      },
      rebindGoalExecution: async request => {
        const transferred = await nativeHost.rebindGoalExecution(request);
        if (goalStatus === 'lost-goal-import' && ++goalTransfers === 1) throw new Error('probe: Goal import reply lost');
        return transferred;
      },
      ensureContinued: async request => {
        continuationEffects++;
        const accepted = await nativeHost.ensureContinued(request);
        if (goalStatus === 'lost-continuation') throw new Error('probe: continuation reply lost');
        return accepted;
      },
    };
    const state = { schemaVersion: 1, initiativeId: 'parser', anchorTaskId: 'original-authority', sourceTaskId, phaseId: 'repair',
      project: { logicalProjectId: 'parser', logicalDeviceId: 'fixture-device', repositoryRef: 'project:parser' },
      entryIdentity: { repository: 'project:parser', git: revision, devrulesRuntime: 'test:source', projectTruth: 'repo:plan.md', phaseGoal: 'phase:repair', continuationArtifact: 'artifact:handoff' },
      objective: { text: 'Finish parser repair.', sourceIds: ['plan'] },
      requirements: [{ id: 'repair', text: 'Parser and user data checks pass.', status: 'active', sourceIds: ['plan'], evidenceSourceIds: [] }],
      corrections: [{ id: 'preserve', text: 'Preserve existing user bytes', sourceIds: ['plan'] }], decisions: [],
      failures: [{ id: 'failed', actionId: 'previous', attemptKey: 'unchanged-input', reason: 'Unchanged approach failed.', sourceIds: ['plan'] }],
      nextActions: [{ id: 'repair-parser', criterionId: 'repair', text: 'Run the existing repair and independent checks.', attemptKey: 'changed-input', sourceIds: ['plan'] }],
      workspace: { revision, dirtyPaths: [] }, accounting: { inputTokens: 70, outputTokens: 30, cost: null, noProgressTurns: 2, failedAttempts: 1, handoffs: 0 },
      sources: [{ id: 'plan', ref: 'repo:plan.md', digest: `sha256:${createHash('sha256').update(await fs.readFile(path.join(repo, 'plan.md'))).digest('hex')}`, kind: 'user-correction' }] };
    const input = { handoffId: `pi-${goalStatus}`, state,
      capacity: { schemaVersion: 1, effectiveTokens: 70, windowTokens: 100, nextWorkTokens: 20, handoffReserveTokens: 15, safeBoundary: true, contextRelatedRegression: false, unchangedFailure: false },
      successor: { host: 'pi', targetRef, title: 'Continue parser repair', prompt: 'Verify handoff before continuing.' } };
    const filePath = path.join(temp, `${goalStatus}-registry.json`);
    const before = { ...counters };
    let result;
    let heldRuntime;
    if (goalStatus.startsWith('native-bind-') || goalStatus === 'native-controller-mismatch') {
      sourceSession.getContextUsage = () => ({ tokens: 70, contextWindow: 100 });
      heldRuntime = createPiContextRotationRuntime({ sourceSession, createHost: () => host,
        getInput: async () => input, filePath, enabled: true, apply: true });
      result = await heldRuntime.evaluateBoundary();
    } else if (automatic) {
      const supervisor = attachPiContextRotationSupervisor({ sourceSession, host, getInput: async () => ({ ...input,
        state: { ...state, accounting: { ...state.accounting, inputTokens: state.accounting.inputTokens + 7000, outputTokens: state.accounting.outputTokens + 3 } },
        capacity: { ...input.capacity, nextWorkTokens: 1000, handoffReserveTokens: 2000 } }), filePath, enabled: true, apply: true });
      if (hasGoal) await sourceSession.bindExtensions({ mode: 'json' });
      await sourceSession.prompt('Reach the safe boundary.');
      if (goalStatus === 'automatic-pause-resume') {
        assert.equal((await supervisor.drain()).outcome, 'retain-native-goal-owner');
        assert.equal(creates, 0);
        await sourceSession.prompt('继续'); // Explicit native user resume; the same subscription must still work.
      }
      result = await supervisor.drain(); supervisor.dispose();
    } else result = await runContextRotationCycle({ input, host, filePath, repo, apply: true, enabled: true });
    if (goalStatus.startsWith('lost-')) {
      assert.equal(result.outcome, goalStatus === 'lost-create' ? 'await-host-confirmation' : 'fail');
      if (goalStatus === 'lost-goal-import') assert.equal(result.nativeGoalTransferred, null, 'A lost Goal import reply leaves ownership unconfirmed, not proven absent.');
      result = await runContextRotationCycle({ input, host, filePath, repo, apply: true, enabled: true });
    }
    assert.equal(result.outcome, ['paused', 'cli-active', 'native-old-goal-kernel', 'unreported-goal-carrier', 'foreign-goal-carrier'].includes(goalStatus) ? 'retain-native-goal-owner' : goalStatus.endsWith('authority-changed') || goalStatus.startsWith('native-bind-') || goalStatus === 'native-controller-mismatch' ? 'fail' : 'continued', JSON.stringify(result));
    if (['paused', 'cli-active', 'native-old-goal-kernel', 'authority-changed', 'successor-authority-changed', 'unreported-goal-carrier', 'foreign-goal-carrier'].includes(goalStatus)) {
      assert.equal(counters.modelCalls, before.modelCalls); assert.equal(counters.toolCalls, before.toolCalls);
      if (goalStatus.endsWith('goal-carrier') || goalStatus === 'native-old-goal-kernel') assert.equal(creates, 0);
      if (['paused', 'cli-active', 'native-old-goal-kernel', 'successor-authority-changed'].includes(goalStatus)) assert.deepEqual(goal.replayGoalEvents(goal.goalEventsFromBranch(sdk.SessionManager.open(manager.getSessionFile()).getBranch()), { strict: true }).state, previousGoal);
      sourceSession.dispose();
    } else if (goalStatus === 'native-bind-user-stop') {
      assert.equal(counters.modelCalls, before.modelCalls); assert.equal(counters.toolCalls, before.toolCalls);
      assert.equal(heldRuntime.getSession(), sourceSession); assert.equal(heldRuntime.getHeldOwner(), null);
      const retained = nativeHost.getSuccessorSession();
      const fresh = sdk.SessionManager.open(retained.sessionManager.getSessionFile());
      assert.equal(fresh.getBranch().filter(entry => entry.type === 'message' && entry.message.role === 'user').at(-1).message.content, 'Stop during successor preparation.');
      assert.notEqual(fresh.getLeafId(), retained.sessionManager.getLeafId());
      assert.equal(JSON.parse(await fs.readFile(filePath, 'utf8')).handoffs[0].continuationActivation.status, 'awaiting');
      await heldRuntime.evaluateBoundary(); assert.equal(continuationEffects, 1);
      heldRuntime.dispose();
    } else if (goalStatus === 'native-bind-error' || goalStatus === 'native-controller-mismatch') {
      assert.equal(result.nativeGoalTransferred, true, 'A verified Goal transfer remains true when preparation later fails.');
      assert.equal(counters.modelCalls, before.modelCalls); assert.equal(counters.toolCalls, before.toolCalls);
      assert.equal(creates, 1); assert.equal(continuationEffects, 1);
      const owner = heldRuntime.getSession();
      assert.equal(owner, nativeHost.getSuccessorSession()); assert.notEqual(owner, sourceSession);
      assert.equal(heldRuntime.getHeldOwner().successorTaskId, owner.sessionManager.getSessionId());
      const next = goal.replayGoalEvents(goal.goalEventsFromBranch(owner.sessionManager.getBranch()), { strict: true }).state;
      assert.equal(next.goal.status, 'paused'); assert.equal(next.goal.id, previousGoal.goal.id);
      assert.equal(next.goal.tokensUsed, previousGoal.goal.tokensUsed); assert.equal(next.goal.tokenBudget, previousGoal.goal.tokenBudget);
      assert.deepEqual(next.continuationProgressGuard, previousGoal.continuationProgressGuard);
      assert.equal(JSON.parse(await fs.readFile(filePath, 'utf8')).handoffs[0].continuationActivation.status, 'awaiting');
      await heldRuntime.evaluateBoundary(); assert.equal(continuationEffects, 1); assert.equal(counters.modelCalls, before.modelCalls);
      assert.equal(await fs.readFile(path.join(repo, 'parser.mjs'), 'utf8'), 'export const parse = value => Number(value) + 1;\n');
      heldRuntime.dispose();
    } else if (goalStatus === 'native-model-error') {
      assert.equal(counters.toolCalls, before.toolCalls); assert.equal(creates, 1); assert.equal(continuationEffects, 1);
      const owner = nativeHost.getSuccessorSession(); assert.equal(owner.sessionManager.getSessionId(), result.successorTaskId);
      const next = goal.replayGoalEvents(goal.goalEventsFromBranch(sdk.SessionManager.open(owner.sessionManager.getSessionFile()).getBranch()), { strict: true }).state;
      assert.equal(next.goal.id, previousGoal.goal.id); assert.equal(next.goal.tokenBudget, previousGoal.goal.tokenBudget);
      // Native Goal policy diagnoses an unsuccessful turn without treating a
      // count as evidence that all remaining work is blocked. Rotation keeps
      // that policy, rather than forcing a new pause or resetting its guard.
      assert.equal(next.goal.status, 'active'); assert.ok(next.goal.tokensUsed >= previousGoal.goal.tokensUsed);
      assert.ok(next.continuationProgressGuard.noProgressTurnCount >= previousGoal.continuationProgressGuard.noProgressTurnCount);
      assert.equal(owner.isStreaming, false); assert.equal(owner.pendingMessageCount, 0);
      const beforeReplay = counters.modelCalls;
      assert.equal((await runContextRotationCycle({ input, host, filePath, repo, apply: true, enabled: true })).outcome, 'continued');
      assert.equal(counters.modelCalls, beforeReplay);
      assert.equal(JSON.parse(await fs.readFile(filePath, 'utf8')).handoffs[0].continuationActivation.status, 'continued');
      assert.equal(owner.sessionManager.getBranch().filter(entry => entry.type === 'custom' && entry.customType === 'devrules-context-rotation-continuation').at(-1).data.executionStatus, 'failed');
      assert.equal(await fs.readFile(path.join(repo, 'parser.mjs'), 'utf8'), 'export const parse = value => Number(value) + 1;\n');
    } else {
      execFileSync('node', ['check.mjs'], { cwd: repo });
      assert.equal(counters.toolCalls, before.toolCalls + (nativeCli ? 0 : 1));
      assert.equal(creates, 1); assert.equal(continuationEffects, 1);
      const replay = await runContextRotationCycle({ input, host, filePath, repo, apply: true, enabled: true });
      assert.equal(replay.outcome, 'continued'); assert.equal(counters.toolCalls, before.toolCalls + (nativeCli ? 0 : 1));
      const registry = JSON.parse(await fs.readFile(filePath, 'utf8'));
      const transfer = registry.handoffs[0];
      const native = await sdk.SessionManager.list(repo, path.join(sessionDir, 'devrules-rotation', createHash('sha256').update(transfer.dispatchAttemptKey).digest('hex')));
      assert.equal(native.length, 1);
      const target = sdk.SessionManager.open(native[0].path);
      assert.equal(target.getSessionId(), result.successorTaskId);
      assert.equal(target.getBranch().filter(entry => entry.type === 'message' && entry.message.role === 'user').length, nativeCli && !hasGoal ? 2 : 1);
      if (!nativeCli) assert.equal(target.getBranch().filter(entry => entry.type === 'custom_message' && entry.customType === 'devrules-context-rotation-continuation').length, 1);
      if (nativeCli) {
        const repairs = target.getBranch().filter(entry => entry.type === 'message' && entry.message.role === 'assistant')
          .flatMap(entry => entry.message.content).filter(block => block.type === 'toolCall' && block.name === 'bash' && block.arguments.command.includes('repair.mjs'));
        assert.equal(repairs.length, 1); nativeCliRepairs += repairs.length;
      }
      if (hasGoal) {
        const next = goal.replayGoalEvents(goal.goalEventsFromBranch(target.getBranch()), { strict: true }).state;
        const checkpoint = goal.goalEventsFromBranch(target.getBranch())[0].snapshot;
        if (goalStatus === 'automatic-pause-resume') {
          const old = goal.replayGoalEvents(goal.goalEventsFromBranch(sdk.SessionManager.open(manager.getSessionFile()).getBranch()), { strict: true }).state;
          assert.deepEqual(checkpoint.goal, old.goal); assert.deepEqual(checkpoint.continuationProgressGuard, old.continuationProgressGuard);
        } else if (automatic) {
          assert.equal(checkpoint.goal.tokensUsed, previousGoal.goal.tokensUsed + 7003);
          assert.equal(checkpoint.goal.tokenBudget, previousGoal.goal.tokenBudget);
          assert.equal(checkpoint.continuationProgressGuard.noProgressTurnCount, previousGoal.continuationProgressGuard.noProgressTurnCount);
        } else {
          assert.deepEqual(checkpoint.goal, previousGoal.goal); assert.deepEqual(checkpoint.continuationProgressGuard, previousGoal.continuationProgressGuard);
        }
        assert.equal(next.goal.id, previousGoal.goal.id); assert.equal(next.goal.status, 'complete');
        assert.equal(next.goal.tokenBudget, previousGoal.goal.tokenBudget); assert.ok(next.goal.tokensUsed > previousGoal.goal.tokensUsed);
        assert.equal(goal.evaluateGoalCompletion(next).ok, true);
        assert.equal(next.sessionId, result.successorTaskId); assert.equal(result.nativeGoalTransferred, true);
        const old = goal.replayGoalEvents(goal.goalEventsFromBranch(sdk.SessionManager.open(manager.getSessionFile()).getBranch()), { strict: true }).state;
        assert.equal(old.executionTransfer.status, 'released');
      }
    }
    nativeHost.getSuccessorSession()?.dispose();
    outcomes.push({ goalStatus, outcome: result.outcome, goalTransferred: result.nativeGoalTransferred, continuationLane: nativeCli ? 'native-cli' : 'sdk' });
  }
  console.log(JSON.stringify({ status: 'pass', host: 'pi', installedVersion: packageJson.version, realNativeSessions: true, realToolExecution: true,
    automaticSdkBoundaryVerified: true, nativeCliAutomaticRotationVerified: false,
    modelJudgmentVerified: false, ...counters, nativeCliRepairs, outcomes, evidenceDirectory: temp }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ status: 'fail', evidenceDirectory: temp, error: error.stack })); process.exitCode = 1;
}
