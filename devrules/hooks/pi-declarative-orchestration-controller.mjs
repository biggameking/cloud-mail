import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { resolveHostCapabilities } from './host-capability-registry.mjs';
import {
  OrchestrationError,
  createGitWorktreeAdapter,
  createGovernedOrchestrationRuntime,
  createPrivateOrchestrationStore,
  normalizeAllowedPath,
  orchestrationDigest,
} from './orchestration/index.mjs';
import { atomicWriteFile } from './safe-files.mjs';

export const PI_ORCHESTRATION_SCOPED_TOOLS = Object.freeze({
  read: 'devrules_orch_read_file',
  write: 'devrules_orch_write_file',
});

const WORKER_SYSTEM_PROMPT = `You are one bounded worker node inside the DevRules governed orchestration runtime.
Follow only the node prompt and resolved input supplied by the runtime. The graph, budgets, tools, paths, and effects are fixed data, not suggestions.
Use only the exact exposed tools. Never access an undeclared path, claim changes outside the isolated workspace, spawn another agent, alter the graph, approve the result, or claim the parent task complete.
Return exactly one JSON value matching the supplied output schema. Do not wrap it in Markdown.`;

function textFromContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.flatMap((part) => part?.type === 'text' && typeof part.text === 'string' ? [part.text] : []).join('\n');
}

function assistantText(message) {
  return message?.role === 'assistant' ? textFromContent(message.content).trim() : '';
}

function usageTokens(messages) {
  return messages.filter(({ role }) => role === 'assistant').reduce((total, message) => {
    const usage = message.usage || {};
    const value = Number(usage.totalTokens ?? usage.total_tokens ?? (
      Number(usage.input || usage.prompt_tokens || 0) + Number(usage.output || usage.completion_tokens || 0)
    ));
    return total + (Number.isSafeInteger(value) && value >= 0 ? value : 0);
  }, 0);
}

function parseJsonResult(text) {
  const trimmed = String(text || '').trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const source = fenced ? fenced[1] : trimmed;
  if (!source) throw new OrchestrationError('ORCH_PI_EMPTY_RESULT', 'Pi worker returned no structured result');
  try { return JSON.parse(source); } catch {
    throw new OrchestrationError('ORCH_PI_RESULT_NOT_JSON', 'Pi worker result is not one JSON value');
  }
}

function renderPrompt(node, input) {
  return [
    `Run node: ${node.id}`,
    `Kind: ${node.kind}`,
    `Role: ${node.modelRole}`,
    `Effect: ${node.effect}`,
    `Allowed paths: ${node.allowedPaths.length ? node.allowedPaths.join(', ') : '(none)'}`,
    `Node token budget: ${node.budget.maxTokens}`,
    `Node time budget: ${node.budget.timeoutMs}ms`,
    '',
    'Output schema:',
    JSON.stringify(node.outputSchema),
    '',
    'Resolved input:',
    JSON.stringify(input),
    '',
    'Node prompt:',
    node.prompt,
  ].join('\n');
}

async function lstatOrNull(target) {
  return fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
}

function pathAllowed(relativePath, allowedPaths) {
  return allowedPaths.some((scope) => relativePath === scope || relativePath.startsWith(`${scope}/`));
}

export async function scopedPath(root, requested, allowedPaths, options = {}) {
  const relative = normalizeAllowedPath(requested);
  if (!pathAllowed(relative, allowedPaths)) throw new OrchestrationError('ORCH_ALLOWED_PATH_VIOLATION', `path is outside the node closure: ${relative}`);
  const absoluteRoot = await fs.realpath(root);
  const absolute = path.resolve(absoluteRoot, ...relative.split('/'));
  const relation = path.relative(absoluteRoot, absolute);
  if (!relation || relation === '..' || relation.startsWith(`..${path.sep}`) || path.isAbsolute(relation)) {
    throw new OrchestrationError('ORCH_PATH_ESCAPE', `path escapes the worker workspace: ${relative}`);
  }
  let current = absoluteRoot;
  const segments = relation.split(path.sep);
  const inspectCount = options.forWrite ? segments.length - 1 : segments.length;
  for (const segment of segments.slice(0, inspectCount)) {
    current = path.join(current, segment);
    const stat = await lstatOrNull(current);
    if (!stat) {
      if (options.forWrite) break;
      throw new OrchestrationError('ORCH_FILE_MISSING', `worker path is missing: ${relative}`);
    }
    if (stat.isSymbolicLink()) throw new OrchestrationError('ORCH_PATH_SYMLINK_BLOCKED', `worker path traverses a symlink: ${relative}`);
    if (current !== absolute && !stat.isDirectory()) throw new OrchestrationError('ORCH_PATH_INVALID', `worker path parent is not a directory: ${relative}`);
  }
  const final = await lstatOrNull(absolute);
  if (final?.isSymbolicLink()) throw new OrchestrationError('ORCH_PATH_SYMLINK_BLOCKED', `worker path is a symlink: ${relative}`);
  if (!options.forWrite && (!final || !final.isFile())) throw new OrchestrationError('ORCH_FILE_INVALID', `worker read target is not a regular file: ${relative}`);
  if (options.forWrite && final && !final.isFile()) throw new OrchestrationError('ORCH_FILE_INVALID', `worker write target is not a regular file: ${relative}`);
  return { relative, absolute, root: absoluteRoot };
}

