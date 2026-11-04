import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { residentPaths, normalizeResidentPolicy } from '../scripts/devrules-lib/resident/contract.mjs';
import { loadResidentState, saveOperatorReview, appendResidentLog } from '../scripts/devrules-lib/resident/store.mjs';
import { discoverSession } from '../scripts/devrules-lib/resident/discovery.mjs';
import { resolveRepoPolicy, inQuietHours } from '../scripts/devrules-lib/resident/policy.mjs';
import { makeSettledEvent, settledAnchor, enqueueSettledEvent, readSettledEvent, SETTLED_KIND, settledDirectivePath, matchesSettledAnchor } from '../scripts/devrules-lib/resident/settled-inbox.mjs';
import { operatorCheckMessage, operatorReviewInstruction, activeOperatorCheck, writeReceipt, validDirective } from '../scripts/devrules-lib/resident/directive.mjs';

// Host projection only. Existing resident policy, inbox, budgets, lease and
// operator-check runner own judgment/adoption. No systemctl, no new scheduler.

// Poll loops call warn on every tick. A persistent error (e.g. a session file
// Pi has not materialized yet) must print once, not flood the interactive TUI.
function dedupedWarn() {
  let last = '';
  return (error) => {
    const message = error?.message ?? String(error);
    if (message === last) return;
    last = message;
    console.error(`resident-hook: ${message}`);
  };
}

