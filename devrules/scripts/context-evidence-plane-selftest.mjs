#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  applyContextEvidenceRollout,
  buildContextContinuityCapsule,
  recoverContextEvidence,
  failOpenContextProjection,
  verifyContextCompactionTransaction,
} from './devrules-lib/context-management/index.mjs';

const stageIndex = process.argv.indexOf('--stage');
const selectedStage = stageIndex === -1 ? 'all' : process.argv[stageIndex + 1];
const supported = new Set(['all', 'stage1', 'privacy', 'continuity', 'transaction', 'rollout']);
if (!supported.has(selectedStage)) throw new Error(`unsupported stage: ${selectedStage}`);

const digest = (character) => `sha256:${character.repeat(64)}`;
const evidenceRef = {
  evidenceId: 'ctx-evidence-0123456789abcdef01234567',
  sourceDigest: digest('a'),
};

function assistant(id, name, args) {
  return { role: 'assistant', content: [{ type: 'toolCall', id, name, arguments: args }] };
}

function toolResult(id, name, text, details = {}) {
  return { role: 'toolResult', toolCallId: id, toolName: name, content: [{ type: 'text', text }], details };
}

function fixtureMessages() {
  const secret = `ghp_${'Z'.repeat(36)}`;
  return {
    secret,
    messages: [
      assistant('tool-1', 'bash', { command: 'npm test' }),
      toolResult('tool-1', 'bash', `${'test trace\n'.repeat(900)}${secret}\nError: suite failed\nCommand exited with code 2`, { exitCode: 2 }),
    ],
  };
}

function stage1AndPrivacy() {
  const { messages, secret } = fixtureMessages();
  const active = applyContextEvidenceRollout(messages, { mode: 'active' });
  assert.equal(active.projected, true);
  assert.equal(active.messages === messages, false);
  assert.equal(messages[1].content[0].text.includes(secret), true, 'raw host transcript remains owned by the host');
  assert.equal(JSON.stringify(active.messages).includes(secret), false);
  const compactText = active.messages[1].content[0].text;
  assert.match(compactText, /Outcome: fail/);
  const evidenceId = compactText.match(/ctx-evidence-[a-f0-9]{24}/)?.[0];
  assert.ok(evidenceId);
  const recovered = recoverContextEvidence(messages, evidenceId, { maxChars: 4_000 });
  assert.equal(recovered.recoveredText.includes(secret), false);
  assert.equal(recovered.truncated, true);
}

function rollout() {
  const { messages, secret } = fixtureMessages();
  const off = applyContextEvidenceRollout(messages, { mode: 'off' });
  assert.equal(off.messages, messages);
  assert.equal(off.telemetry, null);
  const shadow = applyContextEvidenceRollout(messages);
  assert.equal(shadow.mode, 'shadow');
  assert.equal(shadow.messages, messages);
  assert.equal(shadow.telemetry.replacedMessageCount, 1);
  assert.equal(JSON.stringify(shadow.telemetry).includes(secret), false);
  const active = applyContextEvidenceRollout(messages, { mode: 'active' });
  assert.equal(active.projected, true);
  assert.notEqual(active.messages, messages);
}

function continuity() {
  const input = {
    sourceDigest: digest('b'),
    goalRef: { goalId: 'goal-1', status: 'active', contractDigest: digest('c') },
    proofReceiptIds: ['proof-2', 'proof-1', 'proof-1'],
    contextEvidenceRefs: [evidenceRef, evidenceRef],
    contextRefs: ['context-block-1'],
    unresolvedDiagnosticFingerprints: ['diagnostic:abc'],
    anchors: ['file:scripts/example.mjs:1'],
    openLoopRefs: ['loop:verify'],
    nextActionRefs: ['action:run-tests'],
  };
  const first = buildContextContinuityCapsule(input);
  const second = buildContextContinuityCapsule(structuredClone(input));
  assert.deepEqual(first, second);
  assert.equal(first.complete, true);
  assert.deepEqual(first.proofReceiptIds, ['proof-1', 'proof-2']);
  assert.equal(first.contextEvidenceRefs.length, 1);
  assert.match(first.capsuleDigest, /^sha256:[a-f0-9]{64}$/);
  assert.throws(() => buildContextContinuityCapsule({ ...input, rawTranscript: 'forbidden' }), /cannot contain rawTranscript/);
  const incomplete = buildContextContinuityCapsule({ sourceDigest: digest('d') });
  assert.equal(incomplete.complete, false);
  assert.deepEqual(incomplete.missingCanonicalRefs, ['goalRef', 'contextRefs']);
}

function transaction() {
  const identity = { sessionId: 'session-1', leafId: 'entry-9', sourceDigest: digest('e') };
  const stale = verifyContextCompactionTransaction({
    sourceIdentity: identity,
    currentIdentity: { ...identity, leafId: 'entry-10' },
    summary: 'Tests passed.',
  });
  assert.equal(stale.commitEligible, false);
  assert.equal(stale.reason, 'stale-source-identity');

  const unsupported = verifyContextCompactionTransaction({
    sourceIdentity: identity,
    currentIdentity: identity,
    summary: 'Ordinary context remains.\nTests passed.\nGoal complete.',
  });
  assert.equal(unsupported.commitEligible, true);
  assert.equal(unsupported.summary.includes('Tests passed.'), false);
  assert.equal(unsupported.summary.includes('Goal complete.'), false);
  assert.equal(unsupported.reopenedClaimRefs.length, 2);

  const verified = verifyContextCompactionTransaction({
    sourceIdentity: identity,
    currentIdentity: identity,
    summary: 'Tests passed.',
    highRiskClaims: [{
      statement: 'Tests passed.',
      verification: { status: 'verified', receiptId: 'proof-tests', sourceDigest: identity.sourceDigest },
    }],
  });
  assert.equal(verified.summary, 'Tests passed.');
  assert.deepEqual(verified.verifiedClaimRefs, ['proof-tests']);

  const original = [{ role: 'toolResult', content: 'raw' }];
  const fallback = failOpenContextProjection(original, new TypeError('reducer failed'));
  assert.equal(fallback.messages, original);
  assert.equal(fallback.committed, false);
  assert.deepEqual(fallback.telemetry, { reducerFailures: 1, failOpenCount: 1, errorClass: 'TypeError' });
}

if (selectedStage === 'all' || selectedStage === 'continuity') continuity();
if (selectedStage === 'all' || selectedStage === 'transaction') transaction();
if (selectedStage === 'all' || selectedStage === 'stage1' || selectedStage === 'privacy') stage1AndPrivacy();
if (selectedStage === 'all' || selectedStage === 'rollout') rollout();

process.stdout.write(`Context evidence plane selftest (${selectedStage}): PASS\n`);
