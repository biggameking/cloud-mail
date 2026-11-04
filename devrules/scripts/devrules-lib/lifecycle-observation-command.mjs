import fs from 'node:fs/promises';
import path from 'node:path';

import {
  finishLifecycleObservation,
  startLifecycleObservation,
  summarizeLifecycleObservations,
} from './lifecycle-observations.mjs';

async function readInput(options) {
  if (!options.input) throw new Error('lifecycle observation finish requires --input <json>');
  const parsed = JSON.parse(await fs.readFile(path.resolve(String(options.input)), 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('--input must point to one JSON object');
  }
  return parsed;
}

function common(options, context) {
  return {
    repo: options.repo ? path.resolve(String(options.repo)) : '',
    initiativeId: String(options.initiative || ''),
    threadState: options['thread-state'] ? path.resolve(String(options['thread-state'])) : '',
    handoffState: options['handoff-state'] ? path.resolve(String(options['handoff-state'])) : '',
    dataRoot: options['data-root'] ? path.resolve(String(options['data-root'])) : '',
    apply: options.apply === true,
    devrulesVersion: context.version,
  };
}

export async function runLifecycleObservationCliCommand(action, options = {}, context = {}) {
  const shared = common(options, context);
  if (action === 'start') return startLifecycleObservation(shared);
  if (action === 'finish') {
    return finishLifecycleObservation({
      ...shared,
      observationId: String(options.observation || ''),
      input: await readInput(options),
    });
  }
  if (action === 'summary') return summarizeLifecycleObservations(shared);
  throw new Error(`unknown lifecycle observation action: ${action}`);
}

export function renderLifecycleObservationResult(result) {
  if (result.command.endsWith('summary')) {
    const metrics = result.overall;
    return [
      `Lifecycle observation summary: ${result.status}`,
      `Started: ${metrics.started}`,
      `Completed: ${metrics.completed}`,
      `Open: ${metrics.open}`,
      `Recovery duration p50/p90: ${metrics.recoveryDurationMs.p50 ?? 'n/a'}/${metrics.recoveryDurationMs.p90 ?? 'n/a'} ms`,
      `Materials p50/p90: ${metrics.materialCount.p50 ?? 'n/a'}/${metrics.materialCount.p90 ?? 'n/a'}`,
      `Next-action follow rate: ${metrics.nextActionFollowRate ?? 'n/a'}%`,
      `Interpretation: ${result.interpretation}`,
    ].join('\n');
  }
  return [
    `${result.command}: ${result.status}`,
    `Observation: ${result.observation.observationId}`,
    `Applied: ${result.applied}`,
  ].join('\n');
}

export function lifecycleObservationCommandFailed(result) {
  return result.status === 'fail';
}
