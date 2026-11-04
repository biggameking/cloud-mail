#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  branchEndsInCompleteTurn,
  branchMessageItems,
  contextStatus,
  createContextBlock,
  planAutomaticCompression,
  projectContextMessages,
  resolveCompressionRange,
  validateContextBlock,
} from './devrules-lib/context-management/index.mjs';

// Regression coverage for automatic compression in goal-continuation sessions.
// Pi delivers DevRules goal continuations as hidden custom messages rather than
// user messages, so a goal session used to present one unbounded turn: turn
// detection failed, compressibleRanges stayed empty, and automatic compression
// could never reclaim the window. The compressor must treat the hidden
// continuation messages as user-turn boundaries, and critical pressure must
// admit an oversized oldest turn instead of deferring forever.

const EMERGENCY = 160_000;
const HUGE = 60_000;
const big = 'x'.repeat(HUGE);

function messageEntry(id, parentId, message) {
  return { type: 'message', id, parentId, timestamp: '2026-09-27T00:00:00.000Z', message };
}

function continuationEntry(id, parentId, sequence) {
  return {
    type: 'custom_message',
    customType: 'devrules-goal',
    id,
    parentId,
    timestamp: '2026-09-27T00:00:00.000Z',
    content: `[DEVRULES_GOAL_CONTINUATION goalId=goal-1 branchEpoch=0 sessionGeneration=1 sequence=${sequence} sessionId=session-1 leafId=leaf]\n\nContinue the active DevRules goal.`,
  };
}

function goalEntry(id, parentId) {
  // Non-message custom entry (goal progress event) must stay invisible to items.
  return { type: 'custom', customType: 'devrules-goal', id, parentId, data: { kind: 'progress_observed' } };
}

function workCycle(prefix, { withToolResult = true } = {}) {
  const callId = `call-${prefix}`;
  const entries = [
    messageEntry(`${prefix}-a1`, null, {
      role: 'assistant',
      content: [{ type: 'text', text: `${big} working on ${prefix}` }, { type: 'toolCall', id: callId, name: 'bash', arguments: { command: 'echo ok' } }],
    }),
  ];
  if (withToolResult) {
    entries.push(messageEntry(`${prefix}-t1`, `${prefix}-a1`, {
      role: 'toolResult', toolCallId: callId, content: [{ type: 'text', text: `${big} tool result ${prefix}` }],
    }));
  }
  entries.push(messageEntry(`${prefix}-a2`, entries.at(-1).id, {
    role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: `finished ${prefix} ${big}` }],
  }));
  return entries;
}

const entries = [
  messageEntry('u1', null, { role: 'user', content: 'long-running goal request with a very large opening turn' }),
  ...workCycle('c1'),
  continuationEntry('g2', 'c1-a2', 2),
  goalEntry('p2', 'g2'),
  ...workCycle('c2'),
  continuationEntry('g3', 'c2-a2', 3),
  ...workCycle('c3'),
];

// 1. Hidden goal continuations are user-turn boundaries; non-message goal
//    entries stay invisible.
const items = branchMessageItems(entries);
assert.equal(items.filter((item) => item.role === 'user').length, 3, 'initial prompt plus two continuation boundaries');
assert.equal(items.filter((item) => item.role === 'toolResult').length, 3, 'non-message goal entries are not items');
assert.ok(items.some((item) => item.text.includes('sequence=2')), 'continuation text participates in the index');
assert.deepEqual(
  items.map((item) => item.ref),
  branchMessageItems(entries).map((item) => item.ref),
  'synthetic boundary refs replay deterministically',
);

// 2. Turn completion detection now works across goal turns.
assert.equal(branchEndsInCompleteTurn(entries), true, 'a final assistant answer ends the turn');
assert.equal(
  branchEndsInCompleteTurn(entries.slice(0, entries.findIndex((entry) => entry.id === 'c1-t1') + 1)),
  false,
  'a pending tool call is not a complete turn',
);

// 3. The settled phase can now select complete goal turns.
const status = contextStatus(entries, [], { includeSettledTail: true, nudgeMessageCount: 24, nudgeCharacterCount: 48_000 });
assert.ok(status.compressibleRanges.length >= 2, `goal turns must be compressible (got ${status.compressibleRanges.length})`);
assert.equal(status.nativeCompactionCount, 0);

// 4. Critical pressure admits the oversized oldest turn instead of deferring.
const critical = planAutomaticCompression(status, items, { percent: 76 }, {}, {});
assert.equal(critical.triggered, true, 'critical pressure compresses instead of deferring');
assert.equal(critical.escalatedOversizedTurn, true, 'oversized emergency admission is reported');
assert.ok(critical.sourceMessageCount > 0, 'the oldest turn is selected');
assert.ok(critical.sourceCharacterCount > EMERGENCY, 'the selected turn exceeds the ordinary emergency bound');
assert.equal(critical.deferredReason, null);

// 5. Ordinary pressure admits the oversized oldest complete turn before the
//    critical window; the summarizer receives the raised, still-bounded source budget.
const relaxed = planAutomaticCompression(status, items, { percent: 60 }, {}, {});
assert.equal(relaxed.triggered, true);
assert.equal(relaxed.escalatedOversizedTurn, true);
assert.ok(relaxed.sourceMessageCount > 0);
assert.equal(relaxed.deferredReason, null);

// 6. The selected range preserves the complete-turn invariant and tool pairs.
const range = resolveCompressionRange(items, critical.startRef, critical.endRef, [], { allowSettledTail: true });
assert.ok(range.items.length > 0);
const block = createContextBlock({ sessionId: 'session-1', sourceItems: range.items, summary: 'Selected goal turns were summarized for continuation.', tier: 'T1' });
assert.deepEqual(validateContextBlock(block), []);
const realMessages = range.items.filter(({ ref }) => !ref.startsWith('ctx-msg-')).length;
assert.equal(realMessages, 0, 'all selected refs are message refs');

// 7. Projection hides only the real messages covered by the block; the hidden
//    continuation boundary has no projected message to hide.
const projected = projectContextMessages(entries.filter((entry) => entry.type === 'message').map((entry) => entry.message), [block]);
assert.equal(projected.projected, true);
assert.ok(projected.hiddenMessageCount > 0, `real messages are hidden (got ${projected.hiddenMessageCount})`);
assert.match(JSON.stringify(projected.messages.at(-1)), /finished c3/, 'the latest turn stays visible');

console.log('context-goal-turn-compression-selftest: ok');
