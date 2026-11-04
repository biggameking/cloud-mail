#!/usr/bin/env node
// Two native session replacements with one existing Goal. Model decisions are
// controlled; Pi executes actual tools and its own Goal extension verifies them.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import * as goal from './devrules-lib/goal/index.mjs';
import { contextHandoffState } from './devrules-lib/context-management/handoff.mjs';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';
import { buildHostProjection } from './devrules-lib/modules/projection.mjs';
import { createPiContextRotationPort, piRotationGoalConfigurationDigest } from './devrules-lib/pi-context-rotation-port.mjs';
import { createPiContextRotationRuntime } from './devrules-lib/pi-context-rotation-runtime.mjs';

assert.ok(process.argv.slice(2).every(arg => ['--run', '--recover', '--interrupt'].includes(arg)), 'Usage: pi-context-rotation-chain-smoke.mjs --run [--recover [--interrupt]]');
if (!process.argv.includes('--run')) { console.log('Use --run to exercise continuous Pi SDK rotation with native tools and Goal state.'); process.exit(0); }
const recoveryProbe = process.argv.includes('--recover');
const interruptProbe = process.argv.includes('--interrupt');
assert.ok(!interruptProbe || recoveryProbe, '--interrupt requires --recover');
const binary = execFileSync('which', [process.env.DEVRULES_PI_BINARY || 'pi'], { encoding: 'utf8' }).trim();
const packageRoot = path.resolve(path.dirname(await fs.realpath(binary)), '../..');
const sdk = await import(pathToFileURL(path.join(packageRoot, 'dist/index.js')).href);
const { createAssistantMessageEventStream } = await import(pathToFileURL(path.join(packageRoot, 'node_modules/@earendil-works/pi-ai/dist/index.js')).href);
const temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-rotation-chain-')));
const digest = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const nativeGoal = manager => goal.replayGoalEvents(goal.goalEventsFromBranch(manager.getBranch()), { strict: true }).state;
const capsule = manager => manager.getBranch().filter(entry => entry.type === 'custom' && entry.customType === 'devrules-context-rotation').at(-1)?.data;
let runtime;
try {
  const repo = path.join(temp, 'project'), sessionDir = path.join(temp, 'sessions'), agentDir = path.join(temp, 'agent');
  await fs.mkdir(repo);
  const git = args => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  git(['init', '-q', '-b', 'main']);
  const objective = 'Finish parser and formatter repairs.';
  await fs.writeFile(path.join(repo, 'plan.md'), objective + ' Preserve existing user bytes.');
  await fs.writeFile(path.join(repo, 'user.txt'), 'user-owned bytes\n');
  for (const name of ['parser', 'formatter']) {
    const body = name === 'parser' ? 'export const parse = value => Number(value);\n' : 'export const format = value => String(value).trim();\n';
    await fs.writeFile(path.join(repo, `${name}.mjs`), body.replace(name === 'parser' ? 'Number(value)' : 'String(value).trim()', '"broken"'));
    await fs.writeFile(path.join(repo, `repair-${name}.mjs`), `import fs from 'node:fs';fs.writeFileSync('${name}.mjs',${JSON.stringify(body)});\n`);
  }
  await fs.writeFile(path.join(repo, 'check.mjs'), `import assert from 'node:assert/strict';import fs from 'node:fs';import {parse} from './parser.mjs';import {format} from './formatter.mjs';assert.equal(parse('4'),4);if(process.argv[2]==='all')assert.equal(format('  hi  '),'hi');assert.equal(fs.readFileSync('user.txt','utf8'),'user-owned bytes\\n');fs.writeFileSync('verification.json',JSON.stringify({parser:true,formatter:process.argv[2]==='all',user:true}));\n`);
  git(['add', '.']); git(['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Existing authority']);
  const revision = git(['rev-parse', 'HEAD']);
  const projectionRoot = path.join(temp, 'projection');
  const projection = buildHostProjection(await compileModuleCatalog(path.resolve(new URL('..', import.meta.url).pathname)), { host: 'pi', channel: 'pi-extension' });
  assert.equal(projection.status, 'pass', projection.issues.join('; '));
  for (const file of projection.files) { const target = path.join(projectionRoot, file.target); await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, file.content); }
  const settingsManager = sdk.SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
  const goalLoader = async () => {
    const loader = new sdk.DefaultResourceLoader({ cwd: repo, agentDir, settingsManager, noExtensions: true, noSkills: true,
      noContextFiles: true, noPromptTemplates: true, noThemes: true, additionalExtensionPaths: [path.join(projectionRoot, 'pi-global-goal-extension.ts')] });
    await loader.reload(); assert.equal(loader.getExtensions().errors.length, 0); return loader;
  };
  const manager = sdk.SessionManager.create(repo, sessionDir);
  manager.appendMessage({ role: 'user', content: 'OLD_RAW_TRANSCRIPT', timestamp: Date.now() });
  let seeded = goal.emptyGoalRuntimeState();
  const persist = event => { manager.appendCustomEntry('devrules-goal', event); seeded = goal.applyGoalEvent(seeded, event); };
  persist(goal.createGoalCreatedEvent(seeded, { id: 'existing-goal', objective, acceptanceCriteria: ['Parser passes.', 'Formatter passes and user bytes survive.'], tokenBudget: 50000, at: 10 }));
  persist(goal.createGoalSessionGenerationEvent(seeded, { sessionId: manager.getSessionId(), reason: 'existing executor', at: 11 }));
  persist(goal.usageEventForTurn(seeded, { usage: { input: 70, output: 30 }, elapsedSeconds: 12, at: 12 }));
  persist(goal.createGoalProgressObservedEvent(seeded, { guard: { ...seeded.continuationProgressGuard, noProgressTurnCount: 2 }, reason: 'prior failures', at: 13 }));
  let activeManager = manager, calls = 0, repairs = 0, checks = 0;
  const modelRuntime = await sdk.ModelRuntime.create({ authPath: path.join(temp, 'unused-auth.json'), modelsPath: null, refreshOnCreate: false, allowModelNetwork: false });
  modelRuntime.registerProvider('devrules-chain-fixture', {
    name: 'Local chain probe', baseUrl: 'http://127.0.0.1.invalid', apiKey: 'local-test-only', api: 'openai-completions',
    models: [{ id: 'fixture', name: 'Fixture', reasoning: false, input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 8192, maxTokens: 512 }],
    streamSimple(model, context) {
      assert.ok(++calls < 50, 'chain must terminate without repeating a failed proof loop');
      const stream = createAssistantMessageEventStream(), source = !capsule(activeManager);
      const stage = source ? 'boundary' : contextHandoffState(capsule(activeManager).packet).nextActions[0].id;
      if (!source) { assert.ok(JSON.stringify(context.messages).includes('Preserve existing user bytes')); assert.ok(!JSON.stringify(context.messages).includes('OLD_RAW_TRANSCRIPT')); }
      const output = { role: 'assistant', content: [], api: model.api, provider: model.provider, model: model.id, usage: { input: 7, output: 3, totalTokens: 10, cacheRead: 0, cacheWrite: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: 'stop', timestamp: Date.now() };
      queueMicrotask(() => {
        const results = context.messages.filter(message => message.role === 'toolResult');
        const success = name => results.some(message => message.toolName === name && !message.isError);
        const tool = (name, args) => { output.stopReason = 'toolUse'; output.content.push({ type: 'toolCall', id: `${name}-${calls}`, name, arguments: args }); };
        if (source) output.content.push({ type: 'text', text: 'Current work settled; both repairs remain.' });
        else if (!results.length) { repairs++; tool('bash', { command: `node ${stage}.mjs && node check.mjs ${stage === 'repair-parser' ? 'parser' : 'all'}` }); }
        else if (!success('record_goal_checkpoint')) {
          if (results.at(-1)?.toolName === 'record_goal_checkpoint' && results.at(-1)?.isError) { checks++; tool('bash', { command: `node check.mjs ${stage === 'repair-parser' ? 'parser' : 'all'}` }); }
          else {
            const lastBash = results.filter(message => message.toolName === 'bash' && !message.isError).at(-1);
            const receiptId = 'tool-' + createHash('sha256').update('existing-goal:' + lastBash.toolCallId).digest('hex').slice(0, 20);
            const criteria = stage === 'repair-parser' ? ['criterion-1'] : ['criterion-1', 'criterion-2'];
            tool('record_goal_checkpoint', { phase: 'repair', summary: 'Independent Node checks passed.',
              alignment: { objective_digest: goal.goalContractDigest(nativeGoal(activeManager).goal), phase_id: 'repair', criterion_ids: criteria, planned_action: 'Verify both modules and preserve user data.', scope_delta: 'none' },
              acceptance_evidence: criteria.map(id => ({ criterion_id: id, receipt_id: receiptId, summary: 'Native Bash executed successful independent checks.', verifier: 'node check.mjs', current: true })) });
          }
        } else if (stage === 'repair-formatter' && !success('update_goal')) tool('update_goal', { status: 'complete', reason: 'Both original criteria have fresh tool-backed evidence.' });
        else output.content.push({ type: 'text', text: stage === 'repair-parser' ? 'Parser verified; formatter remains.' : 'Both repairs and original user bytes verified.' });
        if (output.stopReason === 'stop' && (source || stage === 'repair-parser')) { output.usage.input = 7000; output.usage.totalTokens = 7003; }
        stream.push({ type: 'start', partial: output }); stream.push({ type: 'done', reason: output.stopReason, message: output }); stream.end();
      });
      return stream;
    },
  });
  const { session: sourceSession } = await sdk.createAgentSession({ cwd: repo, agentDir, modelRuntime, model: modelRuntime.getModel('devrules-chain-fixture', 'fixture'), thinkingLevel: 'off', settingsManager,
    resourceLoader: await goalLoader(), tools: ['bash', 'get_goal', 'record_goal_checkpoint', 'update_goal'], sessionManager: manager, sessionStartEvent: { type: 'session_start', reason: 'new' } });
  await sourceSession.bindExtensions({ mode: 'json' });
  const targetRef = `pi-session-dir:${createHash('sha256').update(sessionDir).digest('hex')}`, results = [], sessions = [manager.getSessionFile()];
  const filePath = path.join(temp, 'registry.json');
  let firstInput, restarting = false, lastHost;
  const runtimeOptions = { sourceSession, filePath, enabled: true, apply: true,
    createHost: session => (lastHost = createPiContextRotationPort({ sdk, sourceSession: session, sessionDir, agentDir,
      goalCarrierCoverage: () => ({ complete: true, sourceTaskId: session.sessionManager.getSessionId(), carriers: ['devrules-adapter'],
        configurationDigest: piRotationGoalConfigurationDigest(session), evidenceRef: 'host-receipt:fixture-only-reviewed-goal-extension' }),
      authority: () => ({ authorized: true, sourceTaskId: session.sessionManager.getSessionId(), initiativeId: 'two-module', targetRef,
        sourceUserEntryId: sdk.SessionManager.open(session.sessionManager.getSessionFile()).getBranch().filter(entry => entry.type === 'message' && entry.message?.role === 'user').at(-1)?.id }),
      sessionOptions: async ({ sessionManager }) => { activeManager = sessionManager; return { resourceLoader: await goalLoader() }; } })),
    onSessionChanged: session => { sessions.push(session.sessionManager.getSessionFile()); }, onResult: result => {
      results.push(result);
      if (recoveryProbe && !restarting && result.outcome === 'continued') { lastHost.getSuccessorSession().dispose(); runtime.dispose(); }
    },
    getInput: async ({ session }) => {
      if (restarting && session.sessionManager.getSessionId() === manager.getSessionId()) return firstInput;
      const sourceManager = sdk.SessionManager.open(session.sessionManager.getSessionFile()), inherited = capsule(sourceManager);
      const current = nativeGoal(sourceManager), done = current.goal.status === 'complete';
      const sources = [{ id: 'plan', ref: 'repo:plan.md', digest: digest(await fs.readFile(path.join(repo, 'plan.md'))), kind: 'user-correction' }];
      const dirtyPaths = [];
      for (const line of git(['status', '--porcelain']).split('\n').filter(Boolean)) {
        const name = line.slice(line.startsWith('??') ? 3 : 2).trim(), bytes = await fs.readFile(path.join(repo, name));
        const id = `source-${sources.length}`, hash = digest(bytes);
        sources.push({ id, ref: `repo:${name}`, digest: hash, kind: name === 'verification.json' ? 'verification' : 'artifact' });
        dirtyPaths.push({ path: name, digest: hash, owner: 'two-module' });
      }
      const verification = sources.find(source => source.kind === 'verification');
      const previous = inherited ? contextHandoffState(inherited.packet).accounting : { inputTokens: 70, outputTokens: 30, cost: null, noProgressTurns: 2, failedAttempts: 1, handoffs: 0 };
      const usage = sourceManager.getBranch().filter(entry => entry.type === 'message' && entry.message.role === 'assistant').reduce((sum, entry) => ({ input: sum.input + entry.message.usage.input, output: sum.output + entry.message.usage.output }), { input: 0, output: 0 });
      const sourceTaskId = sourceManager.getSessionId();
      const input = { handoffId: `chain-${sourceTaskId}`, phaseAccepted: done, nextPhaseAuthorized: false,
        state: { schemaVersion: 1, initiativeId: 'two-module', anchorTaskId: manager.getSessionId(), sourceTaskId, phaseId: 'repair',
          project: { logicalProjectId: 'two-module', logicalDeviceId: 'fixture-device', repositoryRef: 'project:two-module' },
          entryIdentity: { repository: 'project:two-module', git: revision, devrulesRuntime: 'test:source', projectTruth: 'repo:plan.md', phaseGoal: 'phase:repair', continuationArtifact: 'artifact:handoff' }, objective: { text: objective, sourceIds: ['plan'] },
          requirements: ['parser', 'formatter'].map((name, index) => ({ id: name, text: index ? 'Formatter passes and user bytes survive.' : 'Parser passes.', status: verification && (!index || done) ? 'verified' : 'active', sourceIds: ['plan'], evidenceSourceIds: verification && (!index || done) ? [verification.id] : [] })),
          corrections: [{ id: 'preserve', text: 'Preserve existing user bytes', sourceIds: ['plan'] }], decisions: [{ id: 'same-goal', text: 'Keep both criteria in the original Goal.', status: 'confirmed', sourceIds: ['plan'] }],
          failures: [{ id: 'prior', actionId: 'old-repair', attemptKey: 'old-input', reason: 'Prior unchanged repair failed.', sourceIds: ['plan'] }],
          nextActions: [{ id: inherited ? 'repair-formatter' : 'repair-parser', criterionId: inherited ? 'formatter' : 'parser', text: inherited ? 'Repair formatter and verify both modules and original user bytes.' : 'Repair parser and verify original user bytes.', attemptKey: inherited ? 'formatter-input' : 'parser-input', sourceIds: ['plan'] }],
          workspace: { revision, dirtyPaths }, sources, accounting: { ...previous, inputTokens: previous.inputTokens + usage.input, outputTokens: previous.outputTokens + usage.output } },
        capacity: { schemaVersion: 1, effectiveTokens: null, windowTokens: null, nextWorkTokens: 1000, handoffReserveTokens: 2000, safeBoundary: false, contextRelatedRegression: false, unchangedFailure: false },
        successor: { host: 'pi', targetRef, title: 'Continue original two-module Goal', prompt: 'Verify the current contract before continuing.' } };
      if (!firstInput) firstInput = input;
      return input;
    },
  };
  runtime = createPiContextRotationRuntime(runtimeOptions);
  await sourceSession.prompt('Reach the first safe boundary.');
  if (recoveryProbe) {
    assert.equal((await runtime.drain()).outcome, 'continued');
    restarting = true;
    if (interruptProbe) {
      const registry = JSON.parse(await fs.readFile(filePath, 'utf8'));
      const targetDir = path.join(sessionDir, 'devrules-rotation', createHash('sha256').update(registry.handoffs[0].dispatchAttemptKey).digest('hex'));
      const [target] = await sdk.SessionManager.list(repo, targetDir);
      sdk.SessionManager.open(target.path).appendMessage({ role: 'user', content: 'Stop automatic work in this successor.', timestamp: Date.now() });
    }
    const { session: reopened } = await sdk.createAgentSession({ cwd: repo, agentDir, modelRuntime, model: sourceSession.model,
      thinkingLevel: 'off', settingsManager, resourceLoader: await goalLoader(), tools: sourceSession.getActiveToolNames(),
      sessionManager: sdk.SessionManager.open(manager.getSessionFile()), sessionStartEvent: { type: 'session_start', reason: 'new' } });
    runtime = createPiContextRotationRuntime({ ...runtimeOptions, sourceSession: reopened });
    await runtime.evaluateBoundary();
  }
  const final = await runtime.drain();
  if (interruptProbe) {
    assert.equal(final.outcome, 'fail'); assert.match(final.reason, /exact completed continuation receipt/);
    assert.equal(repairs, 1); assert.equal(results.filter(result => result.outcome === 'continued').length, 2);
    assert.equal(JSON.parse(await fs.readFile(filePath, 'utf8')).handoffs.length, 1);
    console.log(JSON.stringify({ status: 'pass', host: 'pi', nativeUserInterruptionRecoveryVerified: true, rotations: 1, repairs,
      resumedTools: false, modelJudgmentVerified: false, evidenceDirectory: temp }, null, 2));
    runtime.dispose(); process.exit(0);
  }
  assert.equal(final.outcome, 'stop-after-current-phase', JSON.stringify(results));
  assert.deepEqual(results.map(result => result.outcome), [...(recoveryProbe ? ['continued'] : []), 'continued', 'continued', 'stop-after-current-phase']);
  assert.equal(repairs, 2); execFileSync('node', ['check.mjs', 'all'], { cwd: repo });
  assert.equal(sessions.length, 3); assert.equal(runtime.getSession().sessionManager.getSessionFile(), sessions[2]);
  const states = sessions.map(file => nativeGoal(sdk.SessionManager.open(file)));
  assert.deepEqual(states.map(state => state.executionTransfer.status), ['released', 'released', 'adopted']);
  assert.ok(states.every(state => state.goal.id === seeded.goal.id && state.goal.tokenBudget === seeded.goal.tokenBudget));
  assert.ok(states[1].goal.tokensUsed > states[0].goal.tokensUsed && states[2].goal.tokensUsed > states[1].goal.tokensUsed);
  assert.equal(states[2].goal.status, 'complete'); assert.equal(goal.evaluateGoalCompletion(states[2]).ok, true);
  const registry = JSON.parse(await fs.readFile(filePath, 'utf8'));
  assert.equal(registry.handoffs.length, 2);
  assert.deepEqual(registry.handoffs.map(record => contextHandoffState(record.handoffPacket).accounting.handoffs), [1, 2]);
  assert.ok(registry.handoffs.every(record => record.continuationActivation.status === 'continued'));
  const secondImport = goal.goalEventsFromBranch(sdk.SessionManager.open(sessions[2]).getBranch())[0].snapshot;
  assert.equal(secondImport.continuationProgressGuard.noProgressTurnCount, states[1].continuationProgressGuard.noProgressTurnCount);
  console.log(JSON.stringify({ status: 'pass', host: 'pi', realNativeSessions: true, realToolExecution: true, continuousSdkOwnershipVerified: true,
    rotations: 2, nativeFileOwnershipRecoveryVerified: recoveryProbe, existingGoalId: seeded.goal.id, preservedTokenBudget: seeded.goal.tokenBudget, finalTokensUsed: states[2].goal.tokensUsed,
    modelCalls: calls, repairs, freshChecks: checks, outcomes: results.map(result => result.outcome), modelJudgmentVerified: false, evidenceDirectory: temp }, null, 2));
} catch (error) { console.error(JSON.stringify({ status: 'fail', error: error.stack, evidenceDirectory: temp })); process.exitCode = 1; }
finally { runtime?.dispose(); }