export default function registerSettledBridge(pi, { paths = residentPaths(), launch = spawn, pollMs = 1000, warn = dedupedWarn() } = {}) {
  let timer = null;
  let queuedFile = '';
  let outcome = 'completed';
  let pumping = false;
  let continuedAssistantId = '';
  const branch = (ctx) => ctx.sessionManager.getBranch();
  const fileFor = async (ctx) => {
    const value = ctx.sessionManager.getSessionFile();
    // Pi materializes the session .jsonl only on the first user/assistant
    // message; a fresh empty session owns a valid path that is not on disk
    // yet. Skip silently until then instead of failing the poll every tick.
    if (!value) return '';
    return await fs.realpath(value).catch((error) => {
      if (error?.code === 'ENOENT') return '';
      throw error;
    });
  };
  const wake = async (file) => {
    const policy = JSON.parse(await fs.readFile(paths.policyPath, 'utf8'));
    if (!policy.enabled || policy.mode === 'off' || !policy.runtimeEntry) return;
    const child = launch(process.execPath, [policy.runtimeEntry, 'resident', 'settled', 'dispatch', file, '--apply', '--quiet'], { detached: true, stdio: 'ignore', windowsHide: true, env: process.env });
    child.on('error', warn);
    child.unref?.();
  };
  const enqueue = async (ctx) => {
    if (process.env.DEVRULES_RESIDENT_CHECK === '1' || outcome !== 'completed') return { status: 'skipped', reason: 'resident-or-interrupted-run' };
    const file = await fileFor(ctx);
    const anchor = settledAnchor(branch(ctx));
    if (!file || !anchor) return { status: 'skipped', reason: 'no-new-user-settlement' };
    const event = makeSettledEvent({ sessionFile: file, sessionId: ctx.sessionManager.getSessionId(), anchor, tools: pi.getActiveTools() });
    const saved = await enqueueSettledEvent(paths, event);
    queuedFile = file;
    await wake(file);
    return { status: saved.status, eventId: saved.id };
  };
  const pump = async (ctx) => {
    if (pumping || !ctx.isIdle() || ctx.hasPendingMessages()) return;
    pumping = true;
    try {
      const file = await fileFor(ctx);
      if (!file) return;
      const p = settledDirectivePath(paths, file);
      const stat = await fs.lstat(p).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
      if (!stat) return;
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 32_768) throw new Error('invalid settled directive');
      const directive = JSON.parse(await fs.readFile(p, 'utf8'));
      const inbox = await readSettledEvent(paths, file);
      const state = await loadResidentState(paths);
      const policy = normalizeResidentPolicy(JSON.parse(await fs.readFile(paths.policyPath, 'utf8')));
      const session = await discoverSession(file);
      const scope = resolveRepoPolicy(policy, session.repoKey);
      const admitted = state.valid && !state.state.paused && policy.enabled && policy.mode !== 'off' && policy.checks.enabled
        && !inQuietHours(policy) && scope !== 'off' && scope !== 'read-only'
        && (scope === 'assisted' || (policy.checks.homeSessions && !session.inRepo))
        && (session.goalStatus === 'none' || (session.goalStatus === 'complete' && session.goalUpdatedAt * 1000 < Date.parse(session.lastUserAt)))
        && state.state.sessions[directive.sessionKey]?.lastCheckTicket === directive.ticket
        && inbox?.id === directive.eventId && inbox?.ticket === directive.ticket;
      // Validate the common ticket/expiry protocol with its native kind, then
      // require the settled-specific branch and session identities as well.
      const valid = admitted && directive.kind === SETTLED_KIND && validDirective({ ...directive, kind: 'operator-check' })
        && directive.sessionId === ctx.sessionManager.getSessionId()
        && directive.sessionKey === makeSettledEvent({ sessionFile: file, sessionId: directive.sessionId, anchor: directive }).sessionKey
        && matchesSettledAnchor(directive, settledAnchor(branch(ctx)));
      await fs.unlink(p);
      if (!valid) {
        await writeReceipt(paths, file, { ticket: directive.ticket, status: 'declined', reason: 'settled-identity-or-expiry-mismatch' });
        return;
      }
      pi.sendMessage({ customType: 'devrules-resident-check', content: operatorCheckMessage(directive.ticket), display: false, details: { kind: SETTLED_KIND, ticket: directive.ticket, eventId: directive.eventId } }, { triggerTurn: true, deliverAs: 'followUp' });
      await writeReceipt(paths, file, { ticket: directive.ticket, status: 'consumed', reason: 'settled-operator-check', at: new Date().toISOString() });
    } finally { pumping = false; }
  };
  pi.on('session_start', async (_event, ctx) => {
    if (timer) clearInterval(timer);
    queuedFile = '';
    await pump(ctx).catch(warn);
    timer = setInterval(() => pump(ctx).catch(warn), pollMs);
    timer.unref?.();
  });
  pi.on('before_agent_start', async (event, ctx) => {
    outcome = 'completed'; queuedFile = '';
    const active = activeOperatorCheck(branch(ctx));
    // Also cover already-installed legacy heartbeat messages without rewriting
    // their immutable projection: this opts the actual check into the protocol.
    if (active && typeof event.systemPrompt === 'string') return { systemPrompt: `${event.systemPrompt}\n${operatorReviewInstruction(active.ticket)}` };
  });
  // sendMessage/RPC custom turns can omit before_agent_start. Inject into the
  // actual provider context as well, preserving all tool declarations and rules.
  pi.on('context_with_system', async (event, ctx) => {
    const active = activeOperatorCheck(branch(ctx));
    if (!active) return;
    const index = event.messages.findLastIndex(message => message.role === 'system');
    if (index < 0) return;
    const instruction = operatorReviewInstruction(active.ticket);
    if (event.messages[index].content.includes(instruction)) return;
    const messages = [...event.messages];
    messages[index] = { ...messages[index], content: `${messages[index].content}\n${instruction}` };
    return { messages };
  });
  pi.on('agent_before_settle', async (event, ctx) => {
    outcome = event.outcome;
    const active = activeOperatorCheck(branch(ctx));
    if (outcome !== 'completed' || !active) return;
    const file = await fileFor(ctx);
    if (!file) return;
    const review = await saveOperatorReview(paths, file, active.ticket, { previewBranch: branch(ctx) });
    if (review?.status !== 'continue' || continuedAssistantId === review.assistantEntryId) return;
    const policy = normalizeResidentPolicy(JSON.parse(await fs.readFile(paths.policyPath, 'utf8')));
    const state = await loadResidentState(paths);
    const session = await discoverSession(file);
    const scope = resolveRepoPolicy(policy, session.repoKey);
    // The custom entry is committed at actual delivery; before_agent_start can
    // precede its visibility. Bind the clock to that durable entry, not a hook race.
    const startedAt = Date.parse(active.check.timestamp);
    const elapsedMs = Date.now() - startedAt;
    const reason = !state.valid || state.state.paused || !policy.enabled || policy.mode === 'off' || !policy.checks.enabled || inQuietHours(policy)
      || ['off', 'read-only'].includes(scope) || !(scope === 'assisted' || (policy.checks.homeSessions && !session.inRepo))
      || !['none', 'complete'].includes(session.goalStatus) ? 'scope-or-owner'
      : !Number.isFinite(startedAt) || elapsedMs >= policy.checks.timeoutMinutes * 60000 ? 'check-timeout' : 'continue';
    await appendResidentLog(paths, { kind: 'operator-progress', reason, ticket: active.ticket, assistantEntryId: review.assistantEntryId, elapsedMs: Number.isFinite(elapsedMs) ? elapsedMs : null });
    if (reason !== 'continue') return;
    continuedAssistantId = review.assistantEntryId;
    // Native continuation of this already-owned check, not another mailbox or
    // self-notification. Real changed evidence must precede every continuation.
    return { continue: true, entries: [{ type: 'custom_message', customType: 'devrules-resident-progress', display: false,
      content: '原请求仍未完成且本阶段已有新证据。立即执行已确定的下一个安全授权步骤并验证；不得仅重复报告。保持同一复核票据及整个请求的收尾状态。', details: { ticket: active.ticket } }] };
  });
  pi.on('agent_settled', async (_event, ctx) => {
    const active = activeOperatorCheck(branch(ctx));
    if (active && outcome === 'completed') {
      const file = await fileFor(ctx);
      if (file) await saveOperatorReview(paths, file, active.ticket).catch(warn);
      return;
    }
    await enqueue(ctx).catch(warn);
  });
  pi.on('session_shutdown', async () => {
    if (timer) clearInterval(timer);
    timer = null;
    // Print/RPC can close before their live mailbox is consumed. Wake the same
    // durable event again after the existing heartbeat marks the owner closed.
    if (queuedFile) await wake(queuedFile).catch(warn);
  });
  return { enqueue, pump };
}
