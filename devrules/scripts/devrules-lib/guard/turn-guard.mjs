// Turn-guard: anti-spin state machine for long-running agent sessions.
//
// Root cause evidence (2026-10-02, Pi session 01a0e894 "自主大脑", 414MB):
//   - A single agent turn ran 17h+ with zero assistant text after 03:27 CST.
//     While a turn never settles, `deliverAs:'followUp'` keep-alive messages
//     can never deliver, so the resident loses every control surface.
//   - thinking=max plus whole-file re-reads flooded context and triggered
//     auto-compaction 14-24x/hour (211 events, gaps 0.7-7.8 min). Each
//     compaction keeps ~20k recent tokens plus a generic continuation
//     summary, which loses working detail and forces the model to re-orient
//     by re-reading the same files (same roadmap 150+ times) — a closed loop
//     with near-zero output while the session file grew ~1MB/min.
//
// This module is pure logic (injectable clock, no I/O) so the selftest can
// exercise every threshold deterministically. The pi-side adapter lives in
// hooks/pi-turn-guard.mjs.

import { createHash } from 'node:crypto';

export const GUARD_DEFAULTS = Object.freeze({
  // Layer 1: compaction storm breaker. Auto-compaction 14-24x/hour is the
  // signature of the re-read flood; healthy sessions stay far below this.
  compactionWarn: 3,
  compactionCritical: 6,
  compactionWindowMs: 10 * 60_000,
  // Layer 2: turn budget breaker. Settling the turn is the only way the
  // followUp lane (resident ticks, checks) can re-enter, so a turn with no
  // visible output must be forced to wrap up.
  turnToolBudget: 150,
  turnIdleMs: 45 * 60_000,
  // Layer 3: re-read dedup. Same path read >= rereadLimit times with an
  // unchanged content digest means pure re-orientation churn; the older
  // duplicate tool results are evictable from model context.
  rereadLimit: 3,
  readWindowMs: 2 * 60 * 60_000,
  readPathsMax: 200,
  readsPerPathMax: 6,
  // Layer 4: steer discipline. Steer at most once per cooldown per kind;
  // after maxSteersPerKind ineffective steers, escalate once and stop.
  steerCooldownMs: 10 * 60_000,
  maxSteersPerKind: 2,
});

export function createGuardState(now = Date.now(), options = {}) {
  return {
    options: { ...GUARD_DEFAULTS, ...options },
    startedAt: now,
    lastTextAt: null,
    toolCallsSinceText: 0,
    compactions: [],
    compactionsTotal: 0,
    reads: new Map(),
    steers: new Map(),
    escalated: false,
    escalatedAt: null,
  };
}

export function pruneGuardState(state, now = Date.now()) {
  const o = state.options;
  state.compactions = state.compactions.filter((c) => now - c.ts <= o.compactionWindowMs);
  for (const [p, list] of state.reads) {
    const kept = list.filter((r) => now - r.ts <= o.readWindowMs).slice(-o.readsPerPathMax);
    if (kept.length) state.reads.set(p, kept);
    else state.reads.delete(p);
  }
  while (state.reads.size > o.readPathsMax) {
    const oldest = state.reads.keys().next().value;
    state.reads.delete(oldest);
  }
  return state;
}

/** Record one auto-compaction. Returns 'ok' | 'warn' | 'critical'. */
export function observeCompaction(state, now = Date.now()) {
  state.compactionsTotal += 1;
  state.compactions.push({ ts: now });
  pruneGuardState(state, now);
  const n = state.compactions.length;
  if (n >= state.options.compactionCritical) return 'critical';
  if (n >= state.options.compactionWarn) return 'warn';
  return 'ok';
}

/** Record visible assistant text; resets the no-output turn counters. */
export function observeAssistantText(state, now = Date.now()) {
  state.lastTextAt = now;
  state.toolCallsSinceText = 0;
  return state;
}

/**
 * Record one tool call. For read calls with a content digest, returns
 * { evictTargetIds } listing older duplicate tool-result entry ids that may
 * be evicted from model context (newest copy always survives; a digest
 * change means the file changed and nothing is evictable).
 */
