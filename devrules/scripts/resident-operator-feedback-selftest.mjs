#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  deliverMissionFeedback,
  feedbackKey,
  pendingMissionFeedback,
  renderMissionFeedback,
} from './devrules-lib/resident/feedback.mjs';

const paths = { dataRoot: '/tmp/unused' };
const results = [
  { repo: 'alpha', status: 'completed', summary: '做了什么：完成一步。\n证据：diff --check 通过。' },
  { repo: 'beta', status: 'usage-limited', summary: '', reason: 'quota' },
];

// -- entries and digest ---------------------------------------------------------
{
  const pending = pendingMissionFeedback(results, {});
  assert.equal(pending.length, 2);
  assert.equal(pending[0].repo, 'alpha');
  assert.match(pending[0].line, /完成一步/);
  assert.match(renderMissionFeedback(pending, { now: new Date('2026-09-30T05:00:00Z') }), /alpha｜completed/);
}

// -- a delivered result is not delivered twice ----------------------------------
{
  const state = { feedback: {} };
  const calls = [];
  const notify = async ({ subject, body }) => { calls.push({ subject, body }); return { status: 'ok' }; };
  const first = await deliverMissionFeedback({ paths, state, results, notify });
  assert.equal(first.status, 'ok');
  assert.deepEqual(first.sent, ['alpha', 'beta']);
  assert.equal(calls.length, 1);
  const second = await deliverMissionFeedback({ paths, state, results, notify });
  assert.equal(second.status, 'none', 'an unchanged result is not resent');
  assert.equal(calls.length, 1);

  const changed = await deliverMissionFeedback({
    paths, state, notify,
    results: [{ ...results[0], summary: '做了什么：又推进了一步。' }, results[1]],
  });
  assert.deepEqual(changed.sent, ['alpha'], 'a changed summary is reported again');
  assert.equal(calls.length, 2);
}

// -- a failing lane records the failure and keeps the result pending ------------
{
  const state = { feedback: {} };
  const failing = async () => { throw new Error('hermes unreachable'); };
  const failed = await deliverMissionFeedback({ paths, state, results, notify: failing });
  assert.equal(failed.status, 'failed');
  assert.match(failed.reason, /unreachable/);
  assert.deepEqual(state.feedback, {}, 'nothing is marked delivered when the lane fails');
  const retryState = { feedback: {} };
  const retried = await deliverMissionFeedback({ paths, state: retryState, results, notify: async () => ({ status: 'ok' }) });
  assert.deepEqual(retried.sent, ['alpha', 'beta'], 'the next run retries the same results');
}

// -- an empty result set sends nothing ------------------------------------------
{
  const state = { feedback: {} };
  let called = 0;
  const none = await deliverMissionFeedback({ paths, state, results: [], notify: async () => { called += 1; return { status: 'ok' }; } });
  assert.equal(none.status, 'none');
  assert.equal(called, 0);
}

// -- key is stable for identical results and changes with the summary -----------
assert.equal(feedbackKey({ status: 'completed', fellBackTo: '', line: 'x' }), feedbackKey({ status: 'completed', fellBackTo: '', line: 'x' }));
assert.notEqual(feedbackKey({ status: 'completed', fellBackTo: '', line: 'x' }), feedbackKey({ status: 'completed', fellBackTo: '', line: 'y' }));

console.log('resident-operator-feedback-selftest: pass');
