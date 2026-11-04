import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerSuperWatcherExtension from './pi-super-watcher-extension.ts';
import { createWatcherPiHostContext } from './watcher-pi-goal-adapter.mjs';

type ModuleContext = { services: Map<string, unknown> };

export default function registerSuperWatcherModule(pi: ExtensionAPI, context: ModuleContext) {
  const goal = context.services.get('goal-kernel') as { supervision?: unknown } | undefined;
  if (!goal?.supervision || !context.services.has('governed-orchestration')) {
    throw new Error('super-watcher requires the native Goal supervision service and governed orchestration');
  }
  return registerSuperWatcherExtension(pi, {
    contextServices: (ctx) => createWatcherPiHostContext(goal.supervision, ctx),
  });
}
