#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createProjectMemoryBundle, sourceDigestFromDigests } from './devrules-lib/project-memory/index.mjs';
import { buildHostProjection, compileModuleCatalog } from './devrules-lib/modules/index.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function stageProjectMemoryProjection(root) {
  const catalog = await compileModuleCatalog(templateRoot);
  const plan = buildHostProjection(catalog, { host: 'pi', channel: 'pi-extension' });
  assert.equal(plan.status, 'pass', plan.issues.join('; '));
  const selected = plan.files.filter((file) => (
    file.moduleId === 'project-memory'
    || file.target === 'retrospective-privacy.mjs'
    || file.target === 'safe-files.mjs'
  ));
  for (const file of selected) {
    const target = path.join(root, ...file.target.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content, 'utf8');
  }
}

function harness(cwd, currentSessionId = 'project-memory-selftest') {
  const handlers = new Map();
  const tools = new Map();
  const entries = [];
  const notifications = [];
  const pi = {
    registerTool(definition) { tools.set(definition.name, definition); },
    appendEntry(customType, data) { entries.push({ customType, data }); },
    on(event, handler) {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(handler);
    },
  };
  const ctx = {
    cwd,
    hasUI: true,
    ui: { notify(message, level) { notifications.push({ message, level }); } },
    sessionManager: { getSessionId() { return currentSessionId; } },
  };
  return {
    pi, ctx, handlers, tools, entries, notifications,
    async emit(event, payload = {}) {
      const results = [];
      for (const handler of handlers.get(event) || []) results.push(await handler(payload, ctx));
      return results;
    },
  };
}

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-project-memory-')));
try {
  const projectionRoot = path.join(root, 'projection');
  const project = path.join(root, 'project');
  const memoryRoot = path.join(project, 'devrules', 'memory');
  const dataRoot = path.join(root, 'private-state');
  await Promise.all([
    fs.mkdir(projectionRoot, { recursive: true }),
    fs.mkdir(memoryRoot, { recursive: true }),
  ]);
  await Promise.all([
    fs.writeFile(path.join(memoryRoot, 'project-truth.md'), '# Project Truth\nPi memory injection is automatic.\n', 'utf8'),
    fs.writeFile(path.join(memoryRoot, 'decisions.md'), '# Decisions\nNo automatic truth promotion.\n', 'utf8'),
  ]);
  await stageProjectMemoryProjection(projectionRoot);

  const extension = await import(`${pathToFileURL(path.join(projectionRoot, 'pi-project-memory-extension.ts')).href}?v=${Date.now()}`);
  const h = harness(project);
  const service = extension.default(h.pi, { dataRoot });
  assert.deepEqual([...h.tools.keys()].sort(), [
    'devrules_project_memory_search',
    'devrules_project_memory_status',
  ]);
  assert.equal(service.host, 'pi');
  assert.equal(service.automaticCapture, 'candidate-only');
  assert.ok(h.handlers.has('before_agent_start'));

  const injectedBefore = (await h.emit('before_agent_start', { systemPrompt: 'base prompt' })).at(-1);
  assert.match(injectedBefore.systemPrompt, /DevRules project memory loadout/);
  assert.match(injectedBefore.systemPrompt, /Pi memory injection is automatic/);
  assert.match(injectedBefore.systemPrompt, /base prompt/);

  const loaded = await service.load(project);
  const bundle = createProjectMemoryBundle({
    projectId: loaded.projectId,
    source: {
      kind: 'context-block',
      sourceDigest: sourceDigestFromDigests(['c'.repeat(64)]),
      evidenceRefs: ['ctx-msg-cccccccccccccccccccccccc-1'],
      host: 'pi',
    },
    checkpoint: {
      goal: 'Keep context compression linked to project memory.',
      currentState: 'The Pi adapter is under verification.',
      completed: [],
      constraints: ['Keep Codex native.'],
      openLoops: ['Run runtime smoke.'],
      nextActions: ['Verify persistence.'],
    },
    candidates: [{
      kind: 'constraint',
      text: 'Only Pi enables the DevRules context adapter by default.',
      scope: 'host-adapters',
      confidence: 'high',
      evidenceRefs: ['ctx-msg-cccccccccccccccccccccccc-1'],
    }],
    retrievalHints: ['Pi default adapter'],
  });
  const recorded = await service.record(project, bundle);
  assert.equal(recorded.status, 'persisted');

  const status = await h.tools.get('devrules_project_memory_status').execute(
    'status', {}, new AbortController().signal, () => {}, h.ctx,
  );
  assert.equal(status.details.active, true);
  assert.equal(status.details.privateBundleCount, 1);
  assert.equal(status.details.repositoryTruthPromotion, 'never-automatic');
  assert.equal('_privatePaths' in status.details, false);

  const searched = await h.tools.get('devrules_project_memory_search').execute(
    'search', { query: 'Only Pi enables', limit: 8 }, new AbortController().signal, () => {}, h.ctx,
  );
  assert.equal(searched.details.resultCount, 1);
  assert.equal(searched.details.results[0].authority, 'conversation-candidate');

  const injectedAfter = (await h.emit('before_agent_start', { systemPrompt: 'base prompt' })).at(-1);
  assert.match(injectedAfter.systemPrompt, /Device-private project observations/);
  assert.match(injectedAfter.systemPrompt, /Only Pi enables the DevRules context adapter/);

  const failed = harness(project, 'failed-memory-session');
  extension.default(failed.pi, { dataRoot: root, homeDir: root });
  await assert.doesNotReject(
    failed.emit('before_agent_start', { systemPrompt: 'base prompt' }),
    'optional project-memory injection failures must not abort the Pi prompt',
  );
  assert.match(failed.notifications.at(-1).message, /project-memory injection deferred: unsafe project memory data root/);
  const injectionReceipts = failed.entries.filter((entry) => (
    entry.customType === 'devrules-project-memory-receipt' && entry.data?.status === 'failed'
  ));
  assert.equal(injectionReceipts.length, 1, 'a silently deferred memory injection must leave one receipt');
  assert.equal(injectionReceipts[0].data.lane, 'project-memory-injection');
  assert.match(injectionReceipts[0].data.error, /unsafe project memory data root/);

  console.log('Pi project memory extension selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
