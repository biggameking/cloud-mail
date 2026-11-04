import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function stageGoalExtension(root) {
  await fs.mkdir(path.join(root, 'goal'), { recursive: true });
  await fs.copyFile(path.join(templateRoot, 'hooks', 'pi-global-goal-extension.ts'), path.join(root, 'goal-extension.ts'));
  await fs.copyFile(path.join(templateRoot, 'hooks', 'pi-goal-controller.mjs'), path.join(root, 'pi-goal-controller.mjs'));
  await fs.copyFile(path.join(templateRoot, 'hooks', 'pi-goal-context.mjs'), path.join(root, 'pi-goal-context.mjs'));
  for (const name of [
    'pi-goal-orchestration-controller.mjs', 'pi-goal-round-control.mjs', 'user-directive-ledger.mjs', 'pi-goal-watcher-service.mjs', 'pi-declarative-orchestration-controller.mjs',
    'host-capability-contract.mjs', 'host-capability-definitions.mjs',
    'host-capability-profiles.mjs', 'host-capability-registry.mjs',
  ]) {
    await fs.copyFile(path.join(templateRoot, 'hooks', name), path.join(root, name));
  }
  for (const name of ['progress-convergence.mjs', 'pi-goal-surface.mjs', 'pi-goal-workspace-evidence.mjs', 'safe-files.mjs']) {
    await fs.copyFile(path.join(templateRoot, 'scripts', 'devrules-lib', name), path.join(root, name));
  }
  for (const name of [
    'accounting.mjs', 'autonomy-events.mjs', 'blocker-decision.mjs', 'constraint-admission.mjs',
    'continuation.mjs', 'contract.mjs', 'evidence-gate.mjs', 'execution-transfer.mjs', 'index.mjs',
    'managed-run.mjs', 'orchestrator.mjs', 'orchestrator-autonomy.mjs', 'product-delta.mjs', 'progress-guard.mjs', 'replay.mjs', 'state-machine.mjs', 'state-machine-support.mjs', 'event-creators.mjs',
    'strict-claims.mjs', 'tool-visibility.mjs', 'ui-acceptance.mjs', 'waiting.mjs',
  ]) {
    await fs.copyFile(path.join(templateRoot, 'scripts', 'devrules-lib', 'goal', name), path.join(root, 'goal', name));
  }
  await fs.mkdir(path.join(root, 'orchestration'), { recursive: true });
  for (const name of [
    'contract.mjs', 'graph.mjs', 'index.mjs', 'runtime.mjs', 'runtime-support.mjs', 'schema.mjs', 'store.mjs', 'workspace.mjs',
  ]) {
    await fs.copyFile(path.join(templateRoot, 'scripts', 'devrules-lib', 'orchestration', name), path.join(root, 'orchestration', name));
  }
}

export function goalExtensionHarness() {
  const handlers = new Map();
  const commands = new Map();
  const tools = new Map();
  const entries = [];
  const messages = [];
  const notifications = [];
  const statuses = new Map();
  let activeTools = new Set(['read', 'bash', 'edit', 'write']);
  const git = { snapshots: [''], index: 0, nonGit: false };
  let nextEntry = 1;
  const pi = {
    on(name, handler) {
      const list = handlers.get(name) || [];
      list.push(handler);
      handlers.set(name, list);
    },
    registerCommand(name, command) { commands.set(name, command); },
    registerTool(tool) { tools.set(tool.name, tool); activeTools.add(tool.name); },
    getActiveTools() { return [...activeTools]; },
    getAllTools() { return [...tools.keys()].map((name) => ({ name })); },
    setActiveTools(names) { activeTools = new Set(names); },
    appendEntry(customType, data) {
      const parentId = entries.at(-1)?.id || null;
      entries.push({ type: 'custom', id: `entry-${nextEntry++}`, parentId, customType, data });
    },
    sendMessage(message, options) { messages.push({ message, options }); },
    async exec(_command, args) {
      const operation = args[2];
      if (operation === 'rev-parse' && args[3] === '--show-toplevel') {
        if (git.nonGit) return { stdout: '', stderr: 'fatal: not a git repository', code: 128, killed: false };
        return { stdout: `${templateRoot}\n`, stderr: '', code: 0, killed: false };
      }
      if (operation === 'rev-parse' && args[3] === '--verify' && args[4] === 'HEAD') {
        return { stdout: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n', stderr: '', code: 0, killed: false };
      }
      const snapshot = git.snapshots[Math.min(git.index, git.snapshots.length - 1)];
      if (snapshot instanceof Error) throw snapshot;
      if (operation === 'status') {
        git.index += 1;
        return { stdout: snapshot, stderr: '', code: 0, killed: false };
      }
      throw new Error(`unexpected git operation in Pi Goal test harness: ${args.join(' ')}`);
    },
  };
  const ctx = {
    cwd: templateRoot, hasUI: true, mode: 'tui', isIdle: () => true, hasPendingMessages: () => false,
    sessionManager: {
      getBranch: () => entries, getSessionId: () => 'session-test', getLeafId: () => entries.at(-1)?.id || null,
    },
    ui: {
      notify(message, level) { notifications.push({ message, level }); },
      setStatus(key, value) { statuses.set(key, value); },
      async editor(_title, value) { return value; },
    },
  };
  const emit = async (name, event) => {
    const results = [];
    for (const handler of handlers.get(name) || []) results.push(await handler(event, ctx));
    return results;
  };
  return {
    pi, ctx, handlers, commands, tools, entries, messages, notifications, statuses, emit, git,
    getActiveTools: () => [...activeTools],
    setActiveTools: (names) => { activeTools = new Set(names); },
  };
}

export function lastGoalEvent(entries, kind) {
  return entries.filter((entry) => entry.data?.kind === kind).at(-1)?.data;
}
