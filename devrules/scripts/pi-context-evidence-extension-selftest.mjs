#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { buildHostProjection, compileModuleCatalog } from './devrules-lib/modules/index.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function stageContextEvidenceProjection(root) {
  const catalog = await compileModuleCatalog(templateRoot);
  const plan = buildHostProjection(catalog, { host: 'pi', channel: 'pi-extension' });
  assert.equal(plan.status, 'pass', plan.issues.join('; '));
  const selected = plan.files.filter((file) => (
    file.target.startsWith('context-management/')
    || file.target.startsWith('project-memory/')
    || file.target === 'retrospective-privacy.mjs'
    || file.target === 'safe-files.mjs'
    || file.target === 'pi-context-evidence-extension.ts'
  ));
  for (const file of selected) {
    const target = path.join(root, ...file.target.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content, 'utf8');
  }
  return plan;
}

function assistant(id, name, args) {
  return {
    role: 'assistant',
    content: [{ type: 'toolCall', id, name, arguments: args }],
    timestamp: 1,
  };
}

function result(id, name, text, extra = {}) {
  return {
    role: 'toolResult',
    toolCallId: id,
    toolName: name,
    content: [{ type: 'text', text }],
    timestamp: 2,
    ...extra,
  };
}

function harness(messages) {
  const handlers = new Map();
  const tools = new Map();
  const commands = new Map();
  const entries = messages.map((message, index) => ({
    id: `entry-${index}`,
    parentId: index === 0 ? null : `entry-${index - 1}`,
    type: 'message',
    message,
  }));
  const pi = {
    registerTool(definition) { tools.set(definition.name, definition); },
    registerCommand(name, definition) { commands.set(name, definition); },
    on(name, handler) {
      const list = handlers.get(name) || [];
      list.push(handler);
      handlers.set(name, list);
    },
  };
  const ctx = {
    sessionManager: { getBranch: () => entries },
    hasUI: false,
    mode: 'print',
    ui: {
      notify() {},
      async editor() {},
    },
  };
  return { pi, ctx, handlers, tools, commands, entries };
}

const rawMessages = [
  assistant('tc-evidence', 'bash', { command: 'npm run build' }),
  result(
    'tc-evidence',
    'bash',
    `${Array.from({ length: 8_000 }, (_, index) => `trace ${index}`).join('\n')}\nError: compile failed at src/app.ts:42\nCommand exited with code 2`,
  ),
];

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-context-evidence-')));
try {
  await stageContextEvidenceProjection(root);
  const extension = await import(`${pathToFileURL(path.join(root, 'pi-context-evidence-extension.ts')).href}?v=${Date.now()}`);
  const h = harness(rawMessages);
  const registration = extension.default(h.pi, { hostId: 'pi', mode: 'active' });
  assert.equal(registration.mode, 'active');
  assert.deepEqual(registration.toolNames, ['devrules_context_evidence']);
  assert.deepEqual([...h.tools.keys()], ['devrules_context_evidence']);
  assert.ok(h.commands.has('devrules-context-evidence'));
  assert.equal(h.handlers.get('context').length, 1);

  const projected = await h.handlers.get('context')[0]({ messages: structuredClone(rawMessages) }, h.ctx);
  assert.ok(projected?.messages, 'large tool output should be projected before provider input');
  const compactText = projected.messages[1].content[0].text;
  assert.match(compactText, /DEVRULES_CONTEXT_EVIDENCE/);
  assert.match(compactText, /Outcome: fail/);
  assert.match(compactText, /src\/app\.ts:42/);
  assert.equal(rawMessages[1].content[0].text.includes('trace 7999'), true, 'host transcript remains unchanged');
  const evidenceId = compactText.match(/ctx-evidence-[0-9a-f]{24}/)?.[0];
  assert.ok(evidenceId);

  const tool = h.tools.get('devrules_context_evidence');
  const statusResult = await tool.execute('status-call', {}, new AbortController().signal, undefined, h.ctx);
  assert.equal(statusResult.details.operation, 'context-evidence-status');
  assert.equal(statusResult.details.compressibleToolResultCount, 1);
  const recoveryResult = await tool.execute(
    'recover-call',
    { evidence_id: evidenceId, max_chars: 4_000 },
    new AbortController().signal,
    undefined,
    h.ctx,
  );
  assert.equal(recoveryResult.details.operation, 'recover-context-evidence');
  assert.equal(recoveryResult.details.evidence.evidenceId, evidenceId);
  assert.equal(recoveryResult.details.truncated, true);

  const shadowHarness = harness(rawMessages);
  const shadowRegistration = extension.default(shadowHarness.pi, { hostId: 'pi' });
  assert.equal(shadowRegistration.mode, 'shadow');
  assert.equal(await shadowHarness.handlers.get('context')[0]({ messages: structuredClone(rawMessages) }, shadowHarness.ctx), undefined);
  const shadowStatus = await shadowHarness.tools.get('devrules_context_evidence').execute(
    'shadow-status', {}, new AbortController().signal, undefined, shadowHarness.ctx,
  );
  assert.equal(shadowStatus.details.mode, 'shadow');
  assert.equal(shadowStatus.details.lastProjection.replacedMessageCount, 1);
  assert.equal(JSON.stringify(shadowStatus.details.lastProjection).includes('trace 7999'), false);

  const offHarness = harness(rawMessages);
  const offRegistration = extension.default(offHarness.pi, { hostId: 'pi', mode: 'off' });
  assert.equal(offRegistration.mode, 'off');
  assert.equal(await offHarness.handlers.get('context')[0]({ messages: structuredClone(rawMessages) }, offHarness.ctx), undefined);
  const offStatus = await offHarness.tools.get('devrules_context_evidence').execute(
    'off-status', {}, new AbortController().signal, undefined, offHarness.ctx,
  );
  assert.equal(offStatus.details.lastProjection, null);

  process.stdout.write('Pi context evidence extension selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
