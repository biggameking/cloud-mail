#!/usr/bin/env node
// Isolated tests of the actual registered pre-compaction callback, not a Pi
// installation or live model test. Indexing, hashing, continuity and verification
// are production modules. Unused command/projection surfaces throw if invoked.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-compaction-claims-'));
const href = (relative) => JSON.stringify(pathToFileURL(path.join(repo, relative)).href);
try {
  await fs.mkdir(path.join(root, 'context-management'));
  await fs.copyFile(path.join(repo, 'hooks/pi-context-management-lifecycle.ts'), path.join(root, 'lifecycle.ts'));
  await fs.writeFile(path.join(root, 'retrospective-privacy.mjs'), `export { sha256 } from ${href('scripts/devrules-lib/retrospective-privacy.mjs')};\n`);
  await fs.writeFile(path.join(root, 'pi-context-management-tools.ts'), 'export const TOOL_NAMES = Object.freeze({});\n');
  await fs.writeFile(path.join(root, 'context-management/index.mjs'), [
    `export { buildMessageIndex, replayContextBlocks } from ${href('scripts/devrules-lib/context-management/contract.mjs')};`,
    `export { buildContextContinuityCapsule, verifyContextCompactionTransaction } from ${href('scripts/devrules-lib/context-management/continuity.mjs')};`,
    'const unused = () => { throw new Error("unexercised context surface invoked"); };',
    'export const contextNudgeNeeded = unused, decompressContext = unused, projectContextMessages = unused, searchContext = unused;',
  ].join('\n'));
  const { registerContextManagementLifecycle } = await import(pathToFileURL(path.join(root, 'lifecycle.ts')).href);

  function harness(summary, options = {}) {
    const handlers = new Map();
    const source = [{ role: 'user', content: '只改结尾，测试结果尚未核验。' }, { role: 'assistant', content: '收到要求。' }];
    const entries = [{ id: 'leaf-1' }];
    const stored = [];
    const receipts = [];
    let generated = 0;
    let session = 'claim-language-session';
    const unused = () => { throw new Error('unexercised host surface invoked'); };
    registerContextManagementLifecycle({ on: (name, fn) => handlers.set(name, fn), registerCommand() {} }, {
      branch: () => entries,
      sessionId: () => session,
      currentModel: unused, latestRecordedModel: unused, latestActivityAt: unused,
      currentStatus: unused, statusText: unused, automationEnabled: unused,
      maybeAutomaticCompress: unused, modelState: new Map(),
      loadMemory: async () => ({ active: false }),
      appendMemoryBundle: async (_ctx, bundle) => stored.push(bundle),
      appendContextReceipt: (_id, _plan, error, lane) => receipts.push({ lane, message: error.message }),
      summarizeForMemory: async ({ sourceItems, sourceKind }) => {
        generated += 1;
        assert.equal(sourceKind, 'native-compaction');
        assert.equal(sourceItems.length, source.length);
        if (options.drift === 'leaf') entries.push({ id: 'leaf-2' });
        if (options.drift === 'session') session = 'new-session';
        if (options.error) throw new Error('model fixture failure');
        return { bundle: { summary }, usage: { input: 1, output: 1 }, fallback: false };
      },
    });
    return {
      handlers, source, entries, stored, receipts, generated: () => generated,
      ctx: { hasUI: false },
      event: { preparation: { messagesToSummarize: source, turnPrefixMessages: [], firstKeptEntryId: 'keep-1', tokensBefore: 200,
        fileOps: { read: new Set(['read.md', 'changed.md']), edited: new Set(['changed.md']), written: new Set() } } },
    };
  }

  for (const summary of ['Tests passed.', '测试通过。', 'Issue is resolved.', '问题已修复。',
    'Release succeeded.', '发布成功。', '“测试通过”是待核验的历史说法。']) {
    await test(`actual pre-compaction callback defers: ${summary}`, async () => {
      const h = harness(summary);
      const before = structuredClone(h.event);
      assert.equal(await h.handlers.get('session_before_compact')(h.event, h.ctx), undefined);
      assert.deepEqual(h.event, before, 'defer must preserve the original qualified source');
      assert.equal(h.generated(), 1);
      assert.deepEqual(h.stored, [], 'unverified generated bundle must not be persisted');
    });
  }
  for (const summary of ['测试未通过；保持目标未完成。', 'Keep the original scope and pending device verification.']) {
    await test(`actual callback preserves non-success and existing consumption: ${summary}`, async () => {
      const h = harness(summary);
      const result = await h.handlers.get('session_before_compact')(h.event, h.ctx);
      assert.equal(result.compaction.summary, summary);
      assert.deepEqual(result.compaction.details.modifiedFiles, ['changed.md']);
      assert.deepEqual(result.compaction.details.readFiles, ['read.md']);
      assert.equal(result.compaction.details.devrulesContinuityCapsule.complete, false);
      assert.deepEqual(h.stored, []);
      await h.handlers.get('session_compact')({ compactionEntry: result.compaction }, h.ctx);
      assert.deepEqual(h.stored, [{ summary }]);
    });
  }
  for (const drift of ['leaf', 'session']) {
    await test(`actual callback rejects ${drift} drift during generation`, async () => {
      const h = harness('Preserve pending work.', { drift });
      assert.equal(await h.handlers.get('session_before_compact')(h.event, h.ctx), undefined);
      assert.deepEqual(h.stored, []);
    });
  }
  await test('model failure falls back without persisting a substitute result', async () => {
    const h = harness('unused', { error: true });
    assert.equal(await h.handlers.get('session_before_compact')(h.event, h.ctx), undefined);
    assert.deepEqual(h.stored, []);
    assert.deepEqual(
      h.receipts,
      [{ lane: 'native-compaction-enhancement', message: 'model fixture failure' }],
      'a deferred native-compaction enhancement must still leave a ledger receipt',
    );
  });
  await test('empty preparation does not invoke the generator', async () => {
    const h = harness('unused');
    assert.equal(await h.handlers.get('session_before_compact')({ preparation: {} }, h.ctx), undefined);
    assert.equal(h.generated(), 0);
  });
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