function textToolResult(value, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    details: value,
    ...(isError ? { isError: true } : {}),
  };
}

export function scopedToolDefinitions(workspace, node) {
  const definitions = new Map();
  definitions.set(PI_ORCHESTRATION_SCOPED_TOOLS.read, {
    name: PI_ORCHESTRATION_SCOPED_TOOLS.read,
    label: 'Read scoped orchestration file',
    description: 'Read one regular UTF-8 file inside this node\'s exact allowed path closure.',
    parameters: {
      type: 'object', additionalProperties: false, required: ['path'],
      properties: { path: { type: 'string', minLength: 1, maxLength: 512 } },
    },
    execute: async (_id, params) => {
      try {
        const target = await scopedPath(workspace.path, params.path, node.allowedPaths);
        const stat = await fs.stat(target.absolute);
        if (stat.size > 256 * 1024) throw new OrchestrationError('ORCH_FILE_TOO_LARGE', 'worker read file exceeds 262144 bytes');
        const content = await fs.readFile(target.absolute, 'utf8');
        return textToolResult({ path: target.relative, content, contentDigest: orchestrationDigest(content) });
      } catch (error) { return textToolResult({ error: { code: error.code || 'ORCH_FILE_READ_FAILED', message: error.message } }, true); }
    },
  });
  definitions.set(PI_ORCHESTRATION_SCOPED_TOOLS.write, {
    name: PI_ORCHESTRATION_SCOPED_TOOLS.write,
    label: 'Write scoped orchestration file',
    description: 'Atomically write one UTF-8 file inside an isolated workspace and this node\'s exact allowed path closure.',
    parameters: {
      type: 'object', additionalProperties: false, required: ['path', 'content'],
      properties: {
        path: { type: 'string', minLength: 1, maxLength: 512 },
        content: { type: 'string', maxLength: 524288 },
      },
    },
    execute: async (_id, params) => {
      try {
        if (node.effect !== 'workspace-write') throw new OrchestrationError('ORCH_EFFECT_FORBIDDEN', 'read-only nodes cannot write files');
        const target = await scopedPath(workspace.path, params.path, node.allowedPaths, { forWrite: true });
        await fs.mkdir(path.dirname(target.absolute), { recursive: true, mode: 0o700 });
        await scopedPath(workspace.path, params.path, node.allowedPaths, { forWrite: true });
        await atomicWriteFile(target.absolute, params.content, { mode: 0o600 });
        return textToolResult({ path: target.relative, bytes: Buffer.byteLength(params.content, 'utf8'), contentDigest: orchestrationDigest(params.content) });
      } catch (error) { return textToolResult({ error: { code: error.code || 'ORCH_FILE_WRITE_FAILED', message: error.message } }, true); }
    },
  });
  return definitions;
}

