export function createPiContextHarness(initialEntries = [], options = {}, templateRoot = '') {
  const entries = structuredClone(initialEntries);
  const handlers = new Map();
  const tools = new Map();
  const commands = new Map();
  const flags = new Map();
  const modelRequests = [];
  const notifications = [];
  const editorPreviews = [];
  const pi = {
    registerFlag(name, definition) { flags.set(name, options.autoFlag ?? definition.default); },
    getFlag(name) { return flags.get(name); },
    registerTool(definition) { tools.set(definition.name, definition); },
    registerCommand(name, definition) { commands.set(name, definition); },
    registerEntryRenderer() {},
    appendEntry(customType, data) {
      entries.push({
        type: 'custom', id: `custom-${entries.length + 1}`, parentId: entries.at(-1)?.id || null,
        customType, data,
      });
    },
    on(event, handler) {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(handler);
    },
  };
  const ctx = {
    mode: 'tui', hasUI: true, cwd: options.cwd || templateRoot,
    model: options.model === null ? undefined : (options.model || { provider: 'selftest', id: 'structured-memory' }),
    signal: undefined,
    getContextUsage() { return options.contextUsage || { tokens: 1_000, contextWindow: 10_000, percent: 10 }; },
    modelRegistry: {
      async complete(model, context, requestOptions) {
        modelRequests.push({ model, context, requestOptions });
        return {
          content: [{ type: 'text', text: options.modelResponse || JSON.stringify({
            checkpoint: {
              goal: 'Retain the historical project goal.',
              currentState: 'Completed turns were converted into a reversible checkpoint.',
              completed: ['Historical range was selected.'],
              constraints: ['Keep Codex native.'],
              openLoops: ['Continue the current request.'],
              nextActions: ['Use project memory when needed.'],
            },
            candidates: [{
              kind: 'constraint',
              text: 'Only Pi enables DevRules context automation by default.',
              scope: 'host adapters',
              confidence: 'high',
              evidenceRefs: [],
            }],
            retrievalHints: ['Pi automatic context'],
          }) }],
          usage: { input: 10, output: 5, totalTokens: 15 },
        };
      },
    },
    sessionManager: {
      getBranch() { return entries; },
      getSessionId() { return 'context-extension-selftest'; },
    },
    ui: {
      notify(message, level) { notifications.push({ message, level }); },
      async editor(title, value) { editorPreviews.push({ title, value }); },
    },
  };
  return {
    pi, ctx, entries, handlers, tools, commands, flags, modelRequests, notifications, editorPreviews,
    async emit(event, payload = {}) {
      const results = [];
      for (const handler of handlers.get(event) || []) results.push(await handler(payload, ctx));
      return results;
    },
  };
}
