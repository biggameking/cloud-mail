export function renderRetrospectiveCommandResult(result) {
  if (result.command === 'report') return result.content;
  if (result.command === 'review-packet') return JSON.stringify(result.content, null, 2);
  const lines = [`Retrospective ${result.command}: ${String(result.status || 'unknown').toUpperCase()}`];
  if (result.command === 'project-context') {
    lines.push(`Project: ${result.projectLabel || result.projectRef}`);
    lines.push(
      `Evidence: ${result.summary?.returnedEvidenceCount || 0}/${result.summary?.totalEvidenceCount || 0}; matched session units: ${result.summary?.matchedSessionCount || 0}`,
    );
    lines.push(
      `Experience episodes: ${result.summary?.returnedExperienceEpisodeCount || 0}/${result.summary?.totalExperienceEpisodeCount || 0}`,
    );
    for (const entry of result.evidence || []) {
      lines.push(`- ${entry.timestamp || 'unknown-time'} [${entry.category}] ${entry.text}`);
    }
    for (const episode of result.experienceEpisodes || []) {
      lines.push(`- ${episode.observedAt || 'unknown-time'} [${episode.causalStatus}] ${episode.symptom}`);
    }
    for (const check of result.suggestedFirstChecks || []) lines.push(`- suggested first check: ${check}`);
    if (result.truncated) lines.push(`- output truncated at --limit ${result.limit}`);
    for (const limitation of result.limitations || []) lines.push(`- limitation: ${limitation}`);
    return lines.join('\n');
  }
  if (result.command === 'conversation-review') {
    lines.push(`Review: ${result.reviewId}`);
    lines.push(`Coverage: ${result.coverage}; findings: ${result.findingCount}; improvements: ${result.improvementCount}`);
    lines.push(`Report: ${result.reportPath}`);
    for (const action of result.actions || []) lines.push(`- ${action.action}: ${action.path}`);
    return lines.join('\n');
  }
  if (result.command === 'review-queue') {
    lines.push(`Work: ${result.work?.length || 0}; initial: ${result.summary?.initialCount || 0}; revisit: ${result.summary?.revisitCount || 0}`);
    lines.push(`Cooldown: ${result.summary?.cooldownCount || 0}; observing: ${result.summary?.observingCount || 0}; saturated: ${result.summary?.saturatedCount || 0}`);
    return lines.join('\n');
  }
  if (result.reportId) lines.push(`Report: ${result.reportId}`);
  if (result.lastCompletedRunAt) lines.push(`Last completed: ${result.lastCompletedRunAt}`);
  if (result.analysis) {
    lines.push(`Sessions: ${result.analysis.sessionCount}; families: ${result.analysis.familyCount}; projects: ${result.analysis.projectCount}`);
  }
  if (result.candidateCount !== undefined) lines.push(`Candidates: ${result.candidateCount}`);
  if (result.scheduler) lines.push(`Scheduler: ${result.scheduler}; healthy=${result.healthy === true}`);
  if (result.reason) lines.push(result.reason);
  for (const action of result.actions || []) lines.push(`- ${action.action || action.kind}: ${action.path || action.label || ''}`);
  return lines.join('\n');
}
