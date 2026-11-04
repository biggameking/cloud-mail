#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { validateSeoExecutionRecord } from './seo-execution-audit.mjs';

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'scripts', 'seo-execution-audit.mjs');
const starter = path.join(root, 'templates', 'seo', 'seo-execution-record.template.json');
const example = path.join(root, 'templates', 'seo', 'examples', 'seo-execution-record.example.json');

function validRecord() {
  return {
    schemaVersion: 1,
    recordType: 'seo-execution-record',
    recordId: 'seo-example-2026-08',
    status: 'complete',
    project: {
      id: 'example-site',
      candidateId: 'commit-example',
      origins: ['https://example.invalid'],
      markets: ['US'],
      languages: ['en'],
      pageFamilies: ['documentation'],
    },
    capabilities: [
      {
        id: 'crawl',
        kind: 'crawl_render',
        provider: 'project-selected crawler',
        effect: 'read',
        annotations: { readOnly: true, destructive: false, openWorld: true, paid: false },
        connectionStatus: 'available',
        outputModes: ['structured', 'human', 'deep_link'],
        outputRef: 'artifacts/crawl/index.json',
        limitations: [],
      },
      {
        id: 'provider-projects',
        kind: 'other',
        provider: 'project-selected provider',
        effect: 'external_mutation',
        annotations: { readOnly: false, destructive: false, openWorld: true, paid: false },
        connectionStatus: 'available',
        outputModes: ['structured', 'human', 'deep_link'],
        outputRef: 'artifacts/actions/provider-project.json',
        limitations: [],
      },
    ],
    evidence: [
      {
        id: 'engine-evidence',
        tier: 1,
        kind: 'fact',
        source: 'official engine property',
        surface: 'organic search',
        market: 'US',
        language: 'en',
        checkedAt: '2026-08-16T00:00:00.000Z',
        window: '2026-07-16 through 2026-08-15',
        artifactRef: 'artifacts/search/property.json',
        observation: 'Query and page export completed.',
        coverage: 'Owned property export, documented row limit.',
        limitations: [],
      },
      {
        id: 'product-evidence',
        tier: 2,
        kind: 'fact',
        source: 'product analytics',
        surface: 'landing sessions',
        market: 'US',
        language: 'en',
        checkedAt: '2026-08-16T00:00:00.000Z',
        window: '2026-07-16 through 2026-08-15',
        artifactRef: 'artifacts/analytics/landing.json',
        observation: 'Landing and activation export completed.',
        coverage: 'Consented measured sessions.',
        limitations: [],
      },
      {
        id: 'crawl-evidence',
        tier: 3,
        kind: 'fact',
        source: 'repository crawl',
        surface: 'rendered HTML',
        market: 'US',
        language: 'en',
        checkedAt: '2026-08-16T00:00:00.000Z',
        window: 'candidate snapshot',
        artifactRef: 'artifacts/crawl/pages.json',
        observation: 'Representative pages were rendered and inspected.',
        coverage: 'Ten canonical documentation routes.',
        limitations: [],
      },
      {
        id: 'geo-evidence',
        tier: 5,
        kind: 'estimate',
        source: 'sampled answer probe',
        surface: 'generative answer',
        market: 'US',
        language: 'en',
        checkedAt: '2026-08-16T00:00:00.000Z',
        window: 'single bounded sample',
        artifactRef: 'artifacts/geo/sample.json',
        observation: 'The answer cited one documentation URL.',
        coverage: 'One fixed prompt and model version.',
        limitations: ['Sampled answers vary by retrieval, model, time, and location.'],
      },
      {
        id: 'action-evidence',
        tier: 3,
        kind: 'fact',
        source: 'provider action receipt',
        surface: 'saved tracking project',
        market: 'US',
        language: 'en',
        checkedAt: '2026-08-16T00:00:00.000Z',
        window: 'single action',
        artifactRef: 'artifacts/actions/tracking-project.json',
        observation: 'Approved project creation returned a stable identifier.',
        coverage: 'One selected provider project.',
        limitations: [],
      },
    ],
    thresholds: [
      {
        id: 'title-diagnostic',
        metric: 'title length',
        value: 60,
        sourceType: 'provider_default',
        sourceRef: 'selected crawler documentation checked 2026-08-16',
        checkedAt: '2026-08-16T00:00:00.000Z',
        enforcement: 'diagnostic',
      },
    ],
    auditRuns: [
      {
        id: 'crawl-run-1',
        capabilityId: 'crawl',
        reconciliationKey: 'example-site|commit-example|crawl|docs',
        retryPolicy: 'resume_local',
        state: 'completed',
        origin: 'https://example.invalid',
        scope: 'ten canonical documentation routes',
        pageBudget: 10,
        startedAt: '2026-08-16T00:00:00.000Z',
        endedAt: '2026-08-16T00:05:00.000Z',
        phases: [
          { id: 'crawl', state: 'completed', artifactRef: 'artifacts/crawl/pages.json' },
        ],
        failure: null,
        limitations: [],
        resumeDecision: '',
      },
    ],
    issues: [
      {
        id: 'missing-description',
        runId: 'crawl-run-1',
        status: 'open',
        severity: 'medium',
        evidenceRefs: ['crawl-evidence'],
        affectedUrls: ['https://example.invalid/docs/start'],
        assessment: 'Visible result snippet control is incomplete on one canonical route.',
        action: 'Add a useful unique description and re-render the route.',
        owner: 'documentation owner',
        verification: '',
      },
    ],
    opportunityJoins: [
      {
        id: 'search-product-join',
        searchEvidenceRefs: ['engine-evidence'],
        productEvidenceRefs: ['product-evidence'],
        canonicalNormalization: 'HTTPS host plus normalized trailing slash and canonical URL.',
        timezone: 'UTC',
        attribution: 'Landing-session last non-direct source for directional prioritization.',
        matchedRows: 42,
        unmatchedRows: 3,
        limitations: ['Three search rows lacked a measurable landing-session join.'],
      },
    ],
    geoObservations: [
      {
        id: 'geo-observation-1',
        promptId: 'docs-selection',
        userJob: 'choose setup documentation',
        prompt: 'Where is the setup guide for Example?',
        market: 'US',
        language: 'en',
        surface: 'selected generative answer surface',
        model: 'selected model',
        modelVersion: '2026-08 snapshot',
        checkedAt: '2026-08-16T00:00:00.000Z',
        brandMention: true,
        citations: ['https://example.invalid/docs/start'],
        supportedFacts: ['The setup guide exists.'],
        unsupportedFacts: [],
        evidenceRef: 'geo-evidence',
        comparisonKey: 'docs-selection|US|en|selected-surface|selected-model|2026-08',
        limitations: ['One bounded sample; not a continuous ranking series.'],
      },
    ],
    externalActions: [
      {
        id: 'tracking-project-create',
        capabilityId: 'provider-projects',
        effect: 'provider_write',
        target: 'selected provider project',
        status: 'executed',
        authorityStatus: 'approved',
        estimatedCost: 0,
        currency: '',
        idempotencyKey: 'tracking-project-example-site',
        evidenceRef: 'action-evidence',
      },
    ],
    acceptance: [
      { id: 'technical-audit', status: 'pass', evidenceRefs: ['crawl-evidence'], limitation: '' },
      { id: 'first-party-join', status: 'pass', evidenceRefs: ['engine-evidence', 'product-evidence'], limitation: '' },
    ],
    limitations: ['GEO observations remain sampled and directional.'],
    updatedAt: '2026-08-16T00:10:00.000Z',
  };
}

