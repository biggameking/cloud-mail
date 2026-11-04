#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  fakeSideSessionFactory,
  sideInquiryHarness,
  stageSideInquiryExtension,
} from './pi-side-inquiry-test-harness.mjs';

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-side-inquiry-'));
  try {
    await stageSideInquiryExtension(root);
    const module = await import(`${pathToFileURL(path.join(root, 'side-inquiry-extension.ts')).href}?v=${Date.now()}`);

    const secret = 'sk-proj-secretsecretsecretsecret';
    const h = sideInquiryHarness({
      editorText: 'Existing editor draft',
      entries: [
        { type: 'message', id: 'u1', parentId: null, message: { role: 'user', content: `Main prompt password=${secret}` } },
        { type: 'message', id: 'a1', parentId: 'u1', message: { role: 'assistant', content: 'Main answer' } },
      ],
    });
    const fake = fakeSideSessionFactory({ responses: [`First line\nSelected line\nThird ${secret}`, 'Follow-up answer'] });
    const controller = module.default(h.pi, { createSession: fake.createSession });
    assert.ok(h.commands.has('devrules-side'));
    assert.equal(h.commands.has('btw'), false, 'compatibility alias stays disabled until migration/cutover');
    assert.ok(h.handlers.has('session_start'));
    assert.ok(h.handlers.has('session_before_switch'));
    assert.ok(h.handlers.has('session_before_fork'));
    assert.ok(h.handlers.has('session_before_tree'));

    await h.emit('session_start', { type: 'session_start', reason: 'new' });
    const mainBefore = JSON.stringify(h.entries);
    await h.commands.get('devrules-side').handler(
      'ask --model provider-b/alternate --effort high --fallback cancel What is risky?', h.ctx,
    );
    await controller.waitForIdle();
    assert.equal(fake.sessions.length, 1);
    assert.equal(fake.sessions[0].input.modelSelection.resolved.model, 'provider-b/alternate');
    assert.equal(fake.sessions[0].input.modelSelection.resolved.effort, 'high');
    assert.deepEqual(controller.currentThread().toolPolicy, { mutatingTools: false, enabledTools: [] });
    assert.equal(JSON.stringify(h.entries), mainBefore, 'the side session must not append a main transcript entry before transfer');
    assert.doesNotMatch(fake.sessions[0].session.prompts[0], new RegExp(secret));
    assert.doesNotMatch(JSON.stringify(controller.currentThread()), new RegExp(secret));
    assert.equal(controller.currentThread().status, 'idle');

    await h.commands.get('devrules-side').handler('show', h.ctx);
    assert.match(h.editorPreviews.at(-1).value, /First line/);
    assert.equal(h.editorText(), 'Existing editor draft', 'show is a read-only scrollable transcript copy');

    await h.commands.get('devrules-side').handler('follow Please expand', h.ctx);
    await controller.waitForIdle();
    assert.equal(controller.currentThread().transcript.filter(({ role }) => role === 'assistant').length, 2);
    assert.equal(JSON.stringify(h.entries), mainBefore);

    await h.commands.get('devrules-side').handler('transfer text-range 1 9 append', h.ctx);
    assert.match(h.editorText(), /discussion context, not completed work/);
    assert.match(h.editorText(), /Follow-up/, 'text selection applies to the latest assistant answer');
    assert.doesNotMatch(h.editorText(), /First line|Selected line|Third|Follow-up answer/);
    assert.equal(controller.currentThread().status, 'transferred');
    assert.equal(fake.sessions[0].session.disposed, true);
    assert.equal(JSON.stringify(h.entries), mainBefore, 'editor transfer is not a main transcript message');

    const fallbackHarness = sideInquiryHarness({ models: [{ provider: 'provider-a', id: 'current', reasoning: true }] });
    const fallbackFake = fakeSideSessionFactory({ responses: ['Fallback response'] });
    const fallbackController = module.default(fallbackHarness.pi, { createSession: fallbackFake.createSession });
    await fallbackHarness.commands.get('devrules-side').handler(
      'ask --model missing/model --fallback current Explicit fallback?', fallbackHarness.ctx,
    );
    await fallbackController.waitForIdle();
    assert.equal(fallbackController.currentThread().model.fallbackUsed, true);
    assert.ok(fallbackHarness.notifications.some(({ message, level }) => level === 'warning' && /Explicit fallback used/.test(message)));

    const cancelHarness = sideInquiryHarness({ models: [{ provider: 'provider-a', id: 'current', reasoning: true }] });
    const cancelFake = fakeSideSessionFactory();
    const cancelController = module.default(cancelHarness.pi, { createSession: cancelFake.createSession });
    await cancelHarness.commands.get('devrules-side').handler(
      'ask --model missing/model --fallback cancel Do not silently fall back', cancelHarness.ctx,
    );
    assert.equal(cancelFake.sessions.length, 0);
    assert.equal(cancelController.currentThread(), null);
    assert.ok(cancelHarness.notifications.some(({ message, level }) => level === 'error' && /unavailable/.test(message)));

    const concurrentHarness = sideInquiryHarness({ editorText: 'base' });
    const concurrentFake = fakeSideSessionFactory({ responses: ['Concurrent answer'] });
    const concurrent = module.default(concurrentHarness.pi, { createSession: concurrentFake.createSession });
    await concurrent.ask(concurrentHarness.ctx, { question: 'Concurrent?', fallback: 'cancel' });
    await concurrent.waitForIdle();
    const preview = concurrent.previewTransfer(concurrentHarness.ctx, { selection: { kind: 'latest' }, operation: 'append' });
    concurrentHarness.setEditorText('base changed');
    assert.throws(() => concurrent.commitTransfer(concurrentHarness.ctx, preview, { confirmed: true }), /editor changed/);
    assert.equal(concurrent.currentThread().status, 'idle');

    const replaceHarness = sideInquiryHarness({ editorText: 'protect me' });
    const replaceFake = fakeSideSessionFactory({ responses: ['Replacement answer'] });
    const replace = module.default(replaceHarness.pi, { createSession: replaceFake.createSession });
    await replace.ask(replaceHarness.ctx, { question: 'Replace?', fallback: 'cancel' });
    await replace.waitForIdle();
    const replacePreview = replace.previewTransfer(replaceHarness.ctx, { selection: { kind: 'latest' }, operation: 'replace' });
    assert.throws(() => replace.commitTransfer(replaceHarness.ctx, replacePreview, { confirmed: false }), /explicit confirmation/);
    assert.equal(replaceHarness.editorText(), 'protect me');

    const staleHarness = sideInquiryHarness();
    const staleFake = fakeSideSessionFactory({ responses: ['Stale answer'] });
    const stale = module.default(staleHarness.pi, { createSession: staleFake.createSession });
    await stale.ask(staleHarness.ctx, { question: 'Stale?', fallback: 'cancel' });
    await stale.waitForIdle();
    staleHarness.setLeafId('new-leaf');
    assert.throws(() => stale.previewTransfer(staleHarness.ctx, { selection: { kind: 'latest' }, operation: 'append' }), /stale/);
    assert.equal(stale.currentThread().status, 'stale');
    assert.equal(staleFake.sessions[0].session.disposed, true);

    const deferredHarness = sideInquiryHarness();
    const deferredFake = fakeSideSessionFactory({ responses: ['Should never transfer'], deferred: true });
    const deferred = module.default(deferredHarness.pi, { createSession: deferredFake.createSession });
    await deferred.ask(deferredHarness.ctx, { question: 'Wait?', fallback: 'cancel' });
    await deferred.steer(deferredHarness.ctx, 'Focus here');
    assert.deepEqual(deferredFake.sessions[0].session.steering, ['Focus here']);
    await deferred.abort(deferredHarness.ctx, 'stop');
    await deferred.waitForIdle();
    assert.equal(deferred.currentThread().status, 'aborted');
    assert.throws(() => deferred.previewTransfer(deferredHarness.ctx, { selection: { kind: 'latest' } }), /not transferable|not ready/);

    const reloadHarness = sideInquiryHarness();
    const reloadFake = fakeSideSessionFactory({ responses: ['Ephemeral answer'] });
    const reload = module.default(reloadHarness.pi, { createSession: reloadFake.createSession });
    await reload.ask(reloadHarness.ctx, { question: 'Ephemeral?', fallback: 'cancel' });
    await reload.waitForIdle();
    assert.ok(reload.currentThread());
    await reloadHarness.emit('session_start', { type: 'session_start', reason: 'reload' });
    assert.equal(reload.currentThread(), null, 'reload must clear an ephemeral-session thread');
    assert.equal(reloadFake.sessions[0].session.disposed, true);

    console.log('Pi side inquiry extension selftest: PASS');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error('Pi side inquiry extension selftest: FAIL');
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
