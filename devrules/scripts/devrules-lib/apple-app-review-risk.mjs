import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  canonicalJson,
  inspectRepositorySnapshot,
  resolveRepoPath,
} from './apple-app-store-launch.mjs';
import { scanReviewRiskFacts } from './apple-app-review-risk-scan.mjs';
import { validateReviewRiskPlanSchema } from './apple-app-review-risk-schema.mjs';

const TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const KIT_ROOT = path.join(TEMPLATE_ROOT, 'templates/ops/apple-app-review-risk');
const CATALOG_PATH = path.join(KIT_ROOT, 'risk-catalog.v1.json');

const STAGE_RANK = { baseline: 0, candidate: 1, submission: 2 };
const FINAL_PASS = new Set(['passed', 'not_applicable']);
const DECISION_STATUSES = new Set([
  'passed',
  'blocked',
  'awaiting_decision',
  'stale',
  'draft',
  'not_applicable',
]);
const EVIDENCE_KINDS = new Set([
  'code',
  'configuration',
  'binary',
  'runtime',
  'provider',
  'document',
  'video',
]);
const EVIDENCE_MAX_AGE_DAYS = { baseline: 90, candidate: 30, submission: 14 };

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function dateOnly(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function addDays(value, days) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return dateOnly(date);
}

function uniqueById(items, label) {
  const map = new Map();
  const duplicates = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!item?.controlId && !item?.id) continue;
    const id = item.controlId || item.id;
    if (map.has(id)) duplicates.push(id);
    map.set(id, item);
  }
  if (duplicates.length) {
    throw new Error(`${label} contains duplicate IDs: ${[...new Set(duplicates)].join(', ')}`);
  }
  return map;
}

export async function loadReviewRiskCatalog() {
  const catalog = JSON.parse(await fs.readFile(CATALOG_PATH, 'utf8'));
  const ids = new Set();
  for (const control of catalog.controls || []) {
    if (!/^[CMLPBSUTR][0-9]{2}$/.test(control.id)) {
      throw new Error(`invalid review-risk control ID: ${control.id}`);
    }
    if (ids.has(control.id)) throw new Error(`duplicate review-risk control ID: ${control.id}`);
    ids.add(control.id);
  }
  if (ids.size !== 98) {
    throw new Error(`review-risk catalog must contain 98 unique controls, received ${ids.size}`);
  }
  return catalog;
}

export async function createReviewRiskPlan({ projectId, displayName, candidateId, sourceCommit = '' }) {
  return {
    schemaVersion: 1,
    recordType: 'apple-app-review-risk-plan',
    project: { id: projectId, displayName },
    release: { candidateId, sourceCommit },
    policySnapshot: {
      checkedAt: '',
      validUntil: '',
      sources: [],
    },
    applicability: [],
    controlDecisions: [],
    evidence: [],
  };
}

export async function validateReviewRiskPlan(plan) {
  await validateReviewRiskPlanSchema(plan);
  const errors = [];
  if (!plan?.project?.id || !plan?.project?.displayName) errors.push('project.id and project.displayName are required');
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(plan?.release?.candidateId || '')) errors.push('release.candidateId is invalid');
  if (
    plan?.release?.sourceCommit
    && !/^[a-f0-9]{40,64}$/.test(plan.release.sourceCommit)
  ) errors.push('release.sourceCommit must be empty or a full lowercase Git object ID');
  for (const field of ['applicability', 'controlDecisions', 'evidence']) {
    if (!Array.isArray(plan?.[field])) errors.push(`${field} must be an array`);
  }
  const catalog = await loadReviewRiskCatalog();
  const catalogIds = new Set(catalog.controls.map((item) => item.id));
  for (const item of [...(plan?.applicability || []), ...(plan?.controlDecisions || [])]) {
    if (!catalogIds.has(item.controlId)) errors.push(`unknown controlId ${item.controlId}`);
    if (!item.rationale) errors.push(`${item.controlId || 'control'} requires rationale`);
  }
  for (const item of plan?.applicability || []) {
    if (!['applicable', 'not_applicable'].includes(item.status)) {
      errors.push(`${item.controlId} has invalid applicability status ${item.status || 'missing'}`);
    }
  }
  for (const item of plan?.controlDecisions || []) {
    if (!DECISION_STATUSES.has(item.status)) {
      errors.push(`${item.controlId} has invalid decision status ${item.status || 'missing'}`);
    }
    if (item.reviewedAt && !Number.isFinite(Date.parse(item.reviewedAt))) {
      errors.push(`${item.controlId}.reviewedAt is invalid`);
    }
    if (item.validUntil && !Number.isFinite(Date.parse(item.validUntil))) {
      errors.push(`${item.controlId}.validUntil is invalid`);
    }
  }
  for (const item of plan?.evidence || []) {
    if (!item.id) errors.push('evidence.id is required');
    if (!EVIDENCE_KINDS.has(item.kind)) errors.push(`${item.id || 'evidence'} has invalid kind`);
    if (
      !item.path
      || path.isAbsolute(item.path)
      || String(item.path).replaceAll('\\', '/').split('/').includes('..')
    ) errors.push(`${item.id || 'evidence'} has an unsafe path`);
    if (!/^[a-f0-9]{64}$/.test(item.sha256 || '')) errors.push(`${item.id || 'evidence'} has invalid sha256`);
    if (!Number.isFinite(Date.parse(item.capturedAt || ''))) {
      errors.push(`${item.id || 'evidence'} has invalid capturedAt`);
    }
  }
  uniqueById(plan?.applicability, 'applicability');
  uniqueById(plan?.controlDecisions, 'controlDecisions');
  uniqueById(plan?.evidence, 'evidence');
  if (errors.length) throw new Error(`review-risk plan validation failed:\n- ${errors.join('\n- ')}`);
}