function validUnknownSubmissionRecord(publishedRecord) {
  const record = structuredClone(publishedRecord);
  record.status = 'running';
  const action = record.externalActions.at(-1);
  action.outcomeStatus = 'outcome_unknown';
  delete action.publicPlacement;
  const reconciliationEvidence = record.evidence.find(({ id }) => id === 'public-placement-evidence');
  Object.assign(reconciliationEvidence, {
    source: 'combined submission reconciliation',
    surface: 'provider backend, mailbox, and public page',
    checkedAt: '2026-08-16T00:09:00.000Z',
    window: 'post-attempt reconciliation',
    artifactRef: 'artifacts/actions/submission-reconciliation.json',
    observation: 'No conclusive submission receipt or public listing was found.',
    coverage: 'Provider backend, receipt mailbox, and public listing search.',
  });
  action.reconciliation = {
    checks: ['provider_backend', 'mailbox', 'public_page'].map((surface) => ({
      surface,
      result: 'inconclusive',
      checkedAt: '2026-08-16T00:09:00.000Z',
      evidenceRef: 'public-placement-evidence',
      limitation: '',
    })),
    nextReviewAt: '2026-08-16T01:00:00.000Z',
  };
  const placementAcceptance = record.acceptance.find(({ id }) => id === 'directory-placement');
  placementAcceptance.status = 'blocked';
  placementAcceptance.limitation = 'The final submission outcome remains unknown pending the next review.';
  return record;
}

