#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  compileOrchestrationGraph,
  createGitWorktreeAdapter,
  createGovernedOrchestrationRuntime,
  createMemoryOrchestrationStore,
  createPrivateOrchestrationStore,
  orchestrationDigest,
} from './devrules-lib/orchestration/index.mjs';

const stringResultSchema = {
  type: 'object', additionalProperties: false, required: ['value'],
  properties: { value: { type: 'string', minLength: 1, maxLength: 5000 } },
};

function node(id, options = {}) {
  return {
    id,
    kind: options.kind || 'agent',
    dependsOn: options.dependsOn || [],
    effect: options.effect || 'read-only',
    ...(options.kind === 'checkpoint' ? {} : {
      prompt: options.prompt || `Produce ${id}`,
      modelRole: options.modelRole || (options.kind === 'synthesize' ? 'synthesizer' : options.kind === 'verify' ? 'verifier' : 'worker'),
    }),
    requiredCapabilities: options.requiredCapabilities || [],
    requiredTools: options.requiredTools || [],
    allowedPaths: options.allowedPaths || [],
    input: options.input || {},
    ...(options.kind === 'checkpoint' ? {} : { outputSchema: options.outputSchema || stringResultSchema }),
    budget: options.budget || { timeoutMs: 5_000, maxTokens: 50 },
  };
}

function graph(nodes, options = {}) {
  return {
    schemaVersion: 1,
    graphId: options.graphId || 'contract-probe',
    title: options.title || 'Governed orchestration contract probe',
    task: { taskId: options.taskId || 'task-probe', acceptanceOwner: options.acceptanceOwner || { kind: 'project-owner', id: 'project-probe' } },
    input: options.input || { request: 'probe' },
    budget: options.budget || { maxConcurrency: 3, maxNodes: 20, maxDurationMs: 30_000, maxTokens: 500 },
    nodes,
  };
}

const context = { repository: process.cwd(), sessionId: 'session-probe', taskId: 'task-probe', host: 'pi' };

function capabilityResolver(ids) {
  return {
    status: 'pass',
    capabilities: ids.map((identity) => ({
      capability: { id: identity.replace(/@\d+$/, '') },
      mode: 'devrules-adapter', adapter: { id: 'devrules/test' }, conformance: { level: 'E3' },
    })),
    unknown: [],
    sliceDigest: orchestrationDigest(ids),
  };
}

function toolResolver(nodeValue) {
  return { status: 'pass', tools: [...nodeValue.requiredTools], missing: [], digest: orchestrationDigest(nodeValue.requiredTools) };
}

// The public contract is a closed declarative shape. Source/script/Function
// fields, invalid schemas, cycles, and root-wide write scopes fail before run.
const arbitrarySource = graph([node('a')]);
arbitrarySource.nodes[0].source = 'return process.env';
assert.throws(() => compileOrchestrationGraph(arbitrarySource), /unsupported field.*source/);
const arbitraryFunction = graph([node('a')]);
arbitraryFunction.nodes[0].input = { callback: () => true };
assert.throws(() => compileOrchestrationGraph(arbitraryFunction), /non-JSON value/);
assert.throws(() => compileOrchestrationGraph(graph([
  node('a', { dependsOn: ['b'] }), node('b', { dependsOn: ['a'] }),
])), /dependency cycle/);
assert.throws(() => compileOrchestrationGraph(graph([
  node('write', { effect: 'workspace-write' }),
])), /requires at least one allowed path/);
const unsafeSchema = graph([node('a')]);
unsafeSchema.nodes[0].outputSchema = { type: 'string', pattern: '(a+)+$' };
assert.throws(() => compileOrchestrationGraph(unsafeSchema), /unsupported field.*pattern/);

// Parallel roots complete out of order, while graph/result ordering and the
// synthesis dependency input remain deterministic.
const gates = new Map();
const started = [];
const fanoutRuntime = createGovernedOrchestrationRuntime({
  capabilityResolver,
  toolResolver,
  handlers: {
    agent: async ({ node: current }) => {
      started.push(current.id);
      if (current.id === 'slow') await new Promise((resolve) => gates.set('slow', resolve));
      if (current.id === 'fast') gates.get('slow')?.();
      return { output: { value: current.id.toUpperCase() }, usageTokens: 7 };
    },
    synthesize: async ({ input }) => ({
      output: { value: `${input.dependencies.slow.value}+${input.dependencies.fast.value}` }, usageTokens: 5,
    }),
  },
});
const fanoutGraph = graph([
  node('slow'),
  node('fast'),
  node('merge', { kind: 'synthesize', dependsOn: ['slow', 'fast'] }),
]);
const fanout = await fanoutRuntime.start(fanoutGraph, context);
assert.equal(fanout.run.status, 'succeeded');
assert.deepEqual(started.slice(0, 2).sort(), ['fast', 'slow']);
assert.deepEqual(fanout.run.graphSummary.order, ['slow', 'fast', 'merge']);
assert.equal(fanout.run.nodes.merge.output.value, 'SLOW+FAST');
assert.equal(fanout.receipt.acceptance.state, 'pending-owner-verification');
assert.equal(fanout.receipt.acceptance.automaticAcceptance, false);

