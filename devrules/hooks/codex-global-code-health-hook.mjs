#!/usr/bin/env node
import { runGlobalCodeHealthHook } from './codex-global-code-health-hook-runtime.mjs';

runGlobalCodeHealthHook().catch((error) => {
  process.stderr.write(`devrules global hook: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
