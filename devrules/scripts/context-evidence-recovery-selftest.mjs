import test from 'node:test';
import assert from 'node:assert/strict';
import { createContextEvidenceEnvelope, recoverContextEvidence, applyContextEvidenceRollout, projectToolEvidenceMessages } from './devrules-lib/context-management/evidence.mjs';
import { messageText } from './devrules-lib/context-management/contract.mjs';
import { redactRetrospectiveText, assertNoKnownSecrets } from './devrules-lib/retrospective-privacy.mjs';

// Synthetic session data only; use the complete native evidence/contract/privacy
// implementation. No model, file tool, private conversation or runtime mutation.
function fixture(text, extra = {}) {
  const call = { id: 'fixture-call', name: 'bash', arguments: { command: 'synthetic-output-not-executed' } };
  const message = { role: 'toolResult', toolCallId: call.id, toolName: call.name,
    content: [{ type: 'text', text }], ...extra };
  const messages = [{ role: 'assistant', content: [{ type: 'toolCall', ...call }] }, message];
  const evidenceId = createContextEvidenceEnvelope({ message, call, index: 1 }).evidenceId;
  return { messages, message, evidenceId, read: options => recoverContextEvidence(messages, evidenceId, options) };
}
function allPages(f, maxChars = 1000) {
  let page = f.read({ maxChars });
  const pages = [page];
  while (page.hasMore) {
    assert.ok(Number.isSafeInteger(page.nextOffset) && page.nextOffset > page.offset);
    assert.ok(pages.length < 200, 'bounded fixture must make progress');
    page = f.read({ maxChars, offset: page.nextOffset, expectedViewDigest: page.viewDigest });
    pages.push(page);
  }
  return { text: pages.map(p => p.recoveredText).join(''), pages };
}

