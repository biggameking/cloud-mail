import { normalizeObservations, normalizeEvidenceScope, normalizeRuntimeIdentity, normalizeCoverage, normalizeReview, normalizeConstraintChecks, normalizeVariantComparison, evidenceDigest, evidenceClassification } from './evidence-normalization.mjs';
import { validateUiEvidenceShape, blockedEvidenceResult } from './evidence-shape.mjs';
import { validateRefinementArtifacts } from './refinement.mjs';
import { normalizeCriterionChecks } from './task-evidence.mjs';
import { validateUiEvidenceArtifacts } from './evidence-artifacts.mjs';
import { validateVisualProductionArtifacts } from './visual-production-artifacts.mjs';
import {
  approveUiEvidence as approveLegacyUiEvidence,
  validateCurrentApproval as validateLegacyCurrentApproval,
  validateUiEvidence,
} from './evidence.mjs';
import { readUiTaskContext } from './task-contract.mjs';
import {
  readJsonIfExists,
  readUiReport,
  resolveSafeRepoPath,
  stableHash,
  stableJson,
  writeUiReport,
} from './support.mjs';
import {
  UI_DATA_MODES,
  UI_DEVELOPER_SURFACE_ISOLATION,
  UI_SURFACE_AUDIENCES,
  UI_TECHNICAL_DETAIL_POLICIES,
  deriveUiClaimCeiling,
  normalizeSemanticChecks,
  uiClassificationDigest,
  validateRequestedUiClaim,
  validateSemanticChecks,
  validateUiClassification,
} from './work-product.mjs';

const UI_EVIDENCE_RESULTS = ['pass', 'partial', 'fail', 'not_observed'];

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
  const classificationErrors = validateClassifiedTaskContext(taskContext.contract, snapshot.graph);
  const semanticChecks = normalizeSemanticChecks(input.semanticChecks);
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
    classificationEvidenceSchemaVersion: taskContext.contract?.classificationEnforcement === 'enforced' ? 1 : 0,
    classificationDigest: taskContext.contract?.classificationDigest || '',
    semanticChecks,
  };
  report.evidenceDigest = evidenceDigest(report);
  report.semanticDigest = semanticDigest(report);
  const errors = [
    ...taskContext.errors,
    ...classificationErrors,
    ...validateSemanticRecordStructure(report, taskContext.contract, snapshot.graph),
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
    classificationDigest: report.classificationDigest,
    semanticDigest: report.semanticDigest,
    scope,
    observations: observations.length,
    dimensions: [...new Set(observations.map((item) => item.dimension))].sort(),
    semanticChecks: semanticChecks.length,
    verification: evidenceClassification(report),
    errors: dedupeErrors(errors),
    actions,
    exitCode: errors.length ? 2 : 0,
  };
}