async function inspectEvidence(repo, plan, asOfDate, stage) {
  const byId = new Map();
  const issues = [];
  const maxAge = EVIDENCE_MAX_AGE_DAYS[stage];
  for (const item of plan.evidence || []) {
    let status = 'passed';
    let reason = '';
    try {
      const resolved = await resolveRepoPath(repo, item.path, {
        label: `review-risk evidence ${item.id}`,
        mustExist: true,
        file: true,
      });
      const bytes = await fs.readFile(resolved.target);
      if (sha256(bytes) !== item.sha256) {
        status = 'stale';
        reason = 'evidence sha256 no longer matches';
      }
    } catch (error) {
      status = 'blocked';
      reason = error.message;
    }
    const captured = Date.parse(item.capturedAt || '');
    const asOf = Date.parse(`${asOfDate}T23:59:59.999Z`);
    if (!Number.isFinite(captured)) {
      status = 'blocked';
      reason = 'capturedAt is invalid';
    } else if ((asOf - captured) / 86400000 > maxAge) {
      status = 'stale';
      reason = `evidence is older than the ${maxAge}-day ${stage} limit`;
    }
    const inspection = { ...item, status, reason };
    byId.set(item.id, inspection);
    if (status !== 'passed') issues.push(inspection);
  }
  return { byId, issues };
}

function validateDecisionEvidence(item, evidenceById) {
  const refs = Array.isArray(item?.evidenceRefs) ? item.evidenceRefs : [];
  if (!refs.length) return { valid: false, reason: 'decision requires at least one evidenceRef' };
  for (const ref of refs) {
    const evidence = evidenceById.get(ref);
    if (!evidence) return { valid: false, reason: `evidenceRef ${ref} does not exist` };
    if (evidence.status !== 'passed') return { valid: false, reason: `evidenceRef ${ref} is ${evidence.status}` };
  }
  return { valid: true, reason: '' };
}

function policyStatus(plan, catalog, asOfDate) {
  const snapshot = plan.policySnapshot || {};
  const sources = Array.isArray(snapshot.sources) ? snapshot.sources : [];
  const sourceIds = new Set(sources.map((item) => item.id));
  const requiredById = new Map(catalog.policySources.map((item) => [item.id, item]));
  const missing = [...requiredById.keys()].filter((id) => !sourceIds.has(id));
  if (missing.length) return { status: 'blocked', reason: `policy snapshot misses official sources: ${missing.join(', ')}` };
  const checkedAt = Date.parse(snapshot.checkedAt || '');
  const validUntil = Date.parse(snapshot.validUntil || '');
  if (!Number.isFinite(checkedAt) || !Number.isFinite(validUntil)) {
    return { status: 'blocked', reason: 'policy snapshot dates are incomplete or invalid' };
  }
  if (validUntil < checkedAt || (validUntil - checkedAt) / 86400000 > 31) {
    return { status: 'blocked', reason: 'policy snapshot freshness window must be between 0 and 31 days' };
  }
  if (validUntil < Date.parse(asOfDate)) {
    return { status: 'stale', reason: `policy snapshot expired on ${snapshot.validUntil}` };
  }
  if (sources.some((item) => (
    requiredById.get(item.id)?.url !== item.url
    || item.checkedAt !== snapshot.checkedAt
  ))) {
    return {
      status: 'blocked',
      reason: 'policy source IDs, official URLs, and check dates must match the catalog and snapshot',
    };
  }
  return { status: 'passed', reason: '' };
}

