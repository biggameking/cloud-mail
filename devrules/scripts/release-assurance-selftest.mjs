#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  ASSURANCE_TRACKS,
  assuranceFingerprint,
  auditAssurancePlan,
  createAssurancePlan,
  validateAssuranceReceipt,
  validateAssuranceReceiptEvidence,
} from './devrules-lib/release-assurance.mjs';
import { validateAgainstSchemaFile } from './devrules-lib/schema-validate.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-assurance-'));
const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const planSchema = path.join(sourceRoot, 'templates/ops/release-assurance/assurance-plan.schema.json');
const receiptSchema = path.join(sourceRoot, 'templates/ops/release-assurance/assurance-receipt.schema.json');

function sha256(content) {
  return createHash('sha256').update(content).digest('hex');
}

function refingerprint(receipt) {
  const { fingerprint, generatedAt, ...core } = receipt;
  receipt.fingerprint = assuranceFingerprint(core);
  return receipt;
}

async function writeEvidence(relative, content) {
  const target = path.join(root, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
  return sha256(content);
}

async function validPlan(track, sourceCommit, suffix) {
  const plan = createAssurancePlan({
    track,
    candidateId: 'ios-1.0-42',
    sourceCommit,
    displayName: 'Fixture',
  });
  plan.candidate.marketingVersion = '1.0';
  plan.candidate.buildNumber = '42';
  const specs = new Map(ASSURANCE_TRACKS[track].requiredItems.map((entry) => [entry[0], entry]));
  for (const item of plan.items) {
    const [, , methods] = specs.get(item.id);
    const reference = `docs/evidence/${suffix}-${item.id.toLowerCase()}.txt`;
    const payload = `claim=${item.id}\ncandidate=ios-1.0-42\nsource=${sourceCommit}\noutcome=observed\n`;
    const digest = await writeEvidence(reference, payload);
    const evidenceId = `E-${item.id}`;
    plan.evidence.push({
      id: evidenceId,
      type: 'raw-output',
      reference,
      sha256: digest,
      status: 'candidate',
      result: 'passed',
      method: methods[0],
      claimIds: [item.id],
      scope: `exact candidate and declared ${item.id} boundary`,
      candidateId: 'ios-1.0-42',
      sourceCommit,
      checkedAt: '2026-07-30',
      validUntil: '',
      limitations: [],
      contradictions: [],
    });
    item.status = 'passed';
    item.acceptanceCriterion = `${item.id} has a falsifiable candidate-bound result`;
    item.observedOutcome = `${item.id} was observed through ${methods[0]}`;
    item.evidenceRefs = [evidenceId];
  }
  return plan;
}

try {
  execFileSync('git', ['init'], { cwd: root, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'selftest@example.invalid'], { cwd: root });
  execFileSync('git', ['config', 'user.name', 'Self Test'], { cwd: root });
  await fs.writeFile(path.join(root, 'README.md'), '# fixture\n');
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['commit', '-m', 'fixture'], { cwd: root, stdio: 'ignore' });
  const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();

  for (const track of Object.keys(ASSURANCE_TRACKS)) {
    const plan = await validPlan(track, sourceCommit, track);
    assert.equal((await validateAgainstSchemaFile(plan, planSchema)).valid, true);
    const audit = await auditAssurancePlan(plan, { repo: root, today: '2026-07-30' });
    assert.equal(audit.ok, true, `${track} should pass: ${audit.errors.join('; ')}`);
    assert.equal(audit.receipt.schemaVersion, 2);
    assert.equal((await validateAgainstSchemaFile(audit.receipt, receiptSchema)).valid, true);
    assert.equal(validateAssuranceReceipt(audit.receipt, {
      track,
      candidateId: 'ios-1.0-42',
      sourceCommit,
      marketingVersion: '1.0',
      buildNumber: '42',
    }).ok, true);
    assert.equal(
      (await validateAssuranceReceiptEvidence(root, audit.receipt, '2026-07-30')).ok,
      true,
    );

    const first = plan.evidence[0];
    await fs.writeFile(path.join(root, first.reference), 'changed after audit\n');
    const changedEvidence = await validateAssuranceReceiptEvidence(root, audit.receipt, '2026-07-30');
    assert.equal(changedEvidence.ok, false);
    assert.match(changedEvidence.errors.join('\n'), /content hash is stale/);
    const restored = `claim=${plan.items[0].id}\ncandidate=ios-1.0-42\nsource=${sourceCommit}\noutcome=observed\n`;
    await fs.writeFile(path.join(root, first.reference), restored);

    const stale = structuredClone(audit.receipt);
    stale.summary.evidenceCount = 999;
    assert.notEqual(
      stale.fingerprint,
      assuranceFingerprint((({ fingerprint, generatedAt, ...core }) => core)(stale)),
    );
    assert.equal(validateAssuranceReceipt(stale).ok, false);

    const duplicatedReceipt = structuredClone(audit.receipt);
    const duplicated = { ...duplicatedReceipt.evidence[0], id: `${duplicatedReceipt.evidence[0].id}-COPY` };
    duplicatedReceipt.evidence.push(duplicated);
    duplicatedReceipt.items.find(({ id }) => id === duplicated.claimIds[0]).evidenceRefs.push(duplicated.id);
    duplicatedReceipt.summary.evidenceCount += 1;
    refingerprint(duplicatedReceipt);
    const duplicatedReceiptValidation = validateAssuranceReceipt(duplicatedReceipt);
    assert.equal(duplicatedReceiptValidation.ok, false);
    assert.match(duplicatedReceiptValidation.errors.join('\n'), /duplicates the current artifact bytes/);

    const fakeEvidenceRefs = structuredClone(audit.receipt);
    fakeEvidenceRefs.items[0].evidenceRefs = { length: 1 };
    refingerprint(fakeEvidenceRefs);
    const fakeEvidenceRefsValidation = validateAssuranceReceipt(fakeEvidenceRefs);
    assert.equal(fakeEvidenceRefsValidation.ok, false);
    assert.match(fakeEvidenceRefsValidation.errors.join('\n'), /has no evidence/);
  }

  const generic = createAssurancePlan({
    track: 'product-acceptance',
    candidateId: 'ios-1.0-42',
    sourceCommit,
  });
  generic.candidate.marketingVersion = '1.0';
  generic.candidate.buildNumber = '42';
  const genericReference = 'docs/evidence/generic-approved.md';
  const genericPayload = '# APPROVED\nEverything was reviewed.\n';
  generic.evidence = [{
    id: 'E-GENERIC',
    type: 'document',
    reference: genericReference,
    sha256: await writeEvidence(genericReference, genericPayload),
    status: 'candidate',
    result: 'passed',
    method: 'document',
    claimIds: generic.items.map(({ id }) => id),
    scope: 'all product acceptance',
    candidateId: 'ios-1.0-42',
    sourceCommit,
    checkedAt: '2026-07-30',
    validUntil: '',
    limitations: [],
    contradictions: [],
  }];
  for (const item of generic.items) {
    item.status = 'passed';
    item.acceptanceCriterion = 'Generic approval exists';
    item.observedOutcome = 'APPROVED';
    item.evidenceRefs = ['E-GENERIC'];
  }
  const genericAudit = await auditAssurancePlan(generic, { repo: root, today: '2026-07-30' });
  assert.equal(genericAudit.ok, false);
  assert.match(genericAudit.errors.join('\n'), /method document cannot observe that claim/);
  assert.equal((await validateAgainstSchemaFile(genericAudit.receipt, receiptSchema)).valid, true);

  const contradictory = await validPlan('product-acceptance', sourceCommit, 'contradictory');
  const failedReference = 'docs/evidence/contradictory-core-journey.txt';
  contradictory.evidence.push({
    id: 'E-CORE-FAIL',
    type: 'raw-output',
    reference: failedReference,
    sha256: await writeEvidence(failedReference, 'checkout result=failed\n'),
    status: 'candidate',
    result: 'failed',
    method: 'runtime-scenario',
    claimIds: ['CORE_JOURNEYS'],
    scope: 'release-critical checkout journey',
    candidateId: 'ios-1.0-42',
    sourceCommit,
    checkedAt: '2026-07-30',
    validUntil: '',
    limitations: ['Checkout did not reach confirmation.'],
    contradictions: [],
  });
  contradictory.items.find(({ id }) => id === 'CORE_JOURNEYS').evidenceRefs.push('E-CORE-FAIL');
  const contradictoryAudit = await auditAssurancePlan(contradictory, { repo: root, today: '2026-07-30' });
  assert.equal(contradictoryAudit.ok, false);
  assert.match(contradictoryAudit.errors.join('\n'), /passed but evidence E-CORE-FAIL result is failed|conflicts with claim-scoped failed evidence/);

  const selfVerified = await validPlan('product-acceptance', sourceCommit, 'self-verified');
  selfVerified.evidence[0].status = 'verified';
  const selfVerifiedAudit = await auditAssurancePlan(selfVerified, { repo: root, today: '2026-07-30' });
  assert.equal(selfVerifiedAudit.ok, false);
  assert.match(selfVerifiedAudit.errors.join('\n'), /only the audit gate can mark evidence verified/);

  const duplicatedPlan = await validPlan('product-acceptance', sourceCommit, 'duplicated-artifact');
  const duplicatedEvidence = {
    ...duplicatedPlan.evidence[0],
    id: 'E-DUPLICATED-COPY',
    reference: 'docs/evidence/duplicated-artifact-copy.txt',
  };
  await fs.copyFile(
    path.join(root, duplicatedPlan.evidence[0].reference),
    path.join(root, duplicatedEvidence.reference),
  );
  duplicatedPlan.evidence.push(duplicatedEvidence);
  duplicatedPlan.items[0].evidenceRefs.push(duplicatedEvidence.id);
  const duplicatedPlanAudit = await auditAssurancePlan(duplicatedPlan, { repo: root, today: '2026-07-30' });
  assert.equal(duplicatedPlanAudit.ok, false);
  assert.match(duplicatedPlanAudit.errors.join('\n'), /duplicates the current artifact bytes/);

  const notApplicable = await validPlan('product-acceptance', sourceCommit, 'not-applicable');
  const notApplicableItem = notApplicable.items.find(({ id }) => id === 'UX_ACCEPTANCE');
  notApplicable.evidence = notApplicable.evidence.filter(({ id }) => id !== notApplicableItem.evidenceRefs[0]);
  const decisionReference = 'docs/evidence/not-applicable-ux-decision.txt';
  const decisionEvidence = {
    id: 'E-UX-DECISION',
    type: 'decision',
    reference: decisionReference,
    sha256: await writeEvidence(decisionReference, 'UX acceptance excluded because this candidate has no user-facing surface.\n'),
    status: 'candidate',
    result: 'passed',
    method: 'decision-record',
    claimIds: ['UX_ACCEPTANCE'],
    scope: 'candidate UX surface applicability',
    candidateId: 'ios-1.0-42',
    sourceCommit,
    checkedAt: '2026-07-30',
    validUntil: '',
    limitations: [],
    contradictions: [],
  };
  notApplicable.evidence.push(decisionEvidence);
  notApplicableItem.status = 'not_applicable';
  notApplicableItem.acceptanceCriterion = '';
  notApplicableItem.observedOutcome = '';
  notApplicableItem.rationale = 'This candidate has no user-facing surface.';
  notApplicableItem.decisionRef = 'decision:no-user-facing-surface';
  notApplicableItem.evidenceRefs = [decisionEvidence.id];
  const notApplicableAudit = await auditAssurancePlan(notApplicable, { repo: root, today: '2026-07-30' });
  assert.equal(notApplicableAudit.ok, true, notApplicableAudit.errors.join('; '));
  assert.equal(validateAssuranceReceipt(notApplicableAudit.receipt).ok, true);

  const acceptedRisk = await validPlan('product-acceptance', sourceCommit, 'accepted-risk');
  acceptedRisk.residualRisks.push({
    id: 'R-PRODUCT-1',
    owner: 'product-owner',
    consequence: 'A bounded non-critical edge case remains.',
    decisionRef: 'decision:ship-edge-case',
  });
  const acceptedRiskAudit = await auditAssurancePlan(acceptedRisk, { repo: root, today: '2026-07-30' });
  assert.equal(acceptedRiskAudit.ok, true, acceptedRiskAudit.errors.join('; '));
  assert.equal(acceptedRiskAudit.receipt.verdict, 'passed_with_accepted_risk');
  assert.equal(validateAssuranceReceipt(acceptedRiskAudit.receipt).ok, true);

  const futurePlan = await validPlan('product-acceptance', sourceCommit, 'future');
  futurePlan.evidence[0].checkedAt = '2026-07-31';
  futurePlan.evidence[0].validUntil = '2026-07-29';
  const futureAudit = await auditAssurancePlan(futurePlan, { repo: root, today: '2026-07-30' });
  assert.equal(futureAudit.ok, false);
  assert.match(futureAudit.errors.join('\n'), /checkedAt is in the future/);
  assert.match(futureAudit.errors.join('\n'), /expired/);

  const blocked = createAssurancePlan({
    track: 'product-acceptance',
    candidateId: 'ios-1.0-42',
    sourceCommit,
  });
  blocked.candidate.marketingVersion = '1.0';
  blocked.candidate.buildNumber = '42';
  const blockedAudit = await auditAssurancePlan(blocked, { repo: root });
  assert.equal(blockedAudit.ok, false);
  assert.match(blockedAudit.errors.join('\n'), /PRD_SCOPE/);

  const malformed = createAssurancePlan({
    track: 'product-acceptance',
    candidateId: 'ios-1.0-42',
    sourceCommit,
  });
  malformed.candidate.marketingVersion = '1.0';
  malformed.candidate.buildNumber = '42';
  malformed.items = {};
  malformed.evidence = null;
  const malformedAudit = await auditAssurancePlan(malformed, { repo: root, today: '2026-07-30' });
  assert.equal(malformedAudit.ok, false);
  assert.match(malformedAudit.errors.join('\n'), /plan\.items must be an array/);

  const malformedNested = createAssurancePlan({
    track: 'product-acceptance',
    candidateId: 'ios-1.0-42',
    sourceCommit,
  });
  malformedNested.candidate.marketingVersion = '1.0';
  malformedNested.candidate.buildNumber = '42';
  malformedNested.items = [null];
  malformedNested.evidence = [{
    id: 'E-MALFORMED',
    type: 'raw-output',
    reference: 'README.md',
    sha256: sha256('# fixture\n'),
    status: 'candidate',
    result: 'failed',
    method: 'runtime-scenario',
    claimIds: {},
    scope: 'malformed nested evidence regression',
    candidateId: 'ios-1.0-42',
    sourceCommit,
    checkedAt: '2026-07-30',
    validUntil: '',
    limitations: {},
    contradictions: [],
  }];
  malformedNested.findings = [null];
  malformedNested.residualRisks = [null];
  const malformedNestedAudit = await auditAssurancePlan(malformedNested, { repo: root, today: '2026-07-30' });
  assert.equal(malformedNestedAudit.ok, false);
  assert.match(malformedNestedAudit.errors.join('\n'), /claimIds|limitations|malformed/);

  console.log('release assurance selftest: ok');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
