#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  contextSegmentTraceContract,
  createContextSegmentTraceEmitter,
  parseContextSegmentTraceInput,
  replayContextSegmentTrace,
  summarizeContextSegmentTrace,
  validateContextSegmentTrace,
} from './segment-trace.mjs';
import { runContextEvaluationCli } from '../context-evaluation-command.mjs';

const HASH_A = `sha256:${'a'.repeat(64)}`;
const HASH_B = `sha256:${'b'.repeat(64)}`;

function event(overrides = {}) {
  return {
    schemaVersion: 1,
    traceId: 'trace:context-baseline-1',
    eventId: 'event:1',
    sequence: 1,
    recordedAt: '2026-09-03T04:00:00.000Z',
    phase: 'understand',
    eventType: 'context.admit',
    segmentId: 'segment:authority',
    source: 'rule:always-readme.md#validation',
    sourceHash: HASH_A,
    segmentKind: 'authority',
    authority: 'mandatory',
    reasons: ['mandatory-core', 'task-route'],
    representation: 'exact',
    lifetime: 'pinned',
    estimatedTokens: 120,
    actualTokens: 100,
    evidenceRefs: ['receipt:routing-1'],
    ...overrides,
  };
}

function validEvents() {
  return [
    event(),
    event({
      eventId: 'event:2',
      sequence: 2,
      recordedAt: '2026-09-03T04:00:01.000Z',
      phase: 'localize',
      segmentId: 'segment:code',
      source: 'symbol:src/auth/token.ts#refreshToken',
      sourceHash: HASH_B,
      segmentKind: 'code-evidence',
      authority: 'evidence',
      reasons: ['symbol-reference'],
      representation: 'extractive',
      lifetime: 'phase',
      estimatedTokens: 400,
      actualTokens: 300,
      cacheGroup: 'cache:auth-localize',
      evidenceRefs: ['symbol:refreshToken'],
    }),
    {
      schemaVersion: 1,
      traceId: 'trace:context-baseline-1',
      eventId: 'event:3',
      sequence: 3,
      recordedAt: '2026-09-03T04:00:02.000Z',
      phase: 'localize',
      eventType: 'context.use',
      segmentId: 'segment:code',
      useKind: 'query-triggered',
      evidenceRefs: ['query:find-callers-1'],
    },
    {
      schemaVersion: 1,
      traceId: 'trace:context-baseline-1',
      eventId: 'event:4',
      sequence: 4,
      recordedAt: '2026-09-03T04:00:03.000Z',
      phase: 'localize',
      eventType: 'context.checkpoint',
      activeSegmentIds: ['segment:code', 'segment:authority'],
      pinnedSegmentIds: ['segment:authority'],
      artifactRefs: ['artifact:flow-capsule-1'],
    },
    {
      schemaVersion: 1,
      traceId: 'trace:context-baseline-1',
      eventId: 'event:5',
      sequence: 5,
      recordedAt: '2026-09-03T04:00:04.000Z',
      phase: 'implement',
      eventType: 'context.evict',
      segmentId: 'segment:code',
      evictionReason: 'phase-complete',
      artifactRef: 'artifact:code-evidence-1',
      evidenceRefs: ['receipt:phase-transition-1'],
    },
    {
      schemaVersion: 1,
      traceId: 'trace:context-baseline-1',
      eventId: 'event:6',
      sequence: 6,
      recordedAt: '2026-09-03T04:00:05.000Z',
      phase: 'review',
      eventType: 'context.use',
      segmentId: 'segment:authority',
      useKind: 'validation-referenced',
      evidenceRefs: ['validation:strict-audit'],
    },
    {
      schemaVersion: 1,
      traceId: 'trace:context-baseline-1',
      eventId: 'event:7',
      sequence: 7,
      recordedAt: '2026-09-03T04:00:06.000Z',
      phase: 'handoff',
      eventType: 'context.checkpoint',
      activeSegmentIds: ['segment:authority'],
      pinnedSegmentIds: ['segment:authority'],
    },
  ];
}

