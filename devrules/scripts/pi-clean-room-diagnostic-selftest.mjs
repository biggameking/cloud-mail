#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { stageDeclarativeOrchestrationExtension } from './pi-declarative-orchestration-test-harness.mjs';

let CLEAN_ROOM_DIAGNOSTIC_PARAMETER_SCHEMA;
let PI_CLEAN_ROOM_DIAGNOSTIC_TOOLS;
let createPiCleanRoomDiagnosticRunner;

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve(stdout.trim()) : reject(new Error(stderr || `${command} exited ${code}`)));
  });
}

function mechanism(name) {
  return {
    mechanism: name,
    supportingEvidence: ['The frozen fact packet is consistent with this mechanism.'],
    conflictingEvidence: [],
    prediction: 'The next read-only observation will be true when this mechanism owns the failure.',
    falsifier: 'The same observation is false at the frozen revision.',
    discriminatingQuery: 'Inspect the exact owner and compare it with the active runtime identity.',
    effectBoundary: 'source/runtime identity boundary',
    missingEvidence: ['The primary Agent must run the selected experiment.'],
  };
}

function diagnosticOutput(stage, baselineRevision, oracleId) {
  const role = stage === 'D1' ? 'fresh-diagnostic-scout' : 'fresh-diagnostic-adjudicator';
  return {
    stage,
    role,
    baselineRevision,
    oracleId,
    frames: [
      { frame: 'obvious-but-missed', mechanisms: [mechanism(`${stage}-wrong-source-identity`)] },
      { frame: 'system-boundary', mechanisms: [mechanism(`${stage}-dependency-boundary`)] },
      { frame: 'load-bearing-invariant', mechanisms: [mechanism(`${stage}-false-invariant`)] },
    ],
    rankedMechanisms: [
      { rank: 1, mechanism: `${stage}-wrong-source-identity`, why: 'It explains the observed mismatch without assuming the prior diagnosis.', nextQuery: 'Compare the loaded revision with the frozen baseline.' },
      { rank: 2, mechanism: `${stage}-dependency-boundary`, why: 'The failure crosses an ownership boundary.', nextQuery: 'Read the dependency selection owner.' },
    ],
    selectedTest: {
      objective: 'Distinguish source identity from dependency ownership.',
      procedure: 'The primary Agent records the loaded revision and dependency owner without changing source or tests.',
      expectedIfSupported: 'The loaded revision or owner differs from the frozen expected identity.',
      expectedIfRefuted: 'The identities match exactly and the oracle still fails.',
      safetyBoundary: 'Read-only observation; the primary Agent owns any later instrumentation.',
    },
    instrumentationRequests: ['Expose the loaded revision in a primary-Agent-owned diagnostic command only if the current evidence is insufficient.'],
    limitations: ['This report proposes hypotheses and cannot accept a fix.'],
  };
}

function request(stage, baselineRevision, d1Receipt = null) {
  return {
    stage,
    taskId: 'clean-room-selftest',
    baselineRevision,
    allowedPaths: ['src'],
    admission: {
      reason: stage === 'D1' ? 'two-hypothesis-rounds' : 'd1-selected-test-undistinguished',
      evidence: [stage === 'D1'
        ? 'Two complete falsifiable hypothesis rounds were captured without a productive next cause.'
        : 'The primary Agent ran the D1 selected experiment and it did not distinguish the remaining causes.'],
      ...(stage === 'D2' ? {
        d1ReceiptDigest: d1Receipt?.digest || 'sha256:'.padEnd(71, '0'),
        selectedTestDigest: d1Receipt?.selectedTestDigest || 'sha256:'.padEnd(71, '0'),
      } : {}),
    },
    factPacket: {
      problemOracle: {
        id: 'oracle-clean-room-probe',
        procedure: 'Read src/target.txt and observe the fixture failure marker.',
        failSignal: 'The file contains failing-baseline.',
        passSignal: 'A primary-Agent repair later makes the same oracle pass.',
      },
      reproduction: {
        status: 'reproduced',
        steps: ['Check out the frozen baseline.', 'Read src/target.txt.'],
        observedAt: '2026-08-27T00:00:00.000Z',
      },
      expectedBehavior: 'The fixture should expose a healthy marker.',
      actualBehavior: 'The fixture exposes failing-baseline.',
      environmentFacts: [{ key: 'host', value: 'selftest', source: 'fixture' }],
      rawEvidence: [{ id: 'E-BASELINE', kind: 'source', statement: 'src/target.txt contains failing-baseline.', ref: 'src/target.txt' }],
      constraints: ['No source mutation is permitted in the diagnostic session.'],
      knownUnknowns: ['The actual owner is intentionally unknown.'],
    },
    ...(stage === 'D2' ? {
      newRawEvidence: [{ id: 'E-D1-TEST', kind: 'observation', statement: 'The primary-Agent-owned identity comparison was inconclusive.' }],
    } : {}),
    budget: { timeoutMs: 30_000, maxTokens: 10_000 },
  };
}

