#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  APPLE_ACCESSIBILITY_FEATURE_IDS,
  auditAppleAccessibilityLabelPlan,
  runAppleAccessibilityLabelCommand,
} from './devrules-lib/apple-accessibility-label-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function policySources() {
  return ['overview', ...APPLE_ACCESSIBILITY_FEATURE_IDS].map((id) => ({
    id,
    url: `https://developer.apple.com/help/app-store-connect/manage-app-accessibility/${id}`,
    checkedAt: '2026-08-17',
    validUntil: '2026-11-15',
  }));
}

function supportedFeatures(taskIds) {
  return APPLE_ACCESSIBILITY_FEATURE_IDS.map((featureId) => {
    if (['captions', 'audio-descriptions'].includes(featureId)) {
      return {
        featureId,
        response: 'do-not-claim',
        currentEvidenceLevel: 'none',
        evidenceRefs: [],
        physicalEvidenceRefs: [],
        commonTaskIds: [],
        specialistReview: 'approved',
        ownerApproval: 'approved',
        rationale: 'The sample app has no time-based dialogue, audio-only, or video content.',
      };
    }
    return {
      featureId,
      response: 'support',
      currentEvidenceLevel: 'exact-candidate-physical',
      evidenceRefs: [`${featureId}-automated`],
      physicalEvidenceRefs: [`${featureId}-physical`],
      commonTaskIds: [...taskIds],
      specialistReview: 'approved',
      ownerApproval: 'approved',
      rationale: 'All common tasks passed the current Apple criterion.',
    };
  });
}

function validPlan() {
  const taskIds = ['create', 'edit', 'export'];
  return {
    schemaVersion: 1,
    planId: 'sample-ios-1.0.0-1-accessibility-label',
    platform: 'app-store-connect',
    candidateId: 'sample-ios-1.0.0-1',
    policy: {
      commonTasksMustAllPass: true,
      perDeviceEvaluationRequired: true,
      exactCandidateRequired: true,
      physicalInteractionRequired: true,
      ownerApprovalRequired: true,
      providerMutationRequiresSeparateAuthorization: true,
    },
    policySources: policySources(),
    commonTasks: taskIds.map((id) => ({ id, description: `Complete ${id}` })),
    devices: [
      {
        deviceId: 'iphone',
        scopeDecision: 'included',
        responseMode: 'direct',
        scopeOwnerApproval: 'approved',
        exactCandidateDeviceEvidence: 'passed',
        features: supportedFeatures(taskIds),
      },
      {
        deviceId: 'mac-with-apple-silicon',
        scopeDecision: 'included',
        responseMode: 'inherited',
        inheritsFrom: ['iphone'],
        scopeOwnerApproval: 'approved',
        exactCandidateDeviceEvidence: 'passed',
        features: [],
      },
    ],
    providerBaseline: {
      checkedAt: '2026-08-17',
      noWrite: true,
      evidenceRef: 'baseline',
      accessibilityState: 'get-started',
      observedDeviceScopes: ['iphone', 'mac-with-apple-silicon'],
    },
    candidateEvidence: {
      candidateId: 'sample-ios-1.0.0-1',
      sourceIdentityStatus: 'frozen',
      signedCandidateStatus: 'available',
      physicalAccessibilityStatus: 'passed',
      evidenceRefs: ['candidate-ledger'],
    },
    providerMutation: {
      status: 'applied',
      authorizationRef: 'approval-1',
      appliedAt: '2026-08-17T01:00:00Z',
    },
    providerReadback: {
      status: 'passed',
      evidenceRef: 'readback-1',
      checkedAt: '2026-08-17T01:10:00Z',
      deviceResponses: { iphone: 'published' },
    },
  };
}

assert.equal(auditAppleAccessibilityLabelPlan(validPlan(), { stage: 'draft' }).status, 'pass');
assert.equal(auditAppleAccessibilityLabelPlan(validPlan(), { stage: 'submission' }).status, 'pass');

