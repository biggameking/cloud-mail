import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function stageSideInquiryExtension(root) {
  await fs.mkdir(path.join(root, 'side-inquiry'), { recursive: true });
  const sdkRoot = path.join(root, 'node_modules', '@earendil-works', 'pi-coding-agent');
  await fs.mkdir(sdkRoot, { recursive: true });
  await fs.writeFile(path.join(sdkRoot, 'package.json'), `${JSON.stringify({ type: 'module', exports: './index.js' })}\n`, 'utf8');
  await fs.writeFile(path.join(sdkRoot, 'index.js'), [
    'export const SessionManager = {};',
    'export const SettingsManager = {};',
    'export const createAgentSession = async () => { throw new Error("test must inject createSession"); };',
    'export const createExtensionRuntime = () => ({});',
    '',
  ].join('\n'), 'utf8');
  await fs.copyFile(path.join(templateRoot, 'hooks', 'pi-side-inquiry-extension.ts'), path.join(root, 'side-inquiry-extension.ts'));
  await fs.copyFile(path.join(templateRoot, 'hooks', 'pi-side-inquiry-controller.mjs'), path.join(root, 'pi-side-inquiry-controller.mjs'));
  for (const name of ['contract.mjs', 'index.mjs', 'store.mjs', 'thread.mjs', 'transfer.mjs']) {
    await fs.copyFile(path.join(templateRoot, 'scripts', 'devrules-lib', 'side-inquiry', name), path.join(root, 'side-inquiry', name));
  }
}

export function sideInquiryHarness(options = {}) {
  const handlers = new Map();
  const commands = new Map();
  const notifications = [];
  const editorPreviews = [];
  const confirmations = [];
  const entries = options.entries || [
    { type: 'message', id: 'main-u1', parentId: null, message: { role: 'user', content: 'Main question' } },
    { type: 'message', id: 'main-a1', parentId: 'main-u1', message: { role: 'assistant', content: 'Main answer' } },
  ];
  let sessionId = options.sessionId || 'main-session';
  let leafId = options.leafId || entries.at(-1)?.id || 'root';
  let editorText = options.editorText || '';
  let confirmResult = options.confirmResult ?? true;
  const pi = {
    on(name, handler) {
      const list = handlers.get(name) || [];
      list.push(handler);
      handlers.set(name, list);
    },
    registerCommand(name, command) { commands.set(name, command); },
  };
  const currentModel = options.currentModel || { provider: 'provider-a', id: 'current', reasoning: true };
  const models = options.models || [currentModel, { provider: 'provider-b', id: 'alternate', reasoning: true }];
  const ctx = {
    cwd: templateRoot,
    hasUI: true,
    mode: 'tui',
    model: currentModel,
    thinkingLevel: 'medium',
    scopedModels: models.map((model) => ({ model })),
    modelRegistry: { getAvailable: () => models, find: (provider, id) => models.find((model) => model.provider === provider && model.id === id) },
    sessionManager: {
      getBranch: () => entries,
      getSessionId: () => sessionId,
      getLeafId: () => leafId,
    },
    ui: {
      notify(message, level) { notifications.push({ message, level }); },
      async editor(title, value) { editorPreviews.push({ title, value }); return value; },
      async confirm(title, message) { confirmations.push({ title, message }); return confirmResult; },
      getEditorText: () => editorText,
      setEditorText: (value) => { editorText = value; },
    },
  };
  const emit = async (name, event) => {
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
    entries,
    emit,
    editorText: () => editorText,
    setEditorText: (value) => { editorText = value; },
    setConfirmResult: (value) => { confirmResult = value; },
    setSessionId: (value) => { sessionId = value; },
    setLeafId: (value) => { leafId = value; },
  };
}

export function fakeSideSessionFactory(options = {}) {
  const sessions = [];
  const responses = [...(options.responses || ['Side answer'])];
  const deferred = [];
  const createSession = async (input) => {
    const listeners = new Set();
    const session = {
      messages: [],
      isStreaming: false,
      prompts: [],
      followUps: [],
      steering: [],
      disposed: false,
      aborted: false,
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      async prompt(text) {
        this.prompts.push(text);
        this.messages.push({ role: 'user', content: text });
        this.isStreaming = true;
        if (options.deferred) await new Promise((resolve, reject) => deferred.push({ resolve, reject, session: this }));
        if (this.aborted) throw new Error('fake side session aborted');
        const response = responses.shift() || `Response ${this.prompts.length}`;
        const message = { role: 'assistant', content: [{ type: 'text', text: response }] };
        this.messages.push(message);
        for (const listener of listeners) listener({ type: 'message_end', message });
        this.isStreaming = false;
      },
      async followUp(text) { this.followUps.push(text); },
      async steer(text) { this.steering.push(text); },
      async abort() { this.aborted = true; this.isStreaming = false; for (const gate of deferred.splice(0)) gate.resolve(); },
      dispose() { this.disposed = true; },
      getActiveToolNames: () => [],
    };
    sessions.push({ input, session });
    return session;
  };
  return {
    createSession,
    sessions,
    releaseNext: () => deferred.shift()?.resolve(),
    rejectNext: (error) => deferred.shift()?.reject(error),
  };
}
