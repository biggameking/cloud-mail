import fs from 'node:fs/promises';
import path from 'node:path';

import {
  defaultLifecyclePhaseHandoffStateFile,
  runLifecyclePhaseHandoffCommand,
} from './lifecycle-phase-handoff-orchestration.mjs';

async function readInput(options) {
  if (!options.input) return {};
  const inputPath = path.resolve(String(options.input));
  const parsed = JSON.parse(await fs.readFile(inputPath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('--input must point to one JSON object');
  }
  return parsed;
}

export async function runLifecyclePhaseHandoffCliCommand(command, options = {}) {
  return runLifecyclePhaseHandoffCommand({
    command,
    input: await readInput(options),
    apply: options.apply === true,
    repo: options.repo ? path.resolve(String(options.repo)) : process.cwd(),
    filePath: options.state
      ? path.resolve(String(options.state))
      : defaultLifecyclePhaseHandoffStateFile(),
  });
}

export function renderLifecyclePhaseHandoffResult(result) {
  const lines = [`Lifecycle phase handoff ${result.command}: ${result.status}`];
  if (result.handoffId) lines.push(`Handoff: ${result.handoffId}`);
  if (result.state) lines.push(`State: ${result.state}`);
  if (result.currentTaskAction) lines.push(`Current task: ${result.currentTaskAction}`);
  if (result.successorTaskAction) lines.push(`Successor task: ${result.successorTaskAction}`);
  if (result.reason) lines.push(`Reason: ${result.reason}`);
  if (result.error) lines.push(`Error: ${result.error}`);
  if (result.hostAction) lines.push(`Host action: ${result.hostAction.kind} -> ${result.hostAction.host}/${result.hostAction.targetRef}`);
  if (result.wouldHostAction) lines.push(`Would request host action: ${result.wouldHostAction.kind}`);
  if (result.entryMismatches?.length) {
    lines.push(`Entry mismatches: ${result.entryMismatches.map((item) => item.field).join(', ')}`);
  }
  lines.push(`Handoffs: ${result.handoffs?.length || 0}`);
  return lines.join('\n');
}

export function lifecyclePhaseHandoffCommandFailed(result) {
  return result.status === 'fail';
}