test('long output middle and final receipt are reachable without rerunning a tool', () => {
  const text = 'before\n'.repeat(1500) + 'MIDDLE_UNIQUE_EVIDENCE\n' + 'after\n'.repeat(1500) + 'UNKNOWN_WRITE_RECEIPT';
  const f = fixture(text); const before = structuredClone(f.messages);
  const { text: recovered, pages } = allPages(f, 2000);
  assert.equal(recovered, messageText(f.message)); assert.ok(pages.length > 2);
  assert.deepEqual(f.messages, before); assert.ok(!recovered.includes('middle raw evidence omitted'));
});
test('single-line content above 48000 characters is not silently clipped per line', () => {
  const f = fixture('A'.repeat(25000) + 'MIDDLE_MARKER' + 'B'.repeat(26000) + 'TAIL_MARKER');
  assert.equal(allPages(f, 12000).text, messageText(f.message));
});
test('first page supplies digest and bounded monotonic next offset', () => {
  const f = fixture('0123456789'.repeat(900)); const p = f.read({ maxChars: 1250 });
  assert.equal(p.offset, 0); assert.equal(p.nextOffset, 1250); assert.equal(p.recoveredCharacters, 1250);
  assert.equal(p.viewCharacters, messageText(f.message).length); assert.equal(p.hasMore, true);
  assert.match(p.viewDigest, /^sha256:[a-f0-9]{64}$/); assert.equal(p.offsetUnit, 'utf16-code-unit');
});
test('unpaginated caller receives first page rather than an unaddressable head-tail fragment', () => {
  const f = fixture('Z'.repeat(30000)); const p = f.read();
  assert.equal(p.recoveredCharacters, 24000); assert.equal(p.nextOffset, 24000); assert.equal(p.truncated, true);
});
test('short redacted result is not mislabeled as page truncation', () => {
  const f = fixture(`known token sk-${'a'.repeat(40)} end`); const p = f.read();
  assert.equal(p.hasMore, false); assert.equal(p.nextOffset, null); assert.equal(p.truncated, false);
  assert.equal(p.redacted, true); assert.ok(p.sourceCharacters > p.recoveredCharacters);
});
test('formatting and Unicode survive recovery outside redacted spans', () => {
  const f = fixture('line one\n  indented\n\t中文 Δ 😀\nline four');
  assert.equal(f.read().recoveredText, messageText(f.message));
});
test('end offset returns an empty final page without restarting', () => {
  const f = fixture('A'.repeat(1300)); const first = f.read({ maxChars: 1000 });
  const end = f.read({ offset: first.viewCharacters, expectedViewDigest: first.viewDigest });
  assert.equal(end.recoveredText, ''); assert.equal(end.hasMore, false); assert.equal(end.nextOffset, null);
});
for (const value of [-1, 0.5, NaN, Infinity, '10', null, Number.MAX_SAFE_INTEGER + 1]) {
  test(`invalid offset ${String(value)} is rejected`, () => {
    assert.throws(() => fixture('A'.repeat(2000)).read({ offset: value }), /offset/i);
  });
}
test('nonzero offset requires the returned view digest', () => {
  assert.throws(() => fixture('A'.repeat(2000)).read({ offset: 1000 }), /digest/i);
});
test('out-of-view offsets are rejected, not clamped or wrapped', () => {
  const f = fixture('tiny'); const p = f.read();
  assert.throws(() => f.read({ offset: p.viewCharacters + 1, expectedViewDigest: p.viewDigest }), /offset/i);
});
for (const value of ['', 'sha256:short', 3, null]) {
  test(`invalid supplied digest ${JSON.stringify(value)} is rejected`, () => {
    assert.throws(() => fixture('tiny').read({ expectedViewDigest: value }), /digest/i);
  });
}
test('old evidence ID cannot read changed message text', () => {
  const f = fixture('A'.repeat(3000)); const p = f.read({ maxChars: 1000 });
  f.message.content[0].text += 'changed';
  assert.throws(() => f.read({ offset: p.nextOffset, expectedViewDigest: p.viewDigest }), /not found|changed|stale/i);
});
test('observed outcome change invalidates a continuation even if message text is unchanged', () => {
  const f = fixture('A'.repeat(3000), { details: { exitCode: 0 } }); const p = f.read({ maxChars: 1000 });
  f.message.details.exitCode = 2;
  assert.throws(() => f.read({ offset: p.nextOffset, expectedViewDigest: p.viewDigest }), /changed|stale/i);
});
test('changing page size does not change view identity', () => {
  const f = fixture('A'.repeat(5000)); const p = f.read({ maxChars: 1000 });
  const q = f.read({ maxChars: 2000, offset: p.nextOffset, expectedViewDigest: p.viewDigest });
  assert.equal(p.viewDigest, q.viewDigest); assert.equal(q.offset, 1000); assert.equal(q.nextOffset, 3000);
});
test('wrong view digest never falls back to other evidence or an unbound page', () => {
  const f = fixture('A'.repeat(3000));
  assert.throws(() => f.read({ offset: 1000, expectedViewDigest: `sha256:${'0'.repeat(64)}` }), /changed|stale/i);
});
test('a token crossing the legacy tail cut cannot leak its suffix', () => {
  const body = 'TokenSegment'.repeat(100);
  const f = fixture('intro\n'.repeat(1200) + `sk-${body}\n` + 'tail\n'.repeat(10));
  const { text } = allPages(f, 1000);
  assert.ok(!text.includes('TokenSegment')); assert.deepEqual(assertNoKnownSecrets(text), []);
});
test('multiline PEM body is redacted as a whole before paging', () => {
  const f = fixture('public start\n-----BEGIN PRIVATE KEY-----\nSYNTHETIC_KEY_BODY_NOT_FOR_OUTPUT\n-----END PRIVATE KEY-----\npublic end');
  const p = f.read(); assert.ok(!p.recoveredText.includes('SYNTHETIC_KEY_BODY'));
  assert.match(p.recoveredText, /public start/); assert.match(p.recoveredText, /public end/);
});
test('multiline authorization value cannot bypass line-by-line redaction', () => {
  const f = fixture('public\nBearer\nAUTHENTICATIONPAYLOADFORTESTONLY\npublic end');
  assert.ok(!f.read().recoveredText.includes('AUTHENTICATIONPAYLOADFORTESTONLY'));
});
test('all pages concatenate exactly to the complete redacted view', () => {
  const f = fixture(('line\n  contact person@example.test\n' + ` sk-${'a'.repeat(20)}\n`).repeat(100));
  const expected = redactRetrospectiveText(messageText(f.message), { maxChars: Number.MAX_SAFE_INTEGER, preserveWhitespace: true }).text;
  assert.equal(allPages(f).text, expected);
});
test('page end never divides a valid surrogate pair', () => {
  const prefixLength = '[tool-result:bash]\n'.length;
  const f = fixture('A'.repeat(999 - prefixLength) + '😀' + 'B'.repeat(1000));
  const first = f.read({ maxChars: 1000 });
  assert.equal(first.nextOffset, 999); assert.equal(first.recoveredText.isWellFormed(), true);
  assert.equal(allPages(f).text, messageText(f.message));
  assert.throws(() => f.read({ offset: 1000, expectedViewDigest: first.viewDigest }), /offset/i);
});
test('existing character budget limits remain bounded', () => {
  const f = fixture('x'.repeat(60000));
  assert.ok(f.read({ maxChars: 100000 }).recoveredCharacters <= 48000);
  assert.equal(f.read({ maxChars: 1 }).recoveredCharacters, 1000);
});
test('unknown ID or lost original source does not recover a projected substitute', () => {
  const f = fixture('progress\n'.repeat(2000) + 'Error: failed');
  assert.throws(() => recoverContextEvidence(f.messages, `ctx-evidence-${'0'.repeat(24)}`), /not found/);
  const projection = projectToolEvidenceMessages(f.messages);
  assert.equal(projection.projected, true);
  assert.throws(() => recoverContextEvidence(projection.messages, f.evidenceId), /not found/);
});
test('native shadow mode retains the exact original messages before and after recovery', () => {
  const f = fixture('progress\n'.repeat(2000) + 'Error: synthetic failure'); const before = structuredClone(f.messages);
  const shadow = applyContextEvidenceRollout(f.messages);
  assert.equal(shadow.mode, 'shadow'); assert.equal(shadow.messages, f.messages); assert.equal(shadow.projected, false);
  assert.equal(shadow.telemetry.replacedMessageCount, 1);
  allPages(f); assert.deepEqual(f.messages, before); assert.equal(shadow.messages[1], f.message);
});
test('off rollout stays off and active projection does not rewrite host source', () => {
  const f = fixture('progress\n'.repeat(1500) + 'Error: synthetic failure'); const before = structuredClone(f.messages);
  assert.equal(applyContextEvidenceRollout(f.messages, { mode: 'off' }).messages, f.messages);
  const active = applyContextEvidenceRollout(f.messages, { mode: 'active' }); assert.equal(active.projected, true);
  assert.deepEqual(f.messages, before); assert.equal(allPages(f).text, messageText(f.message));
});
test('privacy default remains compact while the optional recovery view preserves layout', () => {
  const raw = 'a\n  b\t c';
  assert.equal(redactRetrospectiveText(raw).text, 'a b c');
  assert.equal(redactRetrospectiveText(raw, { preserveWhitespace: true }).text, raw);
});