export function observeToolCall(state, { now = Date.now(), tool = '', path = '', digest = '', targetId = '' } = {}) {
  state.toolCallsSinceText += 1;
  pruneGuardState(state, now);
  const o = state.options;
  const evictTargetIds = [];
  if (tool === 'read' && path) {
    let list = state.reads.get(path) ?? [];
    if (digest) {
      const same = list.filter((r) => r.digest === digest);
      if (same.length + 1 >= o.rereadLimit) {
        for (const r of same) {
          if (r.targetId && !evictTargetIds.includes(r.targetId)) evictTargetIds.push(r.targetId);
        }
      }
    }
    list = [...list, { ts: now, digest, targetId }].slice(-o.readsPerPathMax);
    state.reads.set(path, list);
  }
  return { evictTargetIds };
}

/** Turn budget breaker: no visible output for too many calls or too long. */
export function evaluateTurn(state, now = Date.now()) {
  const o = state.options;
  if (state.toolCallsSinceText >= o.turnToolBudget) {
    return { verdict: 'wrap-up', reason: `已连续 ${state.toolCallsSinceText} 次工具调用没有输出任何正文` };
  }
  const since = now - (state.lastTextAt ?? state.startedAt);
  if (since >= o.turnIdleMs) {
    return { verdict: 'wrap-up', reason: `已约 ${Math.round(since / 60_000)} 分钟没有输出任何正文` };
  }
  return { verdict: 'none', reason: '' };
}

/** Compaction storm breaker evaluation over the rolling window. */
export function evaluateCompactions(state, now = Date.now()) {
  pruneGuardState(state, now);
  const n = state.compactions.length;
  if (n >= state.options.compactionCritical) return { verdict: 'critical', count: n };
  if (n >= state.options.compactionWarn) return { verdict: 'warn', count: n };
  return { verdict: 'ok', count: n };
}

/**
 * Steer discipline: one steer per kind per cooldown window; after
 * maxSteersPerKind lifetime steers of that kind, escalate exactly once and
 * then stop silently (escalation hands over to the resident/watchdog lane;
 * repeating it would spam every settle).
 */
export function shouldSteer(state, kind, now = Date.now()) {
  const o = state.options;
  const all = state.steers.get(kind) ?? [];
  if (all.some((ts) => now - ts <= o.steerCooldownMs)) {
    return { steer: false, escalate: false, reason: 'cooldown' };
  }
  if (all.length >= o.maxSteersPerKind) {
    if (state.escalated) return { steer: false, escalate: false, reason: 'steers-exhausted' };
    state.escalated = true;
    state.escalatedAt = now;
    return { steer: false, escalate: true, reason: 'steers-exhausted' };
  }
  state.steers.set(kind, [...all, now]);
  return { steer: true, escalate: false, reason: '' };
}

const WRAP_UP_HEADER = '【收尾令 turn-guard】';

export function wrapUpMessage(reason) {
  return [
    `${WRAP_UP_HEADER}检测到异常运行形态：${reason}。`,
    '立即执行：',
    '1) 停止新的只读侦察——不要再重读文件、目录、路线图或计划；',
    '2) 基于已掌握的信息输出四段式停点报告：背景 / 需求与原因 / 本轮实际做了什么（含证据：提交、测试、文件）/ 下一步（一个可验证的具体动作）；',
    '3) 报告输出后立即结束本回合，不再发起任何工具调用。',
    '回合结束后，保活 tick 与待投递的检查才能重新接管；收尾是交接，不是放弃。',
  ].join('\n');
}

/** Bounded, credential-free payload for escalation records. */
export function alertPayload(state, now = Date.now(), reason = '') {
  return {
    escalatedAt: new Date(now).toISOString(),
    reason,
    stats: {
      compactionsTotal: state.compactionsTotal,
      toolCallsSinceText: state.toolCallsSinceText,
      lastTextAt: state.lastTextAt ? new Date(state.lastTextAt).toISOString() : null,
      steers: Object.fromEntries([...state.steers].map(([k, v]) => [k, v.length])),
    },
  };
}

/** Cheap stability digest for a read result (head-biased, bounded work). */
export function readResultDigest(text = '') {
  const s = String(text);
  return createHash('sha1').update(s.slice(0, 16384)).update(s.slice(-2048)).digest('hex');
}
