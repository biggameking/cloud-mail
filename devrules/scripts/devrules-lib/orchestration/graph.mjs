import path from 'node:path';

import {
  ORCHESTRATION_EFFECTS,
  ORCHESTRATION_NODE_KINDS,
  ORCHESTRATION_SCHEMA_VERSION,
  OrchestrationError,
  assertExactKeys,
  assertJsonValue,
  normalizeAllowedPath,
  orchestrationDigest,
  safeOrchestrationId,
} from './contract.mjs';
import { validateOutputSchema } from './schema.mjs';

const GRAPH_KEYS = ['schemaVersion', 'graphId', 'title', 'task', 'input', 'budget', 'nodes'];
const TASK_KEYS = ['taskId', 'acceptanceOwner'];
const OWNER_KEYS = ['kind', 'id'];
const BUDGET_KEYS = ['maxConcurrency', 'maxNodes', 'maxDurationMs', 'maxTokens'];
const NODE_KEYS = [
  'id', 'kind', 'dependsOn', 'effect', 'prompt', 'modelRole', 'requiredCapabilities',
  'requiredTools', 'allowedPaths', 'input', 'outputSchema', 'budget',
];
const NODE_BUDGET_KEYS = ['timeoutMs', 'maxTokens'];
const OWNER_KINDS = new Set(['user', 'project-owner', 'agent']);
const MODEL_ROLES = new Set(['worker', 'synthesizer', 'verifier']);

function boundedInteger(value, label, minimum, maximum) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new OrchestrationError('ORCH_CONTRACT_INVALID', `${label} must be an integer between ${minimum} and ${maximum}`);
  }
  return value;
}

function uniqueStrings(value, label, pattern, maximum = 64) {
  if (!Array.isArray(value) || value.length > maximum || value.some((item) => typeof item !== 'string' || !pattern.test(item))) {
    throw new OrchestrationError('ORCH_CONTRACT_INVALID', `${label} must be an array of at most ${maximum} valid strings`);
  }
  if (new Set(value).size !== value.length) throw new OrchestrationError('ORCH_CONTRACT_INVALID', `${label} must not contain duplicates`);
  return [...value];
}

function normalizeNode(node, graphBudget) {
  assertExactKeys(node, NODE_KEYS, `node ${node?.id || '<unknown>'}`);
  const id = safeOrchestrationId(node.id, 'node id');
  if (!ORCHESTRATION_NODE_KINDS.includes(node.kind)) throw new OrchestrationError('ORCH_NODE_KIND_UNSUPPORTED', `node ${id} kind is unsupported`);
  if (!ORCHESTRATION_EFFECTS.includes(node.effect)) throw new OrchestrationError('ORCH_EFFECT_UNSUPPORTED', `node ${id} effect is unsupported`);
  if (node.kind === 'checkpoint' && node.effect !== 'read-only') throw new OrchestrationError('ORCH_EFFECT_UNSUPPORTED', 'checkpoint nodes must be read-only');
  const dependsOn = uniqueStrings(node.dependsOn || [], `node ${id}.dependsOn`, /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
  const requiredCapabilities = uniqueStrings(
    node.requiredCapabilities || [], `node ${id}.requiredCapabilities`, /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+(?:@\d+)?$/,
  );
  const requiredTools = uniqueStrings(node.requiredTools || [], `node ${id}.requiredTools`, /^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/);
  const allowedPaths = uniqueStrings(node.allowedPaths || [], `node ${id}.allowedPaths`, /^.{1,512}$/).map(normalizeAllowedPath);
  if (node.effect === 'workspace-write' && !allowedPaths.length) {
    throw new OrchestrationError('ORCH_ALLOWED_PATHS_REQUIRED', `workspace-write node ${id} requires at least one allowed path`);
  }
  if (node.kind !== 'checkpoint') {
    if (typeof node.prompt !== 'string' || !node.prompt.trim() || node.prompt.length > 32_000) {
      throw new OrchestrationError('ORCH_CONTRACT_INVALID', `node ${id}.prompt must contain 1-32000 characters`);
    }
    if (!MODEL_ROLES.has(node.modelRole)) throw new OrchestrationError('ORCH_CONTRACT_INVALID', `node ${id}.modelRole is invalid`);
  } else if (node.prompt !== undefined || node.modelRole !== undefined || requiredTools.length || requiredCapabilities.length) {
    throw new OrchestrationError('ORCH_CHECKPOINT_INVALID', `checkpoint node ${id} cannot carry a prompt, model role, tools, or capabilities`);
  }
  if (node.kind === 'synthesize' && !dependsOn.length) throw new OrchestrationError('ORCH_DEPENDENCY_REQUIRED', `synthesize node ${id} requires dependencies`);
  if (node.kind === 'verify' && !dependsOn.length) throw new OrchestrationError('ORCH_DEPENDENCY_REQUIRED', `verify node ${id} requires dependencies`);
  const sourceInput = node.input === undefined ? {} : node.input;
  assertJsonValue(sourceInput, `node ${id}.input`, { maxBytes: 64 * 1024 });
  const input = structuredClone(sourceInput);
  let outputSchema;
  if (node.kind === 'checkpoint') {
    outputSchema = {
      type: 'object', additionalProperties: false, required: ['checkpoint'],
      properties: { checkpoint: { type: 'boolean', const: true } },
    };
  } else {
    outputSchema = validateOutputSchema(node.outputSchema);
  }
  assertExactKeys(node.budget, NODE_BUDGET_KEYS, `node ${id}.budget`);
  const budget = {
    timeoutMs: boundedInteger(node.budget.timeoutMs, `node ${id}.budget.timeoutMs`, 100, graphBudget.maxDurationMs),
    maxTokens: boundedInteger(node.budget.maxTokens, `node ${id}.budget.maxTokens`, 1, graphBudget.maxTokens),
  };
  return {
    id,
    kind: node.kind,
    dependsOn,
    effect: node.effect,
    ...(node.kind === 'checkpoint' ? {} : { prompt: node.prompt.trim(), modelRole: node.modelRole }),
    requiredCapabilities,
    requiredTools,
    allowedPaths,
    input,
    outputSchema,
    budget,
  };
}

function topologicalOrder(nodes) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const node of nodes) {
    for (const dependency of node.dependsOn) {
      if (!byId.has(dependency)) throw new OrchestrationError('ORCH_DEPENDENCY_MISSING', `node ${node.id} depends on unknown node ${dependency}`);
      if (dependency === node.id) throw new OrchestrationError('ORCH_DEPENDENCY_CYCLE', `node ${node.id} depends on itself`);
    }
  }
  const pending = new Map(nodes.map((node) => [node.id, new Set(node.dependsOn)]));
  const order = [];
  while (pending.size) {
    const ready = nodes.filter((node) => pending.has(node.id) && pending.get(node.id).size === 0).map(({ id }) => id);
    if (!ready.length) throw new OrchestrationError('ORCH_DEPENDENCY_CYCLE', 'orchestration graph contains a dependency cycle');
    for (const id of ready) {
      order.push(id);
      pending.delete(id);
      for (const dependencies of pending.values()) dependencies.delete(id);
    }
  }
  return order;
}

