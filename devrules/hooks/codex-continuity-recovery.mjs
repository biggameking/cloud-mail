import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { scopeRoutingPrompt } from './prompt-routing-scope.mjs';
import { codexNativeGoalIntent } from './codex-native-goal-context.mjs';
import { classifyWorkflowLivenessSignal, sha } from './workflow-liveness-contract.mjs';
import { isAdvisoryContinuation } from './workflow-liveness-core.mjs';

const RESUME = /^(?:请)?(?:现在回到原任务[，,、 ]*)?(?:(?:继续|接着|推进)|(?:continue|keep going|resume)\b)/iu;
const AMENDMENT = /^(?:请)?(?:修改|调整|补充)(?:当前|原|这个)?(?:验收|要求|计划|任务)|^(?:please )?(?:amend|change|update) (?:the )?(?:acceptance|requirements|plan|task)/iu;
const STATUS = /^(?:现在)?(?:进展|进度|状态|做到哪)|^(?:status|how.*progress)/iu;
const PAUSE = /^(?:请)?(?:暂停|停止|停下|先别继续|取消)|^\s*\/goal\s+(?:pause|clear)\s*$|^(?:pause|stop|cancel)\b/iu;
const PHASE_ONLY = /(?:只|仅)(?:完成|做|推进|执行)[^。！？\n]{0,28}(?:阶段|\bR\d+)|\bonly (?:this|the current|phase)\b|\bstop after (?:this |the )?phase\b/iu;
const CROSS_PHASE = /(?:完整|全部|整个|长期|长线|多阶段)[^。！？\n]{0,70}(?:规划|计划|任务|产品|推进)|(?:阶段|目标)[^。！？\n]{0,40}(?:完成|结束)[^。！？\n]{0,60}(?:下个阶段|下一阶段|继续|不能停)|\b(?:whole|entire|all|full|multi.phase|long.horizon)\b[^.!?\n]{0,90}\b(?:plan|project|phases|product|task)\b/iu;
const HOST_GOAL = /^\s*<codex_internal_context\b[^>]*\bsource=["']goal["']/iu;
const HOST_LIMIT = /budget_limited|usage_limited|reached its (?:token |time )?budget|do not start new substantive work|goal (?:is|was).*paused/iu;
// Host scaffolding, hook feedback and other-task deliveries are role=user rows
// in the transcript, but they are not direct-user scope.
const SCAFFOLDING = /^\s*<(?:recommended_plugins|environment_context|codex_delegation|codex_task_communication|devrules-continuation|hook_prompt|codex_internal_context|in-app-browser-context|turn_aborted|subagent_notification|app-context|user_instructions)\b|# AGENTS\.md instructions|<environment_context>/u;
// "先分析，不要实施" is a scope limit even when the classifier sees an issue to fix.
const NO_IMPLEMENT = /(?:不要|不用|先别|别|暂不|无需|不必)(?:急于)?(?:实施|实现|修改|改动|动手|执行|改代码|写代码)|\b(?:do not|don't|without)\s+(?:implement|implementing|changing|modifying|editing|change|modify|edit)\b/iu;
const ANNOTATION_REQUEST = /# Response annotations:|<response-annotations>/u;
const ANNOTATION_DIRECTIVE = /:codex-annotation\{/u;
// Long Goals produce multi-gigabyte transcripts. Recovery reads the head for
// identity and a bounded tail; a compaction inside the tail carries the
// retained user history, so the window never needs the whole file.
export const RECOVERY_TAIL_BYTES = 64 * 1024 * 1024;
const HEAD_BYTES = 4 * 1024 * 1024;
const LINE_LIMIT = 2 * 1024 * 1024;
const ROW_HEAD = 600;

export function codexHostGoalLimit(prompt) { return HOST_GOAL.test(String(prompt)) && HOST_LIMIT.test(String(prompt)); }

// The Stop/tool lanes cannot depend on UserPromptSubmit for native Goal turns.
// Inspect only the exact host-provided current transcript, and verify both its
// session header and latest turn context before using its trigger classification.
export async function codexGoalFuseTrigger(payload, repo) {
  const unknown = { kind: 'unknown' };
  if (!payload.session_id || !payload.turn_id || !payload.transcript_path) return unknown;
  const info = await fsp.lstat(payload.transcript_path).catch(() => null);
  if (!info?.isFile() || info.isSymbolicLink()) return unknown;
  const meta = await readHeadRow(payload.transcript_path).catch(() => null);
  if (meta?.type !== 'session_meta' || meta.payload?.id !== payload.session_id
    || path.resolve(meta.payload?.cwd || '') !== path.resolve(repo)) return unknown;
  return codexCurrentTurnTrigger(payload.transcript_path, { maxBytes: RECOVERY_TAIL_BYTES,
    turnBinding: { turnId: payload.turn_id, repo } });
}
export function codexPhaseOnlyIntent(prompt) { return PHASE_ONLY.test(String(prompt)); }
export function codexResumeIntent(prompt) { return RESUME.test(String(prompt).trim()); }
export function codexAmendmentIntent(prompt) { return AMENDMENT.test(String(prompt).trim()); }
// Inside a standing initiative only these narrow its authority; questions,
// comments, annotations and inserted bounded requests are handled in-line.
export function codexScopeLimitIntent(prompt, classified = classifyWorkflowLivenessSignal(prompt)) {
  const text = String(prompt || '');
  return PAUSE.test(text) || NO_IMPLEMENT.test(text) || PHASE_ONLY.test(text)
    || (['read-only-request', 'review-before-implementation'].includes(classified.reason) && !STATUS.test(text));
}
export function codexCrossPhaseIntent(prompt) {
  const unquoted = String(prompt).replace(/```[\s\S]*?```|`[^`]*`|“[^”]*”|‘[^’]*’|"[^"\n]*"/gu, '');
  const active = scopeRoutingPrompt(unquoted).activePrompt;
  return !PHASE_ONLY.test(String(prompt)) && CROSS_PHASE.test(active);
}

function messageText(value) {
  if (value.type !== 'message' || value.role !== 'user') return '';
  return (Array.isArray(value.content) ? value.content : []).filter((part) => ['input_text', 'text'].includes(part.type))
    .map((part) => part.text || '').join('\n').trim();
}

async function readHeadRow(file) {
  const handle = await fsp.open(file, 'r');
  try {
    // Session metadata is normally one small row. Do not read four MiB on
    // every tool call; grow only for an unusually large bounded header.
    let bytes = Buffer.alloc(0);
    while (bytes.length < HEAD_BYTES) {
      const buffer = Buffer.alloc(Math.min(8192, HEAD_BYTES - bytes.length));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, bytes.length);
      bytes = Buffer.concat([bytes, buffer.subarray(0, bytesRead)]);
      const newline = bytes.indexOf(10);
      if (newline !== -1) {
        try { return JSON.parse(bytes.subarray(0, newline).toString('utf8')); } catch { return null; }
      }
      if (!bytesRead) return null;
    }
    return null;
  } finally { await handle.close(); }
}

// Observe only the bytes appended after this exact session's last continuation.
// A tool call is an attempted action, never proof of productive work or success.
// Missing, replaced, truncated, oversized or malformed input remains unknown.
export async function observeCodexContinuationAction(payload, repo, previous = null) {
  const unknown = { status: 'unknown', checkpoint: null };
  const file = payload.transcript_path;
  if (typeof file !== 'string' || !path.isAbsolute(file) || !payload.session_id) return unknown;
  let handle;
  try {
    const entry = await fsp.lstat(file);
    if (!entry.isFile() || entry.isSymbolicLink()) return unknown;
    handle = await fsp.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const info = await handle.stat();
    if (!info.isFile() || !info.size || entry.dev !== info.dev || entry.ino !== info.ino) return unknown;
    const head = Buffer.alloc(Math.min(HEAD_BYTES, info.size));
    const read = await handle.read(head, 0, head.length, 0);
    const newline = head.subarray(0, read.bytesRead).indexOf(10);
    if (newline < 0) return unknown;
    const meta = JSON.parse(head.subarray(0, newline).toString('utf8'));
    if (meta.type !== 'session_meta' || meta.payload?.id !== payload.session_id
      || path.resolve(meta.payload?.cwd || '') !== path.resolve(repo)) return unknown;
    const last = Buffer.alloc(1);
    await handle.read(last, 0, 1, info.size - 1);
    if (last[0] !== 10) return unknown;
    const checkpoint = { fileRef: `sha256:${sha([path.resolve(file), info.dev, info.ino])}`, byteOffset: info.size };
    if (!previous || previous.fileRef !== checkpoint.fileRef || previous.byteOffset > info.size
      || info.size - previous.byteOffset > LINE_LIMIT) return { ...unknown, checkpoint };
    const tail = Buffer.alloc(info.size - previous.byteOffset);
    const appended = await handle.read(tail, 0, tail.length, previous.byteOffset);
    if (appended.bytesRead !== tail.length) return { ...unknown, checkpoint };
    let attempted = false;
    for (const line of tail.toString('utf8').split('\n').filter(Boolean)) {
      const row = JSON.parse(line);
      if (row.type === 'response_item' && ['function_call', 'custom_tool_call'].includes(row.payload?.type)) attempted = true;
    }
    return { status: attempted ? 'attempted' : 'none', checkpoint };
  } catch { return unknown; }
  finally { if (handle) await handle.close(); }
}

// Classify one transcript row from its prefix so oversized tool output is
// skipped without parsing. Returns null for rows recovery never needs.
function rowKind(line) {
  const head = line.slice(0, ROW_HEAD);
  const type = head.match(/"type"\s*:\s*"(session_meta|turn_context|response_item|compacted|event_msg)"/u)?.[1];
  if (type === 'response_item') return /"role"\s*:\s*"user"/u.test(head) ? type : null;
  if (type === 'event_msg') return /"type"\s*:\s*"task_complete"/u.test(head) ? type : null;
  return type || null;
}

// Upgrade recovery reads only the exact host-provided transcript, once when
// admission/rebinding is necessary. No conversation text is persisted or emitted.
export async function recoverCodexContinuity(payload, repo) {
  const no = (reason) => ({ eligible: false, reason });
  if (!payload.transcript_path || !payload.session_id || !payload.turn_id) return no('missing-host-identity');
  const info = await fsp.lstat(payload.transcript_path).catch(() => null);
  if (!info?.isFile() || info.isSymbolicLink()) return no('transcript-unavailable-or-out-of-bounds');
  const meta = await readHeadRow(payload.transcript_path).catch(() => null);
  const identity = meta?.type === 'session_meta' && meta.payload?.id === payload.session_id
    && path.resolve(meta.payload?.cwd || '') === path.resolve(repo);
  const start = Math.max(0, info.size - RECOVERY_TAIL_BYTES);
  let turn = false; let anchor = false; let active = false; let compacted = start === 0;
  let crossPhase = false; let authority = ''; let hostLimited = false; let nativeGoalAuthorized = false; let latestUserMessageRef = '';
  const consider = (prompt) => {
    if (!prompt) return;
    if (HOST_GOAL.test(prompt)) { if (HOST_LIMIT.test(prompt)) hostLimited = true; return; }
    if (SCAFFOLDING.test(prompt)) return;
    latestUserMessageRef = `sha256:${sha(prompt.trim())}`;
    if (PAUSE.test(prompt)) { active = false; return; }
    const classified = classifyWorkflowLivenessSignal(prompt);
    const native = codexNativeGoalIntent(prompt) === 'create';
    if (PHASE_ONLY.test(prompt)) crossPhase = false;
    else if (codexCrossPhaseIntent(prompt)) crossPhase = true;
    if (native || (classified.eligible && (codexCrossPhaseIntent(prompt)
      || classified.reason === 'explicit-terminal-executable-workflow'))) {
      anchor = true; active = true; hostLimited = false; authority = prompt;
      nativeGoalAuthorized = native || (nativeGoalAuthorized && RESUME.test(prompt));
    }
    else if (NO_IMPLEMENT.test(prompt) || (['read-only-request', 'review-before-implementation'].includes(classified.reason) && !STATUS.test(prompt))) { active = false; }
    else if (anchor && (RESUME.test(prompt) || AMENDMENT.test(prompt))) { active = true; hostLimited = false; authority = prompt; }
    // A status or side question, comment, annotation or inserted bounded request
    // is handled once; it neither replaces nor revokes the standing initiative.
    else if (anchor) { /* preserve */ }
    else { active = false; }
  };
  const input = fs.createReadStream(payload.transcript_path, { encoding: 'utf8', start, end: info.size - 1 });
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  let first = start > 0;
  try {
    for await (const line of lines) {
      if (first) { first = false; continue; } // partial row at the window edge
      const kind = rowKind(line);
      if (!kind || kind === 'event_msg' || kind === 'session_meta') continue;
      if (line.length > LINE_LIMIT) continue;
      let row; try { row = JSON.parse(line); } catch { continue; }
      const value = row.payload || {};
      if (kind === 'turn_context') {
        turn = value.turn_id === payload.turn_id && path.resolve(value.cwd || '') === path.resolve(repo);
        continue;
      }
      if (kind === 'compacted') {
        // The retained history replaces everything before it.
        compacted = true; anchor = false; active = false; crossPhase = false; authority = ''; hostLimited = false; nativeGoalAuthorized = false; latestUserMessageRef = '';
        for (const item of Array.isArray(value.replacement_history) ? value.replacement_history : []) consider(messageText(item || {}));
        continue;
      }
      consider(messageText(value));
    }
  } finally { lines.close(); input.destroy(); }
  if (!identity || !turn) return no('unverified-transcript-binding');
  if (!compacted) return no('transcript-window-without-compaction');
  if (!anchor || !active || hostLimited) return no(hostLimited ? 'host-limit-retained' : 'latest-user-does-not-authorize-continuation');
  return { eligible: true, prompt: authority, requestDigest: `sha256:${sha(authority)}`,
    crossPhase, nativeGoalAuthorized, latestUserMessageRef, reason: 'verified-pre-upgrade-user-authority' };
}

// Identify what started the current turn by scanning backwards from the end of
// the transcript: the host Goal continuation, a direct user message, or unknown.
// Hook feedback and host scaffolding are skipped; compaction rows are not turns.
export async function codexCurrentTurnTrigger(transcriptPath, { maxBytes = 2 * RECOVERY_TAIL_BYTES, turnBinding } = {}) {
  const unknown = { kind: 'unknown' };
  if (typeof transcriptPath !== 'string' || !transcriptPath) return unknown;
  const info = await fsp.lstat(transcriptPath).catch(() => null);
  if (!info?.isFile() || info.isSymbolicLink()) return unknown;
  const handle = await fsp.open(transcriptPath, 'r').catch(() => null);
  if (!handle) return unknown;
  const chunk = 1024 * 1024;
  let position = info.size; let carry = Buffer.alloc(0); let scanned = 0;
  let latestTurn = null; let foundTrigger = null;
  const classify = (line) => {
    if (line.length > LINE_LIMIT || rowKind(line) !== 'response_item') return null;
    let row; try { row = JSON.parse(line); } catch { return null; }
    const text = messageText(row.payload || {});
    if (!text) return null;
    if (HOST_GOAL.test(text)) return { kind: 'goal', hostLimited: HOST_LIMIT.test(text) };
    if (SCAFFOLDING.test(text) || isAdvisoryContinuation(text)
      || text.startsWith('Continuation anchor:') || text.startsWith('The requested outcome is still open. Continue')) return null;
    return { kind: 'direct', annotation: ANNOTATION_REQUEST.test(text),
      ...(turnBinding ? { nativeGoal: codexNativeGoalIntent(text) === 'create' } : {}) };
  };
  try {
    while (position > 0 && scanned < maxBytes) {
      const size = Math.min(chunk, position);
      position -= size; scanned += size;
      const buffer = Buffer.alloc(size);
      await handle.read(buffer, 0, size, position);
      let data = Buffer.concat([buffer, carry]);
      let end = data.length;
      for (let index = data.lastIndexOf(10, end - 1); index !== -1; index = data.lastIndexOf(10, end - 1)) {
        const line = data.subarray(index + 1, end).toString('utf8');
        if (turnBinding && !latestTurn && line.length <= LINE_LIMIT && rowKind(line) === 'turn_context') {
          try { latestTurn = JSON.parse(line).payload; } catch { return unknown; }
          if (latestTurn?.turn_id !== turnBinding.turnId
            || path.resolve(latestTurn?.cwd || '') !== path.resolve(turnBinding.repo)) return unknown;
        }
        foundTrigger ||= classify(line);
        if (foundTrigger && (!turnBinding || latestTurn)) return foundTrigger;
        end = index;
        if (end === 0) break;
      }
      carry = data.subarray(0, end);
      if (carry.length > LINE_LIMIT) carry = Buffer.alloc(0); // skip an oversized row
    }
    if (position === 0 && carry.length && !turnBinding) return classify(carry.toString('utf8')) || unknown;
    return unknown;
  } finally { await handle.close(); }
}

// A reply that addresses an annotation is stale unless the turn was started by
// a direct user message carrying annotations. Host Goal turns never carry them.
export function codexStaleAnnotationReply(trigger, assistantText) {
  if (!ANNOTATION_DIRECTIVE.test(String(assistantText || ''))) return false;
  return trigger?.kind === 'goal' || (trigger?.kind === 'direct' && trigger.annotation === false);
}

// Direct user messages still visible to the model: the latest compaction's
// retained history plus later direct rows, keyed by host turn id. Used to show
// excerpts next to the directive ledger; nothing is persisted.
export async function codexRetainedUserTurns(transcriptPath, { maxBytes = RECOVERY_TAIL_BYTES } = {}) {
  const info = typeof transcriptPath === 'string' && transcriptPath
    ? await fsp.lstat(transcriptPath).catch(() => null) : null;
  if (!info?.isFile() || info.isSymbolicLink()) return [];
  const start = Math.max(0, info.size - maxBytes);
  let turns = [];
  const add = (value) => {
    const text = messageText(value || {});
    const turnId = value?.internal_chat_message_metadata_passthrough?.turn_id;
    if (!text || !turnId || HOST_GOAL.test(text) || SCAFFOLDING.test(text)) return;
    turns.push({ turnId, text });
  };
  const input = fs.createReadStream(transcriptPath, { encoding: 'utf8', start, end: info.size - 1 });
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  let first = start > 0;
  try {
    for await (const line of lines) {
      if (first) { first = false; continue; }
      const kind = rowKind(line);
      if ((kind !== 'compacted' && kind !== 'response_item') || line.length > LINE_LIMIT) continue;
      let row; try { row = JSON.parse(line); } catch { continue; }
      if (kind === 'compacted') {
        turns = [];
        for (const item of Array.isArray(row.payload?.replacement_history) ? row.payload.replacement_history : []) add(item);
      } else add(row.payload);
    }
  } finally { lines.close(); input.destroy(); }
  return turns.slice(-32);
}