function overallStatus(findings, policy, sourceRequired, sourceInspection) {
  if (policy.status === 'blocked') return 'blocked';
  if (policy.status === 'stale') return 'stale';
  if (sourceRequired && (!sourceInspection.clean || sourceInspection.sourceCommitMatches !== true)) return 'blocked';
  const required = findings.filter((item) => item.requiredNow);
  if (required.some((item) => item.status === 'blocked')) return 'blocked';
  if (required.some((item) => item.status === 'stale')) return 'stale';
  if (required.some((item) => item.status === 'awaiting_decision')) return 'awaiting_decision';
  if (required.some((item) => item.status === 'draft')) return 'draft';
  return 'passed';
}

export async function auditReviewRiskPlan(plan, options = {}) {
  await validateReviewRiskPlan(plan);
  const repo = path.resolve(options.repo || process.cwd());
  const stage = options.stage || 'baseline';
  if (!Object.hasOwn(STAGE_RANK, stage)) throw new Error(`unknown review-risk stage: ${stage}`);
  const catalog = await loadReviewRiskCatalog();
  const scan = options.scan || await scanReviewRiskFacts(repo);
  const asOfDate = options.today || dateOnly();
  const applicability = uniqueById(plan.applicability, 'applicability');
  const decisions = uniqueById(plan.controlDecisions, 'controlDecisions');
  const evidence = await inspectEvidence(repo, plan, asOfDate, stage);
  const planPath = options.planPath || '';
  const candidateId = plan.release.candidateId;
  const generatedPrefix = `docs/app-store/releases/${candidateId}/review-risk/generated`;
  const sourceInspection = await inspectRepositorySnapshot(repo, {
    planPath,
    generatedPrefix,
    sourceArtifactPrefix: `docs/app-store/releases/${candidateId}`,
    sourceEvidencePrefixes: ['docs/audit'],
    sourceCommit: plan.release.sourceCommit,
  });
  const policy = policyStatus(plan, catalog, asOfDate);
  const findings = catalog.controls.map((control) => {
    const requiredNow = STAGE_RANK[stage] >= STAGE_RANK[control.requiredStage];
    const applicabilityItem = applicability.get(control.id);
    const decision = decisions.get(control.id);
    const scanEvaluation = scan.evaluations?.[control.id];
    let status = requiredNow ? 'awaiting_decision' : 'draft';
    let reason = requiredNow
      ? `${control.assessment} decision is required at ${control.requiredStage}`
      : `control becomes required at ${control.requiredStage}`;
    let evidenceRefs = [];

    if (applicabilityItem?.status === 'not_applicable' || decision?.status === 'not_applicable') {
      const item = decision?.status === 'not_applicable' ? decision : applicabilityItem;
      const validation = validateDecisionEvidence(item, evidence.byId);
      if (scanEvaluation?.status === 'awaiting_decision') {
        status = 'blocked';
        reason = `invalid N/A: bounded scan found a feature trigger (${scanEvaluation.reason})`;
        evidenceRefs = [...new Set([
          ...(item.evidenceRefs || []),
          ...(scanEvaluation.evidence || []),
        ])];
      } else {
        status = validation.valid ? 'not_applicable' : 'blocked';
        reason = validation.valid ? item.rationale : `invalid N/A: ${validation.reason}`;
        evidenceRefs = item.evidenceRefs || [];
      }
    } else if (decision) {
      status = decision.status;
      reason = decision.rationale;
      evidenceRefs = decision.evidenceRefs || [];
      if (FINAL_PASS.has(status)) {
        const validation = validateDecisionEvidence(decision, evidence.byId);
        if (!validation.valid) {
          status = 'blocked';
          reason = `invalid passed decision: ${validation.reason}`;
        }
      }
      if (decision.validUntil && Date.parse(decision.validUntil) < Date.parse(asOfDate)) {
        status = 'stale';
        reason = `decision expired on ${decision.validUntil}`;
      }
    } else if (scanEvaluation) {
      status = scanEvaluation.status;
      reason = scanEvaluation.reason;
      evidenceRefs = scanEvaluation.evidence || [];
    }
    return {
      controlId: control.id,
      gate: control.gate,
      severity: control.severity,
      status,
      title: control.title,
      reason,
      evidenceRefs,
      assessment: control.assessment,
      requiredStage: control.requiredStage,
      requiredNow,
      guideline: control.guideline,
      officialRefs: control.officialRefs,
    };
  });
  const sourceRequired = stage !== 'baseline';
  const status = overallStatus(findings, policy, sourceRequired, sourceInspection);
  const counts = {
    total: findings.length,
    applicable: findings.filter((item) => item.status !== 'not_applicable').length,
    passed: findings.filter((item) => item.status === 'passed').length,
    blocked: findings.filter((item) => item.status === 'blocked').length,
    unresolved: findings.filter((item) => ['awaiting_decision', 'draft', 'stale'].includes(item.status)).length,
    notApplicable: findings.filter((item) => item.status === 'not_applicable').length,
  };
  const auditedAt = new Date().toISOString();
  const receiptCore = {
    schemaVersion: 1,
    recordType: 'apple-app-review-risk-receipt',
    catalogVersion: catalog.catalogVersion,
    project: plan.project,
    release: {
      candidateId,
      sourceCommit: plan.release.sourceCommit || sourceInspection.head || '',
    },
    stage,
    status,
    auditedAt,
    validUntil: addDays(asOfDate, EVIDENCE_MAX_AGE_DAYS[stage]),
    summary: counts,
    findings: findings.filter((item) => item.requiredNow && !FINAL_PASS.has(item.status)),
  };
  const fingerprint = sha256(canonicalJson({
    catalogVersion: catalog.catalogVersion,
    plan,
    scan,
    source: {
      head: sourceInspection.head,
      sourceCommitMatches: sourceInspection.sourceCommitMatches,
      clean: sourceInspection.clean,
    },
    asOfDate,
    stage,
  }));
  return {
    ...receiptCore,
    fingerprint,
    policy,
    sourceInspection,
    evidenceInspections: [...evidence.byId.values()],
    scan,
    controls: findings,
  };
}

