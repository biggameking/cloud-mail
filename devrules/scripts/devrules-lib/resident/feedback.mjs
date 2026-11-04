import { createHash } from 'node:crypto';

import { notifyViaAgent } from './agents.mjs';

// Mission results are reported back once: a repository whose status and first
// summary line are unchanged since the last report is not sent again, so a
// repeated no-op run never turns into notification noise.
export function missionFeedbackEntries(results) {
  return (results || [])
    .filter((item) => item && item.repo)
    .map((item) => ({
      repo: String(item.repo),
      status: String(item.status || 'unknown'),
      fellBackTo: String(item.fellBackTo || ''),
      line: String(item.summary || item.reason || '').split('\n').map((value) => value.trim()).find(Boolean) || '',
    }));
}

export function feedbackKey(entry) {
  return createHash('sha256').update(JSON.stringify([entry.status, entry.fellBackTo, entry.line])).digest('hex').slice(0, 16);
}

export function pendingMissionFeedback(results, previous = {}) {
  const pending = [];
  for (const entry of missionFeedbackEntries(results)) {
    const key = feedbackKey(entry);
    if (previous[entry.repo]?.key === key) continue;
    pending.push({ ...entry, key });
  }
  return pending;
}

export function renderMissionFeedback(pending, { now = new Date() } = {}) {
  const lines = [`推进结果 ${new Date(now).toISOString().slice(0, 16)}`, ''];
  for (const entry of pending) {
    lines.push(`- ${entry.repo}｜${entry.status}${entry.fellBackTo ? `（回退到 ${entry.fellBackTo}）` : ''}`);
    if (entry.line) lines.push(`  ${entry.line.slice(0, 200)}`);
  }
  return lines.join('\n');
}

// Delivery never throws: a failing notification lane is recorded and retried on
// the next run instead of breaking the tick or losing the result.
export async function deliverMissionFeedback({ paths, state, results, notify = notifyViaAgent, now = new Date(), save } = {}) {
  const pending = pendingMissionFeedback(results, state?.feedback || {});
  if (pending.length === 0) return { status: 'none', sent: [], body: '' };
  const body = renderMissionFeedback(pending, { now });
  const result = await Promise.resolve()
    .then(() => notify({ paths, subject: `devrules 推进结果 ${new Date(now).toISOString().slice(0, 10)}`, body, now }))
    .catch((error) => ({ status: 'failed', reason: error instanceof Error ? error.message : String(error) }));
  if (result?.status === 'ok') {
    // A caller with a shared state file passes `save` so the delivery marks are
    // merged into the current on-disk state instead of overwriting it.
    if (typeof save === 'function') {
      await save(pending);
    } else if (state) {
      const feedback = { ...(state.feedback || {}) };
      for (const entry of pending) feedback[entry.repo] = { key: entry.key, at: new Date(now).toISOString() };
      state.feedback = feedback;
    }
  }
  return { status: result?.status || 'unknown', reason: result?.reason || '', sent: pending.map((entry) => entry.repo), body };
}
