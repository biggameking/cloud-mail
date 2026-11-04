#!/usr/bin/env node
import assert from 'node:assert/strict';

import { validateControlPlane } from './devrules-lib/apple-app-store-launch-project-validation.mjs';
import { selectApprovalInput, selectLegacyApprovalInput } from './devrules-lib/apple-app-store-launch-evidence.mjs';
import { validateApprovalGates } from './devrules-lib/apple-app-store-launch-approval-gates.mjs';
import { canonicalJson, sha256 } from './devrules-lib/apple-app-store-launch-format.mjs';
import { selectLaunchAssuranceFingerprintInput } from './devrules-lib/apple-app-store-launch-assurance.mjs';
import { FIXTURE_CONTROL_PLANE } from './devrules-lib/apple-app-store-launch-selftest-context.mjs';

const control = structuredClone(FIXTURE_CONTROL_PLANE);
const plan = {
  controlPlane: structuredClone(control),
  release: { source: { commit: 'a'.repeat(40) }, buildNumber: '1' },
  review: { notes: 'Show the complete product flow.' },
  evidence: [{ id: 'runtime', sha256: 'b'.repeat(64) }],
};
const source = {
  head: plan.release.source.commit,
  sourceCommitMatches: true,
  workingTreeSha256: 'c'.repeat(64),
};
const facts = { source: { ...source }, buildSettings: { bundleId: 'example.app' } };
const approval = (candidate = plan, observed = control, inspected = source, projectFacts = facts) => (
  selectApprovalInput(candidate, inspected, [], projectFacts, observed, 'submission')
);
const baseline = approval();
let cases = 0;

for (const mutate of [
  (value) => { value.status = 'blocked'; value.projectConverged = false; },
  (value) => { value.pendingActions = [{ path: 'rules/unrelated.md', action: 'update' }]; },
  (value) => { value.conflicts = [{ path: 'memory/project-profile.md' }]; },
  (value) => { value.template.version = '9.9.10'; value.template.revision += 1; value.template.commit = 'new-trusted-release'; },
]) {
  const observed = structuredClone(control);
  mutate(observed);
  const issues = [];
  validateControlPlane(plan, observed, issues);
  assert.deepEqual(issues, [], 'verified validator maintenance must not block the candidate');
  assert.deepEqual(approval(plan, observed), baseline, 'maintenance must not invalidate action approval');
  const declared = structuredClone(plan);
  declared.controlPlane = observed;
  validateControlPlane(declared, control, issues);
  assert.deepEqual(issues, [], 'historical maintenance declarations must not gate current execution');
  assert.deepEqual(approval(declared), baseline, 'recording maintenance must not change the approved action');
  cases += 1;
}

for (const [mutate, code] of [
  [() => null, 'CONTROL_PLANE_UNVERIFIED'],
  [(value) => { value.template.authoritative = false; return value; }, 'TEMPLATE_AUTHORITY_UNVERIFIED'],
  [(value) => { value.template.status = 'blocked'; return value; }, 'TEMPLATE_AUTHORITY_UNVERIFIED'],
  [(value) => { value.template.id = 'different/owner'; return value; }, 'TEMPLATE_IDENTITY_MISMATCH'],
]) {
  const issues = [];
  validateControlPlane(plan, mutate(structuredClone(control)), issues);
  assert(issues.some((issue) => issue.code === code && issue.state === 'blocked'), code);
  cases += 1;
}

for (const mutate of [
  (value) => { value.release.buildNumber = '2'; },
  (value) => { value.release.source.commit = 'd'.repeat(40); },
  (value) => { value.review.notes = 'A changed reviewer deliverable.'; },
  (value) => { value.evidence[0].sha256 = 'e'.repeat(64); },
]) {
  const candidate = structuredClone(plan);
  mutate(candidate);
  assert.notDeepEqual(approval(candidate), baseline, 'changed delivery inputs must invalidate approval');
  cases += 1;
}

const advancedSource = { ...source, head: 'f'.repeat(40) };
const advancedFacts = { ...facts, source: { ...advancedSource } };
assert.deepEqual(approval(plan, control, advancedSource, advancedFacts), baseline,
  'proven source-equivalent committed bookkeeping must retain candidate approval');
assert.notDeepEqual(approval(plan, control, { ...advancedSource, sourceCommitMatches: false }, advancedFacts), baseline,
  'an unproven source change must not reuse candidate approval');
assert.notDeepEqual(approval(plan, control, { ...source, workingTreeSha256: '1'.repeat(64) }), baseline,
  'working-tree changes must remain fingerprinted');
assert.notDeepEqual(approval(plan, control, advancedSource, { ...facts, source: { ...source, head: '2'.repeat(40) } }), baseline,
  'a mismatched project scan must not be normalized as the observed source');
cases += 4;

// The deployed schema-v1 payload included both declared and observed maintenance.
// Compare to its original data shape, independent of the new outcome selector.
const legacyInput = {
  plan: structuredClone(plan),
  source: { head: source.head, workingTreeSha256: source.workingTreeSha256 },
  projectFacts: facts,
  controlPlane: control,
  assets: [],
};
assert.deepEqual(selectLegacyApprovalInput(plan, source, [], facts, control, 'submission'), legacyInput);
const externalAssurance = {
  assurance: selectLaunchAssuranceFingerprintInput(undefined),
  reviewRisk: { status: 'missing', path: '', fingerprint: '', candidateId: '', sourceCommit: '', stage: '' },
};
const legacyHash = sha256(canonicalJson({ ...legacyInput, externalAssurance }));
const legacyPlan = structuredClone(plan);
legacyPlan.approvals = ['submission', 'release'].map((type) => ({ type, status: 'approved', fingerprint: legacyHash }));
function approvalIssues(candidate) {
  const issues = [];
  validateApprovalGates({ plan: candidate, options: { projectFacts: facts, controlPlane: control },
    issues, evidenceById: new Map(), candidateId: 'fixture', asOfDate: '2026-07-25',
    providerEvidenceIdentity: {}, sourceInspection: source, assetInspections: [] });
  return issues;
}
const legacyIssues = approvalIssues(legacyPlan);
assert(!legacyIssues.some((issue) => ['APPROVAL_STALE', 'RELEASE_APPROVAL_STALE'].includes(issue.code)),
  'unchanged deployed approvals remain compatible');
assert(legacyIssues.some((issue) => issue.code === 'BOUND_EVIDENCE_REQUIRED'),
  'legacy compatibility does not replace approval evidence');
legacyPlan.review.notes = 'Changed action after legacy approval.';
const changedLegacyIssues = approvalIssues(legacyPlan);
assert(changedLegacyIssues.some((issue) => issue.code === 'APPROVAL_STALE'));
assert(changedLegacyIssues.some((issue) => issue.code === 'RELEASE_APPROVAL_STALE'));
cases += 3;
console.log(`apple launch governance selftest: PASS (${cases} cases)`);