function clone(value) {
  return structuredClone(value);
}

function assertCode(record, code) {
  const result = validateSeoExecutionRecord(record);
  assert.equal(result.errors.some((error) => error.code === code), true, `${code} missing:\n${JSON.stringify(result, null, 2)}`);
}

const exampleRecordFixture = JSON.parse(await fs.readFile(example, 'utf8'));

assert.equal(validateSeoExecutionRecord(validRecord()).valid, true);
assert.equal(validateSeoExecutionRecord(exampleRecordFixture).valid, true);
assert.equal(validateSeoExecutionRecord(validUnknownSubmissionRecord(exampleRecordFixture)).valid, true);

{
  const record = clone(validRecord());
  delete record.capabilities[0].outputRef;
  assertCode(record, 'SCHEMA_REQUIRED');
}

{
  const record = clone(validRecord());
  record.unexpected = 'schema-invalid';
  assertCode(record, 'SCHEMA_ADDITIONAL_PROPERTY');
}

{
  const record = clone(validRecord());
  record.thresholds[0].enforcement = 'gate';
  assertCode(record, 'PROVIDER_DEFAULT_GATE');
}

{
  const record = clone(validRecord());
  record.status = 'partial';
  record.auditRuns[0].state = 'partial';
  record.auditRuns[0].phases.push({ id: 'render', state: 'failed', artifactRef: '' });
  record.auditRuns[0].failure = { classification: 'rendering', summary: 'Rendering failed after crawl completion.' };
  record.auditRuns[0].limitations = ['Rendering failed after crawl results were saved.'];
  record.auditRuns[0].resumeDecision = 'Resume rendering from the preserved crawl artifact.';
  assert.equal(validateSeoExecutionRecord(record).valid, true);
  record.auditRuns[0].phases[0].artifactRef = '';
  assertCode(record, 'PHASE_ARTIFACT');
}

{
  const record = clone(validRecord());
  record.status = 'blocked';
  record.auditRuns[0].state = 'blocked';
  record.auditRuns[0].failure = { classification: 'robots', summary: 'Selected scope is disallowed.' };
  assertCode(record, 'ACCESS_IS_NOT_FINDING');
}

{
  const record = clone(validRecord());
  record.externalActions[0].authorityStatus = 'pending';
  assertCode(record, 'ACTION_AUTHORITY');
}

{
  const record = clone(exampleRecordFixture);
  delete record.externalActions.at(-1).authorizationReceiptId;
  assertCode(record, 'SUBMISSION_AUTHORIZATION_RECEIPT');
}

{
  const record = clone(exampleRecordFixture);
  record.externalActions.at(-1).placementQuality.audienceRelevance = 'fail';
  assertCode(record, 'PLACEMENT_QUALITY_GATE');
}

const qualityFailureVariants = [
  ['discoveryValue', 'fail'],
  ['governance', 'fail'],
  ['paidLinkOffer', 'unqualified_paid_or_ranking'],
  ['networkQuality', 'fail'],
  ['termsCompatibility', 'prohibited'],
  ['reciprocalRequirement', 'required'],
];
const qualitySeed = process.env.DEVRULES_TEST_SEED || 'seo-submission-default';
const qualityOffset = [...qualitySeed].reduce((sum, character) => sum + character.codePointAt(0), 0) % qualityFailureVariants.length;
for (let index = 0; index < 3; index += 1) {
  const record = clone(exampleRecordFixture);
  const [field, value] = qualityFailureVariants[(qualityOffset + index) % qualityFailureVariants.length];
  record.externalActions.at(-1).placementQuality[field] = value;
  assertCode(record, 'PLACEMENT_QUALITY_GATE');
}

{
  const record = clone(exampleRecordFixture);
  record.externalActions.at(-1).placementQuality.checkedAt = '2026-08-16T00:13:00.000Z';
  assertCode(record, 'PLACEMENT_QUALITY_ORDER');
}

{
  const record = validUnknownSubmissionRecord(exampleRecordFixture);
  record.externalActions.at(-1).reconciliation.checks.pop();
  assertCode(record, 'UNKNOWN_OUTCOME_RECONCILIATION');
}

