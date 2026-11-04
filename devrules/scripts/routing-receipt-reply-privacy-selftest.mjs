#!/usr/bin/env node
// Routing receipts are internal bookkeeping. Every host context that shows a
// routing receipt must also tell the Agent to keep it out of user replies.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildContext } from '../hooks/codex-global-code-health-context.mjs';
import { ROUTING_REPLY_PRIVACY_NOTE } from '../hooks/fractal-routing-format.mjs';
import { renderRoutingContext, renderStickyContext } from '../hooks/pi-routing-extension-support.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const route = { id: 'code-change', target: 'devrules/workflows/code-change.md' };
const receipt = {
  mode: 'fractal', assessment: { status: 'matched' }, selectedNodes: [route], dependencyClosure: [],
  excludedCandidates: [], unresolvedDependencies: [], catalogBytesRead: 1,
};

async function test(name, fn) {
  try { await fn(); console.log(`ok - ${name}`); } catch (error) { console.error(`not ok - ${name}`); throw error; }
}

await test('the privacy note forbids receipts, route ids and read-sets in replies', () => {
  assert.equal(typeof ROUTING_REPLY_PRIVACY_NOTE, 'string');
  assert.match(ROUTING_REPLY_PRIVACY_NOTE, /user replies/i);
  assert.match(ROUTING_REPLY_PRIVACY_NOTE, /receipt/i);
});

await test('Codex routing context carries the note whenever it shows a route receipt', () => {
  const context = buildContext(repo, 'fix the failing parser test', { routes: [route], receipt });
  assert.match(context, /Route receipt:/);
  assert.ok(context.includes(ROUTING_REPLY_PRIVACY_NOTE), context);
});

await test('Codex context without routing signal stays unchanged', () => {
  const context = buildContext(repo, '', { routes: [], receipt: null });
  assert.ok(!context.includes(ROUTING_REPLY_PRIVACY_NOTE));
});

await test('Pi routing receipt context carries the note', () => {
  const context = renderRoutingContext({ routes: [route], receiptId: 'receipt-1', status: 'matched', requiredReads: [] });
  assert.ok(context.includes(ROUTING_REPLY_PRIVACY_NOTE), context);
});

await test('Pi sticky evidence receipts carry the note', () => {
  const context = renderStickyContext({ routes: [route], requiredReads: [route.target] });
  assert.ok(context.includes(ROUTING_REPLY_PRIVACY_NOTE), context);
});
