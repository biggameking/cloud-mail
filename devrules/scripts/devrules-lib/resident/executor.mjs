import os from 'node:os';
import path from 'node:path';

import { runPiGoalRunner } from '../pi-goal-runner.mjs';

export function defaultSessionsRoot(homeDir) {
  return path.join(homeDir || os.homedir(), '.pi', 'agent', 'sessions');
}

export async function executeAdoption({
  session,
  policy,
  paths,
  runner = runPiGoalRunner,
  now = new Date(),
} = {}) {
  const timeoutMs = Math.max(1, policy.schedule.maxRunMinutes) * 60_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  const startedAt = Date.now();
  const piCommand = policy.piCommand || paths.defaultPiCommand;
  try {
    const result = await runner({
      sessionFile: session.sessionFile,
      cwd: session.cwd && path.isAbsolute(session.cwd) ? session.cwd : process.cwd(),
      piCommand,
      signal: controller.signal,
    });
    return {
      ok: true,
      aborted: controller.signal.aborted,
      durationMs: Date.now() - startedAt,
      result,
    };
  } catch (error) {
    return {
      ok: false,
      aborted: controller.signal.aborted,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}
