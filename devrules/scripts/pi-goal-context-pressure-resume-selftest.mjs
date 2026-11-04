#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { goalExtensionHarness as harness, lastGoalEvent } from './pi-goal-test-harness.mjs';

// Regression coverage for the context-pressure continuation hold. The hold
// must recover by itself once the window is reclaimed:
// 1. the controller escalates exactly once per hold episode to host compaction
//    (ctx.compact) and schedules the held continuation when it completes;
// 2. a completed compaction that pi reports through session_compact (manual
//    /compact, threshold, overflow) re-arms continuation scheduling even when
//    the controller itself never escalated (older host, compact failure);
// 3. resume stays single-flight: a second session_compact while a continuation
//    is pending must not queue a duplicate continuation turn;
// 4. a failed host compaction keeps the goal held without looping.

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-goal-context-resume-'));
try {
  const { stageGoalExtension } = await import('./pi-goal-test-harness.mjs');
  await stageGoalExtension(root);
  const extension = await import(`${pathToFileURL(path.join(root, 'goal-extension.ts')).href}?v=${Date.now()}`);
  const kernel = await import(`${pathToFileURL(path.join(root, 'goal', 'index.mjs')).href}?v=${Date.now()}`);

  const activeGoalTools = () => ['get_goal', 'record_goal_checkpoint', 'update_goal'];

  // 1. Controller escalation: a settled turn under critical usage holds, the
  //    host compaction runs once, and the continuation resumes on completion.
  {
    const h = harness();
    extension.default(h.pi);
    h.setActiveTools(activeGoalTools());
    await h.emit('session_start', { type: 'session_start', reason: 'new' });
    await h.tools.get('create_goal').execute('escalate-create', {
      objective: 'Keep working across context compaction',
      acceptance_criteria: ['Receipt-backed completion'],
    }, new AbortController().signal, () => {}, h.ctx);
    assert.equal(h.messages.length, 1, 'goal creation starts the first continuation turn');

    let usage = { tokens: 761_000, contextWindow: 1_000_000, percent: 76.1 };
    let compactCalls = 0;
    h.ctx.getContextUsage = () => usage;
    h.ctx.compact = (options) => {
      compactCalls += 1;
      usage = { tokens: null, contextWindow: 1_000_000, percent: null };
      options?.onComplete?.({ summary: 'compacted' });
    };

    // The first continuation turn settles while the window is critically full.
    await h.emit('agent_settled', { type: 'agent_settled' });
    assert.equal(compactCalls, 1, 'context-critical hold must escalate to host compaction once');
    assert.equal(h.messages.length, 2, 'held continuation must resume automatically after compaction');
    assert.ok(h.notifications.some((item) => item.message.includes('continuation held')), 'hold must be reported once');
    assert.ok(lastGoalEvent(h.entries, 'continuation_scheduled'), 'resume must persist a continuation_scheduled event');

    // The resumed turn settles again while usage is still unknown (percent
    // null until the next model response): normal cycling, no re-escalation.
    await h.emit('agent_settled', { type: 'agent_settled' });
    assert.equal(compactCalls, 1, 'unknown post-compaction usage must not re-escalate');
    assert.equal(h.messages.length, 3, 'the resumed goal keeps cycling one turn per settled event');
  }

  // 2. session_compact resume without controller escalation (manual /compact
  //    on a host whose ctx.compact is unavailable).
  {
    const h = harness();
    extension.default(h.pi);
    h.setActiveTools(activeGoalTools());
    await h.emit('session_start', { type: 'session_start', reason: 'new' });
    await h.tools.get('create_goal').execute('manual-compact-create', {
      objective: 'Resume after the user compacts manually',
      acceptance_criteria: ['Receipt-backed completion'],
    }, new AbortController().signal, () => {}, h.ctx);
    assert.equal(h.messages.length, 1);

    h.ctx.getContextUsage = () => ({ tokens: 760_000, contextWindow: 1_000_000, percent: 76 });
    await h.emit('agent_settled', { type: 'agent_settled' });
    assert.equal(h.messages.length, 1, 'hold without host compaction keeps the goal parked');
    assert.ok(h.notifications.some((item) => item.message.includes('continuation held')));

    // The user (or pi threshold/overflow logic) compacts: usage becomes
    // unknown until the next model response, and session_compact fires.
    h.ctx.getContextUsage = () => ({ tokens: null, contextWindow: 1_000_000, percent: null });
    await h.emit('session_compact', { type: 'session_compact', reason: 'manual', willRetry: false });
    assert.equal(h.messages.length, 2, 'session_compact must resume the held continuation');
    assert.ok(lastGoalEvent(h.entries, 'continuation_scheduled'));
  }

  // 3. Single-flight: a second session_compact while a continuation is pending
  //    must not schedule a duplicate continuation turn.
  {
    const h = harness();
    extension.default(h.pi);
    h.setActiveTools(activeGoalTools());
    await h.emit('session_start', { type: 'session_start', reason: 'new' });
    await h.tools.get('create_goal').execute('single-flight-create', {
      objective: 'Resume exactly once per reclaimed window',
      acceptance_criteria: ['Receipt-backed completion'],
    }, new AbortController().signal, () => {}, h.ctx);
    assert.equal(h.messages.length, 1);

    h.ctx.getContextUsage = () => ({ tokens: 800_000, contextWindow: 1_000_000, percent: 80 });
    await h.emit('agent_settled', { type: 'agent_settled' });
    assert.equal(h.messages.length, 1);
    h.ctx.getContextUsage = () => ({ tokens: null, contextWindow: 1_000_000, percent: null });
    await h.emit('session_compact', { type: 'session_compact', reason: 'threshold', willRetry: false });
    await h.emit('session_compact', { type: 'session_compact', reason: 'manual', willRetry: false });
    assert.equal(h.messages.length, 2, 'duplicate compaction events must not duplicate continuation turns');

    // A compaction event without an active goal is a no-op and must not throw.
    const quiet = harness();
    extension.default(quiet.pi);
    await quiet.emit('session_compact', { type: 'session_compact', reason: 'manual', willRetry: false });
    assert.equal(quiet.messages.length, 0);
  }

  // 4. Compaction failure keeps the goal held without looping: onError leaves
  //    the episode marked, so the next settled cycle does not re-escalate.
  {
    const { createGoalController } = await import(`${pathToFileURL(path.join(root, 'pi-goal-controller.mjs')).href}?v=${Date.now()}`);
    const h = harness();
    h.setActiveTools(activeGoalTools());
    const controller = createGoalController(h.pi);
    controller.reconstruct(h.ctx);
    controller.persist(kernel.createGoalCreatedEvent(controller.getState(), {
      id: 'failed-compaction', objective: 'Stay held when compaction fails',
      acceptanceCriteria: ['Receipt-backed completion'], at: 1,
    }), h.ctx);
    assert.equal(controller.ensureSessionClaim(h.ctx, 'failed compaction claim'), true);

    let compactCalls = 0;
    const usage = { tokens: 900_000, contextWindow: 1_000_000, percent: 90 };
    h.ctx.getContextUsage = () => usage;
    h.ctx.compact = (options) => {
      compactCalls += 1;
      options?.onError?.(new Error('nothing to compact'));
    };

    await controller.handleAgentSettled(h.ctx);
    await controller.handleAgentSettled(h.ctx);
    assert.equal(compactCalls, 1, 'a failed compaction must not be retried inside the same hold episode');
    assert.equal(h.messages.length, 0, 'goal stays held when compaction fails');
    assert.ok(h.notifications.some((item) => item.message.includes('compaction failed while a goal continuation is held')));
    assert.ok(h.notifications.some((item) => item.message.includes('continuation held')));
  }

  console.log('pi-goal-context-pressure-resume-selftest: ok');
} finally {
  await fs.rm(root, { recursive: true, force: true }).catch(() => {});
}