const selfPath = fileURLToPath(import.meta.url);
const repoRoot = path.resolve(path.dirname(selfPath), '..');
const runtimeReference = 'references/clean-room-diagnostic-runtime.md';
const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-clean-room-diagnostic-')));
try {
  const runtimeRoot = path.join(root, 'runtime');
  await stageDeclarativeOrchestrationExtension(runtimeRoot);
  ({
    CLEAN_ROOM_DIAGNOSTIC_PARAMETER_SCHEMA,
    PI_CLEAN_ROOM_DIAGNOSTIC_TOOLS,
    createPiCleanRoomDiagnosticRunner,
  } = await import(`${pathToFileURL(path.join(runtimeRoot, 'pi-clean-room-diagnostic-runner.mjs')).href}?v=${Date.now()}`));
  const repository = path.join(root, 'repo');
  const worktreeRoot = path.join(root, 'worktrees');
  const profilePath = path.join(root, 'pi-model-profiles.json');
  await fs.mkdir(path.join(repository, 'src'), { recursive: true });
  await fs.writeFile(path.join(repository, 'src', 'target.txt'), 'failing-baseline\n', 'utf8');
  await fs.writeFile(path.join(repository, 'src', '.env.local'), 'TOP_SECRET_VALUE=blocked\n', 'utf8');
  await fs.writeFile(path.join(repository, 'src', 'private.pem'), 'TOP_SECRET_VALUE\n', 'utf8');
  await run('git', ['init', '-q'], { cwd: repository });
  await run('git', ['config', 'user.email', 'probe@example.invalid'], { cwd: repository });
  await run('git', ['config', 'user.name', 'Probe'], { cwd: repository });
  await run('git', ['add', '.'], { cwd: repository });
  await run('git', ['commit', '-qm', 'fixture baseline'], { cwd: repository });
  const baselineRevision = await run('git', ['rev-parse', 'HEAD'], { cwd: repository });
  assert.match(baselineRevision, /^[0-9a-f]{40}$/);

  await fs.writeFile(profilePath, `${JSON.stringify({
    schemaVersion: 1,
    profiles: {
      'fresh-diagnostic-scout': { provider: 'fixture', modelId: 'scout-model', thinkingLevel: 'high' },
      'fresh-diagnostic-adjudicator': { provider: 'fixture', modelId: 'adjudicator-model', thinkingLevel: 'xhigh' },
    },
  }, null, 2)}\n`, 'utf8');

  const models = new Map([
    ['fixture/scout-model', { provider: 'fixture', id: 'scout-model', reasoning: true }],
    ['fixture/adjudicator-model', { provider: 'fixture', id: 'adjudicator-model', reasoning: true }],
  ]);
  const ctx = {
    cwd: repository,
    model: { provider: 'fixture', id: 'parent-model' },
    thinkingLevel: 'off',
    modelRegistry: { find(provider, modelId) { return models.get(`${provider}/${modelId}`); } },
  };

  const sessions = [];
  const managerInstances = [];
  let mutateNext = false;
  const sdk = {
    SessionManager: {
      inMemory(cwd) {
        const value = { kind: 'session-manager', id: managerInstances.length + 1, cwd };
        managerInstances.push(value);
        return value;
      },
    },
    SettingsManager: { inMemory(value) { return { kind: 'settings-manager', value }; } },
    createExtensionRuntime: () => ({ kind: 'empty-extension-runtime' }),
    async createAgentSession(options) {
      const extensions = options.resourceLoader.getExtensions();
      assert.deepEqual(extensions.extensions, []);
      assert.deepEqual(options.resourceLoader.getSkills().skills, []);
      assert.deepEqual(options.resourceLoader.getPrompts().prompts, []);
      assert.deepEqual(options.resourceLoader.getAgentsFiles().agentsFiles, []);
      assert.deepEqual(options.resourceLoader.getAppendSystemPrompt(), []);
      assert.match(options.resourceLoader.getSystemPrompt(), /context-isolated diagnostic node/);
      const record = {
        cwd: options.cwd,
        model: options.model,
        thinkingLevel: options.thinkingLevel,
        tools: [...options.tools],
        sessionManager: options.sessionManager,
        prompt: null,
        listResult: null,
        readResult: null,
        searchResult: null,
        sensitiveReadResult: null,
        sensitiveSearchResult: null,
      };
      sessions.push(record);
      const messages = [];
      const session = {
        messages,
        getActiveToolNames: () => [...options.tools],
        async abort() {},
        dispose() {},
        async prompt(prompt) {
          record.prompt = prompt;
          const listTool = options.customTools.find(({ name }) => name === PI_CLEAN_ROOM_DIAGNOSTIC_TOOLS.list);
          const readTool = options.customTools.find(({ name }) => name === PI_CLEAN_ROOM_DIAGNOSTIC_TOOLS.read);
          const searchTool = options.customTools.find(({ name }) => name === PI_CLEAN_ROOM_DIAGNOSTIC_TOOLS.search);
          record.listResult = await listTool.execute('list', { maxResults: 20 });
          record.readResult = await readTool.execute('read', { path: 'src/target.txt' });
          record.searchResult = await searchTool.execute('search', { query: 'failing-baseline', maxResults: 20 });
          record.sensitiveReadResult = await readTool.execute('read-secret', { path: 'src/.env.local' });
          record.sensitiveSearchResult = await searchTool.execute('search-secret', { query: 'TOP_SECRET_VALUE', maxResults: 20 });
          if (mutateNext) {
            mutateNext = false;
            await fs.writeFile(path.join(options.cwd, 'src', 'target.txt'), 'diagnostic-mutation\n', 'utf8');
          }
          const stage = /Stage: D2/.test(prompt) ? 'D2' : 'D1';
          messages.push({
            role: 'assistant',
            content: [{ type: 'text', text: JSON.stringify(diagnosticOutput(stage, baselineRevision, 'oracle-clean-room-probe')) }],
            usage: { totalTokens: stage === 'D1' ? 1200 : 1800 },
            stopReason: 'stop',
          });
        },
      };
      return { session, extensionsResult: { extensions: [] } };
    },
  };

  const runner = createPiCleanRoomDiagnosticRunner({ sdk, profilePath, worktreeRoot });
  assert.equal(CLEAN_ROOM_DIAGNOSTIC_PARAMETER_SCHEMA.properties.stage.enum.join(','), 'D1,D2');

  const d1 = await runner.diagnose(ctx, request('D1', baselineRevision), new AbortController().signal);
  assert.equal(d1.result.stage, 'D1');
  assert.equal(d1.receipt.role, 'fresh-diagnostic-scout');
  assert.equal(d1.receipt.modelProfile.thinkingLevel, 'high');
  assert.equal(d1.receipt.contextPolicy.freshContext, true);
  assert.equal(d1.receipt.contextPolicy.resumeAllowed, false);
  assert.equal(d1.receipt.contextPolicy.backgroundAllowed, false);
  assert.equal(d1.receipt.toolClosure.writeTools, 0);
  assert.equal(d1.receipt.toolClosure.shellTools, 0);
  assert.equal(d1.receipt.mutationAudit.status, 'clean');
  assert.equal(d1.receipt.cleanup.state, 'removed');
  assert.equal(d1.receipt.acceptance.owner.id, 'primary-agent');
  assert.equal(d1.receipt.acceptance.automaticAcceptance, false);
  assert.equal(Object.hasOwn(d1.receipt.modelProfile, 'modelId'), false);

  const d2 = await runner.diagnose(ctx, request('D2', baselineRevision, d1.receipt), new AbortController().signal);
  assert.equal(d2.result.stage, 'D2');
  assert.equal(d2.receipt.role, 'fresh-diagnostic-adjudicator');
  assert.equal(d2.receipt.modelProfile.thinkingLevel, 'xhigh');
  assert.equal(sessions.length, 2);
  assert.deepEqual(sessions.map(({ model }) => model.id), ['scout-model', 'adjudicator-model']);
  assert.equal(sessions.some(({ model }) => model.id === 'parent-model'), false);
  assert.equal(managerInstances.length, 2);
  assert.notEqual(managerInstances[0], managerInstances[1]);
  assert.notEqual(sessions[0].cwd, repository);
  assert.notEqual(sessions[1].cwd, repository);
  assert.notEqual(sessions[0].cwd, sessions[1].cwd);
  assert.deepEqual(sessions[0].tools.sort(), Object.values(PI_CLEAN_ROOM_DIAGNOSTIC_TOOLS).sort());
  assert.equal(sessions[0].tools.some((name) => /write|shell|bash|exec/i.test(name)), false);
  assert.match(sessions[0].readResult.details.content, /failing-baseline/);
  assert.ok(sessions[0].listResult.details.files.includes('src/target.txt'));
  assert.equal(sessions[0].listResult.details.files.includes('src/.env.local'), false);
  assert.equal(sessions[0].listResult.details.files.includes('src/private.pem'), false);
  assert.equal(sessions[0].sensitiveReadResult.details.error.code, 'ORCH_SENSITIVE_PATH_BLOCKED');
  assert.deepEqual(sessions[0].sensitiveSearchResult.details.results, []);
  assert.equal(sessions[0].searchResult.details.results[0].path, 'src/target.txt');
  assert.equal(sessions[1].prompt.includes('D1-wrong-source-identity'), false);
  assert.equal(await fs.readFile(path.join(repository, 'src', 'target.txt'), 'utf8'), 'failing-baseline\n');
  assert.deepEqual(await fs.readdir(worktreeRoot), []);

  await assert.rejects(
    runner.diagnose(ctx, request('D1', baselineRevision.slice(0, 12)), new AbortController().signal),
    /40-character Git commit SHA/,
  );
  const invalidD2 = request('D2', baselineRevision, d1.receipt);
  delete invalidD2.newRawEvidence;
  await assert.rejects(
    runner.diagnose(ctx, invalidD2, new AbortController().signal),
    /newRawEvidence must contain 1-64 items/,
  );
  const spoofedD2 = request('D2', baselineRevision, d1.receipt);
  spoofedD2.admission.d1ReceiptDigest = `sha256:${'f'.repeat(64)}`;
  await assert.rejects(
    runner.diagnose(ctx, spoofedD2, new AbortController().signal),
    /not bound to a verified D1 receipt/,
  );
  const invalidD1Admission = request('D1', baselineRevision);
  invalidD1Admission.admission.reason = 'd1-selected-test-undistinguished';
  await assert.rejects(
    runner.diagnose(ctx, invalidD1Admission, new AbortController().signal),
    /D1 requires one evidenced clean-room admission condition/,
  );

  const missingProfileRunner = createPiCleanRoomDiagnosticRunner({ sdk, profilePath: path.join(root, 'missing.json'), worktreeRoot });
  const priorSessionCount = sessions.length;
  await assert.rejects(
    missingProfileRunner.diagnose(ctx, request('D1', baselineRevision), new AbortController().signal),
    /model profile config is missing/,
  );
  assert.equal(sessions.length, priorSessionCount);
  assert.deepEqual(await fs.readdir(worktreeRoot), []);

  mutateNext = true;
  await assert.rejects(
    runner.diagnose(ctx, request('D1', baselineRevision), new AbortController().signal),
    (error) => error?.code === 'ORCH_READ_ONLY_WORKSPACE_MUTATED'
      && error.details.mutationAudit.changedPaths.includes('src/target.txt')
      && error.details.cleanup.state === 'removed',
  );
  assert.equal(await fs.readFile(path.join(repository, 'src', 'target.txt'), 'utf8'), 'failing-baseline\n');
  assert.deepEqual(await fs.readdir(worktreeRoot), []);

  const neverUntilAbort = ({ signal }) => new Promise((resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  const timeoutRunner = createPiCleanRoomDiagnosticRunner({
    profilePath, worktreeRoot, cleanRoomCreateSession: neverUntilAbort,
  });
  const timeoutRequest = request('D1', baselineRevision);
  timeoutRequest.budget.timeoutMs = 1000;
  await assert.rejects(
    timeoutRunner.diagnose(ctx, timeoutRequest, new AbortController().signal),
    (error) => error?.code === 'ORCH_DIAGNOSTIC_TIMEOUT' && error.details.cleanup.state === 'removed',
  );
  assert.deepEqual(await fs.readdir(worktreeRoot), []);

  const abortRunner = createPiCleanRoomDiagnosticRunner({
    profilePath, worktreeRoot, cleanRoomCreateSession: neverUntilAbort,
  });
  const abortController = new AbortController();
  const abortedPromise = abortRunner.diagnose(ctx, request('D1', baselineRevision), abortController.signal);
  setTimeout(() => abortController.abort(), 20);
  await assert.rejects(
    abortedPromise,
    (error) => error?.code === 'ORCH_ABORTED' && error.details.cleanup.state === 'removed',
  );
  assert.deepEqual(await fs.readdir(worktreeRoot), []);

  const auditedFiles = [
    'hooks/pi-clean-room-diagnostic-contract.mjs',
    'hooks/pi-clean-room-diagnostic-schema.mjs',
    'hooks/pi-clean-room-diagnostic-runner.mjs',
    'hooks/pi-clean-room-diagnostic-workspace.mjs',
    'hooks/pi-local-model-profiles.mjs',
    'hooks/pi-model-profiles.local.example.json',
  ];
  for (const relative of auditedFiles) {
    const content = await fs.readFile(path.join(repoRoot, relative), 'utf8');
    assert.doesNotMatch(content, /\b(?:luna|sol)\b/i, `${relative} must remain provider/model neutral`);
  }
  const runtimeContract = await fs.readFile(path.join(repoRoot, runtimeReference), 'utf8');
  assert.match(runtimeContract, /caller-supplied digest alone never admits D2/);
  assert.match(runtimeContract, /private-key/);

  console.log('Pi clean-room diagnostic self-test: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
