import { validateUiEvidence } from './evidence-validation.mjs';
export { validateUiEvidence } from './evidence-validation.mjs';
import { normalizeObservations, normalizeEvidenceScope, normalizeRuntimeIdentity, normalizeCoverage, normalizeReview, normalizeConstraintChecks, normalizeVariantComparison, evidenceDigest, evidenceClassification } from './evidence-normalization.mjs';
import { validateUiEvidenceShape, blockedEvidenceResult } from './evidence-shape.mjs';
import { validateRefinementArtifacts } from './refinement.mjs';
import { normalizeCriterionChecks } from './task-evidence.mjs';
import { validateUiEvidenceArtifacts } from './evidence-artifacts.mjs';
import { validateVisualProductionArtifacts } from './visual-production-artifacts.mjs';
import {
  readJsonIfExists,
  readUiReport,
  resolveSafeRepoPath,
  stableHash,
  stableJson,
  writeUiReport,
} from './support.mjs';
import { readUiTaskContext } from './task-contract.mjs';

export async function recordUiEvidence(repoPath, config, snapshot, options = {}) {
  if (!options.input) throw new Error('ui evidence requires --input <repository-relative-json>');
  const inputPath = await resolveSafeRepoPath(repoPath, String(options.input), 'ui evidence input');
  const input = await readJsonIfExists(inputPath);
  if (!input) throw new Error(`UI evidence input not found: ${inputPath}`);
  const shapeErrors = validateUiEvidenceShape(input, { input: true });
  if (shapeErrors.length) return blockedEvidenceResult('evidence', repoPath, options, config.runtimeEvidenceReport, shapeErrors);
  const observations = normalizeObservations(input.observations);
  const scope = normalizeEvidenceScope(input.scope);
  const taskContext = await readUiTaskContext(repoPath, config, snapshot.graph, options);
  const report = {
    schemaVersion: 4,
    recordedAt: new Date().toISOString(),
    sourceDigest: snapshot.graph.sourceDigest,
    authorityDigest: snapshot.graph.authority.digest,
    surfaceDigest: snapshot.graph.surfaceDigest,
    taskContractDigest: taskContext.contract?.taskContractDigest || '',
    activationDigest: taskContext.activation?.activationDigest || '',
    scope,
    runtime: normalizeRuntimeIdentity(input.runtime),
    coverage: normalizeCoverage(input.coverage),
    review: normalizeReview(input.review),
    constraintChecks: normalizeConstraintChecks(input.constraintChecks),
    criterionChecks: normalizeCriterionChecks(input.criterionChecks),
    variantComparison: normalizeVariantComparison(input.variantComparison),
    observations,
  };
  report.evidenceDigest = evidenceDigest(report);
  const errors = [
    ...taskContext.errors,
    ...validateUiEvidence(report, snapshot.graph, { requireCoverage: false, taskContext }),
    ...await validateUiEvidenceArtifacts(repoPath, report),
    ...await validateRefinementArtifacts(repoPath, taskContext.contract),
    ...await validateVisualProductionArtifacts(repoPath, taskContext.contract, { evidence: report }),
  ];
  const apply = options.apply === true;
  const actions = [{
    action: errors.length ? 'blocked_by_evidence_validation' : apply ? 'write' : 'would_write',
    path: config.runtimeEvidenceReport,
  }];
  if (apply && !errors.length) await writeUiReport(repoPath, config.runtimeEvidenceReport, report);
  return {
    ok: errors.length === 0,
    command: 'evidence',
    mode: apply ? 'apply' : 'dry-run',
    repo: repoPath,
    runtimeEvidenceReportPath: config.runtimeEvidenceReport,
    sourceDigest: report.sourceDigest,
    authorityDigest: report.authorityDigest,
    surfaceDigest: report.surfaceDigest,
    evidenceDigest: report.evidenceDigest,
    scope,
    observations: observations.length,
    dimensions: [...new Set(observations.map((item) => item.dimension))].sort(),
    verification: evidenceClassification(report),
    errors,
    actions,
    exitCode: errors.length ? 2 : 0,
  };
}

