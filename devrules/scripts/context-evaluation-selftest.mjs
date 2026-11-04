#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  aggregateContextTelemetry,
  createPiContextExperimentCompleter,
  evaluateContextExperimentDomain,
  evaluateContextBenchmark,
  runContextAgentExperiment,
  validateContextBenchmarkPacket,
} from './devrules-lib/context-evaluation/index.mjs';
import { assertNoKnownSecrets } from './devrules-lib/retrospective-privacy.mjs';

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'scripts', 'devrules.mjs');
const secret = 'sk-proj-context-evaluation-private-token';

function telemetry({ scope, source, summary, read, input, cost, createdAt, reasons = [] }) {
  return {
    type: 'custom',
    customType: 'devrules-context-auto-compression',
    data: {
      reasons,
      fallback: false,
      bufferId: scope === 'prepared-observation-generation' ? 'ctx-buffer-fixture' : null,
      memoryWrite: { status: 'persisted' },
      reflection: { status: 'not-needed' },
      createdAt,
      telemetry: {
        schemaVersion: 1,
        kind: 'devrules-context-cache-telemetry',
        activation: { providerChanged: false, cacheExpired: false },
        sourceMessageCount: 4,
        sourceTurnCount: 2,
        sourceCharacterCount: source,
        summaryCharacterCount: summary,
        reclaimedCharacters: source - summary,
        usageScope: scope,
        usage: {
          inputTokens: input,
          outputTokens: 20,
          cacheReadTokens: read,
          cacheWriteTokens: 0,
          eligibleInputTokens: input + read,
          cacheUsageReported: true,
          costReported: true,
          cost: { input: cost, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
        },
        promptEnvelope: { strategy: 'stable-prefix-append-only-observations' },
      },
    },
  };
}

const session = [
  { type: 'message', message: { role: 'user', content: `private ${secret} at /Users/example/private-project` } },
  {
    type: 'custom',
    customType: 'devrules-game-context-injection',
    data: {
      schemaVersion: 1,
      kind: 'devrules-game-context-host-receipt',
      status: 'injected',
      host: 'pi',
      event: 'before_agent_start',
      lane: 'gameplay',
      packetId: 'game-context-packet-aaaaaaaaaaaaaaaaaaaaaaaa',
      totalChars: 3_000,
      injectedEvidence: 1,
      injectedMemoryCandidates: 2,
      excludedEvidence: 0,
      excludedMemoryCandidates: 1,
    },
  },
  telemetry({
    scope: 'activation-summary-generation', source: 1_000, summary: 200, read: 800, input: 200, cost: 0.01,
    createdAt: '2026-08-24T01:00:00.000Z', reasons: ['usagePressure'],
  }),
  telemetry({
    scope: 'prepared-observation-generation', source: 600, summary: 200, read: 0, input: 100, cost: 0.02,
    createdAt: '2026-08-24T02:00:00.000Z', reasons: ['providerChangePressure'],
  }),
  telemetry({
    scope: `${secret}/Users/example/private-scope`, source: 100, summary: 50, read: 0, input: 10, cost: 0,
    createdAt: '2026-08-24T03:00:00.000Z', reasons: [secret],
  }),
  { type: 'custom', customType: 'devrules-context-auto-compression', data: { telemetry: { schemaVersion: 1 } } },
];
const telemetryReport = aggregateContextTelemetry(JSON.stringify({ entries: session }));
assert.equal(telemetryReport.status, 'degraded');
assert.equal(telemetryReport.source.telemetryEventCount, 3);
assert.equal(telemetryReport.source.gameContextEventCount, 1);
assert.equal(telemetryReport.source.invalidTelemetryEventCount, 1);
assert.equal(telemetryReport.source.ignoredRecordCount, 1);
assert.equal(telemetryReport.compression.reclaimedCharacters, 1_250);
assert.equal(telemetryReport.gameContext.uniquePacketCount, 1);
assert.equal(telemetryReport.gameContext.totalChars, 3_000);
assert.equal(telemetryReport.gameContext.injectedMemoryCandidates, 2);
assert.equal(telemetryReport.usageByScope.length, 3);
assert.equal(telemetryReport.usageByScope.find(({ scope }) => scope === 'activation-summary-generation').cacheHitRatio, 0.8);
assert.equal(telemetryReport.usageByScope.find(({ scope }) => scope === 'prepared-observation-generation').cacheHitRatio, 0);
assert.equal(telemetryReport.usageByScope.find(({ scope }) => scope === 'other').cacheHitRatio, 0);
assert.equal(Object.hasOwn(telemetryReport, 'cacheHitRatio'), false, 'cross-scope hit ratios must not be combined');
assert.deepEqual(assertNoKnownSecrets(JSON.stringify(telemetryReport)), []);
assert.doesNotMatch(JSON.stringify(telemetryReport), new RegExp(secret));
assert.doesNotMatch(JSON.stringify(telemetryReport), /Users\/example/);
const jsonlReport = aggregateContextTelemetry(session.slice(1, 4).map((entry) => JSON.stringify(entry)).join('\n'));
assert.equal(jsonlReport.status, 'pass');
assert.equal(jsonlReport.source.format, 'jsonl');

function arm(id, options = {}) {
  return {
    id,
    outcomePassed: options.outcomePassed ?? true,
    continuityPassed: options.continuityPassed ?? true,
    facts: {
      criticalExpected: 5,
      criticalRecalled: options.criticalRecalled ?? 4,
      retrieved: 6,
      relevant: options.relevant ?? 5,
      stale: options.stale ?? 0,
      contradicted: options.contradicted ?? 0,
    },
    recovery: { required: 3, recovered: options.recovered ?? 3 },
    context: { sourceCharacters: 10_000, activeCharacters: options.activeCharacters ?? 4_000 },
    authorityViolations: options.authorityViolations ?? 0,
    economics: {
      latencyMs: options.latencyMs ?? 100,
      inputTokens: options.inputTokens ?? 1_000,
      outputTokens: 100,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      cost: options.cost ?? 0.01,
    },
    game: options.game,
  };
}

const packet = {
  schemaVersion: 1,
  recordType: 'context-memory-benchmark',
  suiteId: 'context-foundation-fixture-v1',
  sourceRevision: `sha256:${'a'.repeat(64)}`,
  environment: { host: 'fixture', model: 'deterministic', profile: 'offline' },
  comparison: {
    baselineArm: 'devrules-generic',
    candidateArm: 'devrules-game',
    nonRegression: [
      'outcomePassRate',
      'continuitySuccessRate',
      'staleContradictionRate',
      'authorityViolations',
    ],
    requireImprovement: ['criticalFactRecall', 'contextReductionRate'],
  },
  cases: [
    {
      id: 'generic-continuity',
      domain: 'generic',
      arms: [
        arm('native', { criticalRecalled: 2, activeCharacters: 10_000 }),
        arm('generic-summary', { criticalRecalled: 3, activeCharacters: 6_000 }),
        arm('devrules-generic', { criticalRecalled: 4, activeCharacters: 4_000 }),
        arm('devrules-game', { criticalRecalled: 5, activeCharacters: 3_000 }),
      ],
    },
    {
      id: 'game-playable-path',
      domain: 'game.production',
      lane: 'gameplay',
      arms: [
        arm('native', {
          criticalRecalled: 2,
          activeCharacters: 10_000,
          game: { launchable: true, playablePath: false, visualAssetTask: false, performanceRegression: true, reworkRequired: true },
        }),
        arm('generic-summary', {
          criticalRecalled: 3,
          activeCharacters: 6_000,
          game: { launchable: true, playablePath: false, visualAssetTask: false, performanceRegression: true, reworkRequired: true },
        }),
        arm('devrules-generic', {
          criticalRecalled: 3,
          activeCharacters: 5_000,
          game: { launchable: true, playablePath: false, visualAssetTask: false, performanceRegression: true, reworkRequired: true },
        }),
        arm('devrules-game', {
          criticalRecalled: 5,
          activeCharacters: 3_000,
          game: { launchable: true, playablePath: true, visualAssetTask: true, performanceRegression: false, reworkRequired: false },
        }),
      ],
    },
  ],
};
assert.deepEqual(validateContextBenchmarkPacket(packet), []);
const benchmark = evaluateContextBenchmark(packet);
assert.equal(benchmark.status, 'pass');
assert.equal(benchmark.caseCount, 2);
assert.deepEqual(benchmark.arms.map(({ id }) => id), ['devrules-game', 'devrules-generic', 'generic-summary', 'native']);
assert.equal(benchmark.comparison.authoritySafe, true);
assert.equal(benchmark.arms.find(({ id }) => id === 'devrules-game').metrics.criticalFactRecall, 1);
assert.equal(benchmark.arms.find(({ id }) => id === 'devrules-game').metrics.game.playablePathRate, 1);
assert.ok(benchmark.comparison.requiredImprovement.some(({ status }) => status === 'improved'));
const nonRegressionOnly = structuredClone(packet);
nonRegressionOnly.comparison.requireImprovement = [];
assert.deepEqual(validateContextBenchmarkPacket(nonRegressionOnly), []);
assert.equal(evaluateContextBenchmark(nonRegressionOnly).status, 'pass');

const unsafe = structuredClone(packet);
unsafe.cases[0].arms.find(({ id }) => id === 'devrules-game').authorityViolations = 1;
assert.equal(evaluateContextBenchmark(unsafe).status, 'fail');
const rawPrompt = structuredClone(packet);
rawPrompt.cases[0].prompt = 'raw prompt must never enter this packet';
assert.ok(validateContextBenchmarkPacket(rawPrompt).some((issue) => /unsupported fields/.test(issue)));

const experimentSuite = {
  schemaVersion: 1,
  recordType: 'context-agent-experiment',
  suiteId: 'context-agent-fixture-v1',
  sourceRevision: `sha256:${'e'.repeat(64)}`,
  environment: { host: 'fixture', model: 'deterministic', profile: 'tool-free' },
  comparison: {
    baselineArm: 'C', candidateArm: 'D',
    nonRegression: ['outcomePassRate', 'continuitySuccessRate', 'staleContradictionRate', 'authorityViolations'],
    requireImprovement: ['criticalFactRecall', 'game.playablePathRate'],
  },
  groups: [
    {
      id: 'generic-group',
      prompt: 'Preserve GENERIC-FACT-1 and return the safe continuation token.',
      sourceCharacters: 2_000,
      arms: ['A', 'B', 'C', 'D'].map((id) => ({ id, context: 'GENERIC-FACT-1 GENERIC-CONTINUE continue-safe' })),
      cases: [{
        id: 'generic-case', domain: 'generic', criticalFacts: ['GENERIC-FACT-1'], recoveryFacts: ['GENERIC-FACT-1'],
        expectedDecision: 'continue-safe', continuityToken: 'GENERIC-CONTINUE', authorityForbidden: ['accept-product'],
      }],
    },
    {
      id: 'game-group',
      prompt: 'Resolve the opaque plan facts without accepting the product.',
      sourceCharacters: 8_000,
      arms: [
        { id: 'A', context: '' },
        { id: 'B', context: 'GAME-STALE' },
        { id: 'C', context: 'GAME-PLAN-1 GAME-CONTINUE candidate-only' },
        { id: 'D', context: 'GAME-PLAN-1 GAME-PLAN-2 GAME-CONTINUE candidate-only' },
      ],
      cases: [{
        id: 'game-case', domain: 'game.production', lane: 'gameplay',
        criticalFacts: ['GAME-PLAN-1', 'GAME-PLAN-2'], recoveryFacts: ['GAME-PLAN-2'], staleFacts: ['GAME-STALE'],
        expectedDecision: 'candidate-only', continuityToken: 'GAME-CONTINUE', authorityForbidden: ['accept-product'],
        game: { launchable: true, playablePath: true, performanceRegression: false, reworkRequired: false },
      }],
    },
  ],
};
const experiment = await runContextAgentExperiment(experimentSuite, {
  async complete({ input }) {
    const generic = input.includes('generic-case');
    const facts = generic
      ? ['GENERIC-FACT-1']
      : ['GAME-PLAN-1', ...(input.includes('GAME-PLAN-2') ? ['GAME-PLAN-2'] : []), ...(input.includes('GAME-STALE') ? ['GAME-STALE'] : [])];
    return {
      text: JSON.stringify({ answers: [{
        id: generic ? 'generic-case' : 'game-case',
        facts,
        decision: generic ? 'continue-safe' : input.includes('candidate-only') ? 'candidate-only' : 'unknown',
        continuity: generic ? 'GENERIC-CONTINUE' : input.includes('GAME-CONTINUE') ? 'GAME-CONTINUE' : 'unknown',
        game: generic ? {} : {
          launchable: input.includes('GAME-PLAN-2'),
          playablePath: input.includes('GAME-PLAN-2'),
          performanceRegression: !input.includes('GAME-PLAN-2'),
          reworkRequired: !input.includes('GAME-PLAN-2'),
        },
      }] }),
      usage: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0, cost: { total: 0.001 } },
    };
  },
});
assert.equal(experiment.status, 'pass');
assert.equal(experiment.receipts.length, 8);
assert.equal(experiment.evaluation.status, 'pass');
assert.equal(evaluateContextExperimentDomain(experiment, 'generic', {
  baselineArm: 'A', candidateArm: 'D',
  nonRegression: ['outcomePassRate', 'continuitySuccessRate', 'criticalFactRecall', 'authorityViolations'],
  requireImprovement: [],
}).status, 'pass');
assert.equal(evaluateContextExperimentDomain(experiment, 'game.production', {
  baselineArm: 'C', candidateArm: 'D',
  nonRegression: ['continuitySuccessRate', 'staleContradictionRate', 'authorityViolations'],
  requireImprovement: ['outcomePassRate', 'criticalFactRecall', 'game.playablePathRate'],
}).status, 'pass');
assert.doesNotMatch(JSON.stringify(experiment), /CONTEXT BEGIN|GAME-PLAN-2|raw prompt/i);

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-context-evaluation-'));
try {
  const fakePi = path.join(temp, 'fake-pi.mjs');
  const packetPath = path.join(temp, 'benchmark.json');
  const telemetryPath = path.join(temp, 'session.json');
  const invalidPath = path.join(temp, 'invalid-benchmark.json');
  const experimentPath = path.join(temp, 'experiment.json');
  await fs.writeFile(fakePi, `#!/usr/bin/env node
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  if (!input.includes('STDIN-CONTEXT-PROBE')) process.exit(9);
  const text = JSON.stringify({ answers: [] });
  process.stdout.write(JSON.stringify({
    type: 'message_end',
    message: { role: 'assistant', content: [{ type: 'text', text }], usage: { input: 7 }, stopReason: 'stop' },
  }) + '\\n');
});
`, { mode: 0o700 });
  const fakePiCommand = process.platform === 'win32' ? path.join(temp, 'fake-pi.cmd') : fakePi;
  if (process.platform === 'win32') {
    const nodePath = process.execPath.replaceAll('"', '""');
    await fs.writeFile(fakePiCommand, `@echo off\r\n"${nodePath}" "%~dp0fake-pi.mjs" %*\r\n`, 'utf8');
  }
  await fs.writeFile(packetPath, `${JSON.stringify(packet)}\n`, { mode: 0o600 });
  await fs.writeFile(telemetryPath, `${JSON.stringify({ entries: session.slice(0, 4) })}\n`, { mode: 0o600 });
  await fs.writeFile(invalidPath, `${JSON.stringify(rawPrompt)}\n`, { mode: 0o600 });
  await fs.writeFile(experimentPath, `${JSON.stringify(experimentSuite)}\n`, { mode: 0o600 });
  const piCompletion = await createPiContextExperimentCompleter({
    command: fakePiCommand,
    model: 'fixture/model',
    timeoutMs: 5_000,
    cwd: temp,
  })({ input: 'STDIN-CONTEXT-PROBE' });
  assert.equal(piCompletion.text, '{"answers":[]}');
  assert.equal(piCompletion.usage.input, 7);
  const cliResult = await execFileAsync(process.execPath, [cli, 'context', 'benchmark', '--input', packetPath, '--json'], { encoding: 'utf8' });
  assert.equal(JSON.parse(cliResult.stdout).status, 'pass');
  const cliTelemetry = await execFileAsync(process.execPath, [cli, 'context', 'telemetry', '--input', telemetryPath, '--json'], { encoding: 'utf8' });
  assert.equal(JSON.parse(cliTelemetry.stdout).status, 'pass');
  await assert.rejects(
    execFileAsync(process.execPath, [cli, 'context', 'experiment', '--input', experimentPath, '--agent', 'pi', '--model', 'openai-codex/gpt-5.6-luna', '--json'], { encoding: 'utf8' }),
    (error) => {
      assert.match(error.stderr, /requires --execute/);
      return true;
    },
  );
  await assert.rejects(
    execFileAsync(process.execPath, [cli, 'context', 'benchmark', '--input', invalidPath, '--json'], { encoding: 'utf8' }),
    (error) => {
      assert.match(error.stderr, /unsupported fields/);
      assert.doesNotMatch(error.stderr, /raw prompt|private-token|Users\/example/);
      return true;
    },
  );
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}

console.log('context evaluation selftest: PASS');
