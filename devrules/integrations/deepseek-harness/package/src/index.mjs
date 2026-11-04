import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import {
  ReceiptCache,
  ROUTE_SOURCE_KIND,
  catalogCandidates,
  compactRouteReceipt,
  digestJson,
  latestUserText,
  loadRouteAssets,
  loadCandidate,
  projectSkillCandidates,
  renderRouteContext,
} from './adapter-core.mjs';
import { invalidateGoalEvidence, registerGoalPolicy } from './goal-policy.mjs';
import { registerGoalOrchestration } from './goal-orchestration.mjs';
import { foldGoalSession } from './goal-policy-core.mjs';
import { GOAL_EXECUTION_DISCIPLINE } from '../lib/goal/index.mjs';

const execFileAsync = promisify(execFile);
// Node exposes no fs.watch readiness event. Darwin recursive watchers need one
// bounded FSEvents registration turn before newly collected evidence is safe.
const WATCHER_STARTUP_SETTLE_MS = process.platform === 'darwin' ? 500 : 0;
const WATCHER_STARTUP_COVERAGE_MS = process.platform === 'darwin' ? 2_000 : 0;

function createUserMessage(input) {
  const freeze = (value) => {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    for (const child of Object.values(value)) freeze(child);
    return Object.freeze(value);
  };
  return freeze(structuredClone({ ...input, role: 'user', id: crypto.randomUUID() }));
}

export const name = 'devrules-adapter';
export const inject = ['skills', 'tools', 'goals', 'agents'];

function createGoalMutationCoordinator() {
  const records = new WeakMap();
  const digestFile = async (target) => {
    const content = await fs.promises.readFile(target).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
    return content ? `sha256:${crypto.createHash('sha256').update(content).digest('hex')}` : 'missing';
  };
  return Object.freeze({
    begin(agent, repository, changedPaths) {
      let settle;
      const ready = new Promise((resolve) => { settle = resolve; });
      const record = {
        repository: path.resolve(repository),
        paths: new Set(changedPaths),
        expected: null,
        ready,
        expiresAt: Date.now() + 2_000,
      };
      const list = records.get(agent) || [];
      list.push(record);
      records.set(agent, list);
      const finish = (expected) => {
        if (record.expected !== null) return;
        record.expected = expected;
        settle();
        setTimeout(() => {
          const current = (records.get(agent) || []).filter((candidate) => candidate !== record);
          if (current.length) records.set(agent, current);
          else records.delete(agent);
        }, 2_100).unref?.();
      };
      return { complete: finish, cancel: () => finish({}) };
    },
    async shouldSuppress(agent, watcherRoot, filename) {
      if (!filename) return false;
      const absolute = path.resolve(watcherRoot, String(filename));
      for (const record of records.get(agent) || []) {
        if (Date.now() > record.expiresAt) continue;
        const relative = path.relative(record.repository, absolute).replaceAll('\\', '/');
        if (!relative || relative === '..' || relative.startsWith('../') || !record.paths.has(relative)) continue;
        await Promise.race([record.ready, new Promise((resolve) => setTimeout(resolve, 1_000))]);
        if (!record.expected || record.expected[relative] === undefined) continue;
        if (await digestFile(absolute) === record.expected[relative]) return true;
      }
      return false;
    },
  });
}

function observedImpact(agent, watcherRoot, filename) {
  const repository = agent?.session?.header?.cwd;
  if (!repository || !filename) return { mode: 'unknown', paths: [], identities: [] };
  const relative = path.relative(path.resolve(repository), path.resolve(watcherRoot, String(filename))).replaceAll('\\', '/');
  if (!relative || relative === '..' || relative.startsWith('../') || path.isAbsolute(relative)) {
    return { mode: 'unknown', paths: [], identities: [] };
  }
  return { mode: 'known', paths: [relative], identities: [] };
}

async function devrulesJson(command, args, config, signal) {
  const invocation = process.platform === 'win32' && path.extname(command).toLowerCase() === '.mjs'
    ? { command: process.execPath, args: [command, ...args, '--json'] }
    : { command, args: [...args, '--json'] };
  const result = await execFileAsync(invocation.command, invocation.args, {
    encoding: 'utf8',
    timeout: config.timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    signal,
  });
  return JSON.parse(result.stdout);
}

