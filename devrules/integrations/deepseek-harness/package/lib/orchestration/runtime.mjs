import os from 'node:os';

import {
  ORCHESTRATION_TERMINAL_STATUSES,
  OrchestrationError,
  orchestrationDigest,
  orchestrationRunId,
  outputReceipt,
  safeRunId,
} from './contract.mjs';
import {
  compileOrchestrationGraph,
  graphRevisionInvalidations,
  orchestrationContextIdentity,
  resolvedNodeInput,
} from './graph.mjs';
import { validateStructuredOutput } from './schema.mjs';
import { createMemoryOrchestrationStore } from './store.mjs';
import {
  abortError,
  appendHistory,
  defaultCapabilityResolver,
  defaultToolResolver,
  errorInfo,
  handlerResult,
  initialRecord,
  normalizeCapabilityClosure,
  normalizeToolClosure,
  nowIso,
  settleAfterAbort,
} from './runtime-support.mjs';

export function createGovernedOrchestrationRuntime(options = {}) {
  const store = options.store || createMemoryOrchestrationStore();
  const handlers = new Map(Object.entries(options.handlers || {}));
  const capabilityResolver = options.capabilityResolver || defaultCapabilityResolver;
  const toolResolver = options.toolResolver || defaultToolResolver;
  const workspaceAdapter = options.workspaceAdapter || null;
  const clock = options.clock || Date.now;
  const abortSettleMs = Math.max(100, Math.min(Number(options.abortSettleMs || 5_000), 30_000));
  const active = new Map();

  async function resourceBudget(compiled, context) {
    const observed = options.resourcePolicy
      ? await options.resourcePolicy({ graph: compiled.graph, context: structuredClone(context) })
      : { maxConcurrency: Math.max(1, os.availableParallelism?.() || os.cpus().length || 1), source: 'node.availableParallelism' };
    const ceiling = Math.max(1, Math.min(Number(observed?.maxConcurrency || 1), 64));
    const effective = {
      ...compiled.graph.budget,
      maxConcurrency: Math.min(compiled.graph.budget.maxConcurrency, ceiling),
    };
    return {
      effective,
      receipt: {
        source: String(observed?.source || 'adapter-resource-policy'),
        requestedMaxConcurrency: compiled.graph.budget.maxConcurrency,
        observedMaxConcurrency: ceiling,
        effectiveMaxConcurrency: effective.maxConcurrency,
        digest: orchestrationDigest({ observed, requested: compiled.graph.budget.maxConcurrency, effective: effective.maxConcurrency }),
      },
    };
  }

  function assertContextCurrent(record, identity) {
    if (record.taskIdentity?.taskId !== identity.taskIdentity.taskId) throw new OrchestrationError('ORCH_TASK_ID_STALE', 'stored run belongs to a different task');
    if (record.sessionIdentityDigest !== identity.sessionIdentityDigest) throw new OrchestrationError('ORCH_SESSION_STALE', 'stored run belongs to a different session');
    if (record.repositoryIdentityDigest !== identity.repositoryIdentityDigest) throw new OrchestrationError('ORCH_REPOSITORY_STALE', 'stored run belongs to a different repository');
  }

  async function launch(recordInput, compiled, identity, context, background) {
    let record = structuredClone(recordInput);
    const runController = new AbortController();
    let writeTail = Promise.resolve();
    async function persist() {
      writeTail = writeTail.then(async () => {
        record.updatedAt = nowIso(clock);
        const expectedIntegrityDigest = record.integrityDigest;
        record = structuredClone(await store.put(record, { expectedIntegrityDigest }));
      });
      await writeTail;
      return record;
    }

    async function executeNode(node, resolved, reservation) {
      const startedAt = nowIso(clock);
      const nodeController = new AbortController();
      const relayAbort = () => nodeController.abort(runController.signal.reason || abortError());
      if (runController.signal.aborted) relayAbort();
      else runController.signal.addEventListener('abort', relayAbort, { once: true });
      let workspace = null;
      let workspaceCollected = null;
      let cleanupState = { required: node.effect === 'workspace-write', state: node.effect === 'workspace-write' ? 'pending' : 'not-required' };
      let executionPromise = null;
      let timer;
      try {
        const capabilityResolution = await capabilityResolver(node.requiredCapabilities, {
          host: context.host || 'generic', minimumEvidenceLevel: 'E3', nodeId: node.id,
        });
        const capabilities = normalizeCapabilityClosure(node, capabilityResolution);
        const toolResolution = await toolResolver(node, capabilities, { context, workspace: null });
        const tools = normalizeToolClosure(node, toolResolution);
        if (node.effect === 'workspace-write') {
          if (!workspaceAdapter?.create) throw new OrchestrationError('ORCH_ISOLATION_UNAVAILABLE', `workspace-write node ${node.id} requires a worktree adapter`);
          workspace = await workspaceAdapter.create({
            runId: record.runId,
            nodeId: node.id,
            repository: identity.repository,
            allowedPaths: node.allowedPaths,
          });
          if (!workspace?.path || !workspace?.identity || typeof workspace.cleanup !== 'function') {
            throw new OrchestrationError('ORCH_ISOLATION_UNAVAILABLE', `workspace adapter returned an invalid workspace for ${node.id}`);
          }
          record.cleanup.workspacesCreated += 1;
        }
        const workspaceReceipt = workspace ? {
          mode: workspace.kind || 'isolated-workspace',
          identity: workspace.identity,
          baseRevision: workspace.baseRevision || null,
          allowedPaths: [...node.allowedPaths],
          degraded: false,
        } : {
          mode: 'read-only-repository',
          identity: identity.repositoryIdentityDigest,
          baseRevision: null,
          allowedPaths: [...node.allowedPaths],
          degraded: true,
        };
        record.nodes[node.id] = {
          nodeId: node.id,
          kind: node.kind,
          effect: node.effect,
          status: 'running',
          identity: {
            graphDigest: record.graphDigest,
            nodeId: node.id,
            nodeSemanticDigest: compiled.nodeSemanticDigests[node.id],
            inputDigest: resolved.digest,
          },
          capabilityClosure: { ...capabilities },
          toolClosure: { requested: tools.requested, status: tools.status, exposed: tools.exposed, digest: tools.digest },
          workspace: workspaceReceipt,
          cleanup: cleanupState,
          reservationTokens: reservation,
          usageTokens: 0,
          output: null,
          outputDigest: null,
          metadata: {},
          reused: false,
          startedAt,
          completedAt: null,
          error: null,
        };
        appendHistory(record, 'node-started', startedAt, {
          nodeId: node.id,
          inputDigest: resolved.digest,
          capabilityClosureDigest: capabilities.sliceDigest,
          toolClosureDigest: tools.digest,
          workspaceIdentity: workspaceReceipt.identity,
        });
        await persist();
        if (nodeController.signal.aborted) throw abortError();
        let raw;
        if (node.kind === 'checkpoint') raw = { output: { checkpoint: true }, usageTokens: 0, metadata: { kind: 'deterministic-checkpoint' } };
        else {
          const handler = handlers.get(node.kind);
          if (typeof handler !== 'function') throw new OrchestrationError('ORCH_HANDLER_UNAVAILABLE', `no registered handler exists for node kind ${node.kind}`);
          executionPromise = Promise.resolve(handler({
            node,
            input: resolved.value,
            workspace: workspace ? { path: workspace.path, identity: workspace.identity, allowedPaths: [...node.allowedPaths] } : {
              path: identity.repository, identity: identity.repositoryIdentityDigest, allowedPaths: [...node.allowedPaths], readOnly: true,
            },
            closure: { capabilities, tools: tools.tools },
            signal: nodeController.signal,
            budget: structuredClone(node.budget),
            context: structuredClone(context),
          }));
          const timeoutPromise = new Promise((_, reject) => {
            timer = setTimeout(() => {
              const timeout = new OrchestrationError('ORCH_NODE_TIMEOUT', `node ${node.id} exceeded ${node.budget.timeoutMs}ms`);
              nodeController.abort(timeout);
              reject(timeout);
            }, node.budget.timeoutMs);
          });
          raw = await Promise.race([executionPromise, timeoutPromise]);
        }
        const result = handlerResult(raw);
        if (result.usageTokens > node.budget.maxTokens) throw new OrchestrationError('ORCH_NODE_TOKEN_BUDGET_EXCEEDED', `node ${node.id} exceeded its token budget`);
        const validation = validateStructuredOutput(result.output, node.outputSchema, `node ${node.id} output`);
        if (!validation.valid) throw new OrchestrationError('ORCH_STRUCTURED_RESULT_INVALID', `node ${node.id} output failed schema validation: ${validation.issues.join('; ')}`);
        if (workspace?.collect) workspaceCollected = await workspace.collect();
        return {
          ok: true,
          nodeId: node.id,
          result,
          workspaceCollected,
          cleanupState,
          completedAt: nowIso(clock),
        };
      } catch (error) {
        if (runController.signal.aborted) error = runController.signal.reason || abortError();
        if (executionPromise && nodeController.signal.aborted) {
          try { await settleAfterAbort(executionPromise, abortSettleMs); } catch (settleError) {
            error = settleError;
            Object.assign(cleanupState, { state: 'blocked-active-handler' });
          }
        }
        return { ok: false, nodeId: node.id, error, workspaceCollected, cleanupState, completedAt: nowIso(clock) };
      } finally {
        if (timer) clearTimeout(timer);
        runController.signal.removeEventListener('abort', relayAbort);
        if (workspace && cleanupState.state !== 'blocked-active-handler') {
          try {
            const cleaned = await workspace.cleanup();
            Object.assign(cleanupState, { required: true, state: cleaned?.state || 'removed' });
            delete cleanupState.error;
            record.cleanup.workspacesRemoved += 1;
          } catch (error) {
            Object.assign(cleanupState, { required: true, state: 'failed', error: errorInfo(error) });
            record.cleanup.failures.push({ nodeId: node.id, ...errorInfo(error) });
          }
        }
      }
    }

    async function execute() {
      record.status = 'running';
      record.error = null;
      appendHistory(record, 'started', nowIso(clock), { attempt: record.attempt, graphDigest: record.graphDigest });
      await persist();
      const startedMs = clock();
      const deadline = startedMs + record.budget.effective.maxDurationMs;
      const pending = new Set(compiled.order.filter((nodeId) => record.nodes[nodeId]?.status !== 'succeeded'));
      const running = new Map();
      let reservedTokens = 0;
      let stop = null;

      while ((pending.size || running.size) && !stop) {
        if (runController.signal.aborted) {
          stop = { status: 'aborted', error: errorInfo(runController.signal.reason || abortError()) };
          break;
        }
        if (clock() >= deadline) {
          stop = { status: 'budget-exceeded', error: errorInfo(new OrchestrationError('ORCH_RUN_TIME_BUDGET_EXCEEDED', 'orchestration run exceeded its time budget')) };
          runController.abort(new OrchestrationError(stop.error.code, stop.error.message));
          break;
        }
        let launched = false;
        for (const nodeId of compiled.order) {
          if (!pending.has(nodeId) || running.size >= record.budget.effective.maxConcurrency) continue;
          const node = compiled.nodeById.get(nodeId);
          if (!node.dependsOn.every((dependency) => record.nodes[dependency]?.status === 'succeeded')) continue;
          const resolved = resolvedNodeInput(compiled, nodeId, record.nodes);
          const reusable = record.nodes[nodeId];
          if (reusable?.status === 'succeeded'
            && reusable.identity?.nodeSemanticDigest === compiled.nodeSemanticDigests[nodeId]
            && reusable.identity?.inputDigest === resolved.digest) {
            pending.delete(nodeId);
            continue;
          }
          const reservation = node.budget.maxTokens;
          if (record.usage.tokens + reservedTokens + reservation > record.budget.effective.maxTokens) continue;
          pending.delete(nodeId);
          reservedTokens += reservation;
          launched = true;
          const promise = executeNode(node, resolved, reservation).then((outcome) => ({ ...outcome, reservation }));
          running.set(nodeId, promise);
        }
        if (!running.size) {
          if (pending.size) {
            stop = { status: 'budget-exceeded', error: errorInfo(new OrchestrationError('ORCH_RUN_TOKEN_BUDGET_EXCEEDED', 'remaining nodes cannot fit the explicit token budget')) };
          }
          break;
        }
        if (!launched || running.size >= record.budget.effective.maxConcurrency || !pending.size) {
          const outcome = await Promise.race([...running.values()]);
          running.delete(outcome.nodeId);
          reservedTokens -= outcome.reservation;
          const current = record.nodes[outcome.nodeId] || {};
          if (outcome.ok && outcome.cleanupState.state !== 'failed' && outcome.cleanupState.state !== 'blocked-active-handler') {
            current.status = 'succeeded';
            current.output = structuredClone(outcome.result.output);
            current.outputDigest = orchestrationDigest(outcome.result.output);
            current.usageTokens = outcome.result.usageTokens;
            current.metadata = structuredClone(outcome.result.metadata);
            current.workspaceArtifact = outcome.workspaceCollected ? structuredClone(outcome.workspaceCollected) : null;
            current.cleanup = structuredClone(outcome.cleanupState);
            current.completedAt = outcome.completedAt;
            current.error = null;
            record.usage.tokens += outcome.result.usageTokens;
            record.usage.executedNodes += 1;
            appendHistory(record, 'node-succeeded', outcome.completedAt, { nodeId: outcome.nodeId, outputDigest: current.outputDigest });
          } else {
            const failure = outcome.ok
              ? new OrchestrationError('ORCH_WORKSPACE_CLEANUP_FAILED', `workspace cleanup did not complete for ${outcome.nodeId}`)
              : outcome.error;
            current.status = failure instanceof OrchestrationError && failure.code === 'ORCH_ABORTED' ? 'aborted' : 'failed';
            current.cleanup = structuredClone(outcome.cleanupState);
            current.completedAt = outcome.completedAt;
            current.error = errorInfo(failure);
            record.usage.failedNodes += 1;
            appendHistory(record, 'node-failed', outcome.completedAt, { nodeId: outcome.nodeId, error: current.error });
            stop = {
              status: current.error.code === 'ORCH_ABORTED' ? 'aborted'
                : current.error.code.includes('BUDGET') || current.error.code === 'ORCH_NODE_TIMEOUT' ? 'budget-exceeded'
                  : 'failed',
              error: current.error,
            };
            runController.abort(failure);
          }
          record.nodes[outcome.nodeId] = current;
          await persist();
        }
      }

      if (stop && running.size) {
        runController.abort(new OrchestrationError(stop.error.code, stop.error.message));
        const outcomes = await Promise.all([...running.values()]);
        for (const outcome of outcomes) {
          const current = record.nodes[outcome.nodeId] || {};
          current.status = 'aborted';
          current.cleanup = structuredClone(outcome.cleanupState);
          current.completedAt = outcome.completedAt;
          current.error = outcome.ok ? errorInfo(abortError('node result discarded after run termination')) : errorInfo(outcome.error);
          record.nodes[outcome.nodeId] = current;
        }
      }
      for (const nodeId of pending) {
        record.nodes[nodeId] = {
          nodeId,
          kind: compiled.nodeById.get(nodeId).kind,
          effect: compiled.nodeById.get(nodeId).effect,
          status: 'skipped',
          reason: stop?.error?.code || 'dependency-not-completed',
          output: null,
          outputDigest: null,
          usageTokens: 0,
          reused: false,
          startedAt: null,
          completedAt: nowIso(clock),
          error: null,
        };
      }
      if (!stop && compiled.order.every((nodeId) => record.nodes[nodeId]?.status === 'succeeded')) {
        record.status = 'succeeded';
        appendHistory(record, 'succeeded', nowIso(clock), { outputNodes: compiled.order.filter((id) => !compiled.summary.nodes.some((node) => node.dependsOn.includes(id))) });
      } else {
        record.status = stop?.status || 'failed';
        record.error = stop?.error || errorInfo(new OrchestrationError('ORCH_RUN_INCOMPLETE', 'orchestration run ended without all nodes succeeding'));
        appendHistory(record, record.status, nowIso(clock), { error: record.error });
      }
      await persist();
      return Object.freeze({ run: structuredClone(record), receipt: outputReceipt(record) });
    }

    const promise = execute().finally(() => active.delete(record.runId));
    active.set(record.runId, { controller: runController, promise });
    if (background) return Object.freeze({ run: structuredClone(record), receipt: outputReceipt(record), background: true });
    return promise;
  }

  async function start(graph, context, startOptions = {}) {
    const compiled = compileOrchestrationGraph(graph);
    const identity = orchestrationContextIdentity(context, compiled.graph);
    const { effective, receipt } = await resourceBudget(compiled, context);
    const runId = safeRunId(startOptions.runId || orchestrationRunId());
    let record = initialRecord({ runId, compiled, identity, effectiveBudget: effective, resourceReceipt: receipt, clock });
    record = structuredClone(await store.create(record));
    return launch(record, compiled, identity, context, startOptions.background === true);
  }

  async function resume(runId, graph, context, resumeOptions = {}) {
    const id = safeRunId(runId);
    if (active.has(id)) throw new OrchestrationError('ORCH_RUN_ACTIVE', `orchestration run is already active: ${id}`);
    const previous = await store.get(id);
    if (!previous) throw new OrchestrationError('ORCH_RUN_MISSING', `orchestration run is missing: ${id}`);
    if (!resumeOptions.expectedGraphDigest || resumeOptions.expectedGraphDigest !== previous.graphDigest) {
      throw new OrchestrationError('ORCH_GRAPH_DIGEST_STALE', 'resume requires the exact current graph digest');
    }
    const compiled = compileOrchestrationGraph(graph);
    const identity = orchestrationContextIdentity(context, compiled.graph);
    assertContextCurrent(previous, identity);
    if (previous.status === 'succeeded' && compiled.graphDigest === previous.graphDigest) {
      return Object.freeze({ run: previous, receipt: outputReceipt(previous), resumed: false });
    }
    const graphChanged = compiled.graphDigest !== previous.graphDigest;
    if (graphChanged && resumeOptions.allowRevision !== true) {
      throw new OrchestrationError('ORCH_GRAPH_DIGEST_STALE', 'graph changed; resume requires explicit allowRevision with the current base digest');
    }
    const invalidation = graphRevisionInvalidations(previous.graphSummary, compiled);
    const { effective, receipt } = await resourceBudget(compiled, context);
    let record = structuredClone(previous);
    const oldDigest = record.graphDigest;
    record.revision += graphChanged ? 1 : 0;
    record.attempt += 1;
    record.status = 'queued';
    record.graphId = compiled.graph.graphId;
    record.graphDigest = compiled.graphDigest;
    record.graphSummary = structuredClone(compiled.summary);
    record.acceptanceOwner = structuredClone(compiled.graph.task.acceptanceOwner);
    record.budget = { requested: structuredClone(compiled.graph.budget), effective, resourceReceipt: receipt };
    record.error = null;
    record.usage = { tokens: 0, executedNodes: 0, reusedNodes: 0, failedNodes: 0 };
    const nextNodes = {};
    for (const nodeId of compiled.order) {
      const old = record.nodes[nodeId];
      if (old?.status !== 'succeeded' || invalidation.invalidated.includes(nodeId)) continue;
      const node = compiled.nodeById.get(nodeId);
      if (!node.dependsOn.every((dependency) => nextNodes[dependency]?.status === 'succeeded')) continue;
      const resolved = resolvedNodeInput(compiled, nodeId, nextNodes);
      if (old.identity?.nodeSemanticDigest !== compiled.nodeSemanticDigests[nodeId] || old.identity?.inputDigest !== resolved.digest) continue;
      nextNodes[nodeId] = {
        ...structuredClone(old),
        identity: { ...structuredClone(old.identity), graphDigest: compiled.graphDigest },
        reused: true,
        reusedFromGraphDigest: oldDigest,
      };
      record.usage.tokens += Number(old.usageTokens || 0);
      record.usage.reusedNodes += 1;
    }
    record.nodes = nextNodes;
    appendHistory(record, graphChanged ? 'graph-revised' : 'resumed', nowIso(clock), {
      previousGraphDigest: oldDigest,
      graphDigest: compiled.graphDigest,
      changedNodes: invalidation.changed,
      invalidatedNodes: invalidation.invalidated,
      reusedNodes: Object.keys(nextNodes),
    });
    record = structuredClone(await store.put(record, { expectedIntegrityDigest: previous.integrityDigest }));
    return launch(record, compiled, identity, context, resumeOptions.background === true);
  }

  async function status(runId) {
    const record = await store.get(safeRunId(runId));
    if (!record) throw new OrchestrationError('ORCH_RUN_MISSING', `orchestration run is missing: ${runId}`);
    return Object.freeze({ run: record, receipt: outputReceipt(record), active: active.has(record.runId) });
  }

  async function wait(runId) {
    const id = safeRunId(runId);
    const owned = active.get(id);
    return owned ? owned.promise : status(id);
  }

  async function abort(runId, reason = 'aborted by owner') {
    const id = safeRunId(runId);
    const owned = active.get(id);
    if (!owned) {
      const current = await status(id);
      if (ORCHESTRATION_TERMINAL_STATUSES.includes(current.run.status)) return current;
      throw new OrchestrationError('ORCH_RUN_NOT_OWNED', 'run is not active in this runtime; recover it with an exact resume request');
    }
    owned.controller.abort(abortError(String(reason || 'aborted by owner')));
    return owned.promise;
  }

  return Object.freeze({
    store,
    start,
    resume,
    status,
    wait,
    abort,
    async list() { return store.list(); },
    activeRunIds() { return Object.freeze([...active.keys()]); },
  });
}
