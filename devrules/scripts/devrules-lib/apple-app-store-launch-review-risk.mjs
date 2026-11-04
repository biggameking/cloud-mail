import {
  addIssue,
  arrayValue,
  dateValue,
} from './apple-app-store-launch-validation.mjs';

const APPLE_LAUNCH_GATES = new Set(['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9', 'G10']);

const REVIEW_RISK_STAGE_RANK = { baseline: 0, candidate: 1, submission: 2 };
const REVIEW_RISK_REQUIRED_STAGE = {
  candidate: 'candidate',
  submission: 'submission',
  live: 'submission',
};

export function validateReviewRiskReceipt(plan, stage, inspection, asOfDate, issues) {
  const requiredStage = REVIEW_RISK_REQUIRED_STAGE[stage];
  if (!requiredStage) return;
  if (inspection?.status !== 'verified' || !inspection?.receipt) {
    addIssue(
      issues,
      'G5',
      'REVIEW_RISK_RECEIPT_MISSING',
      `a verified App Review risk receipt is required at ${stage}: ${(inspection?.issues || ['missing']).join('; ')}`,
    );
    return;
  }
  const receipt = inspection.receipt;
  if (receipt.schemaVersion !== 1 || receipt.recordType !== 'apple-app-review-risk-receipt') {
    addIssue(issues, 'G5', 'REVIEW_RISK_RECEIPT_IDENTITY', 'App Review risk receipt identity is invalid');
  }
  if (receipt.release?.candidateId !== plan.release?.candidateId) {
    addIssue(issues, 'G7', 'REVIEW_RISK_CANDIDATE_MISMATCH', 'App Review risk receipt belongs to another candidate');
  }
  if (
    plan.release?.source?.commit
    && receipt.release?.sourceCommit !== plan.release.source.commit
  ) {
    addIssue(issues, 'G7', 'REVIEW_RISK_SOURCE_MISMATCH', 'App Review risk receipt is not bound to the launch source commit', 'stale');
  }
  if (
    !Object.hasOwn(REVIEW_RISK_STAGE_RANK, receipt.stage)
    || REVIEW_RISK_STAGE_RANK[receipt.stage] < REVIEW_RISK_STAGE_RANK[requiredStage]
  ) {
    addIssue(
      issues,
      'G5',
      'REVIEW_RISK_STAGE_INSUFFICIENT',
      `App Review risk receipt stage ${receipt.stage || 'missing'} does not protect ${requiredStage}`,
      'stale',
    );
  }
  if (!/^[a-f0-9]{64}$/.test(receipt.fingerprint || '')) {
    addIssue(issues, 'G5', 'REVIEW_RISK_FINGERPRINT', 'App Review risk receipt fingerprint is invalid');
  }
  const summary = receipt.summary || {};
  if (
    summary.total !== 98
    || summary.total !== summary.applicable + summary.notApplicable
    || summary.total !== summary.passed + summary.blocked + summary.unresolved + summary.notApplicable
    || (receipt.status === 'passed' && (summary.blocked !== 0 || summary.unresolved !== 0))
  ) {
    addIssue(issues, 'G5', 'REVIEW_RISK_SUMMARY', 'App Review risk receipt summary does not reconcile across all 98 controls');
  }
  if (!receipt.validUntil || dateValue(receipt.validUntil) < dateValue(asOfDate)) {
    addIssue(issues, 'G5', 'REVIEW_RISK_STALE', `App Review risk receipt expired on ${receipt.validUntil || 'unknown'}`, 'stale');
  }
  if (receipt.status !== 'passed') {
    const receiptFindings = arrayValue(receipt.findings);
    if (!receiptFindings.length) {
      addIssue(issues, 'G5', 'REVIEW_RISK_NOT_PASSED', `App Review risk receipt status is ${receipt.status || 'unknown'}`);
    }
    for (const finding of receiptFindings) {
      if (finding.status === 'not_applicable') continue;
      const gate = APPLE_LAUNCH_GATES.has(finding.gate) ? finding.gate : 'G5';
      const state = ['blocked', 'stale', 'awaiting_decision', 'draft'].includes(finding.status)
        ? finding.status
        : 'blocked';
      addIssue(
        issues,
        gate,
        `REVIEW_RISK_${finding.controlId || 'FINDING'}`,
        `${finding.controlId || 'risk'} ${finding.title || ''}: ${finding.reason || receipt.status}`,
        state,
      );
    }
  }
}