export async function approveUiEvidence(repoPath, config, snapshot, analysis, options = {}) {
  const evidence = await readUiReport(repoPath, config.runtimeEvidenceReport);
  const shapeErrors = evidence == null ? [] : validateUiEvidenceShape(evidence);
  if (shapeErrors.length) return blockedEvidenceResult('approve', repoPath, options, config.approvalReport, shapeErrors);
  const taskContext = await readUiTaskContext(repoPath, config, snapshot.graph, options);
  const errors = [...taskContext.errors];
  if (!evidence) {
    errors.push(blocker('missing_runtime_evidence', 'UI approval requires a current runtime-evidence report.'));
  } else {
    errors.push(...validateUiEvidence(evidence, snapshot.graph, {
      requireCoverage: true,
      requiredDimensions: requiredDimensions(config, taskContext.contract),
      taskContext,
    }));
    errors.push(...await validateUiEvidenceArtifacts(repoPath, evidence));
    errors.push(...await validateRefinementArtifacts(repoPath, taskContext.contract));
    errors.push(...await validateVisualProductionArtifacts(repoPath, taskContext.contract, { evidence, completion: true }));
  }
  errors.push(...analysis.findings
    .filter((item) => item.level === 'blocker')
    .map((item) => blocker(item.rule, item.message, item)));
  errors.push(...standardCoverageBlockers(analysis, config));
  const warnings = analysis.findings.filter((item) => item.level !== 'blocker');
  const evidenceScope = safeResolveEvidenceScope(evidence);
  warnings.push(...focusedScopeGuidance(evidenceScope));
  const approval = {
    schemaVersion: 4,
    approvedAt: new Date().toISOString(),
    status: errors.length ? 'approval_blocked' : warnings.length ? 'ready_with_guidance' : 'ready',
    sourceDigest: snapshot.graph.sourceDigest,
    authorityDigest: snapshot.graph.authority.digest,
    surfaceDigest: snapshot.graph.surfaceDigest,
    analysisDigest: analysis.analysisDigest,
    evidenceDigest: evidence?.evidenceDigest || '',
    taskContractDigest: taskContext.contract?.taskContractDigest || '',
    activationDigest: taskContext.activation?.activationDigest || '',
    evidenceScope,
    requiredEvidence: requiredDimensions(config, taskContext.contract),
    verification: evidenceClassification(evidence),
    manualConfirmationRequired: [],
    summary: {
      blockers: errors.length,
      guidance: warnings.filter((item) => item.level === 'guidance').length,
      reviews: warnings.filter((item) => item.level === 'review').length,
    },
    errors,
    warnings,
  };
  approval.approvalDigest = `sha256:${stableHash(stableJson({
    status: approval.status,
    sourceDigest: approval.sourceDigest,
    authorityDigest: approval.authorityDigest,
    surfaceDigest: approval.surfaceDigest,
    analysisDigest: approval.analysisDigest,
    evidenceDigest: approval.evidenceDigest,
    taskContractDigest: approval.taskContractDigest,
    activationDigest: approval.activationDigest,
    evidenceScope: approval.evidenceScope,
    requiredEvidence: approval.requiredEvidence,
  }))}`;
  const apply = options.apply === true;
  const actions = [{
    action: errors.length ? 'blocked_by_current_evidence' : apply ? 'write' : 'would_write',
    path: config.approvalReport,
  }];
  if (apply && !errors.length) await writeUiReport(repoPath, config.approvalReport, approval);
  return {
    ok: errors.length === 0,
    command: 'approve',
    mode: apply ? 'apply' : 'dry-run',
    repo: repoPath,
    approvalReportPath: config.approvalReport,
    ...approval,
    actions,
    exitCode: errors.length ? 2 : 0,
  };
}

