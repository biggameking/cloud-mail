import crypto from 'node:crypto';

import { OrchestrationError, orchestrationDigest } from './orchestration/index.mjs';
import {
  CLEAN_ROOM_DIAGNOSTIC_PARAMETER_SCHEMA,
  CLEAN_ROOM_REQUIRED_EXCLUSIONS,
  CLEAN_ROOM_SYSTEM_PROMPT,
  cleanRoomTextFromContent,
  cleanRoomUsageTokens,
  findCleanRoomAssistantMessage,
  parseCleanRoomJsonResult,
  normalizeCleanRoomDiagnosticOutput,
  normalizeCleanRoomDiagnosticRequest,
  renderCleanRoomDiagnosticPrompt,
} from './pi-clean-room-diagnostic-contract.mjs';
import {
  PI_DIAGNOSTIC_MODEL_ROLES,
  resolvePiDiagnosticModelProfile,
} from './pi-local-model-profiles.mjs';
import {
  PI_CLEAN_ROOM_DIAGNOSTIC_TOOLS,
  createCleanRoomDiagnosticTools,
  createFrozenDiagnosticWorktree,
} from './pi-clean-room-diagnostic-workspace.mjs';

export { CLEAN_ROOM_DIAGNOSTIC_PARAMETER_SCHEMA, PI_CLEAN_ROOM_DIAGNOSTIC_TOOLS };

function emptyResourceLoader(createExtensionRuntime) {
  return {
    getExtensions: () => ({ extensions: [], errors: [], runtime: createExtensionRuntime() }),
    getSkills: () => ({ skills: [], diagnostics: [] }),
    getPrompts: () => ({ prompts: [], diagnostics: [] }),
    getThemes: () => ({ themes: [], diagnostics: [] }),
    getAgentsFiles: () => ({ agentsFiles: [] }),
    getSystemPrompt: () => CLEAN_ROOM_SYSTEM_PROMPT,
    getSystemPromptSource: () => undefined,
    getAppendSystemPrompt: () => [],
    getAppendSystemPromptSources: () => [],
    extendResources: () => {},
    reload: async () => {},
  };
}

async function defaultCreateSession(input, sdk) {
  const { SessionManager, SettingsManager, createAgentSession, createExtensionRuntime } = sdk || {};
  if (![SessionManager, SettingsManager, createAgentSession, createExtensionRuntime].every(Boolean)) {
    throw new OrchestrationError('ORCH_PI_SDK_MISSING', 'clean-room diagnostic runner did not receive the required Pi SDK');
  }
  const names = input.tools.map(({ name }) => name);
  const result = await createAgentSession({
    cwd: input.workspace.path,
    model: input.model,
    thinkingLevel: input.thinkingLevel,
    tools: names,
    customTools: input.tools,
    resourceLoader: emptyResourceLoader(createExtensionRuntime),
    sessionManager: SessionManager.inMemory(input.workspace.path),
    settingsManager: SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: true, maxRetries: 1 } }),
  });
  const session = result.session;
  const abort = () => Promise.resolve(session.abort?.()).catch(() => undefined);
  input.signal?.addEventListener('abort', abort, { once: true });
  try {
    const activeNames = session.getActiveToolNames?.() || [];
    if (JSON.stringify([...activeNames].sort()) !== JSON.stringify([...names].sort())
      || (result.extensionsResult?.extensions || []).length) {
      throw new OrchestrationError('ORCH_TOOL_CLOSURE_FAILED', 'clean-room session exposed tools or extensions outside the exact closure');
    }
    if (input.signal?.aborted) throw input.signal.reason || new OrchestrationError('ORCH_ABORTED', 'clean-room session aborted before prompt');
    await session.prompt(input.prompt, { expandPromptTemplates: false });
    const messages = [...session.messages];
    const assistant = findCleanRoomAssistantMessage(messages);
    if (!assistant) throw new OrchestrationError('ORCH_PI_EMPTY_RESULT', 'Pi diagnostic worker returned no assistant result');
    if (assistant.stopReason === 'error' || assistant.stopReason === 'aborted') {
      throw new OrchestrationError('ORCH_PI_SESSION_FAILED', assistant.errorMessage || `Pi diagnostic worker stopped with ${assistant.stopReason}`);
    }
    return {
      output: parseCleanRoomJsonResult(cleanRoomTextFromContent(assistant.content)),
      usageTokens: cleanRoomUsageTokens(messages),
      sessionReceipt: {
        kind: 'in-memory-fresh',
        parentSessionInherited: false,
        resumed: false,
        extensionsLoaded: 0,
        skillsLoaded: 0,
        agentsFilesLoaded: 0,
      },
    };
  } finally {
    input.signal?.removeEventListener('abort', abort);
    try { session.dispose?.(); } catch {}
  }
}

