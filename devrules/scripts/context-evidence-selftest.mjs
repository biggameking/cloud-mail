#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  createContextEvidenceEnvelope,
  contextEvidenceStatus,
  projectToolEvidenceMessages,
  recoverContextEvidence,
} from './devrules-lib/context-management/index.mjs';

function assistant(id, name, args) {
  return {
    role: 'assistant',
    content: [{ type: 'toolCall', id, name, arguments: args }],
    timestamp: 1,
  };
}

function result(id, name, text, extra = {}) {
  return {
    role: 'toolResult',
    toolCallId: id,
    toolName: name,
    content: [{ type: 'text', text }],
    timestamp: 2,
    ...extra,
  };
}

function testLargeFailureAdmissionAndRecovery() {
  const output = [
    'RUN tests',
    ...Array.from({ length: 10_000 }, (_, index) => `ok ${index}`),
    'FAILED tests/auth.test.ts::refresh race - expected one request',
    'Tests: 9999 passed, 1 failed',
    'Command exited with code 1',
  ].join('\n');
  const messages = [
    assistant('tc-test', 'bash', { command: 'pytest' }),
    result('tc-test', 'bash', output),
  ];
  const projection = projectToolEvidenceMessages(messages);
  assert.equal(projection.projected, true);
  assert.equal(projection.replacedMessageCount, 1);
  const projectedText = projection.messages[1].content[0].text;
  assert.match(projectedText, /refresh race/);
  assert.match(projectedText, /Outcome: fail/);
  assert.ok(projectedText.length < output.length * 0.2, 'large repetitive output should be materially smaller');
  const evidenceId = projection.evidence[0].envelope.evidenceId;
  const recovered = recoverContextEvidence(messages, evidenceId, { maxChars: 5_000 });
  assert.equal(recovered.evidence.evidenceId, evidenceId);
  assert.equal(recovered.truncated, true);
  assert.equal(recovered.evidence.rawRef.complete, true);
}

function testMutationRequiresSuccessfulResult() {
  const failed = createContextEvidenceEnvelope({
    message: result('tc-write-fail', 'write_file', 'permission denied', { isError: true }),
    call: { id: 'tc-write-fail', name: 'write_file', arguments: { path: 'src/a.ts' } },
  });
  assert.equal(failed.outcome, 'fail');
  assert.deepEqual(failed.mutations.written, [], 'a failed write intent must not become mutation evidence');

  const passed = createContextEvidenceEnvelope({
    message: result('tc-write-pass', 'write_file', 'Wrote src/a.ts'),
    call: { id: 'tc-write-pass', name: 'write_file', arguments: { path: 'src/a.ts' } },
  });
  assert.equal(passed.outcome, 'pass');
  assert.deepEqual(passed.mutations.written, ['src/a.ts']);
}

function testSearchNoMatchIsNotExecutionFailure() {
  const zero = createContextEvidenceEnvelope({
    message: result('tc-grep-zero', 'bash', 'Command exited with code 1'),
    call: { id: 'tc-grep-zero', name: 'bash', arguments: { command: 'rg missing src' } },
  });
  assert.equal(zero.class, 'search');
  assert.equal(zero.outcome, 'pass');
  assert.equal(zero.zeroMatches, true);

  const failure = createContextEvidenceEnvelope({
    message: result('tc-grep-fail', 'bash', 'rg: src: permission denied\nCommand exited with code 2'),
    call: { id: 'tc-grep-fail', name: 'bash', arguments: { command: 'rg missing src' } },
  });
  assert.equal(failure.outcome, 'fail');
}

function testSmallOutputAndNoBenefitStayExact() {
  const messages = [
    assistant('tc-small', 'bash', { command: 'npm test' }),
    result('tc-small', 'bash', '1 test passed\nCommand exited with code 0'),
  ];
  const projection = projectToolEvidenceMessages(messages);
  assert.equal(projection.projected, false);
  assert.deepEqual(projection.messages, messages, 'small output must stay byte-for-byte represented by the original message object');
}

function testDiagnosticFingerprintDeduplication() {
  const output = [
    'Error: duplicate failure at src/x.ts:1',
    ...Array.from({ length: 100 }, () => 'Error: duplicate failure at src/x.ts:99'),
  ].join('\n');
  const envelope = createContextEvidenceEnvelope({
    message: result('tc-repeat', 'bash', output, { isError: true }),
    call: { id: 'tc-repeat', name: 'bash', arguments: { command: 'npm run build' } },
  });
  assert.equal(envelope.diagnostics.length, 1);
  assert.equal(envelope.diagnostics[0].count, 101);
}

function testStatusIsReadOnlyProjectionTelemetry() {
  const messages = [
    assistant('tc-status', 'bash', { command: 'npm run build' }),
    result('tc-status', 'bash', `${'noise\n'.repeat(2_000)}Build succeeded\nCommand exited with code 0`),
  ];
  const before = structuredClone(messages);
  const status = contextEvidenceStatus(messages);
  assert.equal(status.toolResultCount, 1);
  assert.equal(status.compressibleToolResultCount, 1);
  assert.ok(status.savedCharacters > 0);
  assert.deepEqual(messages, before, 'status must not mutate the host transcript');
}

testLargeFailureAdmissionAndRecovery();
testMutationRequiresSuccessfulResult();
testSearchNoMatchIsNotExecutionFailure();
testSmallOutputAndNoBenefitStayExact();
testDiagnosticFingerprintDeduplication();
testStatusIsReadOnlyProjectionTelemetry();
process.stdout.write('Context evidence selftest: PASS\n');