export async function validateCurrentApproval(repoPath, config, snapshot, analysis, options = {}) {
  const evidence = await readUiReport(repoPath, config.runtimeEvidenceReport);
  const approval = await readUiReport(repoPath, config.approvalReport);
  const shapeErrors = evidence == null ? [] : validateUiEvidenceShape(evidence);
  if (shapeErrors.length) return { evidence, approval, evidenceScope: null, warnings: [], errors: shapeErrors };
  const taskContext = await readUiTaskContext(repoPath, config, snapshot.graph, options);
  const errors = [...taskContext.errors];
  const evidenceScope = safeResolveEvidenceScope(evidence);
  if (!evidence) errors.push(blocker('missing_runtime_evidence', 'Runtime-ready UI audit requires current evidence.'));
  else errors.push(...validateUiEvidence(evidence, snapshot.graph, {
    requireCoverage: true,
    requiredDimensions: requiredDimensions(config, taskContext.contract),
    taskContext,
  }));
  if (evidence) {
    errors.push(...await validateUiEvidenceArtifacts(repoPath, evidence));
    errors.push(...await validateRefinementArtifacts(repoPath, taskContext.contract));
    errors.push(...await validateVisualProductionArtifacts(repoPath, taskContext.contract, { evidence, completion: true }));
  }
  if (!approval) {
    errors.push(blocker('missing_ui_approval', 'Runtime-ready UI audit requires an approval bound to current evidence.'));
  } else {
    for (const [field, current] of [
      ['sourceDigest', snapshot.graph.sourceDigest],
      ['authorityDigest', snapshot.graph.authority.digest],
      ['surfaceDigest', snapshot.graph.surfaceDigest],
      ['analysisDigest', analysis.analysisDigest],
      ['evidenceDigest', evidence?.evidenceDigest || ''],
      ['taskContractDigest', taskContext.contract?.taskContractDigest || ''],
      ['activationDigest', taskContext.activation?.activationDigest || ''],
    ]) {
      if (approval[field] !== current) {
        errors.push(blocker(
          `stale_ui_approval_${field}`,
          `UI approval ${field} does not match the current project snapshot.`,
          { approvedDigest: approval[field] || '', currentDigest: current },
        ));
      }
    }
    if (stableJson(approval.evidenceScope || null) !== stableJson(evidenceScope)) {
      errors.push(blocker(
        'stale_ui_approval_evidenceScope',
        'UI approval evidence scope does not match the current runtime evidence claim.',
        { approvedScope: approval.evidenceScope || null, currentScope: evidenceScope },
      ));
    }
  }
  errors.push(...standardCoverageBlockers(analysis, config));
  return {
    evidence,
    approval,
    evidenceScope,
    warnings: focusedScopeGuidance(evidenceScope),
    errors: dedupeErrors(errors),
  };
}

function standardCoverageBlockers(analysis, config) {
  const missing = analysis?.findings?.some(({ rule }) => rule === 'design-materials-standard');
  if (!missing || config.authority.mode === 'devrules_floor_only') return [];
  return [blocker(
    'missing_affected_ui_standard',
    'UI approval requires a current affected-scope project standard under docs/design-materials and its reusable-owner mapping.',
  )];
}

function resolveEvidenceScope(evidence) {
  return normalizeEvidenceScope(evidence?.scope);
}

function safeResolveEvidenceScope(evidence) {
  if (!evidence) return null;
  try {
    return resolveEvidenceScope(evidence);
  } catch {
    return null;
  }
}

function requiredDimensions(config, contract) {
  return [...new Set([
    ...config.requiredEvidence,
    ...(contract?.motion?.material || contract?.variants?.normalSpeedRequired ? ['motion'] : []),
  ])].sort();
}

function focusedScopeGuidance(scope) {
  if (scope?.coverageMode !== 'explicit') return [];
  return [{
    code: 'focused_runtime_evidence_scope',
    rule: 'focused-runtime-evidence-scope',
    level: 'guidance',
    protectedClaim: 'product-wide UI readiness',
    surfaceIds: scope.surfaceIds,
    message: 'Runtime evidence approves only the declared affected surfaces; do not promote it to a full-product UI claim.',
  }];
}

function blocker(code, message, extra = {}) {
  return {
    code,
    level: 'blocker',
    protectedClaim: 'current UI runtime approval',
    message,
    ...extra,
  };
}

function dedupeErrors(errors) {
  return [...new Map(errors.map((item) => [
    [
      item.code,
      stableJson(item.dimension || ''),
      stableJson(item.surfaceIds || []),
      stableJson(item.artifact || ''),
      stableJson(item.field || ''),
      stableJson(item.row || ''),
      stableJson(item.pathField || ''),
      stableJson(item.constraintIds || []),
    ].join('\0'),
    item,
  ])).values()].sort((left, right) => left.code.localeCompare(right.code));
}