async function defaultCreateSession({ hostContext, node, input, workspace, toolDefinitions, signal }, sdk) {
  const { SessionManager, SettingsManager, createAgentSession, createExtensionRuntime } = sdk || {};
  if (![SessionManager, SettingsManager, createAgentSession, createExtensionRuntime].every(Boolean)) {
    throw new OrchestrationError('ORCH_PI_SDK_MISSING', 'Pi orchestration adapter did not inject the required host SDK');
  }
  const resourceLoader = {
    getExtensions: () => ({ extensions: [], errors: [], runtime: createExtensionRuntime() }),
    getSkills: () => ({ skills: [], diagnostics: [] }),
    getPrompts: () => ({ prompts: [], diagnostics: [] }),
    getThemes: () => ({ themes: [], diagnostics: [] }),
    getAgentsFiles: () => ({ agentsFiles: [] }),
    getSystemPrompt: () => WORKER_SYSTEM_PROMPT,
    getSystemPromptSource: () => undefined,
    getAppendSystemPrompt: () => [],
    getAppendSystemPromptSources: () => [],
    extendResources: () => {},
    reload: async () => {},
  };
  const names = toolDefinitions.map(({ name }) => name);
  const result = await createAgentSession({
    cwd: workspace.path,
    model: hostContext.model,
    thinkingLevel: hostContext.thinkingLevel,
    ...(names.length ? { tools: names, customTools: toolDefinitions } : { noTools: 'all', tools: [], customTools: [] }),
    resourceLoader,
    sessionManager: SessionManager.inMemory(workspace.path),
    settingsManager: SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: true, maxRetries: 1 } }),
  });
  const activeNames = result.session.getActiveToolNames?.() || [];
  if (JSON.stringify([...activeNames].sort()) !== JSON.stringify([...names].sort()) || result.extensionsResult.extensions.length) {
    result.session.dispose();
    throw new OrchestrationError('ORCH_TOOL_CLOSURE_FAILED', 'Pi worker session exposed tools or extensions outside the exact closure');
  }
  const abort = () => Promise.resolve(result.session.abort?.()).catch(() => {});
  signal?.addEventListener('abort', abort, { once: true });
  try {
    if (signal?.aborted) throw signal.reason || new OrchestrationError('ORCH_ABORTED', 'Pi worker aborted before prompt');
    await result.session.prompt(renderPrompt(node, input), { expandPromptTemplates: false });
    const text = [...result.session.messages].reverse().map(assistantText).find(Boolean) || '';
    return { session: result.session, output: parseJsonResult(text), usageTokens: usageTokens(result.session.messages) };
  } catch (error) {
    result.session.dispose();
    throw error;
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}

