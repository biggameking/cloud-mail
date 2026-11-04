import fs from 'node:fs/promises';
import path from 'node:path';
import { assessBrowserExecutionHealth } from './browser-execution-health.mjs';

import {
  guardBrowserExecutionTransition,
  preflightBrowserExecutionTransition,
  recordBrowserExecutionObservation,
  summarizeBrowserExecutionObservations,
} from './browser-execution-observations.mjs';

async function readInput(options) {
  if (!options.input) throw new Error('browser observation record requires --input <json>');
  const value = JSON.parse(await fs.readFile(path.resolve(String(options.input)), 'utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('--input must point to one JSON object');
  }
  return value;
}

function common(options, context) {
  return {
    repo: options.repo ? path.resolve(String(options.repo)) : '',
    dataRoot: options['data-root'] ? path.resolve(String(options['data-root'])) : '',
    apply: options.apply === true,
    devrulesVersion: context.version,
  };
}

export async function runBrowserExecutionObservationCliCommand(action, options = {}, context = {}) {
  const shared = common(options, context);
  if (action === 'record') return recordBrowserExecutionObservation(await readInput(options), shared);
  if (action === 'summary') return summarizeBrowserExecutionObservations(shared);
  if (action === 'guard') return guardBrowserExecutionTransition(await readInput(options), shared);
  if (action === 'preflight') return preflightBrowserExecutionTransition(await readInput(options), shared);
  if (action === 'health') return assessBrowserExecutionHealth(await readInput(options), shared);
  throw new Error(`unknown browser observation action: ${action}`);
}

export function renderBrowserExecutionObservationResult(result) {
  if (result.command.endsWith('guard') || result.command.endsWith('preflight') || result.command.endsWith('health')) {
    const label = result.command.endsWith('preflight')
      ? 'Browser transition preflight'
      : result.command.endsWith('health')
        ? 'Browser early health check'
        : 'Browser transition guard';
    return [
      `${label}: ${result.guard.recommendedAction}`,
      `Reason: ${result.guard.reasonCode}`,
      `Recovery mode: ${result.guard.recoveryMode}`,
      `Changed state required: ${result.guard.changedStateRequired}`,
      'Automatic action: none',
      `Next step: ${result.guard.nextStep}`,
      `Interpretation: ${result.interpretation}`,
    ].join('\n');
  }
  if (result.command.endsWith('summary')) {
    return [
      `Browser observation summary: ${result.status}`,
      `Flows: ${result.overall.count}`,
      `Duration p50/p90: ${result.overall.durationMs.p50 ?? 'n/a'}/${result.overall.durationMs.p90 ?? 'n/a'} ms`,
      `Fallback rate: ${result.overall.fallbackRate ?? 'n/a'}%`,
      `Retries/stall signals: ${result.overall.retryCount}/${result.overall.stallSignalCount}`,
      `Interpretation: ${result.interpretation}`,
    ].join('\n');
  }
  return [
    `${result.command}: ${result.status}`,
    `Observation: ${result.observation.observationId}`,
    `Applied: ${result.applied}`,
  ].join('\n');
}

export function browserExecutionObservationCommandFailed(result) {
  return result.status === 'fail';
}