{
  const record = validUnknownSubmissionRecord(exampleRecordFixture);
  const unknown = record.externalActions.at(-1);
  const replay = clone(unknown);
  replay.id = 'directory-submission-replay';
  replay.attemptId = 'attempt-directory-example-002';
  replay.performedAt = '2026-08-16T00:30:00.000Z';
  replay.outcomeStatus = 'submitted';
  delete replay.reconciliation;
  record.externalActions.push(replay);
  record.updatedAt = '2026-08-16T00:31:00.000Z';
  assertCode(record, 'AMBIGUOUS_SUBMISSION_REPLAY');
}

{
  const record = validUnknownSubmissionRecord(exampleRecordFixture);
  record.status = 'complete';
  assertCode(record, 'COMPLETE_WITH_UNRESOLVED_ACTION');
}

{
  const record = clone(exampleRecordFixture);
  const action = record.externalActions.at(-1);
  action.placementQuality.paidLinkOffer = 'qualified_paid';
  action.publicPlacement.relationship = 'paid';
  assertCode(record, 'PAID_PLACEMENT_REL');
}

{
  const record = clone(exampleRecordFixture);
  const action = record.externalActions.at(-1);
  action.placementQuality.paidLinkOffer = 'qualified_paid';
  action.publicPlacement.relationship = 'paid';
  action.publicPlacement.rel = ['sponsored'];
  assert.equal(validateSeoExecutionRecord(record).valid, true);
}

{
  const record = clone(exampleRecordFixture);
  record.externalActions.at(-1).placementQuality.executionMode = 'automation';
  assertCode(record, 'PLACEMENT_QUALITY_GATE');
}

{
  const record = validUnknownSubmissionRecord(exampleRecordFixture);
  record.externalActions.at(-1).reconciliation.checks[0].result = 'present';
  assertCode(record, 'UNKNOWN_OUTCOME_RESOLVED');
}

{
  const record = clone(exampleRecordFixture);
  delete record.externalActions.at(-1).publicPlacement;
  assertCode(record, 'PUBLISHED_PLACEMENT');
}

{
  const record = clone(validRecord());
  record.capabilities[0].annotations.paid = true;
  assertCode(record, 'PAID_REPLAY');
}

{
  const record = clone(validRecord());
  record.capabilities[0].annotations.readOnly = false;
  assertCode(record, 'CAPABILITY_READ_ONLY');
}

{
  const record = clone(validRecord());
  record.capabilities[0].outputModes = ['human'];
  assertCode(record, 'CAPABILITY_OUTPUT');
}

{
  const record = clone(validRecord());
  record.status = 'complete';
  record.auditRuns[0].state = 'failed';
  record.auditRuns[0].failure = { classification: 'provider', summary: 'Provider failed.' };
  assertCode(record, 'COMPLETE_WITH_INCOMPLETE_RUN');
}

{
  const record = clone(validRecord());
  record.opportunityJoins[0].limitations = [];
  assertCode(record, 'UNMATCHED_JOIN_LIMITATION');
}

{
  const record = clone(validRecord());
  record.geoObservations[0].evidenceRef = 'missing';
  assertCode(record, 'UNKNOWN_EVIDENCE');
}

{
  const record = clone(validRecord());
  record.opportunityJoins[0].searchEvidenceRefs = ['geo-evidence'];
  assertCode(record, 'JOIN_SEARCH_TIER');
}

{
  const record = clone(validRecord());
  record.updatedAt = '2026-08-15T00:00:00.000Z';
  assertCode(record, 'UPDATED_AT_ORDER');
}

const starterRecord = JSON.parse(await fs.readFile(starter, 'utf8'));
assert.equal(validateSeoExecutionRecord(starterRecord).valid, false, 'starter template must fail until populated');
assert.equal(validateSeoExecutionRecord(exampleRecordFixture).valid, true, 'provider-neutral example must remain a passing record');

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'seo-execution-audit-'));
try {
  const recordPath = path.join(tempDir, 'record.json');
  await fs.writeFile(recordPath, `${JSON.stringify(validRecord(), null, 2)}\n`, 'utf8');
  const { stdout } = await execFileAsync(process.execPath, [cli, '--record', recordPath, '--json'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(JSON.parse(stdout).valid, true);
} finally {
  await fs.rm(tempDir, { recursive: true, force: true });
}

console.log('seo execution audit selftest: PASS');
