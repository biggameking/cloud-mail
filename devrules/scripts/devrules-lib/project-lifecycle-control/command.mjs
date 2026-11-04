import fs from 'node:fs/promises';
import path from 'node:path';

import { option } from './command-options.mjs';
import { commandPhaseExit } from './phase-exit.mjs';
import {
  commandAdopt,
  commandEvent,
  commandPlan,
  commandReconcile,
  commandRecord,
  commandStatus,
  commandValidateRegistry,
} from './command-basic.mjs';
import {
  commandAdvance,
  commandApprove,
  commandAuditState,
  commandDecisions,
  commandHandoff,
} from './command-execution.mjs';

export async function runProjectLifecycleCommand(action, options = {}) {
  if (action === 'validate-registry') return commandValidateRegistry(options);
  const repo = path.resolve(String(option(options, 'repo') || ''));
  if (!option(options, 'repo')) throw new Error(`project lifecycle ${action} requires --repo <directory>`);
  const stat = await fs.lstat(repo).catch(() => null);
  if (!stat?.isDirectory() || stat.isSymbolicLink()) throw new Error(`project lifecycle repo is not a real directory: ${repo}`);
  if (action === 'adopt') return commandAdopt(repo, options);
  if (action === 'status') return commandStatus(repo, options);
  if (action === 'plan') return commandPlan(repo, options);
  if (action === 'reconcile') return commandReconcile(repo, options);
  if (action === 'phase-exit') return commandPhaseExit(repo, options);
  if (action === 'record') return commandRecord(repo, options);
  if (action === 'event') return commandEvent(repo, options);
  if (action === 'advance') return commandAdvance(repo, options);
  if (action === 'approve') return commandApprove(repo, options);
  if (action === 'decisions') return commandDecisions(repo, options);
  if (action === 'handoff') return commandHandoff(repo, options);
  if (action === 'audit-state') return commandAuditState(repo, options);
  throw new Error(`unknown project lifecycle action: ${action}`);
}

export function renderProjectLifecycleResult(result) {
  if (result.command === 'project lifecycle handoff' && result.markdown) return result.markdown;
  const lines = [
    `${result.command || result.recordType || 'project lifecycle'}: ${result.status}`,
  ];
  if (result.target?.id) lines.push(`Target: ${result.target.id}`);
  if (result.planFingerprint) lines.push(`Plan: ${result.planFingerprint}`);
  if (result.command === 'project lifecycle phase-exit') {
    lines.push(`Phase accepted: ${result.phaseAccepted}`);
    lines.push(`Initiative complete eligible: ${result.initiativeCompleteEligible}`);
    lines.push(`Native Goal complete eligible (${result.goalScope}): ${result.nativeGoalCompletionEligible}`);
    lines.push(`Reason: ${result.reason}`);
  }
  if (result.nextTaskIds?.length) lines.push(`Next: ${result.nextTaskIds.join(', ')}`);
  if (result.decisionTaskIds?.length) lines.push(`Awaiting user decision: ${result.decisionTaskIds.join(', ')}`);
  if (result.blockingTaskIds?.length) lines.push(`Blocked: ${result.blockingTaskIds.join(', ')}`);
  if (result.errors?.length) lines.push(...result.errors.map((item) => `- ERROR ${item}`));
  if (result.warnings?.length) lines.push(...result.warnings.map((item) => `- WARN ${item}`));
  return lines.join('\n');
}