function descendantMap(nodes) {
  const direct = new Map(nodes.map(({ id }) => [id, []]));
  for (const node of nodes) for (const dependency of node.dependsOn) direct.get(dependency).push(node.id);
  return Object.fromEntries(nodes.map(({ id }) => {
    const result = new Set();
    const queue = [...direct.get(id)];
    while (queue.length) {
      const current = queue.shift();
      if (result.has(current)) continue;
      result.add(current);
      queue.push(...direct.get(current));
    }
    return [id, [...result]];
  }));
}

export function compileOrchestrationGraph(graph) {
  assertExactKeys(graph, GRAPH_KEYS, 'orchestration graph');
  if (graph.schemaVersion !== ORCHESTRATION_SCHEMA_VERSION) throw new OrchestrationError('ORCH_SCHEMA_VERSION_UNSUPPORTED', 'orchestration graph schemaVersion is unsupported');
  const graphId = safeOrchestrationId(graph.graphId, 'graph id');
  if (typeof graph.title !== 'string' || !graph.title.trim() || graph.title.length > 300) throw new OrchestrationError('ORCH_CONTRACT_INVALID', 'graph title must contain 1-300 characters');
  assertExactKeys(graph.task, TASK_KEYS, 'graph.task');
  assertExactKeys(graph.task.acceptanceOwner, OWNER_KEYS, 'graph.task.acceptanceOwner');
  const taskId = safeOrchestrationId(graph.task.taskId, 'task id');
  if (!OWNER_KINDS.has(graph.task.acceptanceOwner.kind)) throw new OrchestrationError('ORCH_ACCEPTANCE_OWNER_INVALID', 'acceptance owner kind is invalid');
  const acceptanceOwner = {
    kind: graph.task.acceptanceOwner.kind,
    id: safeOrchestrationId(graph.task.acceptanceOwner.id, 'acceptance owner id'),
  };
  assertExactKeys(graph.budget, BUDGET_KEYS, 'graph.budget');
  const budget = {
    maxConcurrency: boundedInteger(graph.budget.maxConcurrency, 'graph.budget.maxConcurrency', 1, 64),
    maxNodes: boundedInteger(graph.budget.maxNodes, 'graph.budget.maxNodes', 1, 512),
    maxDurationMs: boundedInteger(graph.budget.maxDurationMs, 'graph.budget.maxDurationMs', 100, 86_400_000),
    maxTokens: boundedInteger(graph.budget.maxTokens, 'graph.budget.maxTokens', 1, 100_000_000),
  };
  if (!Array.isArray(graph.nodes) || !graph.nodes.length || graph.nodes.length > budget.maxNodes) {
    throw new OrchestrationError('ORCH_NODE_BUDGET_EXCEEDED', 'graph nodes must fit the explicit maxNodes budget');
  }
  const sourceInput = graph.input === undefined ? {} : graph.input;
  assertJsonValue(sourceInput, 'graph.input', { maxBytes: 64 * 1024 });
  const input = structuredClone(sourceInput);
  const nodes = graph.nodes.map((node) => normalizeNode(node, budget));
  if (new Set(nodes.map(({ id }) => id)).size !== nodes.length) throw new OrchestrationError('ORCH_NODE_ID_DUPLICATE', 'node IDs must be unique');
  const order = topologicalOrder(nodes);
  const normalized = {
    schemaVersion: ORCHESTRATION_SCHEMA_VERSION,
    graphId,
    title: graph.title.trim(),
    task: { taskId, acceptanceOwner },
    input,
    budget,
    nodes,
  };
  const graphDigest = orchestrationDigest(normalized);
  const nodeSemanticDigests = Object.fromEntries(nodes.map((node) => [node.id, orchestrationDigest(node)]));
  const summary = {
    graphId,
    order,
    nodes: nodes.map((node) => ({
      id: node.id,
      kind: node.kind,
      dependsOn: [...node.dependsOn],
      effect: node.effect,
      semanticDigest: nodeSemanticDigests[node.id],
    })),
  };
  return Object.freeze({
    graph: Object.freeze(normalized),
    graphDigest,
    order: Object.freeze(order),
    nodeById: new Map(nodes.map((node) => [node.id, Object.freeze(node)])),
    nodeSemanticDigests: Object.freeze(nodeSemanticDigests),
    descendants: Object.freeze(descendantMap(nodes)),
    summary: Object.freeze(summary),
  });
}

