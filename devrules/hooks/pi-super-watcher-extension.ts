import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { runWatcherCli } from './watcher-command.mjs';
import { parseWatcherArgs, tokenizeWatcher } from './watcher-arguments.mjs';

export default function registerSuperWatcherExtension(
  pi: ExtensionAPI,
  extensionOptions: {
    storeOptions?: Record<string, unknown>;
    services?: Record<string, unknown>;
    adapters?: Map<string, unknown>;
    environment?: Record<string, unknown>;
    contextServices?: (ctx: unknown) => Record<string, unknown>;
  } = {},
) {
  const runs = new Set<AbortController>();
  const cancelRuns = () => { for (const run of runs) run.abort(new Error('Watcher host turn or session changed')); };
  // Child role sessions have their own SDK contexts. These hooks belong to the
  // main interactive host, whose new turn always preempts unattended work.
  const preemptionInstalled = typeof pi.on === 'function';
  if (preemptionInstalled) {
    for (const event of ['session_before_switch', 'session_before_fork', 'session_before_tree', 'session_shutdown', 'before_agent_start']) {
      pi.on(event as any, async () => { cancelRuns(); });
    }
  }
  pi.registerCommand('watcher', {
    description: 'Super Watcher: /watcher help; explicit mission control, trusted acceptance and registered-adapter run',
    handler: async (rawArgs, ctx) => {
      let output = '';
      let running: AbortController | undefined;
      try {
        const args = tokenizeWatcher(rawArgs);
        const parsed = parseWatcherArgs(args, { slash: true });
        const host = extensionOptions.contextServices?.(ctx) || {};
        const environment = { ...(extensionOptions.environment || {}), ...((host.environment as Record<string, unknown>) || {}) };
        if (['run', 'recovery-reconcile'].includes(parsed.action) && parsed.options.apply && !parsed.options.help) {
          running = new AbortController(); runs.add(running);
          environment.signal = environment.signal instanceof AbortSignal
            ? AbortSignal.any([environment.signal, running.signal]) : running.signal;
        }
        const result = await runWatcherCli(args, {
          ...extensionOptions, ...host, environment, slash: true,
          stdout: (text: string) => { output += text; },
        });
        ctx.ui.notify(output.trim(), result.exitCode ? 'warning' : 'info');
      } catch (error) {
        ctx.ui.notify(error instanceof Error ? error.message : String(error), 'error');
      } finally {
        if (running) { running.abort(); runs.delete(running); }
      }
    },
  });
  return Object.freeze({ capability: 'watcher.mission-supervision@1', preemptionInstalled });
}
