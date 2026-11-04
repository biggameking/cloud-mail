import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function stageDeclarativeOrchestrationExtension(root) {
  await fs.mkdir(path.join(root, 'orchestration'), { recursive: true });
  const sdkRoot = path.join(root, 'node_modules', '@earendil-works', 'pi-coding-agent');
  await fs.mkdir(sdkRoot, { recursive: true });
  await fs.writeFile(path.join(sdkRoot, 'package.json'), `${JSON.stringify({ type: 'module', exports: './index.js' })}\n`, 'utf8');
  await fs.writeFile(path.join(sdkRoot, 'index.js'), [
    'export const SessionManager = {};',
    'export const SettingsManager = {};',
    'export const createAgentSession = async () => { throw new Error("test must inject createSession"); };',
    'export const createExtensionRuntime = () => ({});',
    '',
  ].join('\n'), 'utf8');
  for (const name of [
    'pi-declarative-orchestration-extension.ts',
    'pi-declarative-orchestration-controller.mjs',
    'pi-clean-room-diagnostic-contract.mjs',
    'pi-clean-room-diagnostic-schema.mjs',
    'pi-clean-room-diagnostic-runner.mjs',
    'pi-clean-room-diagnostic-workspace.mjs',
    'pi-local-model-profiles.mjs',
    'host-capability-contract.mjs',
    'host-capability-definitions.mjs',
    'host-capability-profiles.mjs',
    'host-capability-registry.mjs',
  ]) {
    await fs.copyFile(path.join(templateRoot, 'hooks', name), path.join(root, name));
  }
  await fs.copyFile(path.join(templateRoot, 'scripts', 'devrules-lib', 'safe-files.mjs'), path.join(root, 'safe-files.mjs'));
  for (const name of [
    'contract.mjs', 'graph.mjs', 'index.mjs', 'runtime.mjs',
    'runtime-support.mjs', 'schema.mjs', 'store.mjs', 'workspace.mjs',
  ]) {
    await fs.copyFile(path.join(templateRoot, 'scripts', 'devrules-lib', 'orchestration', name), path.join(root, 'orchestration', name));
  }
}

export function orchestrationHarness(options = {}) {
  const handlers = new Map();
  const tools = new Map();
  const notifications = [];
  let sessionId = options.sessionId || 'pi-orchestration-session';
  const pi = {
    on(name, handler) {
      const values = handlers.get(name) || [];
      values.push(handler);
      handlers.set(name, values);
    },
    registerTool(tool) {
      if (tools.has(tool.name)) throw new Error(`duplicate tool registration: ${tool.name}`);
      tools.set(tool.name, tool);
    },
  };
  const ctx = {
    cwd: options.cwd || templateRoot,
    model: options.model || { provider: 'fixture', id: 'deterministic', reasoning: false },
    thinkingLevel: 'off',
    modelRegistry: options.modelRegistry || { find: () => undefined },
    scopedModels: [],
    sessionManager: { getSessionId: () => sessionId },
    ui: { notify(message, level) { notifications.push({ message, level }); } },
  };
  return {
    pi,
    ctx,
    handlers,
    tools,
    notifications,
    setSessionId(value) { sessionId = value; },
    async emit(name, event = {}) {
      const results = [];
      for (const handler of handlers.get(name) || []) results.push(await handler(event, ctx));
      return results;
    },
  };
}
