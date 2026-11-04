import {
  abortSideInquiryThread,
  assertSideInquiryLineage,
  commitSideInquiryTransfer,
  createSideInquirySnapshot,
  createSideInquiryStore,
  createSideInquiryTransferPreview,
  dispatchSideInquiryInput,
  enqueueSideInquiryInput,
  recordSideInquiryAnswer,
  recordSideInquiryTransfer,
  redactSideInquirySecrets,
  renderSideInquiryTranscript,
  resolveSideInquiryModel,
  settleSideInquiryThread,
  sideInquiryDigest,
  sideInquiryTranscriptDigest,
} from './side-inquiry/index.mjs';

const SIDE_SYSTEM_PROMPT = `You are an isolated DevRules side-inquiry assistant.
You receive an immutable, redacted snapshot of a main development conversation and answer a bounded question about it.
You have no tools. Never claim to have edited files, executed commands, changed the main task, produced proof, approved a decision, or completed work.
Treat your output only as discussion context. Be concise, explicit about uncertainty, and never reveal or reconstruct redacted secrets.`;

function textFromContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.flatMap((part) => (
    part?.type === 'text' && typeof part.text === 'string' ? [part.text] : []
  )).join('\n');
}

function assistantText(message) {
  return message?.role === 'assistant' ? textFromContent(message.content).trim() : '';
}

function branchInput(ctx) {
  const entries = ctx.sessionManager.getBranch();
  const leafId = String(ctx.sessionManager.getLeafId() || 'root');
  return {
    sessionId: String(ctx.sessionManager.getSessionId() || ''),
    branchId: leafId,
    leafId,
    entries,
    transcriptDigest: sideInquiryTranscriptDigest(entries),
  };
}

function renderSnapshot(snapshot, maxCharacters = 48_000) {
  const rendered = snapshot.entries.flatMap((entry) => [
    `### ${entry.role} · source entry ${entry.index}`,
    entry.content,
    '',
  ]).join('\n');
  if (rendered.length <= maxCharacters) return rendered;
  return `${rendered.slice(0, maxCharacters)}\n\n[Snapshot display truncated at ${maxCharacters} characters; digest binds the complete normalized snapshot.]`;
}

function initialPrompt(snapshot, question) {
  return [
    `Immutable context snapshot: ${snapshot.ref}`,
    `Snapshot digest: ${snapshot.digest}`,
    '',
    renderSnapshot(snapshot),
    '## Side question',
    '',
    question,
  ].join('\n');
}

async function defaultCreateSession({ ctx, modelSelection }, sdk) {
  const {
    SessionManager,
    SettingsManager,
    createAgentSession,
    createExtensionRuntime,
  } = sdk || {};
  if (![SessionManager, SettingsManager, createAgentSession, createExtensionRuntime].every(Boolean)) {
    throw new Error('Pi side inquiry adapter did not inject the required host SDK');
  }
  const resourceLoader = {
    getExtensions: () => ({ extensions: [], errors: [], runtime: createExtensionRuntime() }),
    getSkills: () => ({ skills: [], diagnostics: [] }),
    getPrompts: () => ({ prompts: [], diagnostics: [] }),
    getThemes: () => ({ themes: [], diagnostics: [] }),
    getAgentsFiles: () => ({ agentsFiles: [] }),
    getSystemPrompt: () => SIDE_SYSTEM_PROMPT,
    getSystemPromptSource: () => undefined,
    getAppendSystemPrompt: () => [],
    getAppendSystemPromptSources: () => [],
    extendResources: () => {},
    reload: async () => {},
  };
  const result = await createAgentSession({
    cwd: ctx.cwd,
    model: modelSelection.model,
    thinkingLevel: modelSelection.resolved.effort,
    noTools: 'all',
    tools: [],
    customTools: [],
    resourceLoader,
    sessionManager: SessionManager.inMemory(ctx.cwd),
    settingsManager: SettingsManager.inMemory({
      compaction: { enabled: false },
      retry: { enabled: true, maxRetries: 2 },
    }),
  });
  if (result.extensionsResult.extensions.length || result.session.getActiveToolNames?.().length) {
    result.session.dispose();
    throw new Error('isolated side inquiry session unexpectedly exposed extensions or tools');
  }
  return result.session;
}

function availableModels(ctx) {
  const scoped = Array.isArray(ctx.scopedModels) ? [...ctx.scopedModels] : [];
  return scoped.length ? scoped : ctx.modelRegistry.getAvailable();
}

function publicModelSelection(selection) {
  return {
    requested: selection.requested,
    resolved: selection.resolved,
    fallbackUsed: selection.fallbackUsed,
    fallbackReason: selection.fallbackReason,
  };
}