export function publicReviewRiskReceipt(audit) {
  const {
    policy: _policy,
    sourceInspection: _sourceInspection,
    evidenceInspections: _evidenceInspections,
    scan: _scan,
    controls: _controls,
    ...receipt
  } = audit;
  return receipt;
}

function markdownTable(rows) {
  return [
    '| ID | Gate | Severity | Assessment | Required | Status | Title | Reason |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.map((item) => (
      `| ${item.controlId} | ${item.gate} | ${item.severity} | ${item.assessment} | ${item.requiredStage} | ${item.status} | ${item.title.replaceAll('|', '\\|')} | ${item.reason.replaceAll('|', '\\|')} |`
    )),
    '',
  ].join('\n');
}

export function buildReviewRiskArtifacts(audit) {
  const unresolved = audit.controls.filter((item) => !FINAL_PASS.has(item.status));
  const active = unresolved.filter((item) => item.requiredNow);
  const preparation = unresolved.filter((item) => !item.requiredNow);
  const manual = audit.controls.filter((item) => ['manual', 'runtime', 'provider'].includes(item.assessment));
  return new Map([
    ['discovered-facts.json', canonicalJson(audit.scan)],
    ['sdk-inventory.json', canonicalJson(audit.scan.inventory.sdk)],
    ['applicability-matrix.json', canonicalJson({
      schemaVersion: 1,
      stage: audit.stage,
      controls: audit.controls.map((item) => ({
        controlId: item.controlId,
        requiredStage: item.requiredStage,
        requiredNow: item.requiredNow,
        status: item.status,
        reason: item.reason,
      })),
    })],
    ['findings.json', canonicalJson({
      schemaVersion: 1,
      stage: audit.stage,
      status: audit.status,
      findings: unresolved,
    })],
    ['manual-checklist.md', `# App Review Manual Checklist\n\nStage: ${audit.stage}\n\n${markdownTable(manual)}`],
    ['remediation.md', `# App Review Risk Remediation Queue\n\nStage: ${audit.stage}\nStatus: ${audit.status}\n\nOnly unresolved controls required at this stage are listed. These are evidence/control findings, not a count of confirmed product defects. Policy and source blockers remain in review-risk-receipt.json. Future-stage preparation is in preparation.md.\n\n${markdownTable(active)}`],
    ['preparation.md', `# App Review Future-Stage Preparation\n\nStage: ${audit.stage}\n\nThese unresolved controls do not block the current stage. Prepare independent work within existing scope; final evidence remains bound to its required stage.\n\n${markdownTable(preparation)}`],
    ['review-risk-receipt.json', canonicalJson(publicReviewRiskReceipt(audit))],
  ]);
}

export { CATALOG_PATH, scanReviewRiskFacts, STAGE_RANK };
