import fs from 'node:fs/promises';
import path from 'node:path';

import { defaultAgentThreadStateFile, runAgentThreadCommand } from './agent-thread-orchestration.mjs';

async function readInput(options) {
  if (!options.input) return {};
  const inputPath = path.resolve(String(options.input));
  const parsed = JSON.parse(await fs.readFile(inputPath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('--input must point to one JSON object');
  }
  return parsed;
}

export async function runAgentThreadCliCommand(command, options = {}) {
  if (command === 'advise') {
    const { runAgentThreadAdviceCli } = await import('./agent-thread-advice-command.mjs');
    return runAgentThreadAdviceCli(options);
  }
  return runAgentThreadCommand({
    command,
    input: await readInput(options),
    apply: options.apply === true,
    filePath: options.state ? path.resolve(String(options.state)) : defaultAgentThreadStateFile(),
  });
}

export function renderAgentThreadCommandResult(result) {
  if (result.command === 'advise') {
    return [`Agent thread advise: ${result.status}`, `Reason: ${result.reason}`,
      ...(result.laneId ? [`Suggested lane: ${result.laneId}`] : []),
      'Read-only advice; existing enqueue and dispatch remain separate.'].join('\n');
  }
  const lines = [`Agent thread ${result.command}: ${result.status}`];
  if (result.initiativeId) lines.push(`Initiative: ${result.initiativeId}`);
  if (result.laneId) lines.push(`Lane: ${result.laneId}`);
  if (result.workItemId) lines.push(`Work item: ${result.workItemId}`);
  if (result.state) lines.push(`State: ${result.state}`);
  if (result.reason) lines.push(`Reason: ${result.reason}`);
  if (result.error) lines.push(`Error: ${result.error}`);
  if (result.hostAction) lines.push(`Host action: ${result.hostAction.kind} -> ${result.hostAction.host}/${result.hostAction.threadId}`);
  if (result.wouldHostAction) lines.push(`Would request host action: ${result.wouldHostAction.kind}`);
  lines.push(`Initiatives: ${result.initiatives?.length || 0}`);
  return lines.join('\n');
}

export function agentThreadCommandFailed(result) {
  return result.status === 'fail';
}