async function settleAfterAbort(promise, graceMs = 5000) {
  let timer;
  try {
    await Promise.race([
      promise.catch(() => undefined),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new OrchestrationError('ORCH_HANDLER_ABORT_UNCONFIRMED', 'clean-room session did not settle after abort')), graceMs); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function cleanError(error, details) {
  if (error instanceof OrchestrationError) {
    return new OrchestrationError(error.code, error.message, { ...error.details, ...details });
  }
  return new OrchestrationError('ORCH_DIAGNOSTIC_EXECUTION_FAILED', error instanceof Error ? error.message : String(error), details);
}

export function createPiCleanRoomDiagnosticRunner(options = {}) {
  const executeSession = options.cleanRoomCreateSession
    || ((input) => defaultCreateSession(input, options.sdk));
  const verifiedD1Runs = options.verifiedD1Runs || new Map();

  async function diagnose(ctx, requestInput, externalSignal) {
    const request = normalizeCleanRoomDiagnosticRequest(requestInput);
    if (request.stage === 'D2') {
      const d1 = verifiedD1Runs.get(request.admission.d1ReceiptDigest);
      if (!d1
        || d1.taskId !== request.taskId
        || d1.baselineRevision !== request.baselineRevision
        || d1.oracleId !== request.factPacket.problemOracle.id
        || d1.selectedTestDigest !== request.admission.selectedTestDigest) {
        throw new OrchestrationError(
          'ORCH_DIAGNOSTIC_ADMISSION_DENIED',
          'D2 admission is not bound to a verified D1 receipt from this runner',
        );
      }
    }
    const role = PI_DIAGNOSTIC_MODEL_ROLES[request.stage];
    const startedAt = new Date().toISOString();
    const runId = `clean-room-run-${orchestrationDigest(`${request.taskId}\0${request.stage}\0${request.baselineRevision}\0${crypto.randomUUID()}`)
      .slice('sha256:'.length, 'sha256:'.length + 24)}`;
    const profile = await resolvePiDiagnosticModelProfile(ctx, request.stage, {
      profileResolver: options.cleanRoomProfileResolver,
      profilePath: options.cleanRoomProfilePath || options.profilePath,
      homeDir: options.homeDir,
    });
    const workspace = await createFrozenDiagnosticWorktree(ctx, request, runId, options);
    const tools = createCleanRoomDiagnosticTools(workspace.path, request.allowedPaths);
    const controller = new AbortController();
    const relayAbort = () => {
      const reason = externalSignal?.reason;
      controller.abort(reason instanceof OrchestrationError
        ? reason
        : new OrchestrationError('ORCH_ABORTED', reason instanceof Error ? reason.message : 'clean-room diagnostic aborted by caller'));
    };
    if (externalSignal?.aborted) relayAbort();
    else externalSignal?.addEventListener('abort', relayAbort, { once: true });
    let timer;
    let executionError = null;
    let sessionResult = null;
    let mutationAudit = null;
    let cleanup = { state: 'pending' };
    const sessionPromise = Promise.resolve().then(() => executeSession({
      ctx,
      request,
      role,
      model: profile.model,
      thinkingLevel: profile.thinkingLevel,
      workspace,
      tools,
      prompt: renderCleanRoomDiagnosticPrompt(request),
      signal: controller.signal,
    }));
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new OrchestrationError('ORCH_DIAGNOSTIC_TIMEOUT', `clean-room diagnostic exceeded ${request.budget.timeoutMs}ms`);
        controller.abort(error);
        reject(error);
      }, request.budget.timeoutMs);
    });
    try {
      sessionResult = await Promise.race([sessionPromise, timeoutPromise]);
      if (!sessionResult || typeof sessionResult !== 'object' || !Object.hasOwn(sessionResult, 'output')) {
        throw new OrchestrationError('ORCH_DIAGNOSTIC_EXECUTION_FAILED', 'clean-room session returned no structured output');
      }
      if (!Number.isSafeInteger(sessionResult.usageTokens) || sessionResult.usageTokens < 0) {
        throw new OrchestrationError('ORCH_USAGE_INVALID', 'clean-room session usageTokens must be a non-negative integer');
      }
      if (sessionResult.usageTokens > request.budget.maxTokens) {
        throw new OrchestrationError('ORCH_DIAGNOSTIC_TOKEN_BUDGET_EXCEEDED', 'clean-room diagnostic exceeded its token budget');
      }
      sessionResult = { ...sessionResult, output: normalizeCleanRoomDiagnosticOutput(sessionResult.output, request) };
    } catch (error) {
      executionError = error;
      if (controller.signal.aborted) {
        try { await settleAfterAbort(sessionPromise); } catch (settleError) { executionError = settleError; }
      }
    } finally {
      if (timer) clearTimeout(timer);
      externalSignal?.removeEventListener('abort', relayAbort);
      try { mutationAudit = await workspace.audit(); } catch (error) { executionError = executionError || error; }
      try { cleanup = await workspace.cleanup(); } catch (error) {
        cleanup = { state: 'failed', error: { code: error.code || 'ORCH_WORKSPACE_CLEANUP_FAILED', message: error.message } };
        executionError = new OrchestrationError('ORCH_WORKSPACE_CLEANUP_FAILED', 'clean-room worktree cleanup failed', { cause: cleanup.error });
      }
    }

    const commonDetails = {
      runId,
      stage: request.stage,
      role,
      baselineRevision: request.baselineRevision,
      workspaceIdentity: workspace.identity,
      mutationAudit,
      cleanup,
      acceptanceOwner: 'primary-agent',
    };
    if (mutationAudit?.changedPaths?.length) {
      throw new OrchestrationError(
        'ORCH_READ_ONLY_WORKSPACE_MUTATED',
        `clean-room diagnostic changed read-only worktree path(s): ${mutationAudit.changedPaths.join(', ')}`,
        commonDetails,
      );
    }
    if (executionError) throw cleanError(executionError, commonDetails);

    const outputDigest = orchestrationDigest(sessionResult.output);
    const receiptCore = {
      schemaVersion: 1,
      receiptType: 'devrules-clean-room-diagnostic',
      runId,
      status: 'succeeded',
      stage: request.stage,
      role,
      taskId: request.taskId,
      oracleId: request.factPacket.problemOracle.id,
      inputDigest: orchestrationDigest({
        stage: request.stage,
        admission: request.admission,
        factPacket: request.factPacket,
        newRawEvidence: request.newRawEvidence,
        allowedPaths: request.allowedPaths,
      }),
      baseline: {
        revision: request.baselineRevision,
        digest: orchestrationDigest({ repository: workspace.repository, revision: request.baselineRevision }),
        workspaceIdentity: workspace.identity,
        mode: 'detached-read-only-worktree',
      },
      contextPolicy: {
        freshContext: true,
        parentSessionInherited: false,
        resumeAllowed: false,
        backgroundAllowed: false,
        excludedContext: [...CLEAN_ROOM_REQUIRED_EXCLUSIONS],
      },
      modelProfile: profile.receipt,
      toolClosure: {
        exposed: tools.map(({ name }) => name),
        digest: orchestrationDigest(tools.map(({ name }) => name)),
        writeTools: 0,
        shellTools: 0,
        networkTools: 0,
      },
      session: sessionResult.sessionReceipt || {
        kind: 'fresh-session-adapter', parentSessionInherited: false, resumed: false,
      },
      budget: {
        timeoutMs: request.budget.timeoutMs,
        maxTokens: request.budget.maxTokens,
        usageTokens: sessionResult.usageTokens,
      },
      outputDigest,
      selectedTestDigest: orchestrationDigest(sessionResult.output.selectedTest),
      mutationAudit,
      cleanup,
      acceptance: {
        owner: { kind: 'agent', id: 'primary-agent' },
        state: 'pending-primary-agent-experiment',
        automaticAcceptance: false,
        diagnosticCanFix: false,
      },
      limitations: [
        'provider-server-side-context-erasure-cannot-be-proven-by-the-local-adapter',
        'diagnostic-output-is-hypothesis-evidence-not-a-fix-claim',
        'primary-agent-must-run-the-selected-test-and-append-the-frozen-report-to-diagnosticRuns',
      ],
      startedAt,
      completedAt: new Date().toISOString(),
    };
    const receipt = Object.freeze({ ...receiptCore, digest: orchestrationDigest(receiptCore) });
    if (request.stage === 'D1') {
      if (verifiedD1Runs.size >= 64) verifiedD1Runs.delete(verifiedD1Runs.keys().next().value);
      verifiedD1Runs.set(receipt.digest, Object.freeze({
        taskId: request.taskId,
        baselineRevision: request.baselineRevision,
        oracleId: request.factPacket.problemOracle.id,
        selectedTestDigest: receipt.selectedTestDigest,
      }));
    }
    return Object.freeze({
      result: sessionResult.output,
      receipt,
    });
  }

  return Object.freeze({ diagnose });
}
