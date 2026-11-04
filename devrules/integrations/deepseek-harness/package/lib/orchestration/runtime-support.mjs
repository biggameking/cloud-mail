import {
  OrchestrationError,
  assertJsonValue,
  orchestrationDigest,
} from './contract.mjs';

export function nowIso(clock) { return new Date(clock()).toISOString(); }

export function errorInfo(error) {
  return {
    code: error instanceof OrchestrationError ? error.code : 'ORCH_NODE_EXECUTION_FAILED',
    message: error instanceof Error ? error.message : String(error),
  };
}

export function abortError(reason = 'orchestration run was aborted') {
  return new OrchestrationError('ORCH_ABORTED', reason);
}

export function defaultCapabilityResolver(ids) {
  if (ids.length) {
    return { status: 'blocked', capabilities: [], unknown: ids.map((id) => ({ id })), sliceDigest: orchestrationDigest(ids) };
  }
  return { status: 'pass', capabilities: [], unknown: [], sliceDigest: orchestrationDigest([]) };
}

export function defaultToolResolver(node) {
  return node.requiredTools.length
    ? { status: 'blocked', tools: [], missing: [...node.requiredTools] }
    : { status: 'pass', tools: [], missing: [] };
}

export function normalizeCapabilityClosure(node, resolution) {
  if (!resolution || resolution.status !== 'pass') {
    throw new OrchestrationError(
      'ORCH_CAPABILITY_CLOSURE_FAILED',
      `node ${node.id} capability closure is unavailable`,
      { requested: node.requiredCapabilities, status: resolution?.status || 'missing', unknown: resolution?.unknown || [] },
    );
  }
  const resolvedIds = new Set((resolution.capabilities || []).map((entry) => entry.capability?.id || entry.id).filter(Boolean));
  const missing = node.requiredCapabilities.filter((identity) => !resolvedIds.has(identity.replace(/@\d+$/, '')));
  if (missing.length) throw new OrchestrationError('ORCH_CAPABILITY_CLOSURE_FAILED', `node ${node.id} lacks capability receipt(s): ${missing.join(', ')}`);
  const unsafe = (resolution.capabilities || []).filter((entry) => !['native', 'devrules-adapter'].includes(entry.mode));
  if (unsafe.length) throw new OrchestrationError('ORCH_CAPABILITY_CLOSURE_FAILED', `node ${node.id} resolved a degraded or unavailable capability`);
  return {
    requested: [...node.requiredCapabilities],
    status: 'pass',
    sliceDigest: resolution.sliceDigest || orchestrationDigest(resolution),
    resolved: (resolution.capabilities || []).map((entry) => ({
      id: entry.capability?.id || entry.id,
      mode: entry.mode,
      adapter: entry.adapter?.id || null,
      evidenceLevel: entry.conformance?.level || null,
    })),
  };
}

export function normalizeToolClosure(node, resolution) {
  if (!resolution || resolution.status !== 'pass') {
    throw new OrchestrationError('ORCH_TOOL_CLOSURE_FAILED', `node ${node.id} tool closure is unavailable`, {
      requested: node.requiredTools,
      missing: resolution?.missing || node.requiredTools,
    });
  }
  const names = (resolution.tools || []).map((tool) => typeof tool === 'string' ? tool : tool?.name).filter(Boolean);
  const missing = node.requiredTools.filter((name) => !names.includes(name));
  const extra = names.filter((name) => !node.requiredTools.includes(name));
  if (missing.length || extra.length || new Set(names).size !== names.length) {
    throw new OrchestrationError('ORCH_TOOL_CLOSURE_FAILED', `node ${node.id} tool closure is not exact`, { missing, extra });
  }
  return {
    requested: [...node.requiredTools],
    status: 'pass',
    exposed: names,
    digest: resolution.digest || orchestrationDigest(names),
    tools: resolution.tools || [],
  };
}

export function initialRecord({ runId, compiled, identity, effectiveBudget, resourceReceipt, clock }) {
  const at = nowIso(clock);
  return {
    runId,
    revision: 1,
    attempt: 1,
    status: 'queued',
    graphId: compiled.graph.graphId,
    graphDigest: compiled.graphDigest,
    graphSummary: structuredClone(compiled.summary),
    taskIdentity: structuredClone(identity.taskIdentity),
    sessionIdentityDigest: identity.sessionIdentityDigest,
    repositoryIdentityDigest: identity.repositoryIdentityDigest,
    acceptanceOwner: structuredClone(compiled.graph.task.acceptanceOwner),
    budget: {
      requested: structuredClone(compiled.graph.budget),
      effective: structuredClone(effectiveBudget),
      resourceReceipt: structuredClone(resourceReceipt),
    },
    usage: { tokens: 0, executedNodes: 0, reusedNodes: 0, failedNodes: 0 },
    cleanup: { workspacesCreated: 0, workspacesRemoved: 0, failures: [] },
    nodes: {},
    history: [{ sequence: 1, event: 'created', at, graphDigest: compiled.graphDigest }],
    limitations: ['acceptance-owner-must-verify-output', 'project-state-retains-only-minimal-receipts'],
    error: null,
    createdAt: at,
    updatedAt: at,
  };
}

export function appendHistory(record, event, at, details = {}) {
  record.history.push({ sequence: record.history.length + 1, event, at, ...structuredClone(details) });
}

export function handlerResult(value) {
  if (value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, 'output')) {
    const usageTokens = Number(value.usageTokens || 0);
    if (!Number.isSafeInteger(usageTokens) || usageTokens < 0) throw new OrchestrationError('ORCH_USAGE_INVALID', 'node usageTokens must be a non-negative integer');
    const metadata = value.metadata === undefined ? {} : structuredClone(value.metadata);
    assertJsonValue(metadata, 'node handler metadata', { maxBytes: 64 * 1024 });
    return { output: structuredClone(value.output), usageTokens, metadata };
  }
  return { output: structuredClone(value), usageTokens: 0, metadata: {} };
}

export async function settleAfterAbort(promise, graceMs) {
  let timer;
  try {
    await Promise.race([
      promise.catch(() => {}),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new OrchestrationError('ORCH_HANDLER_ABORT_UNCONFIRMED', 'node handler did not settle after abort')), graceMs); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