export function apply(ctx, config = {}) {
  const resolved = {
    command: String(config.command || process.env.DEVRULES_CLI || 'devrules'),
    timeoutMs: Number(config.timeoutMs || 5000),
  };
  const cache = new ReceiptCache();
  const mutationCoordinator = createGoalMutationCoordinator();
  const watchers = new Map();
  const invalidateForWatcherFailure = (record, reason) => {
    indexPromise = undefined;
    cache.clear();
    for (const candidate of record.controls) candidate.invalidate();
    for (const candidate of record.agents) invalidateGoalEvidence(candidate, reason);
  };
  const ensureWatcher = async (target, control, agent) => {
    const resolvedTarget = path.resolve(target);
    const existing = watchers.get(resolvedTarget);
    if (existing) {
      if (control) existing.controls.add(control);
      const agentAdded = Boolean(agent && !existing.agents.has(agent));
      if (agentAdded) existing.agents.add(agent);
      await existing.ready;
      if (existing.error) throw existing.error;
      if (agentAdded) {
        invalidateGoalEvidence(agent, 'workspace observation began after current Goal evidence was captured');
      }
      return existing;
    }
    try {
      const controls = new Set(control ? [control] : []);
      const agents = new Set(agent ? [agent] : []);
      const changed = (_eventType, filename) => {
        indexPromise = undefined;
        cache.clear();
        for (const candidate of controls) candidate.invalidate();
        for (const candidate of agents) {
          void mutationCoordinator.shouldSuppress(candidate, target, filename)
            .then((suppressed) => {
              if (!suppressed) invalidateGoalEvidence(
                candidate,
                'workspace changed outside the observed DSH Goal role',
                observedImpact(candidate, target, filename),
              );
            })
            .catch(() => invalidateGoalEvidence(candidate));
        }
      };
      let watcher;
      try {
        watcher = fs.watch(resolvedTarget, { persistent: false, recursive: true }, changed);
      } catch (error) {
        if (error?.code !== 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM') throw error;
        watcher = fs.watch(resolvedTarget, { persistent: false }, changed);
      }
      const record = {
        watcher,
        controls,
        agents,
        error: null,
        ready: new Promise((resolve) => {
          if (WATCHER_STARTUP_SETTLE_MS > 0) setTimeout(resolve, WATCHER_STARTUP_SETTLE_MS);
          else setImmediate(resolve);
        }),
        coverageReady: new Promise((resolve) => {
          if (WATCHER_STARTUP_COVERAGE_MS > 0) setTimeout(resolve, WATCHER_STARTUP_COVERAGE_MS);
          else setImmediate(resolve);
        }),
      };
      watcher.on('error', (error) => {
        record.error = error;
        invalidateForWatcherFailure(record, 'workspace observation failed; current Goal evidence is no longer trusted');
        watcher.close();
        if (watchers.get(resolvedTarget) === record) watchers.delete(resolvedTarget);
      });
      watchers.set(resolvedTarget, record);
      void record.coverageReady.then(() => {
        if (record.error || watchers.get(resolvedTarget) !== record) return;
        for (const candidate of record.agents) {
          invalidateGoalEvidence(
            candidate,
            'workspace observation startup window closed; evidence captured during initialization is no longer trusted',
          );
        }
      });
      await record.ready;
      if (record.error) throw record.error;
      if (agent) {
        invalidateGoalEvidence(agent, 'workspace observation began after current Goal evidence was captured');
      }
      return record;
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw error;
    }
  };
  let indexPromise;
  const getIndex = (signal) => {
    indexPromise ||= devrulesJson(resolved.command, ['skills', 'dispatch', 'index'], resolved, signal)
      .catch((error) => { indexPromise = undefined; throw error; });
    return indexPromise;
  };

  ctx.skills.registerProvider((control) => ({
    name: 'devrules-governed',
    async list({ cwd, signal }) {
      const index = await getIndex(signal || control.signal);
      const project = await projectSkillCandidates(cwd);
      if (cwd) {
        await Promise.all([
          ensureWatcher(cwd, control, undefined),
          ...project.map((candidate) => ensureWatcher(path.dirname(candidate.path), control, undefined)),
        ]);
      }
      return [...project, ...catalogCandidates(index)];
    },
    get: loadCandidate,
  }));
  controlSignalCleanup(ctx, watchers);
  const goalPolicy = registerGoalPolicy(ctx);
  registerGoalOrchestration(ctx, { foldGoalSession, mutationCoordinator });

  ctx.on('agent/pre-step', async ({ agent, messages, signal }, next) => {
    goalPolicy.bindAgent(agent);
    let decision = await next();
    if (decision.kind === 'reject') return decision;
    // While a devrules Goal is active, every step carries the same execution
    // discipline as the Pi and Codex Goal hosts.
    const goal = foldGoalSession(agent.session).goal;
    if (goal?.status === 'active') {
      decision = { kind: 'enter', messages: [...decision.messages, createUserMessage({
        content: [{ type: 'text', text: GOAL_EXECUTION_DISCIPLINE }],
        source: { kind: ROUTE_SOURCE_KIND, plugin: 'devrules/dsh-bundle', form: 'goal-discipline' },
      })] };
    }
    const query = latestUserText(messages);
    if (!query) return decision;
    if (agent.session.header.cwd) await ensureWatcher(agent.session.header.cwd, undefined, agent);
    const index = await getIndex(signal);
    const key = digestJson({ query, catalogDigest: index.catalogDigest, cwd: agent.session.header.cwd });
    let routed = cache.get(key);
    if (routed === undefined) {
      const [routing, dispatch] = await Promise.all([
        devrulesJson(resolved.command, ['routing', 'query', '--repo', agent.session.header.cwd, '--prompt', query], resolved, signal),
        devrulesJson(resolved.command, ['skills', 'dispatch', 'route', '--query', query], resolved, signal),
      ]);
      const receipt = compactRouteReceipt(routing, dispatch, query);
      routed = receipt ? { receipt, assets: await loadRouteAssets(receipt, agent.session.header.cwd) } : null;
      cache.set(key, routed);
    }
    if (!routed) return decision;
    const { receipt, assets } = routed;
    const source = { kind: ROUTE_SOURCE_KIND, plugin: 'devrules/dsh-bundle', receiptDigest: receipt.receiptDigest, form: 'instructions' };
    return {
      kind: 'enter',
      messages: [...decision.messages, createUserMessage({
        content: [{ type: 'text', text: renderRouteContext(receipt, assets) }],
        source,
      })],
    };
  });
}

function controlSignalCleanup(ctx, watchers) {
  ctx.effect(() => () => {
    for (const { watcher } of watchers.values()) watcher.close();
    watchers.clear();
  });
  ctx.on('agent/disposed', ({ agent }) => {
    for (const record of watchers.values()) record.agents.delete(agent);
  });
}
