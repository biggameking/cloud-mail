// pi-turn-guard: anti-spin guard adapter for long-running Pi sessions.
//
// Root cause evidence (2026-10-02, Pi session 01a0e894 "自主大脑", 414MB):
// a never-settling turn (17h+, zero assistant text) blocks the followUp lane
// so resident ticks/checks can never re-enter; thinking=max plus whole-file
// re-reads flood context and trigger auto-compaction every 2-3 minutes
// (211 events), whose generic summaries force re-orientation re-reads — a
// closed loop with near-zero output while the session file grew ~1MB/min.
//
// Layers (thresholds in scripts/devrules-lib/guard/turn-guard.mjs):
//   1) compaction storm breaker -> steer a wrap-up directive; critical or
//      ineffective steering -> escalate once (custom entry + state file)
//   2) turn budget breaker (tool calls / minutes without assistant text)
//   3) re-read dedup: evict unchanged older duplicate read results from
//      model context via context_edit drafts (newest copy always kept)
//   4) steer discipline: cooldown + per-kind cap; never steer-spam
//
// Degradation is silent-safe: every integration failure falls back to plain
// observation. Disable with DEVRULES_TURN_GUARD=off.
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  alertPayload,
  createGuardState,
  evaluateCompactions,
  evaluateTurn,
  GUARD_DEFAULTS,
  observeAssistantText,
  observeCompaction,
  observeToolCall,
  pruneGuardState,
  readResultDigest,
  shouldSteer,
  wrapUpMessage,
} from '../scripts/devrules-lib/guard/turn-guard.mjs';

const GUARD_CUSTOM_TYPE = 'devrules-turn-guard';
const GUARD_ALERT_TYPE = 'devrules-turn-guard-alert';
const MAX_SCAN = 5000; // bound per-settle entry scanning

function envOptions(env = process.env) {
  const out = {};
  for (const key of Object.keys(GUARD_DEFAULTS)) {
    const envKey = `DEVRULES_GUARD_${key.replace(/[A-Z]/g, (m) => `_${m}`).toUpperCase()}`;
    const raw = env[envKey];
    if (raw !== undefined && raw !== '' && !Number.isNaN(Number(raw))) out[key] = Number(raw);
  }
  return out;
}

function dedupedWarn() {
  let last = '';
  return (error) => {
    const message = error?.message ?? String(error);
    if (message === last) return;
    last = message;
    console.error(`turn-guard: ${message}`);
  };
}

function contentText(message) {
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((c) => (typeof c?.text === 'string' ? c.text : '')).join('\n');
  }
  return '';
}

export default function registerTurnGuard(pi, options = {}) {
  if (process.env.DEVRULES_TURN_GUARD === 'off') return { enabled: false };
  const warn = options.warn ?? dedupedWarn();
  const now = options.now ?? Date.now;
  const alertDir = options.alertDir
    ?? path.join(process.env.HOME ?? '/home/olares', '.local', 'state', 'devrules', 'guard');
  const limits = { ...envOptions(), ...(options.limits ?? {}) };
  let state = createGuardState(now(), limits);
  let lastScanIndex = 0;
  const pendingReads = new Map(); // toolCallId -> path

  const makeState = () => createGuardState(now(), limits);

  const scanEntry = (entry) => {
    if (entry?.type === 'compaction') {
      const ts = entry.timestamp ? Date.parse(entry.timestamp) : now();
      observeCompaction(state, Number.isNaN(ts) ? now() : ts);
      return { evictTargetIds: [] };
    }
    if (entry?.type !== 'message') return { evictTargetIds: [] };
    const message = entry.message ?? {};
    const content = Array.isArray(message.content) ? message.content : [];
    if (message.role === 'assistant') {
      let sawText = false;
      for (const item of content) {
        if (item?.type === 'text' && item.text?.trim()) sawText = true;
        if (item?.type === 'toolCall' && item.name === 'read') {
          const p = item.arguments?.path ?? item.arguments?.file_path ?? '';
          if (p && item.id) pendingReads.set(item.id, String(p));
        }
      }
      if (sawText) observeAssistantText(state, now());
      return { evictTargetIds: [] };
    }
    if (message.role === 'toolResult' && message.toolName === 'read') {
      const p = pendingReads.get(message.toolCallId);
      pendingReads.delete(message.toolCallId);
      if (!p) return { evictTargetIds: [] };
      const digest = readResultDigest(contentText(message));
      return observeToolCall(state, { now: now(), tool: 'read', path: p, digest, targetId: entry.id ?? '' });
    }
    return { evictTargetIds: [] };
  };

  const scanNewEntries = (branch) => {
    const evict = [];
    const start = Math.max(lastScanIndex, Math.max(0, branch.length - MAX_SCAN));
    for (let i = start; i < branch.length; i++) {
      const res = scanEntry(branch[i]);
      evict.push(...res.evictTargetIds);
    }
    lastScanIndex = branch.length;
    return [...new Set(evict)];
  };

  const alertFile = async (ctx, payload) => {
    try {
      const file = await ctx.sessionManager.getSessionFile();
      if (!file) return;
      const dir = alertDir;
      await fs.mkdir(dir, { recursive: true });
      const name = `${path.basename(file).replace(/\.jsonl$/, '')}.guard.json`;
      await fs.writeFile(path.join(dir, name), JSON.stringify(payload, null, 2), 'utf8');
    } catch (error) {
      warn(error);
    }
  };

  pi.on('session_start', async () => {
    state = makeState();
    lastScanIndex = 0;
    pendingReads.clear();
    return {};
  });

  pi.on('agent_before_settle', async (event, ctx) => {
    try {
      pruneGuardState(state, now());
      const branch = ctx.sessionManager.getBranch();
      const evictTargetIds = scanNewEntries(branch);
      const compactions = evaluateCompactions(state, now());
      const turn = evaluateTurn(state, now());

      const entries = [];
      let contin = false;
      let wrapReason = '';
      if (compactions.verdict === 'critical') wrapReason = `过去 10 分钟发生 ${compactions.count} 次上下文压缩（压缩风暴临界）`;
      else if (compactions.verdict === 'warn') wrapReason = `过去 10 分钟发生 ${compactions.count} 次上下文压缩（压缩风暴）`;
      else if (turn.verdict === 'wrap-up') wrapReason = turn.reason;

      if (wrapReason) {
        const decision = shouldSteer(state, 'wrap-up', now());
        if (decision.steer) {
          try {
            await pi.sendMessage({ customType: GUARD_CUSTOM_TYPE, content: wrapUpMessage(wrapReason), display: false, details: { reason: wrapReason } }, { deliverAs: 'steer' });
            contin = true; // one next model request so the wrap-up is actually seen
          } catch (error) {
            warn(error);
          }
        } else if (decision.escalate) {
          const payload = alertPayload(state, now(), wrapReason);
          entries.push({ type: 'custom', customType: GUARD_ALERT_TYPE, data: payload });
          await alertFile(ctx, payload);
        }
      }

      const projected = new Set((event.contextEntries ?? []).map((e) => e?.id).filter(Boolean));
      for (const targetId of evictTargetIds) {
        if (projected.size === 0 || projected.has(targetId)) {
          entries.push({ type: 'context_edit', targetId, replacement: null });
        }
      }
      if (!entries.length && !contin) return {};
      return { entries, continue: contin };
    } catch (error) {
      warn(error);
      return {};
    }
  });

  return { enabled: true, state: () => state };
}