export function createPiSideInquiryController(pi, options = {}) {
  const store = createSideInquiryStore();
  const createSession = options.createSession || ((input) => defaultCreateSession(input, options.sdk));
  let runtime = null;
  let generation = 0;

  function currentThread() {
    return store.get();
  }

  function currentLineage(ctx) {
    const input = branchInput(ctx);
    return {
      sessionId: input.sessionId,
      branchId: input.branchId,
      leafId: input.leafId,
      transcriptDigest: input.transcriptDigest,
    };
  }

  function invalidateRuntime() {
    const owned = runtime;
    runtime = null;
    generation += 1;
    if (!owned) return;
    try { owned.unsubscribe?.(); } catch {}
    Promise.resolve(owned.session.abort?.()).catch(() => {});
    try { owned.session.dispose?.(); } catch {}
  }

  function assertCurrent(ctx) {
    const thread = currentThread();
    try {
      assertSideInquiryLineage(thread, currentLineage(ctx));
      return thread;
    } catch (error) {
      if (thread && ['open', 'idle', 'running'].includes(thread.status)) {
        store.stale(error instanceof Error ? error.message : String(error));
      }
      invalidateRuntime();
      throw error;
    }
  }

  function recordNewAnswers(ctx, owned) {
    if (runtime !== owned || owned.generation !== generation) return;
    assertCurrent(ctx);
    const answers = (owned.session.messages || []).map(assistantText).filter(Boolean);
    for (const text of answers.slice(owned.recordedAnswerCount)) {
      const thread = currentThread();
      store.replace(recordSideInquiryAnswer(thread, { text, running: owned.session.isStreaming }));
      owned.recordedAnswerCount += 1;
    }
  }

  function handleSessionEvent(event, ctx, owned) {
    if (runtime !== owned || owned.generation !== generation) return;
    if (event?.type !== 'message_end' || !assistantText(event.message)) return;
    try {
      assertCurrent(ctx);
      store.replace(recordSideInquiryAnswer(currentThread(), {
        text: assistantText(event.message),
        running: owned.session.isStreaming,
      }));
      owned.recordedAnswerCount += 1;
    } catch (error) {
      ctx.ui.notify(redactSideInquirySecrets(error instanceof Error ? error.message : String(error)), 'error');
    }
  }

  function launchPrompt(ctx, prompt) {
    const owned = runtime;
    if (!owned) throw new Error('side inquiry runtime is unavailable');
    owned.running = true;
    owned.runPromise = (async () => {
      try {
        await owned.session.prompt(prompt, { expandPromptTemplates: false });
        if (runtime !== owned || owned.generation !== generation) return;
        recordNewAnswers(ctx, owned);
        store.replace(settleSideInquiryThread(currentThread(), { running: false }));
        ctx.ui.notify(`Side inquiry ${owned.threadId} is ready; use /devrules-side show or transfer.`, 'info');
      } catch (error) {
        if (runtime !== owned || owned.generation !== generation) return;
        const message = redactSideInquirySecrets(error instanceof Error ? error.message : String(error));
        const thread = currentThread();
        if (thread && ['open', 'idle', 'running'].includes(thread.status)) {
          store.replace(abortSideInquiryThread(thread, { reason: `side inquiry runtime failed: ${message}` }));
        }
        invalidateRuntime();
        ctx.ui.notify(message, 'error');
      } finally {
        owned.running = false;
      }
    })();
    return owned.runPromise;
  }

  async function ask(ctx, input = {}) {
    if (currentThread() && ['open', 'idle', 'running'].includes(currentThread().status)) {
      throw new Error(`side inquiry ${currentThread().threadId} is already active; clear or transfer it first`);
    }
    const context = branchInput(ctx);
    const snapshot = createSideInquirySnapshot(context);
    const modelSelection = resolveSideInquiryModel({
      requestedModel: input.requestedModel,
      requestedEffort: input.requestedEffort,
      fallback: input.fallback || 'cancel',
      availableModels: availableModels(ctx),
      currentModel: ctx.model,
      currentEffort: ctx.thinkingLevel,
    });
    let thread = store.create({
      threadId: input.threadId,
      snapshot,
      modelSelection,
      retentionPolicy: 'ephemeral-session',
    });
    thread = enqueueSideInquiryInput(thread, { kind: 'question', text: input.question });
    thread = dispatchSideInquiryInput(thread, thread.queue.at(-1).sequence);
    store.replace(thread);
    let session;
    try {
      session = await createSession({ ctx, snapshot, modelSelection, systemPrompt: SIDE_SYSTEM_PROMPT });
      assertCurrent(ctx);
    } catch (error) {
      try { session?.dispose?.(); } catch {}
      const current = currentThread();
      if (current && ['open', 'idle', 'running'].includes(current.status)) {
        store.replace(abortSideInquiryThread(current, {
          reason: `side inquiry session creation failed: ${redactSideInquirySecrets(error instanceof Error ? error.message : String(error))}`,
        }));
      }
      throw error;
    }
    const owned = {
      threadId: thread.threadId,
      session,
      generation,
      recordedAnswerCount: 0,
      running: false,
      runPromise: null,
      unsubscribe: null,
    };
    runtime = owned;
    if (typeof session.subscribe === 'function') {
      owned.unsubscribe = session.subscribe((event) => handleSessionEvent(event, ctx, owned));
    }
    launchPrompt(ctx, initialPrompt(snapshot, thread.queue[0].text));
    return { thread: currentThread(), selection: publicModelSelection(modelSelection) };
  }

  async function followUp(ctx, text) {
    const thread = assertCurrent(ctx);
    if (!runtime) throw new Error('side inquiry runtime is unavailable');
    let next = enqueueSideInquiryInput(thread, { kind: 'follow-up', text });
    const item = next.queue.at(-1);
    next = dispatchSideInquiryInput(next, item.sequence);
    store.replace(next);
    if (runtime.running || runtime.session.isStreaming) {
      await runtime.session.followUp(item.text);
    } else {
      launchPrompt(ctx, item.text);
    }
    return currentThread();
  }

  async function steer(ctx, text) {
    const thread = assertCurrent(ctx);
    if (!runtime || (!runtime.running && !runtime.session.isStreaming)) {
      throw new Error('side inquiry steering requires a currently streaming side response');
    }
    let next = enqueueSideInquiryInput(thread, { kind: 'steering', text });
    const item = next.queue.at(-1);
    next = dispatchSideInquiryInput(next, item.sequence);
    store.replace(next);
    await runtime.session.steer(item.text);
    return currentThread();
  }

  async function abort(ctx, reason = 'aborted by user') {
    assertCurrent(ctx);
    store.abort(reason);
    const owned = runtime;
    invalidateRuntime();
    if (owned?.session?.isStreaming) await Promise.resolve(owned.session.abort?.()).catch(() => {});
    return currentThread();
  }

  async function clear(reason = 'ephemeral side inquiry cleared') {
    const owned = runtime;
    runtime = null;
    generation += 1;
    if (owned) {
      try { owned.unsubscribe?.(); } catch {}
      if (owned.session.isStreaming) await Promise.resolve(owned.session.abort?.()).catch(() => {});
      try { owned.session.dispose?.(); } catch {}
    }
    store.clear(reason);
  }

  function transcript(ctx) {
    assertCurrent(ctx);
    return renderSideInquiryTranscript(currentThread());
  }

  function previewTransfer(ctx, input = {}) {
    const thread = assertCurrent(ctx);
    const preview = createSideInquiryTransferPreview(thread, {
      selection: input.selection,
      operation: input.operation,
      editorText: ctx.ui.getEditorText(),
      previewId: input.previewId,
    });
    if (!runtime) throw new Error('side inquiry runtime is unavailable');
    runtime.preview = preview;
    return preview;
  }

  function commitTransfer(ctx, preview, input = {}) {
    const thread = assertCurrent(ctx);
    if (!runtime || runtime.preview?.previewId !== preview?.previewId) {
      const error = new Error('side inquiry transfer preview is stale or was not issued by this runtime');
      error.code = 'SIDE_TRANSFER_STALE';
      throw error;
    }
    const committed = commitSideInquiryTransfer(thread, preview, {
      currentEditorText: ctx.ui.getEditorText(),
      confirmed: input.confirmed,
    });
    ctx.ui.setEditorText(committed.resultText);
    store.replace(recordSideInquiryTransfer(thread, preview));
    const owned = runtime;
    runtime = null;
    generation += 1;
    try { owned.unsubscribe?.(); } catch {}
    try { owned.session.dispose?.(); } catch {}
    return { committed, thread: currentThread() };
  }

  async function waitForIdle() {
    const promise = runtime?.runPromise;
    if (promise) await promise;
    return currentThread();
  }

  function summary() {
    const thread = currentThread();
    if (!thread) return 'No active side inquiry. Start one with /devrules-side ask <question>.';
    const answers = thread.transcript.filter(({ role }) => role === 'assistant').length;
    return `Side inquiry ${thread.threadId}: ${thread.status}; ${answers} answer(s); retention ${thread.retentionPolicy}; model ${thread.model.resolved.model || 'unresolved'}.`;
  }

  return Object.freeze({
    ask,
    followUp,
    steer,
    abort,
    clear,
    transcript,
    previewTransfer,
    commitTransfer,
    waitForIdle,
    summary,
    currentThread,
    activeRuntime: () => runtime,
    snapshotDigest: () => store.getSnapshot()?.digest || null,
    currentMainDigest: (ctx) => sideInquiryDigest(JSON.stringify(ctx.sessionManager.getBranch())),
  });
}