// A syntactically valid model result that violates the declared output schema
// fails mechanically; it cannot be repaired by a prompt claim.
const invalidResultRuntime = createGovernedOrchestrationRuntime({
  capabilityResolver, toolResolver,
  handlers: { agent: async () => ({ output: { value: 42 }, usageTokens: 1 }) },
});
const invalidResult = await invalidResultRuntime.start(graph([node('bad')]), context);
assert.equal(invalidResult.run.status, 'failed');
assert.equal(invalidResult.run.nodes.bad.error.code, 'ORCH_STRUCTURED_RESULT_INVALID');

// Token reservations are hard: concurrent nodes cannot collectively reserve
// beyond the explicit run budget, and unfinished work remains non-successful.
const budgetRuntime = createGovernedOrchestrationRuntime({
  capabilityResolver, toolResolver,
  handlers: { agent: async ({ node: current }) => ({ output: { value: current.id }, usageTokens: 6 }) },
});
const budgetGraph = graph([
  node('one', { budget: { timeoutMs: 5_000, maxTokens: 6 } }),
  node('two', { budget: { timeoutMs: 5_000, maxTokens: 6 } }),
], { budget: { maxConcurrency: 2, maxNodes: 2, maxDurationMs: 10_000, maxTokens: 10 } });
const budget = await budgetRuntime.start(budgetGraph, context);
assert.equal(budget.run.status, 'budget-exceeded');
assert.equal(budget.run.usage.tokens, 6);
assert.equal(Object.values(budget.run.nodes).filter(({ status }) => status === 'succeeded').length, 1);

// Abort owns the active node, waits for its abort acknowledgement, and leaves
// no successful completion receipt.
let signalStarted;
const startedPromise = new Promise((resolve) => { signalStarted = resolve; });
const abortRuntime = createGovernedOrchestrationRuntime({
  capabilityResolver, toolResolver,
  handlers: {
    agent: ({ signal }) => new Promise((resolve, reject) => {
      signalStarted();
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }),
  },
});
const background = await abortRuntime.start(graph([node('wait')]), context, { background: true });
await startedPromise;
const aborted = await abortRuntime.abort(background.run.runId, 'contract abort probe');
assert.equal(aborted.run.status, 'aborted');
assert.equal(aborted.receipt.acceptance.state, 'not-eligible');
assert.deepEqual(abortRuntime.activeRunIds(), []);

// Exact resume reuses only successful current nodes. A wrong base digest is
// stale; an explicit graph revision reruns a changed node and all downstream.
const calls = new Map();
let failTail = true;
const resumeRuntime = createGovernedOrchestrationRuntime({
  capabilityResolver, toolResolver,
  handlers: {
    agent: async ({ node: current }) => {
      calls.set(current.id, (calls.get(current.id) || 0) + 1);
      if (current.id === 'tail' && failTail) throw new Error('first tail failure');
      return { output: { value: `${current.id}:${current.prompt}` }, usageTokens: 3 };
    },
  },
});
const resumableGraph = graph([
  node('root', { prompt: 'root-v1' }),
  node('tail', { dependsOn: ['root'], prompt: 'tail-v1' }),
]);
const first = await resumeRuntime.start(resumableGraph, context);
assert.equal(first.run.status, 'failed');
failTail = false;
await assert.rejects(
  resumeRuntime.resume(first.run.runId, resumableGraph, context, { expectedGraphDigest: 'sha256:'.padEnd(71, '0') }),
  /exact current graph digest/,
);
const resumed = await resumeRuntime.resume(first.run.runId, resumableGraph, context, { expectedGraphDigest: first.run.graphDigest });
assert.equal(resumed.run.status, 'succeeded');
assert.equal(calls.get('root'), 1);
assert.equal(calls.get('tail'), 2);
assert.equal(resumed.run.nodes.root.reused, true);
const revisedGraph = structuredClone(resumableGraph);
revisedGraph.nodes[0].prompt = 'root-v2';
const revised = await resumeRuntime.resume(first.run.runId, revisedGraph, context, {
  expectedGraphDigest: resumed.run.graphDigest,
  allowRevision: true,
});
assert.equal(revised.run.status, 'succeeded');
assert.equal(calls.get('root'), 2);
assert.equal(calls.get('tail'), 3);
assert.ok(revised.run.history.some(({ event, invalidatedNodes }) => event === 'graph-revised' && invalidatedNodes.includes('tail')));

// Capability and tool closure is resolved before handler start and fails
// closed when either exact slice is unavailable.
let closureHandlerCalled = false;
const closureRuntime = createGovernedOrchestrationRuntime({
  capabilityResolver: () => ({ status: 'blocked', capabilities: [], unknown: [{ id: 'web.search' }] }),
  toolResolver,
  handlers: { agent: async () => { closureHandlerCalled = true; return { output: { value: 'bad' } }; } },
});
const closure = await closureRuntime.start(graph([
  node('needs-web', { requiredCapabilities: ['web.search'], requiredTools: ['devrules_web_search'] }),
]), context);
assert.equal(closure.run.status, 'failed');
assert.equal(closure.run.nodes['needs-web'].error.code, 'ORCH_CAPABILITY_CLOSURE_FAILED');
assert.equal(closureHandlerCalled, false);

