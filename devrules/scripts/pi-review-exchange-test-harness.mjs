import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function stageReviewExchangeExtension(root) {
  await fs.mkdir(path.join(root, 'review-exchange'), { recursive: true });
  const sdkRoot = path.join(root, 'node_modules', '@earendil-works', 'pi-coding-agent');
  await fs.mkdir(sdkRoot, { recursive: true });
  await fs.writeFile(path.join(sdkRoot, 'package.json'), `${JSON.stringify({ type: 'module', exports: './index.js' })}\n`, 'utf8');
  await fs.writeFile(path.join(sdkRoot, 'index.js'), 'export {};\n', 'utf8');
  for (const name of ['pi-review-exchange-extension.ts', 'pi-review-exchange-controller.mjs', 'action-envelope.mjs', 'safeguard-sensitive-paths.mjs', 'safeguard-shell-segments.mjs', 'safeguard-javascript-literals.mjs']) {
    await fs.copyFile(path.join(templateRoot, 'hooks', name), path.join(root, name));
  }
  await fs.copyFile(path.join(templateRoot, 'scripts', 'devrules-lib', 'safe-files.mjs'), path.join(root, 'safe-files.mjs'));
  for (const name of ['annotations.mjs', 'contract.mjs', 'diff.mjs', 'index.mjs', 'phase-gate.mjs', 'state-machine.mjs', 'store.mjs']) {
    await fs.copyFile(path.join(templateRoot, 'scripts', 'devrules-lib', 'review-exchange', name), path.join(root, 'review-exchange', name));
  }
}

export function reviewExchangeHarness(options = {}) {
  const handlers = new Map();
  const commands = new Map();
  const notifications = [];
  const editorPreviews = [];
  const confirmations = [];
  const appendedEntries = [];
  const editorResponses = [...(options.editorResponses || [])];
  let editorText = String(options.editorText || '');
  let confirmResult = options.confirmResult ?? true;
  const pi = {
    on(name, handler) {
      const values = handlers.get(name) || [];
      values.push(handler);
      handlers.set(name, values);
    },
    registerCommand(name, command) { commands.set(name, command); },
    appendEntry(type, value) { appendedEntries.push({ type, value }); },
  };
  const ctx = {
    cwd: path.resolve(options.cwd || templateRoot),
    hasUI: true,
    mode: 'tui',
    ui: {
      notify(message, level) { notifications.push({ message: String(message), level }); },
      async editor(title, value) {
        editorPreviews.push({ title, value });
        return editorResponses.length ? editorResponses.shift() : value;
      },
      async confirm(title, message) {
        confirmations.push({ title, message });
        return confirmResult;
      },
      getEditorText: () => editorText,
      setEditorText: (value) => { editorText = String(value); },
    },
  };
  const emit = async (name, event = {}) => {
    const results = [];
    for (const handler of handlers.get(name) || []) results.push(await handler(event, ctx));
    return results;
  };
  return {
    pi,
    ctx,
    handlers,
    commands,
    notifications,
    editorPreviews,
    confirmations,
    appendedEntries,
    emit,
    setConfirmResult(value) { confirmResult = value; },
  };
}