export async function approveUiEvidence(repoPath, config, snapshot, analysis, options = {}) {
  const base = await approveLegacyUiEvidence(repoPath, config, snapshot, analysis, { ...options, apply: false });
  const evidence = await readUiReport(repoPath, config.runtimeEvidenceReport);
  const shapeErrors = evidence == null ? [] : validateUiEvidenceShape(evidence);
  if (shapeErrors.length) return blockedEvidenceResult('approve', repoPath, options, config.approvalReport, shapeErrors);
  const taskContext = await readUiTaskContext(repoPath, config, snapshot.graph, options);
  const classified = taskContext.contract?.classificationEnforcement === 'enforced';
  const classificationErrors = validateClassifiedTaskContext(taskContext.contract, snapshot.graph);
  const semanticErrors = classified
    ? [
      ...validateClassifiedEvidenceBinding(evidence, taskContext.contract),
      ...validateSemanticChecks(evidence?.semanticChecks || [], taskContext.contract, evidence?.observations || [], { requireCoverage: true }),
    ]
    : [];
  const preClaimErrors = dedupeErrors([...(base.errors || []), ...classificationErrors, ...semanticErrors]);
  let claimCeiling = deriveUiClaimCeiling(taskContext.contract, evidence, {
    approvalReady: preClaimErrors.length === 0,
  });
  const claimErrors = validateRequestedUiClaim(claimCeiling);
  let errors = dedupeErrors([...preClaimErrors, ...claimErrors]);
  if (errors.length && claimCeiling.maximum !== 'implementation_progress') {
    claimCeiling = deriveUiClaimCeiling(taskContext.contract, evidence, { approvalReady: false });
    errors = dedupeErrors([...preClaimErrors, ...validateRequestedUiClaim(claimCeiling)]);
  }
  const warnings = base.warnings || [];
  const approval = {
    schemaVersion: base.schemaVersion,
    approvedAt: base.approvedAt,
    status: errors.length ? 'approval_blocked' : warnings.length ? 'ready_with_guidance' : 'ready',
    sourceDigest: base.sourceDigest,
    authorityDigest: base.authorityDigest,
    surfaceDigest: base.surfaceDigest,
    analysisDigest: base.analysisDigest,
    evidenceDigest: base.evidenceDigest,
    taskContractDigest: base.taskContractDigest,
    activationDigest: base.activationDigest,
    evidenceScope: base.evidenceScope,
    requiredEvidence: classified
      ? [...new Set([...(base.requiredEvidence || []), 'semantic'])].sort()
      : base.requiredEvidence,
    verification: base.verification,
    manualConfirmationRequired: base.manualConfirmationRequired || [],
    summary: {
      blockers: errors.length,
      guidance: warnings.filter((item) => item.level === 'guidance').length,
      reviews: warnings.filter((item) => item.level === 'review').length,
    },
    errors,
    warnings,
    approvalDigest: base.approvalDigest,
    classificationEvidenceSchemaVersion: classified ? 1 : 0,
    classificationDigest: taskContext.contract?.classificationDigest || '',
    semanticDigest: evidence?.semanticDigest || '',
    claimCeiling,
  };
  approval.classifiedApprovalDigest = classifiedApprovalDigest(approval);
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
  const base = await validateLegacyCurrentApproval(repoPath, config, snapshot, analysis, options);
  if (base.evidence != null && validateUiEvidenceShape(base.evidence).length) return base;
  const taskContext = await readUiTaskContext(repoPath, config, snapshot.graph, options);
  const classified = taskContext.contract?.classificationEnforcement === 'enforced';
  const errors = [...(base.errors || []), ...validateClassifiedTaskContext(taskContext.contract, snapshot.graph)];
  if (classified) {
    errors.push(...validateClassifiedEvidenceBinding(base.evidence, taskContext.contract));
    errors.push(...validateSemanticChecks(
      base.evidence?.semanticChecks || [],
      taskContext.contract,
      base.evidence?.observations || [],
      { requireCoverage: true },
    ));
    const claimCeiling = deriveUiClaimCeiling(taskContext.contract, base.evidence, {
      approvalReady: errors.length === 0,
    });
    errors.push(...validateRequestedUiClaim(claimCeiling));
    if (!base.approval) {
      errors.push(blocker('missing_classified_ui_approval', 'Classified UI audit requires a current classified approval.'));
    } else {
      if (base.approval.classificationDigest !== taskContext.contract.classificationDigest) {
        errors.push(blocker('stale_ui_approval_classification', 'UI approval is not bound to the current work-product and surface classification.'));
      }
      if (base.approval.semanticDigest !== base.evidence?.semanticDigest) {
        errors.push(blocker('stale_ui_approval_semantics', 'UI approval is not bound to the current runtime semantic checks.'));
      }
      if (stableJson(base.approval.claimCeiling || null) !== stableJson(claimCeiling)) {
        errors.push(blocker('stale_ui_approval_claim_ceiling', 'UI approval completion-claim ceiling is stale.'));
      }
      if (base.approval.classifiedApprovalDigest !== classifiedApprovalDigest(base.approval)) {
        errors.push(blocker('stale_classified_ui_approval_digest', 'Classified UI approval content changed after its digest was recorded.'));
      }
    }
  }
  return {
    ...base,
    errors: dedupeErrors(errors),
  };
}

function validateClassifiedTaskContext(contract, graph) {
  if (!contract || contract.classificationEnforcement !== 'enforced') return [];
  const errors = validateUiClassification(contract, graph, { surfaceIds: contract.scope?.surfaceIds || [] });
  const current = uiClassificationDigest(contract);
  if (!current || contract.classificationDigest !== current) {
    errors.push(blocker(
      'stale_ui_classification_digest',
      'UI work-product or surface classification changed after its digest was recorded.',
    ));
  }
  return errors;
}

function validateClassifiedEvidenceBinding(evidence, contract) {
  if (!contract || contract.classificationEnforcement !== 'enforced') return [];
  const errors = [];
  if (!evidence) return [blocker('missing_classified_runtime_evidence', 'Classified UI approval requires current runtime evidence.')];
  if (evidence.classificationEvidenceSchemaVersion !== 1) {
    errors.push(blocker('unsupported_ui_classification_evidence_schema', 'Classified UI evidence must use classificationEvidenceSchemaVersion 1.'));
  }
  if (evidence.classificationDigest !== contract.classificationDigest) {
    errors.push(blocker('ui_evidence_classification_mismatch', 'UI evidence is not bound to the current work-product and surface classification.'));
  }
  if (evidence.semanticDigest !== semanticDigest(evidence)) {
    errors.push(blocker('stale_ui_semantic_digest', 'Runtime semantic checks changed after their digest was recorded.'));
  }
  return errors;
}