// Workspace-write fails closed without isolation.
const noIsolation = createGovernedOrchestrationRuntime({
  capabilityResolver, toolResolver,
  handlers: { agent: async () => ({ output: { value: 'must not run' } }) },
});
const isolatedBlocked = await noIsolation.start(graph([
  node('edit', { effect: 'workspace-write', allowedPaths: ['src/change.txt'] }),
]), context);
assert.equal(isolatedBlocked.run.status, 'failed');
assert.equal(isolatedBlocked.run.nodes.edit.error.code, 'ORCH_ISOLATION_UNAVAILABLE');

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve(stdout) : reject(new Error(stderr || `${command} exited ${code}`)));
  });
}

// A real Git worktree edit is path-scoped, captured as a private patch receipt,
// removed on completion, and never mutates the main checkout.
const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-orchestration-')));
try {
  const repo = path.join(root, 'repo');
  const worktrees = path.join(root, 'private-worktrees');
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'change.txt'), 'before\n', 'utf8');
  await run('git', ['init', '-q'], { cwd: repo });
  await run('git', ['config', 'user.email', 'probe@example.invalid'], { cwd: repo });
  await run('git', ['config', 'user.name', 'Probe'], { cwd: repo });
  await run('git', ['add', '.'], { cwd: repo });
  await run('git', ['commit', '-qm', 'fixture'], { cwd: repo });
  const workspaceRuntime = createGovernedOrchestrationRuntime({
    capabilityResolver, toolResolver,
    workspaceAdapter: createGitWorktreeAdapter({ dataRoot: worktrees }),
    handlers: {
      agent: async ({ workspace }) => {
        await fs.writeFile(path.join(workspace.path, 'src', 'change.txt'), 'after\n', 'utf8');
        return { output: { value: 'isolated edit prepared' }, usageTokens: 2 };
      },
    },
  });
  const editContext = { ...context, repository: repo };
  const edited = await workspaceRuntime.start(graph([
    node('edit', { effect: 'workspace-write', allowedPaths: ['src/change.txt'] }),
  ]), editContext);
  assert.equal(edited.run.status, 'succeeded');
  assert.equal(await fs.readFile(path.join(repo, 'src', 'change.txt'), 'utf8'), 'before\n');
  assert.match(edited.run.nodes.edit.workspaceArtifact.patch, /after/);
  assert.equal(edited.run.nodes.edit.cleanup.state, 'removed');
  assert.equal(edited.run.cleanup.workspacesCreated, 1);
  assert.equal(edited.run.cleanup.workspacesRemoved, 1);
  assert.deepEqual(await fs.readdir(worktrees), []);

  const worktreeTarget = path.join(root, 'worktree-target');
  const worktreeSymlinkParent = path.join(root, 'worktree-symlink-parent');
  await fs.mkdir(worktreeTarget);
  await fs.symlink(worktreeTarget, worktreeSymlinkParent);
  await assert.rejects(createGitWorktreeAdapter({
    dataRoot: path.join(worktreeSymlinkParent, 'nested'),
  }).create({
    runId: 'orch-run-000000000000000000000000',
    nodeId: 'unsafe',
    repository: repo,
    allowedPaths: ['src/change.txt'],
  }), /unsafe|symlink/i);

  // Private journal permissions, optimistic integrity, tamper detection, and
  // symlink refusal are replayable independently of Pi.
  const dataRoot = path.join(root, 'private-journal');
  const privateStore = createPrivateOrchestrationStore({ dataRoot });
  const privateRuntime = createGovernedOrchestrationRuntime({
    store: privateStore, capabilityResolver, toolResolver,
    handlers: { agent: async () => ({ output: { value: 'private' }, usageTokens: 1 }) },
  });
  const persisted = await privateRuntime.start(graph([node('private')]), context);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(dataRoot)).mode & 0o777, 0o700);
    assert.equal((await fs.stat(path.join(dataRoot, `${persisted.run.runId}.json`))).mode & 0o777, 0o600);
  }
  const file = path.join(dataRoot, `${persisted.run.runId}.json`);
  const tampered = JSON.parse(await fs.readFile(file, 'utf8'));
  tampered.status = 'failed';
  await fs.writeFile(file, `${JSON.stringify(tampered)}\n`, 'utf8');
  await assert.rejects(privateStore.get(persisted.run.runId), /integrity digest is invalid/);
  const unsafeRoot = path.join(root, 'unsafe-store');
  await fs.symlink(dataRoot, unsafeRoot);
  await assert.rejects(createPrivateOrchestrationStore({ dataRoot: unsafeRoot }).list(), /unsafe|symlink/i);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('Governed orchestration contract self-test: PASS');