const pending = validPlan();
pending.devices[0].features.forEach((feature) => {
  feature.response = 'pending';
  feature.currentEvidenceLevel = 'simulator-partial';
  feature.evidenceRefs = [];
  feature.physicalEvidenceRefs = [];
  feature.commonTaskIds = [];
  feature.specialistReview = 'pending';
  feature.ownerApproval = 'pending';
});
pending.devices[0].exactCandidateDeviceEvidence = 'missing';
pending.devices[1].scopeDecision = 'pending';
pending.devices[1].scopeOwnerApproval = 'pending';
pending.candidateEvidence = {
  candidateId: pending.candidateId,
  sourceIdentityStatus: 'unfrozen',
  signedCandidateStatus: 'missing',
  physicalAccessibilityStatus: 'missing',
  evidenceRefs: [],
};
pending.providerMutation = { status: 'not-authorized', authorizationRef: '', appliedAt: '' };
pending.providerReadback = { status: 'blocked', evidenceRef: '', checkedAt: '', deviceResponses: {} };
assert.equal(auditAppleAccessibilityLabelPlan(pending, { stage: 'draft' }).status, 'pass');
const pendingSubmission = auditAppleAccessibilityLabelPlan(pending, { stage: 'submission' });
assert.equal(pendingSubmission.status, 'blocked');
assert.ok(pendingSubmission.findings.some((finding) => finding.code === 'feature_response_pending'));
assert.ok(pendingSubmission.findings.some((finding) => finding.code === 'exact_candidate_missing'));
assert.ok(pendingSubmission.findings.some((finding) => finding.code === 'provider_authorization_missing'));
assert.ok(pendingSubmission.findings.some((finding) => finding.code === 'terminal_provider_readback_missing'));

const missingFeature = validPlan();
missingFeature.devices[0].features.pop();
assert.ok(auditAppleAccessibilityLabelPlan(missingFeature, { stage: 'draft' }).findings.some((finding) => finding.code === 'feature_coverage_mismatch'));

const missingTask = validPlan();
missingTask.devices[0].features[0].commonTaskIds.pop();
assert.ok(auditAppleAccessibilityLabelPlan(missingTask, { stage: 'draft' }).findings.some((finding) => finding.code === 'common_task_coverage_mismatch'));

const simulatorOnly = validPlan();
simulatorOnly.devices[0].features[0].currentEvidenceLevel = 'simulator-complete';
simulatorOnly.devices[0].features[0].physicalEvidenceRefs = [];
const simulatorSubmission = auditAppleAccessibilityLabelPlan(simulatorOnly, { stage: 'submission' });
assert.ok(simulatorSubmission.findings.some((finding) => finding.code === 'exact_candidate_feature_evidence_missing'));
assert.ok(simulatorSubmission.findings.some((finding) => finding.code === 'physical_feature_evidence_missing'));

const providerMismatch = validPlan();
providerMismatch.providerReadback.deviceResponses = {};
assert.ok(auditAppleAccessibilityLabelPlan(providerMismatch, { stage: 'submission' }).findings.some((finding) => finding.code === 'provider_device_response_missing'));

const badSource = validPlan();
badSource.policySources[0].url = 'https://example.com/accessibility';
assert.ok(auditAppleAccessibilityLabelPlan(badSource, { stage: 'draft' }).findings.some((finding) => finding.code === 'invalid_policy_source_url'));

const template = JSON.parse(await fs.readFile(
  path.join(root, 'templates/ops/apple-app-store-launch/accessibility-label-plan.template.json'),
  'utf8',
));
assert.equal(template.policy.commonTasksMustAllPass, true);
assert.equal(template.policy.exactCandidateRequired, true);
assert.equal(template.providerMutation.status, 'not-authorized');
assert.equal(template.devices[0].features.length, 9);

const [kitReadme, appleWorkflow, riskWorkflow] = await Promise.all([
  fs.readFile(path.join(root, 'templates/ops/apple-app-store-launch/README.md'), 'utf8'),
  fs.readFile(path.join(root, 'workflows/apple-app-store-launch.md'), 'utf8'),
  fs.readFile(path.join(root, 'workflows/apple-app-review-risk-audit.md'), 'utf8'),
]);
assert.match(kitReadme, /accessibility-label-plan\.template\.json/);
assert.match(appleWorkflow, /apple accessibility audit/);
assert.match(riskWorkflow, /apple accessibility audit/);

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-apple-accessibility-'));
try {
  await fs.writeFile(path.join(tempRoot, 'plan.json'), `${JSON.stringify(validPlan(), null, 2)}\n`);
  const result = await runAppleAccessibilityLabelCommand('audit', {
    repo: tempRoot,
    plan: 'plan.json',
    stage: 'submission',
  });
  assert.equal(result.status, 'pass');
  await assert.rejects(
    () => runAppleAccessibilityLabelCommand('audit', { repo: tempRoot, plan: '../outside.json' }),
    /must stay inside/,
  );
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}

console.log('apple accessibility label self-test passed');
