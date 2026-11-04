import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { messageText } from './devrules-lib/context-management/contract.mjs';

// Exercise the actual TypeScript hook and its complete native dependency closure.
// Only Pi host registration and session ownership are represented by fixtures;
// neither the redactor nor the recovery/projection implementation is mocked.
// Run with Node's --experimental-strip-types on hosts which require that flag.
const root = fileURLToPath(new URL('../', import.meta.url));
const stage = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'evidence-recovery-hook-')));
after(() => fs.rm(stage, { recursive: true, force: true }));
await fs.mkdir(path.join(stage, 'context-management'));
for (const name of ['contract.mjs', 'evidence.mjs', 'evidence-classification.mjs', 'evidence-summary.mjs']) {
  await fs.copyFile(path.join(root, 'scripts/devrules-lib/context-management', name), path.join(stage, 'context-management', name));
}
await fs.copyFile(path.join(root, 'scripts/devrules-lib/retrospective-privacy.mjs'), path.join(stage, 'retrospective-privacy.mjs'));
await fs.copyFile(path.join(root, 'hooks/pi-context-evidence-extension.ts'), path.join(stage, 'pi-context-evidence-extension.ts'));
const extension = await import(pathToFileURL(path.join(stage, 'pi-context-evidence-extension.ts')).href);
function harness(mode = undefined) {
  const text = 'first\n'.repeat(1700) + 'ONLY_MIDDLE_EVIDENCE\n' + 'last\n'.repeat(1700) + 'FINAL_RECEIPT';
  const message = { role: 'toolResult', toolCallId: 'test-call', toolName: 'bash', content: [{ type: 'text', text }] };
  const messages = [{ role: 'assistant', content: [{ type: 'toolCall', id: 'test-call', name: 'bash', arguments: { command: 'synthetic-output-not-executed' } }] }, message];
  const entries = messages.map((message, index) => ({ type: 'message', id: `e${index}`, message }));
  const tools = new Map(), commands = new Map(), events = new Map(), editors = [], notices = [];
  const pi = { registerTool(t) { tools.set(t.name, t); }, registerCommand(name, command) { commands.set(name, command); }, on(name, handler) { events.set(name, handler); } };
  const ctx = { sessionManager: { getBranch: () => entries }, mode: 'print', hasUI: false,
    ui: { notify(text) { notices.push(text); }, async editor(title, text) { editors.push({ title, payload: JSON.parse(text) }); } } };
  const registration = extension.default(pi, mode === undefined ? {} : { mode });
  const tool = tools.get('devrules_context_evidence');
  const run = params => tool.execute('fixture-only', params, new AbortController().signal, undefined, ctx);
  return { message, messages, entries, ctx, tool, run, registration, events, commands, editors, notices };
}
test('actual registration exposes the bounded page fields without adding another tool', () => {
  const h = harness(); const properties = h.tool.parameters.properties;
  assert.equal(h.registration.mode, 'shadow'); assert.deepEqual(h.registration.toolNames, ['devrules_context_evidence']);
  assert.equal(h.tool.parameters.additionalProperties, false); assert.equal(properties.offset.type, 'integer');
  assert.equal(properties.offset.minimum, 0); assert.match(properties.expected_view_digest.pattern, /sha256/);
  assert.ok(h.tool.promptGuidelines.some(text => text.includes('nextOffset')));
});
test('actual tool reads all pages from the current host branch without altering messages', async () => {
  const h = harness(); const before = structuredClone(h.entries);
  const status = await h.run({}); const id = status.details.evidence[0].evidenceId;
  let p = (await h.run({ evidence_id: id, max_chars: 2000 })).details;
  let restored = p.recoveredText, count = 1;
  while (p.hasMore) {
    p = (await h.run({ evidence_id: id, max_chars: 2000, offset: p.nextOffset, expected_view_digest: p.viewDigest })).details;
    restored += p.recoveredText; count++;
    assert.ok(count < 100);
  }
  assert.equal(restored, messageText(h.message)); assert.match(restored, /ONLY_MIDDLE_EVIDENCE/);
  assert.deepEqual(h.entries, before); assert.equal(p.nextOffset, null);
});
test('tool refuses an offset without an evidence identity', async () => {
  await assert.rejects(harness().run({ offset: 0 }), /evidence_id/);
});
test('tool forwards digest and rejects a continuation without it', async () => {
  const h = harness(); const id = (await h.run({})).details.evidence[0].evidenceId;
  await assert.rejects(h.run({ evidence_id: id, offset: 1000 }), /digest/i);
  await assert.rejects(h.run({ evidence_id: id, offset: 1000, expected_view_digest: `sha256:${'a'.repeat(64)}` }), /changed|stale/i);
});
test('changed host evidence cannot be silently joined to old pages', async () => {
  const h = harness(); const id = (await h.run({})).details.evidence[0].evidenceId;
  const p = (await h.run({ evidence_id: id, max_chars: 1000 })).details;
  h.message.content[0].text += ' new';
  await assert.rejects(h.run({ evidence_id: id, offset: p.nextOffset, expected_view_digest: p.viewDigest }), /not found|changed/i);
});
test('actual slash-command recovery forwards page coordinates to native recovery', async () => {
  const h = harness(); h.ctx.mode = 'tui'; h.ctx.hasUI = true;
  const id = (await h.run({})).details.evidence[0].evidenceId;
  const command = h.commands.get('devrules-context-evidence');
  await command.handler(`recover ${id} 1000`, h.ctx);
  const p = h.editors[0].payload;
  await command.handler(`recover ${id} 2000 ${p.nextOffset} ${p.viewDigest}`, h.ctx);
  const q = h.editors[1].payload;
  assert.equal(q.offset, p.nextOffset); assert.equal(q.recoveredCharacters, 2000); assert.equal(q.viewDigest, p.viewDigest);
});
test('slash-command rejects extra arguments instead of ignoring a bad continuation', async () => {
  const h = harness(); const id = (await h.run({})).details.evidence[0].evidenceId;
  await assert.rejects(h.commands.get('devrules-context-evidence').handler(`recover ${id} 1000 0 digest extra`, h.ctx), /accepts/);
});
test('default shadow event performs real analysis but leaves provider messages untouched', async () => {
  const h = harness(); const before = structuredClone(h.messages);
  assert.equal(await h.events.get('context')({ messages: h.messages }), undefined);
  const status = (await h.run({})).details;
  assert.equal(status.mode, 'shadow'); assert.equal(status.lastProjection.replacedMessageCount, 1);
  assert.deepEqual(h.messages, before); assert.ok(!JSON.stringify(status.lastProjection).includes('ONLY_MIDDLE_EVIDENCE'));
});
test('off and active modes retain their separate native behavior', async () => {
  const off = harness('off'); assert.equal(await off.events.get('context')({ messages: off.messages }), undefined);
  assert.equal((await off.run({})).details.lastProjection, null);
  const active = harness('active'), before = structuredClone(active.messages);
  assert.ok((await active.events.get('context')({ messages: active.messages })).messages);
  assert.deepEqual(active.messages, before);
});