export function resolvedNodeInput(compiled, nodeId, nodeReceipts) {
  const node = compiled.nodeById.get(nodeId);
  if (!node) throw new OrchestrationError('ORCH_NODE_UNKNOWN', `unknown node ${nodeId}`);
  const dependencies = Object.fromEntries(node.dependsOn.map((dependency) => {
    const receipt = nodeReceipts[dependency];
    if (receipt?.status !== 'succeeded') throw new OrchestrationError('ORCH_DEPENDENCY_INCOMPLETE', `dependency ${dependency} is not successful`);
    return [dependency, structuredClone(receipt.output)];
  }));
  const value = { graph: structuredClone(compiled.graph.input), node: structuredClone(node.input), dependencies };
  assertJsonValue(value, `resolved input for ${nodeId}`, { maxBytes: 2 * 1024 * 1024 });
  return Object.freeze({ value, digest: orchestrationDigest(value) });
}

export function graphRevisionInvalidations(previousSummary, compiled) {
  const previous = new Map((previousSummary?.nodes || []).map((node) => [node.id, node.semanticDigest]));
  const changed = new Set();
  for (const node of compiled.summary.nodes) if (previous.get(node.id) !== node.semanticDigest) changed.add(node.id);
  for (const oldId of previous.keys()) if (!compiled.nodeById.has(oldId)) changed.add(oldId);
  const invalidated = new Set([...changed].filter((id) => compiled.nodeById.has(id)));
  for (const id of [...invalidated]) for (const descendant of compiled.descendants[id] || []) invalidated.add(descendant);
  return Object.freeze({ changed: Object.freeze([...changed].sort()), invalidated: Object.freeze([...invalidated].sort()) });
}

export function orchestrationContextIdentity(context, graph) {
  const repository = path.resolve(String(context?.repository || ''));
  if (!context?.repository || repository === path.parse(repository).root) throw new OrchestrationError('ORCH_REPOSITORY_INVALID', 'an exact non-root repository path is required');
  const sessionId = safeOrchestrationId(context.sessionId, 'session id');
  const taskId = safeOrchestrationId(context.taskId || graph.task.taskId, 'context task id');
  if (taskId !== graph.task.taskId) throw new OrchestrationError('ORCH_TASK_ID_STALE', 'graph task ID does not match the execution context');
  return Object.freeze({
    repository,
    taskIdentity: { taskId },
    sessionId,
    sessionIdentityDigest: orchestrationDigest({ sessionId }),
    repositoryIdentityDigest: orchestrationDigest({ repository }),
  });
}
