import {
  findingOrder,
  stableHash,
  stableJson,
} from './support.mjs';

export function buildUiExecutionPlan(analysis) {
  const actions = analysis.findings.map((item, index) => ({
    id: `ui-action-${String(index + 1).padStart(3, '0')}`,
    rule: item.rule,
    level: item.level,
    surfaceId: item.surfaceId,
    path: item.path,
    line: item.line,
    question: item.question,
    recommendation: item.suggestion,
    rationale: item.why,
    protectedClaim: item.protectedClaim,
    acceptance: acceptanceFor(item),
  })).sort((left, right) => (
    findingOrder(left.level) - findingOrder(right.level)
    || left.rule.localeCompare(right.rule)
    || left.path.localeCompare(right.path)
    || left.line - right.line
  ));
  const planDigest = `sha256:${stableHash(stableJson(actions.map((item) => ({
    rule: item.rule,
    level: item.level,
    surfaceId: item.surfaceId,
    path: item.path,
    line: item.line,
    protectedClaim: item.protectedClaim,
  }))))}`;
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    sourceDigest: analysis.sourceDigest,
    authorityDigest: analysis.authorityDigest,
    surfaceDigest: analysis.surfaceDigest,
    analysisDigest: analysis.analysisDigest,
    planDigest,
    status: analysis.status,
    standardCoverage: analysis.standardCoverage,
    summary: {
      actions: actions.length,
      blockers: actions.filter((item) => item.level === 'blocker').length,
      reviews: actions.filter((item) => item.level === 'review').length,
      guidance: actions.filter((item) => item.level === 'guidance').length,
    },
    actions,
  };
}

function acceptanceFor(finding) {
  if (finding.level === 'blocker') {
    return `Repair the finding, regenerate current digests, and recheck the protected claim: ${finding.protectedClaim || finding.rule}.`;
  }
  if (finding.level === 'review') {
    return 'Record the deliberate decision or adjust the affected surface when the issue is material to the current task.';
  }
  return 'Use project-native evidence and product judgment; keep the current implementation when it is the clearer intentional choice.';
}