test('multiline protected body is absent from the whole recovery payload, including summary', () => {
  const f = fixture('public start\n-----BEGIN PRIVATE KEY-----\nSYNTHETIC_KEY_BODY_NOT_FOR_OUTPUT\n-----END PRIVATE KEY-----\npublic end');
  assert.ok(!JSON.stringify(f.read()).includes('SYNTHETIC_KEY_BODY_NOT_FOR_OUTPUT'));
});
test('native projection summaries cannot expose a multiline protected body', () => {
  const f = fixture('noise\n'.repeat(1500) + '-----BEGIN PRIVATE KEY-----\nSYNTHETIC_KEY_BODY_NOT_FOR_OUTPUT\n-----END PRIVATE KEY-----\nError: synthetic failure');
  const projected = projectToolEvidenceMessages(f.messages);
  assert.equal(projected.projected, true);
  assert.ok(!JSON.stringify(projected.messages).includes('SYNTHETIC_KEY_BODY_NOT_FOR_OUTPUT'));
  assert.ok(!JSON.stringify(projected.evidence).includes('SYNTHETIC_KEY_BODY_NOT_FOR_OUTPUT'));
});

test('ambiguous duplicate evidence records are not silently resolved to the first', () => {
  const f = fixture('same text', { details: { exitCode: 0 } });
  f.messages.push({ ...structuredClone(f.message), details: { exitCode: 2 } });
  assert.throws(() => f.read(), /ambiguous|duplicate/i);
});
test('unrelated invalid envelope does not hide the requested valid source', () => {
  const f = fixture('wanted public text');
  f.messages.unshift({ role: 'toolResult', toolCallId: `sk-${'x'.repeat(24)}`, toolName: 'bash', content: 'unrelated synthetic metadata' });
  assert.match(f.read().recoveredText, /wanted public text/);
});