function toJsonl(events) {
  return `${events.map((item) => JSON.stringify(item)).join('\n')}\n`;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function assertRejects(events, pattern) {
  assert.throws(() => validateContextSegmentTrace(toJsonl(events)), pattern);
}

function testValidTrace() {
  const source = toJsonl(validEvents());
  const parsed = parseContextSegmentTraceInput(source);
  assert.equal(parsed.format, 'jsonl');
  assert.equal(parsed.records.length, 7);
  assert.match(parsed.inputDigest, /^sha256:[a-f0-9]{64}$/);

  const validation = validateContextSegmentTrace(parsed);
  assert.equal(validation.status, 'pass');
  assert.equal(validation.trace.traceId, 'trace:context-baseline-1');
  assert.equal(validation.trace.eventCount, 7);
  assert.equal(validation.trace.segmentCount, 2);
  assert.equal(validation.trace.checkpointCount, 2);
  assert.equal(validation.trace.complete, true);
  assert.equal(validation.guarantees.metadataOnly, true);
  assert.equal(validation.guarantees.causalityClaimed, false);
}

function testReplay() {
  const replay = replayContextSegmentTrace(toJsonl(validEvents()));
  assert.equal(replay.status, 'pass');
  assert.equal(replay.state.activeSegments.length, 1);
  assert.equal(replay.state.activeSegments[0].segmentId, 'segment:authority');
  assert.equal(replay.state.activeSegments[0].source, 'rule:always-readme.md#validation');
  assert.deepEqual(replay.state.pinnedSegmentIds, ['segment:authority']);
  assert.equal(replay.state.evictedSegments.length, 1);
  assert.equal(replay.state.evictedSegments[0].segmentId, 'segment:code');
  assert.equal(replay.state.evictedSegments[0].evictionReason, 'phase-complete');
  assert.equal(replay.state.uses.length, 2);
  assert.deepEqual(replay.state.useCounts, {
    'segment:authority': 1,
    'segment:code': 1,
  });
  assert.equal(replay.state.lastCheckpoint.sequence, 7);
  assert.equal(replay.interpretation, 'observable-association-not-model-causality');
}

function testPrefixReplay() {
  const replay = replayContextSegmentTrace(toJsonl(validEvents()), { atSequence: 4 });
  assert.equal(replay.trace.complete, false);
  assert.equal(replay.trace.eventCount, 4);
  assert.equal(replay.trace.lastSequence, 4);
  assert.equal(replay.trace.stoppedBeforeSequence, 5);
  assert.equal(replay.state.activeSegments.length, 2);
  assert.equal(replay.state.evictedSegments.length, 0);
  assert.equal(replay.state.uses.length, 1);
  assert.deepEqual(replay.state.pinnedSegmentIds, ['segment:authority']);
  assert.equal(replay.state.lastCheckpoint.sequence, 4);
  assert.throws(
    () => replayContextSegmentTrace(toJsonl(validEvents()), { atSequence: 0 }),
    /atSequence must be greater than zero/,
  );
  assert.throws(
    () => replayContextSegmentTrace(toJsonl(validEvents()), { atSequence: 0.5 }),
    /non-negative safe integer/,
  );
}

function testSummary() {
  const summary = summarizeContextSegmentTrace(toJsonl(validEvents()));
  assert.equal(summary.status, 'pass');
  assert.deepEqual(summary.lifecycle, {
    admitted: 2,
    active: 1,
    evicted: 1,
    pinned: 1,
    checkpoints: 2,
    useEvents: 2,
    usedSegments: 2,
    unusedSegments: 0,
    useCoverage: 1,
    interpretation: 'observable-association-not-model-causality',
  });
  assert.deepEqual(summary.tokens.admitted, {
    segmentCount: 2,
    estimatedTokens: 520,
    actualTokens: 400,
    estimatedReportedSegments: 2,
    actualReportedSegments: 2,
  });
  assert.deepEqual(summary.tokens.active, {
    segmentCount: 1,
    estimatedTokens: 120,
    actualTokens: 100,
    estimatedReportedSegments: 1,
    actualReportedSegments: 1,
  });
  assert.equal(summary.distributions.eventsByType['context.checkpoint'], 2);
  assert.equal(summary.distributions.segmentsByKind['code-evidence'], 1);
  assert.equal(summary.distributions.usesByKind['query-triggered'], 1);
  assert.equal(summary.provenance.coverage, 1);
  assert.deepEqual(summary.unusedSegmentIds, []);
  assert.equal(summary.guarantees.qualityVerdict, false);
  assert.equal(JSON.stringify(summary).includes('always-readme'), false);
  assert.equal(JSON.stringify(summary).includes('mandatory-core'), false);
}

function testStableDigest() {
  const events = validEvents();
  const reordered = events.map((item) => Object.fromEntries(Object.entries(item).reverse()));
  reordered[0].reasons = [...reordered[0].reasons].reverse();
  reordered[3].activeSegmentIds = [...reordered[3].activeSegmentIds].reverse();
  const left = validateContextSegmentTrace(toJsonl(events));
  const right = validateContextSegmentTrace(toJsonl(reordered));
  assert.equal(left.trace.traceDigest, right.trace.traceDigest);
  assert.notEqual(left.source.inputDigest, right.source.inputDigest);
}

function testUnusedSummaryIsBounded() {
  const events = [];
  for (let index = 0; index < 130; index += 1) {
    events.push(event({
      eventId: `event:${index + 1}`,
      sequence: index + 1,
      segmentId: `segment:${String(index).padStart(3, '0')}`,
      source: `file:src/file-${index}.mjs`,
      sourceHash: `sha256:${index.toString(16).padStart(64, '0')}`,
      lifetime: 'phase',
      reasons: ['fixture'],
      estimatedTokens: undefined,
      actualTokens: undefined,
      evidenceRefs: undefined,
    }));
  }
  const summary = summarizeContextSegmentTrace(toJsonl(events));
  assert.equal(summary.lifecycle.unusedSegments, 130);
  assert.equal(summary.unusedSegmentIds.length, 100);
  assert.equal(summary.unusedSegmentIdsTruncated, true);
}

function testStructuralRejections() {
  const duplicateEventId = validEvents();
  duplicateEventId[1].eventId = duplicateEventId[0].eventId;
  assertRejects(duplicateEventId, /duplicate eventId/);

  const nonIncreasing = validEvents();
  nonIncreasing[1].sequence = 1;
  assertRejects(nonIncreasing, /sequence must be strictly increasing/);

  const mixedTrace = validEvents();
  mixedTrace[2].traceId = 'trace:other';
  assertRejects(mixedTrace, /mixed traceId/);

  const duplicateAdmission = validEvents();
  duplicateAdmission[1].segmentId = 'segment:authority';
  assertRejects(duplicateAdmission, /duplicate admission/);

  const useBeforeAdmission = [clone(validEvents()[2])];
  useBeforeAdmission[0].sequence = 1;
  useBeforeAdmission[0].eventId = 'event:use-first';
  assertRejects(useBeforeAdmission, /use requires active segment/);

  const useAfterEviction = validEvents();
  useAfterEviction[5].segmentId = 'segment:code';
  assertRejects(useAfterEviction, /use requires active segment/);

  const doubleEviction = validEvents();
  doubleEviction.splice(5, 0, {
    ...clone(doubleEviction[4]),
    eventId: 'event:5b',
    sequence: 6,
    recordedAt: '2026-09-03T04:00:04.500Z',
  });
  doubleEviction[6].sequence = 7;
  doubleEviction[7].sequence = 8;
  assertRejects(doubleEviction, /eviction requires active segment/);

  const badActiveCheckpoint = validEvents();
  badActiveCheckpoint[3].activeSegmentIds = ['segment:authority'];
  assertRejects(badActiveCheckpoint, /checkpoint active set mismatch/);

  const badPinnedCheckpoint = validEvents();
  badPinnedCheckpoint[3].pinnedSegmentIds = [];
  assertRejects(badPinnedCheckpoint, /checkpoint pinned set mismatch/);
}

function testContractRejections() {
  const badHash = validEvents();
  badHash[0].sourceHash = 'sha256:nope';
  assertRejects(badHash, /sourceHash must use sha256/);

  const badTimestamp = validEvents();
  badTimestamp[0].recordedAt = 'yesterday';
  assertRejects(badTimestamp, /ISO-8601 UTC timestamp/);

  const impossibleTimestamp = validEvents();
  impossibleTimestamp[0].recordedAt = '2026-02-31T04:00:00.000Z';
  assertRejects(impossibleTimestamp, /real UTC instant/);

  const badSchema = validEvents();
  badSchema[0].schemaVersion = 2;
  assertRejects(badSchema, /unsupported schemaVersion/);

  const unknownField = validEvents();
  unknownField[0].mystery = true;
  assert.throws(
    () => validateContextSegmentTrace(toJsonl(unknownField)),
    (error) => {
      assert.match(error.message, /unknown field for context\.admit/);
      assert.doesNotMatch(error.message, /mystery/);
      return true;
    },
  );

  const duplicateReason = validEvents();
  duplicateReason[0].reasons = ['task-route', 'task-route'];
  assertRejects(duplicateReason, /reasons contains duplicate values/);

  const sourceBody = validEvents();
  sourceBody[0].source = 'raw rule body without an opaque scheme';
  assertRejects(sourceBody, /source must be an opaque scheme:value reference/);

  const freeTextReference = validEvents();
  freeTextReference[0].evidenceRefs = ['this is not a reference'];
  assertRejects(freeTextReference, /evidenceRefs\[0\] must be an opaque scheme:value reference/);

  const oversizedId = validEvents();
  oversizedId[0].segmentId = `segment:${'x'.repeat(200)}`;
  assertRejects(oversizedId, /segmentId length/);

  const invalidJson = `${JSON.stringify(validEvents()[0])}\n{broken}\n`;
  assert.throws(() => parseContextSegmentTraceInput(invalidJson), /invalid JSONL/);
  assert.throws(() => parseContextSegmentTraceInput(' \n'), /input is empty/);
  assert.throws(
    () => validateContextSegmentTrace({ records: [], lineNumbers: [] }),
    /input has no events/,
  );
  assert.throws(
    () => validateContextSegmentTrace({ records: [validEvents()[0]], lineNumbers: [] }),
    /lineNumbers must match records/,
  );
}

function testRawPayloadRejections() {
  for (const [key, value] of [
    ['content', 'raw rule body'],
    ['promptText', 'secret prompt'],
    ['stdout', 'tool output'],
    ['privateReasoning', 'hidden chain'],
  ]) {
    const events = validEvents();
    events[2][key] = value;
    assertRejects(events, /prohibited raw-content key/);
  }

  const nested = validEvents();
  nested[2].metadata = { payload: 'raw output' };
  assertRejects(nested, /prohibited raw-content key/);

  const deeplyNested = validEvents();
  let cursor = {};
  deeplyNested[2].metadata = cursor;
  for (let depth = 0; depth < contextSegmentTraceContract.maxMetadataDepth + 1; depth += 1) {
    cursor.nested = {};
    cursor = cursor.nested;
  }
  assertRejects(deeplyNested, /metadata nesting exceeds/);

  const afterPrefix = validEvents();
  afterPrefix[6].content = 'raw data after requested prefix';
  assert.throws(
    () => replayContextSegmentTrace(toJsonl(afterPrefix), { atSequence: 4 }),
    /prohibited raw-content key/,
  );
}

async function testCli() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-context-segment-trace-'));
  try {
    const tracePath = path.join(temp, 'trace.jsonl');
    await fs.writeFile(tracePath, toJsonl(validEvents()), { mode: 0o600 });

    const helpOut = [];
    const help = await runContextEvaluationCli(['--help'], { stdout: (value) => helpOut.push(value) });
    assert.equal(help.exitCode, 0);
    assert.match(helpOut.join(''), /context telemetry/);
    assert.match(helpOut.join(''), /context trace-validate/);
    assert.match(helpOut.join(''), /Observable use is not model-causality proof/);

    const validateOut = [];
    const validation = await runContextEvaluationCli(
      ['trace-validate', '--input', tracePath, '--json'],
      { stdout: (value) => validateOut.push(value) },
    );
    assert.equal(validation.exitCode, 0);
    assert.equal(JSON.parse(validateOut.join('')).command, 'context trace-validate');

    const replayOut = [];
    const prefix = await runContextEvaluationCli(
      ['trace-replay', '--input', tracePath, '--at-sequence', '4', '--json'],
      { stdout: (value) => replayOut.push(value) },
    );
    assert.equal(prefix.exitCode, 0);
    assert.equal(JSON.parse(replayOut.join('')).trace.complete, false);
    assert.equal(JSON.parse(replayOut.join('')).state.activeSegments.length, 2);

    const summaryOut = [];
    const summary = await runContextEvaluationCli(
      ['trace-summary', '--input', tracePath],
      { stdout: (value) => summaryOut.push(value) },
    );
    assert.equal(summary.exitCode, 0);
    assert.match(summaryOut.join(''), /100% observable-use coverage/);

    const invalidErr = [];
    const invalid = await runContextEvaluationCli(
      ['trace-summary', '--input', tracePath, '--at-sequence', '4'],
      { stderr: (value) => invalidErr.push(value) },
    );
    assert.equal(invalid.exitCode, 1);
    assert.match(invalidErr.join(''), /applies only to context trace-replay/);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

function testContractExport() {
  assert.equal(contextSegmentTraceContract.schemaVersion, 1);
  assert.equal(contextSegmentTraceContract.eventTypes.includes('context.admit'), true);
  assert.equal(contextSegmentTraceContract.useKinds.includes('validation-referenced'), true);
  assert.equal(contextSegmentTraceContract.maxEvents, 100_000);
  assert.equal(contextSegmentTraceContract.maxInputBytes, 32 * 1024 * 1024);
  assert.equal(contextSegmentTraceContract.maxCheckpointSegments, 2_048);
}

function testOptInProducerConsumerRoundTrip() {
  const disabled = createContextSegmentTraceEmitter();
  assert.equal(disabled.record('context.admit', { prompt: 'must not be retained' }), null);
  assert.equal(disabled.snapshot().eventCount, 0);

  const emitter = createContextSegmentTraceEmitter({
    enabled: true,
    traceId: 'trace:producer-roundtrip',
    clock: () => '2026-09-03T04:00:00.000Z',
  });
  emitter.record('context.admit', {
    phase: 'understand',
    segmentId: 'segment:bounded',
    source: 'rule:always-readme.md#validation',
    sourceHash: HASH_A,
    segmentKind: 'authority',
    authority: 'mandatory',
    reasons: ['mandatory-core'],
    representation: 'exact',
    lifetime: 'pinned',
  });
  emitter.record('context.use', {
    phase: 'plan',
    segmentId: 'segment:bounded',
    useKind: 'decision-supported',
  });
  emitter.record('context.checkpoint', {
    phase: 'plan',
    activeSegmentIds: ['segment:bounded'],
    pinnedSegmentIds: ['segment:bounded'],
  });
  const produced = emitter.snapshot();
  assert.equal(produced.eventCount, 3);
  assert.equal(produced.records[0].eventType, 'context.admit');
  assert.equal(produced.records[0].sequence, 1);
  assert.equal(summarizeContextSegmentTrace(produced.jsonl).lifecycle.usedSegments, 1);
  const generatedIdentity = emitter.record('context.use', {
    eventType: 'context.evict',
    sequence: 99,
    phase: 'verify',
    segmentId: 'segment:bounded',
    useKind: 'validation-referenced',
  });
  assert.equal(generatedIdentity.eventType, 'context.use');
  assert.equal(generatedIdentity.sequence, 4);
  assert.throws(() => emitter.record('context.use', {
    phase: 'verify',
    segmentId: 'segment:bounded',
    useKind: 'validation-referenced',
    prompt: 'prohibited raw content',
  }), /prohibited raw-content key/);
}

async function main() {
  testValidTrace();
  testReplay();
  testPrefixReplay();
  testSummary();
  testStableDigest();
  testUnusedSummaryIsBounded();
  testStructuralRejections();
  testContractRejections();
  testRawPayloadRejections();
  await testCli();
  testContractExport();
  testOptInProducerConsumerRoundTrip();
  console.log('Context segment trace self-test passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
