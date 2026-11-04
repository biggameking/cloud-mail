#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  createMemoryOrchestrationStore,
  orchestrationDigest,
} from './devrules-lib/orchestration/index.mjs';
import {
  orchestrationHarness,
  stageDeclarativeOrchestrationExtension,
} from './pi-declarative-orchestration-test-harness.mjs';

const schema = {
  type: 'object', additionalProperties: false, required: ['value'],
  properties: { value: { type: 'string' } },
};

function node(id, options = {}) {
  return {
    id,
    kind: options.kind || 'agent',
    dependsOn: options.dependsOn || [],
    effect: options.effect || 'read-only',
    ...(options.kind === 'checkpoint' ? {} : {
      prompt: options.prompt || `Return ${id}`,
      modelRole: options.kind === 'synthesize' ? 'synthesizer' : 'worker',
    }),
    requiredCapabilities: options.requiredCapabilities || [],
    requiredTools: options.requiredTools || [],
    allowedPaths: options.allowedPaths || [],
    input: {},
    ...(options.kind === 'checkpoint' ? {} : { outputSchema: schema }),
    budget: { timeoutMs: 10_000, maxTokens: 100 },
  };
}

function graph(nodes, id = 'pi-extension-probe') {
  return {
    schemaVersion: 1,
    graphId: id,
    title: 'Pi declarative orchestration extension probe',
    task: { taskId: 'pi-task', acceptanceOwner: { kind: 'project-owner', id: 'pi-owner' } },
    input: {},
    budget: { maxConcurrency: 3, maxNodes: 20, maxDurationMs: 30_000, maxTokens: 1000 },
    nodes,
  };
}