function validateSemanticRecordStructure(report, contract, graph) {
  if (!contract || contract.classificationEnforcement !== 'enforced') return [];
  const errors = [];
  const validSurfaceIds = new Set(contract.scope?.surfaceIds || []);
  const semanticRefs = new Set(report.observations
    .filter(({ dimension, result }) => dimension === 'semantic' && result === 'pass')
    .flatMap(observationEvidenceRefs));
  const seen = new Set();
  for (const check of report.semanticChecks || []) {
    if (!check.surfaceId || seen.has(check.surfaceId) || !validSurfaceIds.has(check.surfaceId)) {
      errors.push(blocker('ui_semantic_check_identity_invalid', 'Semantic checks require one unique current affected surfaceId.'));
      continue;
    }
    seen.add(check.surfaceId);
    if (!UI_EVIDENCE_RESULTS.includes(check.result)) {
      errors.push(blocker('ui_semantic_check_result_invalid', `Semantic check ${check.surfaceId} has an unsupported result.`));
    }
    if (check.audiencesObserved.some((item) => !UI_SURFACE_AUDIENCES.includes(item))) {
      errors.push(blocker('ui_semantic_audience_invalid', `Semantic check ${check.surfaceId} has unsupported audiences.`));
    }
    if (!UI_TECHNICAL_DETAIL_POLICIES.includes(check.technicalDetailPolicyObserved)) {
      errors.push(blocker('ui_semantic_technical_policy_invalid', `Semantic check ${check.surfaceId} has an unsupported technical-detail policy.`));
    }
    if (!UI_DATA_MODES.includes(check.dataModeObserved)) {
      errors.push(blocker('ui_semantic_data_mode_invalid', `Semantic check ${check.surfaceId} has an unsupported data mode.`));
    }
    if (!UI_DEVELOPER_SURFACE_ISOLATION.includes(check.developerSurfaceIsolation)) {
      errors.push(blocker('ui_semantic_isolation_invalid', `Semantic check ${check.surfaceId} has an unsupported developer-surface isolation value.`));
    }
    if (!check.evidenceRefs.length || check.evidenceRefs.some((ref) => !semanticRefs.has(ref))) {
      errors.push(blocker('ui_semantic_evidence_unbound', `Semantic check ${check.surfaceId} requires current passing semantic artifact references.`));
    }
    if (check.result !== 'pass' && !check.notes) {
      errors.push(blocker('ui_semantic_nonpass_without_explanation', `Semantic check ${check.surfaceId} requires notes for a non-pass result.`));
    }
  }
  if (report.classificationDigest !== contract.classificationDigest) {
    errors.push(blocker('ui_evidence_classification_mismatch', 'UI evidence classification does not match the current task contract.'));
  }
  for (const surfaceId of seen) {
    if (!graph.nodes.some((node) => node.id === surfaceId)) {
      errors.push(blocker('ui_semantic_unknown_surface', `Semantic check ${surfaceId} references an unknown surface.`));
    }
  }
  return errors;
}

function semanticDigest(evidence) {
  return `sha256:${stableHash(stableJson({
    classificationEvidenceSchemaVersion: evidence?.classificationEvidenceSchemaVersion || 0,
    classificationDigest: evidence?.classificationDigest || '',
    semanticChecks: evidence?.semanticChecks || [],
  }))}`;
}

function classifiedApprovalDigest(approval) {
  return `sha256:${stableHash(stableJson({
    approvalDigest: approval?.approvalDigest || '',
    classificationEvidenceSchemaVersion: approval?.classificationEvidenceSchemaVersion || 0,
    classificationDigest: approval?.classificationDigest || '',
    semanticDigest: approval?.semanticDigest || '',
    claimCeiling: approval?.claimCeiling || null,
  }))}`;
}

function observationEvidenceRefs(observation) {
  return [
    observation.evidence,
    observation.currentEvidence,
    observation.diffEvidence,
    observation.verdictEvidence,
  ].filter(Boolean);
}

function blocker(code, message, extra = {}) {
  return { code, level: 'blocker', protectedClaim: 'current UI runtime approval', message, ...extra };
}

function dedupeErrors(errors) {
  return [...new Map((errors || []).map((item) => [
    `${item.code}\0${stableJson(item.surfaceIds || [])}\0${stableJson(item.constraintIds || [])}\0${item.message}`,
    item,
  ])).values()].sort((left, right) => left.code.localeCompare(right.code));
}
