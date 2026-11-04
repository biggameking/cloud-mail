import {
  assertNoKnownSecrets,
  redactRetrospectiveText,
} from './retrospective-privacy.mjs';
import { suggestionTitle } from './retrospective-candidate-copy.mjs';

function sanitizeSemanticValue(value, paths, maxChars = 1200) {
  return redactRetrospectiveText(String(value || ''), {
    homeDir: paths.homeDir,
    maxChars,
  }).text;
}

function requireChineseSemanticValue(value, paths, field, maxChars = 1200) {
  const sanitized = sanitizeSemanticValue(value, paths, maxChars);
  if (!/[\u3400-\u9fff]/u.test(sanitized)) {
    throw new Error(`semantic review ${field} must contain Chinese user-facing text`);
  }
  return sanitized;
}

export function validateRetrospectiveSemanticReview(value, state, paths) {
  if (value?.schemaVersion !== 1 || value?.recordType !== 'devrules-retrospective-semantic-review') {
    throw new Error('semantic review requires schemaVersion 1 and recordType devrules-retrospective-semantic-review');
  }
  if (value.reportId !== state.latestReportId) {
    throw new Error(`semantic review reportId must match latest report ${state.latestReportId}`);
  }
  const candidates = new Map((state.candidates || []).map((candidate) => [
    candidate.candidateId,
    candidate,
  ]));
  const findings = [];
  for (const finding of value.findings || []) {
    const candidate = candidates.get(finding.candidateId);
    if (!candidate) {
      throw new Error(`semantic review references unknown candidate: ${finding.candidateId}`);
    }
    if (!['supported', 'mixed', 'insufficient'].includes(finding.evidenceAssessment)) {
      throw new Error(`invalid evidenceAssessment for ${finding.candidateId}`);
    }
    findings.push({
      candidateId: finding.candidateId,
      title: suggestionTitle(candidate.category, candidate.theme),
      evidenceAssessment: finding.evidenceAssessment,
      inference: requireChineseSemanticValue(finding.inference, paths, `${finding.candidateId}.inference`),
      minimalChange: requireChineseSemanticValue(finding.minimalChange, paths, `${finding.candidateId}.minimalChange`),
      rationale: requireChineseSemanticValue(finding.rationale, paths, `${finding.candidateId}.rationale`),
      verification: (finding.verification || []).slice(0, 10).map((item, index) => (
        requireChineseSemanticValue(item, paths, `${finding.candidateId}.verification[${index}]`, 500)
      )),
    });
    if (!findings.at(-1).verification.length) {
      throw new Error(`semantic review ${finding.candidateId}.verification requires at least one Chinese acceptance check`);
    }
  }
  const sanitized = {
    schemaVersion: 1,
    recordType: 'devrules-retrospective-semantic-review',
    reportId: value.reportId,
    generatedAt: sanitizeSemanticValue(value.generatedAt || new Date().toISOString(), paths, 80),
    analysisMode: sanitizeSemanticValue(value.analysisMode || 'host-selected-model-redacted', paths, 120),
    summary: requireChineseSemanticValue(value.summary, paths, 'summary', 2000),
    findings,
    noChangeReasons: (value.noChangeReasons || []).slice(0, 20).map((item, index) => (
      requireChineseSemanticValue(item, paths, `noChangeReasons[${index}]`)
    )),
    decisionsRequested: (value.decisionsRequested || []).slice(0, 10).map((item, index) => (
      requireChineseSemanticValue(item, paths, `decisionsRequested[${index}]`)
    )),
  };
  const issues = assertNoKnownSecrets(JSON.stringify(sanitized));
  if (issues.length) throw new Error(`semantic review privacy gate failed: ${issues.join(', ')}`);
  return sanitized;
}

export function renderRetrospectiveSemanticReviewSection(review) {
  const findings = review.findings.length
    ? review.findings.map((finding) => `### ${finding.title}

- 我发现：${finding.inference}
- 方案：${finding.minimalChange}
- 理由：${finding.rationale}`).join('\n\n')
    : '没有新的补充建议。';
  return `<!-- DEVRULES:RETROSPECTIVE-SEMANTIC-REVIEW-START -->
## 补充建议

${findings}
<!-- DEVRULES:RETROSPECTIVE-SEMANTIC-REVIEW-END -->`;
}

export function replaceManagedRetrospectiveSemanticSection(report, section) {
  const startMarker = '<!-- DEVRULES:RETROSPECTIVE-SEMANTIC-REVIEW-START -->';
  const endMarker = '<!-- DEVRULES:RETROSPECTIVE-SEMANTIC-REVIEW-END -->';
  const start = report.indexOf(startMarker);
  const end = report.indexOf(endMarker);
  if (start !== -1 && end > start) {
    return `${report.slice(0, start).trimEnd()}\n\n${section}\n${report.slice(end + endMarker.length).trimStart()}`.trimEnd() + '\n';
  }
  return `${report.trimEnd()}\n\n${section}\n`;
}
