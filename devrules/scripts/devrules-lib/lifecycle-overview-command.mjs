import path from 'node:path';

import { runLifecycleOverview } from './lifecycle-overview.mjs';

export async function runLifecycleOverviewCliCommand(options = {}) {
  return runLifecycleOverview({
    repo: options.repo ? path.resolve(String(options.repo)) : '',
    initiativeId: String(options.initiative || ''),
    threadState: options['thread-state'] ? path.resolve(String(options['thread-state'])) : '',
    handoffState: options['handoff-state'] ? path.resolve(String(options['handoff-state'])) : '',
  });
}

export function renderLifecycleOverviewResult(result) {
  const lines = [`Lifecycle overview: ${result.status}`, `Repository: ${result.repo}`];
  if (result.error) return [...lines, `Error: ${result.error}`].join('\n');
  const brief = result.currentBrief;
  lines.push(`State: ${brief.state}`);
  lines.push(`Phase: ${brief.phase.value || brief.phase.status}`);
  if (brief.productVersions) {
    lines.push(`Product versions: ${brief.productVersions.readiness}`);
    for (const version of brief.productVersions.versions) lines.push(`- ${version.trainId} / ${version.id}: ${version.status} (${version.phaseId})`);
  }
  lines.push(`Outcome: ${brief.outcome.value || brief.outcome.status}`);
  lines.push(`Responsible: ${brief.responsible.taskId || brief.responsible.status}`);
  lines.push(`Work: active=${brief.work.active || 0}, queued=${brief.work.queued || 0}, awaiting-decision=${brief.work.awaiting_decision || 0}, awaiting-review=${(brief.work.completed_pending_review || 0) + (brief.work.blocked_pending_review || 0)}`);
  if (brief.waiting.length) {
    lines.push('Waiting:');
    for (const item of brief.waiting) lines.push(`- ${item.kind}: ${item.target} (${item.owner})`);
  }
  lines.push(`Completion boundary: ${brief.completionBoundary.value || brief.completionBoundary.status}`);
  lines.push('Evidence:');
  for (const evidence of brief.evidence) {
    if (evidence.kind === 'project-truth') {
      lines.push(`- project-truth: current=${evidence.currentEntries}, verify=${evidence.verificationRequired}, conflicts=${evidence.conflicts}`);
    } else if (evidence.kind === 'git') {
      const identity = evidence.head ? `${evidence.branch || 'detached'}@${evidence.head.slice(0, 12)}` : evidence.status;
      lines.push(`- git: ${identity}, dirty=${evidence.dirty}${evidence.dirty ? ` (${evidence.dirtyCount})` : ''}`);
    } else if (evidence.kind === 'agent-work') {
      lines.push(`- agent-work: ${evidence.status}, accepted=${evidence.accepted}, receipts=${evidence.receipts}`);
    } else if (evidence.kind === 'phase-handoff') {
      lines.push(`- phase-handoff: ${evidence.status}, evidence=${evidence.evidenceCount}`);
    }
  }
  lines.push('Next:');
  for (const action of brief.nextActions) lines.push(`- ${action.kind}: ${action.target} (${action.owner})`);
  const degraded = result.dataQuality.sources.filter(({ status }) => !['available', 'not-applicable'].includes(status));
  if (degraded.length) {
    lines.push('Data quality:');
    for (const item of degraded) lines.push(`- ${item.id}: ${item.status}${item.detail ? ` — ${item.detail}` : ''}`);
  }
  return lines.join('\n');
}

export function lifecycleOverviewCommandFailed(result) {
  return result.status === 'fail';
}