function capabilityResolver(ids) {
  return {
    status: 'pass',
    capabilities: ids.map((id) => ({ capability: { id }, mode: 'devrules-adapter', adapter: { id: 'devrules/test' }, conformance: { level: 'E3' } })),
    unknown: [],
    sliceDigest: orchestrationDigest(ids),
  };
}

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-orchestration-extension-')));
try {
  await stageDeclarativeOrchestrationExtension(root);
  const module = await import(`${pathToFileURL(path.join(root, 'pi-declarative-orchestration-extension.ts')).href}?v=${Date.now()}`);
  const harness = orchestrationHarness({ cwd: root });
  const workspaces = [];
  const workspaceAdapter = {
    async create({ runId, nodeId, allowedPaths }) {
      const workspacePath = path.join(root, 'workspaces', runId, nodeId);
      await fs.mkdir(workspacePath, { recursive: true });
      const workspace = {
        kind: 'fixture-isolation',
        path: workspacePath,
        identity: orchestrationDigest({ runId, nodeId }),
        baseRevision: 'fixture-base',
        async collect() {
          const output = path.join(workspacePath, 'src', 'change.txt');
          const content = await fs.readFile(output, 'utf8').catch(() => '');
          return { changedPaths: content ? ['src/change.txt'] : [], patch: content, patchDigest: orchestrationDigest(content), patchBytes: Buffer.byteLength(content) };
        },
        async cleanup() { await fs.rm(workspacePath, { recursive: true, force: true }); return { state: 'removed' }; },
      };
      workspaces.push({ workspace, allowedPaths });
      return workspace;
    },
  };
  const seen = [];
  const createSession = async (input) => {
    seen.push({
      nodeId: input.node.id,
      tools: input.toolDefinitions.map(({ name }) => name),
      workspace: input.workspace.path,
      dependencies: Object.keys(input.input.dependencies),
    });
    if (input.node.effect === 'workspace-write') {
      await fs.mkdir(path.join(input.workspace.path, 'src'), { recursive: true });
      await fs.writeFile(path.join(input.workspace.path, 'src', 'change.txt'), 'isolated change\n', 'utf8');
    }
    const dependencyValues = Object.values(input.input.dependencies).map((value) => value.value);
    return {
      session: { dispose() {}, async abort() {} },
      output: { value: dependencyValues.length ? dependencyValues.join('+') : input.node.id },
      usageTokens: 5,
    };
  };
  const webTool = {
    name: 'devrules_web_search', label: 'fixture', description: 'fixture',
    parameters: { type: 'object', properties: {} }, execute: async () => ({ content: [] }),
  };
  const registered = module.default(harness.pi, {
    store: createMemoryOrchestrationStore(),
    workspaceAdapter,
    capabilityResolver,
    createSession,
    resourcePolicy: async () => ({ maxConcurrency: 3, source: 'fixture-resource-policy' }),
    workerTools: [webTool],
    capabilityToolMap: { 'web.search': ['devrules_web_search'] },
  });
  assert.equal(registered.toolName, 'devrules_orchestration');
  assert.ok(registered.cleanRoom);
  assert.deepEqual([...harness.tools.keys()], ['devrules_orchestration']);
  const tool = harness.tools.get('devrules_orchestration');
  assert.ok(tool.parameters.properties.action.enum.includes('diagnose'));
  assert.deepEqual(tool.parameters.properties.diagnostic.properties.stage.enum, ['D1', 'D2']);
  const nodeProperties = tool.parameters.properties.graph.properties.nodes.items.properties;
  for (const forbidden of ['source', 'script', 'code', 'javascript', 'function']) assert.equal(Object.hasOwn(nodeProperties, forbidden), false);
  assert.equal(nodeProperties.kind.enum.includes('checkpoint'), true);
  assert.equal(nodeProperties.effect.enum.includes('workspace-write'), true);

  const forbiddenBackground = await tool.execute(
    'call-diagnostic-background',
    { action: 'diagnose', diagnostic: {}, background: true },
    new AbortController().signal,
    () => {},
    harness.ctx,
  );
  assert.equal(forbiddenBackground.isError, true);
  assert.match(forbiddenBackground.details.error.message, /synchronous.*cannot use graph, background/i);

  const runGraph = graph([
    node('alpha', { requiredCapabilities: ['web.search'], requiredTools: ['devrules_web_search'] }),
    node('beta'),
    node('merge', { kind: 'synthesize', dependsOn: ['alpha', 'beta'] }),
    node('edit', {
      dependsOn: ['merge'], effect: 'workspace-write',
      requiredTools: ['devrules_orch_write_file'], allowedPaths: ['src/change.txt'],
    }),
  ]);
  const result = await tool.execute('call-start', { action: 'start', graph: runGraph }, new AbortController().signal, () => {}, harness.ctx);
  assert.equal(result.isError, undefined, JSON.stringify(result.details));
  assert.equal(result.details.run.status, 'succeeded');
  assert.equal(result.details.run.nodes.merge.output.value, 'alpha+beta');
  assert.equal(result.details.run.nodes.edit.cleanup.state, 'removed');
  assert.equal(result.details.run.cleanup.workspacesCreated, 1);
  assert.match(result.details.receipt.digest, /^sha256:/);
  assert.equal(result.details.receipt.acceptance.state, 'pending-owner-verification');
  assert.ok(seen.find(({ nodeId, tools }) => nodeId === 'alpha' && tools.length === 1 && tools[0] === 'devrules_web_search'));
  assert.ok(seen.find(({ nodeId, tools }) => nodeId === 'edit' && tools.length === 1 && tools[0] === 'devrules_orch_write_file'));
  assert.ok(seen.find(({ nodeId, dependencies }) => nodeId === 'merge' && dependencies.join(',') === 'alpha,beta'));
  assert.equal(await fs.stat(workspaces[0].workspace.path).then(() => true).catch(() => false), false);

  const status = await tool.execute('call-status', { action: 'status', runId: result.details.run.runId }, undefined, undefined, harness.ctx);
  assert.equal(status.details.run.status, 'succeeded');
  assert.match(status.details.receipt.digest, /^sha256:/);
  assert.equal(status.details.receipt.acceptance.state, 'pending-owner-verification');

  const invalid = structuredClone(runGraph);
  invalid.nodes[0].source = 'return globalThis';
  const rejected = await tool.execute('call-invalid', { action: 'start', graph: invalid }, undefined, undefined, harness.ctx);
  assert.equal(rejected.isError, true);
  assert.equal(rejected.details.error.code, 'ORCH_CONTRACT_UNKNOWN_FIELD');
  assert.equal(seen.filter(({ nodeId }) => nodeId === 'alpha').length, 1);

  // A capability without its exact worker tool mapping fails before a Pi
  // worker session is constructed.
  const missingClosure = graph([node('closed', { requiredCapabilities: ['web.search'], requiredTools: [] })], 'missing-closure');
  const blocked = await tool.execute('call-closure', { action: 'start', graph: missingClosure }, undefined, undefined, harness.ctx);
  assert.equal(blocked.details.run.status, 'failed');
  assert.equal(blocked.details.run.nodes.closed.error.code, 'ORCH_TOOL_CLOSURE_FAILED');
  assert.equal(seen.some(({ nodeId }) => nodeId === 'closed'), false);

  assert.ok(harness.handlers.has('session_before_switch'));
  assert.ok(harness.handlers.has('session_shutdown'));
  await harness.emit('session_shutdown');

  console.log('Pi declarative orchestration extension self-test: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
