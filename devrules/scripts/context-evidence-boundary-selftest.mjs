import assert from 'node:assert/strict';
import { createContextEvidenceEnvelope, contextEvidenceOutcome, classifyContextEvidence, applyContextEvidenceRollout, projectToolEvidenceMessages, contextEvidenceStatus } from './devrules-lib/context-management/evidence.mjs';
const result = (text, extra = {}) => ({ role: 'toolResult', toolCallId: 'fixture', content: [{ type: 'text', text }], ...extra });
const call = { id: 'fixture', name: 'bash', arguments: { command: 'npm test' } };
for (const text of ['10 tests passed\n0 errors\nFAILED permission boundary', '0 errors; FAILED permission boundary', 'no failures in startup\n1 test failed']) {
  const envelope = createContextEvidenceEnvelope({ message: result(text), call });
  assert.equal(envelope.outcome, 'fail');
  assert(envelope.diagnostics.some(entry => /failed/i.test(entry.message)));
}
for (const text of ['10 tests passed; 0 failures', '10 tests passed; no errors', '10 tests passed; failures: 0']) {
  assert.equal(contextEvidenceOutcome(result(text), 'test').outcome, 'pass');
}
for (const text of ['FAILED permission boundary\nDiagnostic code: 0', 'FAILED permission boundary\ncode=0']) {
  const envelope = createContextEvidenceEnvelope({ message: result(text), call });
  assert.equal(envelope.outcome, 'fail'); assert.equal(envelope.exitCode, null);
}
for (const text of ['Command exited with code 2', 'Process exited with code 2', 'Exit code: 2']) {
  assert.equal(contextEvidenceOutcome(result(text), 'test').exitCode, 2);
}
for (const metadata of [{ exitCode: 0 }, { details: { exitCode: 0 } }, { exit_code: 0 }, { details: { exit_code: 0 } }]) {
  const state = contextEvidenceOutcome(result('fixture output mentions FAILED', metadata), 'test');
  assert.equal(state.exitCode, 0); assert.equal(state.outcome, 'pass', 'explicit process receipt remains authoritative');
}
for (const name of ['write_stdin', 'functions.write_stdin', 'read_thread_terminal']) {
  assert.equal(classifyContextEvidence({ name, arguments: {} }, 'Process running with session ID 42'), 'shell');
}
for (const [text, metadata] of [
  ['Process running with session ID 42', {}],
  ['3 tests passed\nScript running with cell ID 42', {}],
  ['3 tests passed', { status: 'running' }],
  ['3 tests passed', { details: { status: 'in_progress' } }],
  ['3 tests passed', { session_id: 42 }],
]) {
  const envelope = createContextEvidenceEnvelope({ message: result(text, metadata), call: { name: 'write_stdin', arguments: { session_id: 42 } } });
  assert.equal(envelope.outcome, 'unknown'); assert.deepEqual(envelope.mutations.written, []);
}
assert.equal(contextEvidenceOutcome(result('FAILED suite\nProcess running with session ID 42'), 'test').outcome, 'fail');
const messages = [result('synthetic output')]; const before = structuredClone(messages);
const options = { maxSummaryChars: 0 };
const projection = projectToolEvidenceMessages(messages, options);
assert.deepEqual(projection.messages, before); assert.equal(projection.reducerFailures, 1);
assert.equal(projection.originalCharacters, 'synthetic output'.length);
assert.equal(projection.projectedCharacters, projection.originalCharacters);
const active = applyContextEvidenceRollout(messages, { mode: 'active', admission: options });
assert.deepEqual(active.messages, before); assert.equal(active.telemetry.reducerFailures, 1); assert.equal(active.telemetry.failOpenCount, 1);
assert.equal(contextEvidenceStatus(messages, options).reducerFailures, 1);
assert.deepEqual(messages, before);
console.log('context evidence boundary selftest: PASS');