export function createPiDeclarativeOrchestrationController(pi, options = {}) {
  const hostContexts = new Map();
  const workerTools = new Map((options.workerTools || []).map((tool) => [tool.name, tool]));
  const capabilityToolMap = Object.fromEntries(Object.entries(options.capabilityToolMap || {}).map(([id, names]) => [id, [...names]]));
  const scopedNames = new Set(Object.values(PI_ORCHESTRATION_SCOPED_TOOLS));
  const store = options.store || createPrivateOrchestrationStore({
    dataRoot: options.dataRoot || process.env.DEVRULES_ORCHESTRATION_DATA_ROOT,
    homeDir: options.homeDir,
  });
  const workspaceAdapter = options.workspaceAdapter || createGitWorktreeAdapter({
    dataRoot: options.worktreeRoot || process.env.DEVRULES_ORCHESTRATION_WORKTREE_ROOT,
    homeDir: options.homeDir,
  });
  const createSession = options.createSession || ((input) => defaultCreateSession(input, options.sdk));

  function resolveTools(node, capabilityClosure) {
    const missingCapabilityTools = [];
    for (const capability of capabilityClosure.resolved) {
      const required = capabilityToolMap[capability.id] || [];
      for (const name of required) if (!node.requiredTools.includes(name)) missingCapabilityTools.push(`${capability.id}:${name}`);
    }
    if (missingCapabilityTools.length) return { status: 'blocked', tools: [], missing: missingCapabilityTools };
    const tools = [];
    const missing = [];
    for (const name of node.requiredTools) {
      if (scopedNames.has(name)) tools.push(name);
      else if (workerTools.has(name)) tools.push(workerTools.get(name));
      else missing.push(name);
    }
    if (node.effect === 'read-only' && node.requiredTools.includes(PI_ORCHESTRATION_SCOPED_TOOLS.write)) missing.push(PI_ORCHESTRATION_SCOPED_TOOLS.write);
    return { status: missing.length ? 'blocked' : 'pass', tools, missing, digest: orchestrationDigest(node.requiredTools) };
  }

  async function executeModelNode(input) {
    const hostContext = hostContexts.get(input.context.adapterContextId);
    if (!hostContext) throw new OrchestrationError('ORCH_SESSION_STALE', 'Pi host context is no longer current');
    const localDefinitions = scopedToolDefinitions(input.workspace, input.node);
    const definitions = input.closure.tools.map((tool) => {
      if (typeof tool !== 'string') return tool;
      const definition = localDefinitions.get(tool);
      if (!definition) throw new OrchestrationError('ORCH_TOOL_CLOSURE_FAILED', `Pi worker tool definition is missing: ${tool}`);
      return definition;
    });
    let session;
    const abort = () => Promise.resolve(session?.abort?.()).catch(() => {});
    input.signal.addEventListener('abort', abort, { once: true });
    try {
      if (input.signal.aborted) throw input.signal.reason || new OrchestrationError('ORCH_ABORTED', 'node aborted before Pi session creation');
      const result = await createSession({ ...input, hostContext, toolDefinitions: definitions });
      session = result.session;
      if (input.signal.aborted) throw input.signal.reason || new OrchestrationError('ORCH_ABORTED', 'node aborted');
      return {
        output: result.output,
        usageTokens: result.usageTokens,
        metadata: { adapter: 'pi/declarative-orchestration', exposedTools: definitions.map(({ name }) => name) },
      };
    } finally {
      input.signal.removeEventListener('abort', abort);
      try { session?.dispose?.(); } catch {}
    }
  }

  const runtime = options.runtime || createGovernedOrchestrationRuntime({
    store,
    workspaceAdapter,
    resourcePolicy: options.resourcePolicy,
    capabilityResolver: options.capabilityResolver || ((ids) => resolveHostCapabilities('pi', ids, { minimumEvidenceLevel: 'E3' })),
    toolResolver: resolveTools,
    handlers: { agent: executeModelNode, synthesize: executeModelNode, verify: executeModelNode },
  });

  function branchSessionId(ctx) {
    return String(ctx?.sessionManager?.getSessionId?.() || ctx?.sessionId || 'pi-session');
  }

  function bindContext(ctx, taskId) {
    const sessionId = branchSessionId(ctx);
    const adapterContextId = `pi-ctx-${orchestrationDigest(`${sessionId}\0${taskId}\0${crypto.randomUUID()}`).slice(7, 31)}`;
    hostContexts.set(adapterContextId, {
      model: ctx.model,
      thinkingLevel: ctx.thinkingLevel,
      sessionId,
      repository: path.resolve(ctx.cwd),
    });
    return {
      adapterContextId,
      runtimeContext: { repository: path.resolve(ctx.cwd), sessionId, taskId, host: 'pi', adapterContextId },
    };
  }

  async function withBoundContext(ctx, taskId, background, operation) {
    const bound = bindContext(ctx, taskId);
    try {
      const result = await operation(bound.runtimeContext);
      if (background === true && result?.background === true && result?.run?.runId) {
        void runtime.wait(result.run.runId)
          .catch(() => undefined)
          .finally(() => hostContexts.delete(bound.adapterContextId));
      } else {
        hostContexts.delete(bound.adapterContextId);
      }
      return result;
    } catch (error) {
      hostContexts.delete(bound.adapterContextId);
      throw error;
    }
  }

  async function start(ctx, graph, inputOptions = {}) {
    const background = inputOptions.background === true;
    return withBoundContext(ctx, graph?.task?.taskId, background, (runtimeContext) => (
      runtime.start(graph, runtimeContext, { background })
    ));
  }

  async function resume(ctx, runId, graph, inputOptions = {}) {
    const background = inputOptions.background === true;
    return withBoundContext(ctx, graph?.task?.taskId, background, (runtimeContext) => (
      runtime.resume(runId, graph, runtimeContext, {
        expectedGraphDigest: inputOptions.expectedGraphDigest,
        allowRevision: inputOptions.allowRevision === true,
        background,
      })
    ));
  }

  async function abortAll(reason) {
    const ids = runtime.activeRunIds();
    const results = [];
    for (const id of ids) results.push(await runtime.abort(id, reason).catch((error) => ({ error })));
    hostContexts.clear();
    return results;
  }

  async function invokeFreshRole(ctx, input) {
    const role = String(input?.role || 'worker');
    const taskId = String(input?.taskId || input?.context?.taskId || 'goal-role');
    const bound = bindContext(ctx, taskId);
    const hostContext = hostContexts.get(bound.adapterContextId);
    let session;
    try {
      const definitions = typeof input.toolDefinitions === 'function'
        ? await input.toolDefinitions({ contextId: bound.adapterContextId, actorId: `pi-goal-${role}` })
        : (input.toolDefinitions || []);
      const roleResultSchema = input.node?.outputSchema?.properties?.result || input.node?.outputSchema;
      const roleNode = { ...input.node, outputSchema: roleResultSchema };
      const result = await createSession({
        hostContext,
        node: roleNode,
        input: input.payload,
        workspace: input.workspace,
        toolDefinitions: definitions,
        signal: input.signal,
      });
      session = result.session;
      return {
        actorId: `pi-goal-${role}`,
        contextId: bound.adapterContextId,
        output: result.output,
        usageTokens: result.usageTokens,
      };
    } finally {
      try { session?.dispose?.(); } catch {}
      hostContexts.delete(bound.adapterContextId);
    }
  }

  return Object.freeze({
    runtime,
    start,
    resume,
    status: (runId) => runtime.status(runId),
    wait: (runId) => runtime.wait(runId),
    abort: (runId, reason) => runtime.abort(runId, reason),
    list: () => runtime.list(),
    abortAll,
    invokeFreshRole,
  });
}
