import { validateUiEvidenceShape } from './evidence-shape.mjs';
import { UI_EVIDENCE_DIMENSIONS, stableJson } from './support.mjs';
import { evidenceDigest, normalizeEvidenceScope } from './evidence-normalization.mjs';
import { activeHardConstraintIds } from './task-contract.mjs';
import { passingEvidenceRefs, validateAnchoredInteractionAssertions, validateTaskEvidence } from './task-evidence.mjs';

const UI_EVIDENCE_RESULTS = ['pass', 'partial', 'fail', 'not_observed'];

export function validateUiEvidence(evidence, graph, options = {}) {
  const errors = [];
  if (!evidence || typeof evidence !== 'object') return [blocker('missing_runtime_evidence', 'UI evidence is missing.')];
  const shapeErrors = validateUiEvidenceShape(evidence);
  if (shapeErrors.length) return shapeErrors;
  if (evidence.schemaVersion !== 4) {
    errors.push(blocker(
      'unsupported_ui_evidence_schema',
      'UI evidence must use schemaVersion 4 so task, activation, runtime, motion, and review bindings are enforced.',
    ));
  }
  for (const [field, current] of [
    ['sourceDigest', graph.sourceDigest],
    ['authorityDigest', graph.authority.digest],
    ['surfaceDigest', graph.surfaceDigest],
  ]) {
    if (evidence[field] !== current) {
      errors.push(blocker(
        `stale_ui_evidence_${field}`,
        `UI evidence ${field} does not match the current project snapshot.`,
        { evidenceDigest: evidence[field] || '', currentDigest: current },
      ));
    }
  }
  if (evidence.evidenceDigest !== evidenceDigest(evidence)) {
    errors.push(blocker('stale_ui_evidence_digest', 'UI evidence content changed after its semantic digest was recorded.'));
  }
  const observations = Array.isArray(evidence.observations) ? evidence.observations : [];
  const taskContext = options.taskContext || {};
  if (evidence.taskContractDigest !== taskContext.contract?.taskContractDigest) {
    errors.push(blocker('ui_evidence_task_contract_mismatch', 'UI evidence is not bound to the current task contract.'));
  }
  if (evidence.activationDigest !== taskContext.activation?.activationDigest) {
    errors.push(blocker('ui_evidence_activation_mismatch', 'UI evidence is not bound to the current authority and Skill activation.'));
  }
  const validSurfaceIds = new Set(graph.nodes.map((node) => node.id));
  let scope = null;
  try {
    scope = normalizeEvidenceScope(evidence?.scope);
  } catch (error) {
    errors.push(blocker('invalid_evidence_scope', error.message));
  }
  if (scope) {
    const unknownScopeIds = scope.surfaceIds.filter((id) => id !== '*' && !validSurfaceIds.has(id));
    if (unknownScopeIds.length) {
      errors.push(blocker(
        'unknown_evidence_scope_surface',
        'UI evidence scope references unknown surfaces.',
        { surfaceIds: unknownScopeIds },
      ));
    }
  }
  for (const [index, observation] of observations.entries()) {
    if (!UI_EVIDENCE_DIMENSIONS.includes(observation.dimension)) {
      errors.push(blocker('invalid_evidence_dimension', `Observation ${index} has an unsupported dimension.`));
    }
    const unknown = (observation.surfaceIds || []).filter((id) => id !== '*' && !validSurfaceIds.has(id));
    if (unknown.length) {
      errors.push(blocker('unknown_evidence_surface', `Observation ${index} references unknown surfaces.`, { surfaceIds: unknown }));
    }
    if (!UI_EVIDENCE_RESULTS.includes(observation.result)) {
      errors.push(blocker('invalid_evidence_result', `Observation ${index} has an unsupported result.`));
    }
    if (scope?.coverageMode === 'explicit') {
      const scopedIds = new Set(scope.surfaceIds);
      const outsideScope = (observation.surfaceIds || []).filter((id) => id === '*' || !scopedIds.has(id));
      if (outsideScope.length) {
        errors.push(blocker(
          'evidence_surface_outside_scope',
          `Observation ${index} exceeds the explicit evidence scope.`,
          { surfaceIds: outsideScope },
        ));
      }
    }
    const evidencePaths = [
      observation.evidence,
      observation.referenceEvidence,
      observation.currentEvidence,
      observation.diffEvidence,
      observation.verdictEvidence,
    ].filter(Boolean);
    for (const [pathField, digestField] of [
      ['evidence', 'evidenceSha256'],
      ['referenceEvidence', 'referenceSha256'],
      ['currentEvidence', 'currentSha256'],
      ['diffEvidence', 'diffSha256'],
      ['verdictEvidence', 'verdictSha256'],
    ]) {
      if (observation[pathField] && !validSha256(observation[digestField])) {
        errors.push(blocker(
          'unbound_evidence_artifact',
          `Observation ${index} ${pathField} requires a sha256:<64 lowercase hex> binding.`,
          { pathField },
        ));
      }
    }
    if (
      observation.dimension !== 'visual'
      && !observation.command
      && evidencePaths.some((item) => /\.(?:png|jpe?g|webp)$/i.test(item))
    ) {
      errors.push(blocker(
        'screenshot_cannot_prove_nonvisual_dimension',
        `Observation ${index} uses an image without a repeatable ${observation.dimension} method.`,
      ));
    }
    if (observation.result === 'pass' && observation.dimension === 'visual') {
      const renderedPath = observation.currentEvidence || observation.evidence;
      const rendered = ['rendered_capture', 'visual_comparison'].includes(observation.method)
        && isRenderedArtifact(renderedPath);
      if (!rendered) {
        errors.push(blocker(
          'static_test_cannot_prove_visual_result',
          `Observation ${index} visual pass requires a hash-bound rendered capture or visual comparison; a command or structure test is insufficient.`,
        ));
      }
    }
    if (observation.result === 'pass' && observation.dimension === 'interaction') {
      if (observation.method !== 'interaction_run' || !observation.command || !observation.evidence) {
        errors.push(blocker(
          'static_test_cannot_prove_interaction_result',
          `Observation ${index} interaction pass requires a repeatable interaction_run and hash-bound run artifact.`,
        ));
      }
    }
    if (observation.result === 'pass' && observation.dimension === 'motion') {
      if (observation.method !== 'dynamic_capture' || !observation.command || !isDynamicArtifact(observation.evidence) || observation.normalSpeed !== true) {
        errors.push(blocker(
          'motion_requires_normal_speed_dynamic_evidence',
          `Observation ${index} motion pass requires a hash-bound dynamic capture observed at normal speed.`,
        ));
      }
    }
    if (
      observation.dimension === 'visual'
      && observation.method === 'visual_comparison'
      && !(
        observation.referenceEvidence
        && observation.currentEvidence
        && observation.diffEvidence
        && observation.verdictEvidence
      )
    ) {
      errors.push(blocker(
        'incomplete_visual_comparison',
        `Observation ${index} visual comparison requires hash-bound reference, current, comparison, and structured verdict evidence; a command string alone is not a verdict.`,
      ));
    }
    if (
      ['partial', 'fail', 'not_observed'].includes(observation.result)
      && !observation.notes
      && !(observation.limitations || []).length
    ) {
      errors.push(blocker(
        'incomplete_evidence_result_without_explanation',
        `Observation ${index} result ${observation.result} requires notes or limitations.`,
      ));
    }
  }
  errors.push(...validateAnchoredInteractionAssertions(observations, taskContext.contract));
  errors.push(...validateRuntimeIdentity(evidence, observations));
  errors.push(...validateReview(evidence.review, taskContext.contract));
  errors.push(...validateConstraintChecks(evidence.constraintChecks, taskContext.contract, observations, options.requireCoverage));
  errors.push(...validateTaskCoverage(evidence.coverage, taskContext.contract, options.requireCoverage));
  errors.push(...validateTaskEvidence(evidence, taskContext.contract, options));
  errors.push(...validateVariantComparison(evidence.variantComparison, taskContext.contract, observations, options.requireCoverage));
  if (options.requireCoverage) {
    const requiredDimensions = options.requiredDimensions || [];
    const requiredSurfaceIds = scope?.coverageMode === 'explicit'
      ? scope.surfaceIds
      : graph.nodes
        .filter((node) => node.id !== 'product.root' && ['route', 'screen', 'shell', 'logical'].includes(node.kind))
        .map((node) => node.id);
    for (const dimension of requiredDimensions) {
      const matching = observations.filter((item) => item.dimension === dimension && item.result === 'pass');
      const covered = new Set(matching.flatMap((item) => item.surfaceIds || []));
      if (!matching.length) {
        errors.push(blocker('missing_evidence_dimension', `UI approval requires separate ${dimension} evidence.`, { dimension }));
        continue;
      }
      if (!covered.has('*')) {
        const missing = requiredSurfaceIds.filter((id) => !covered.has(id));
        if (missing.length) {
          const target = scope?.coverageMode === 'explicit' ? 'the declared evidence scope' : 'all user-facing surfaces';
          errors.push(blocker('missing_evidence_surface_coverage', `${dimension} evidence does not cover ${target}.`, {
            dimension,
            surfaceIds: missing,
          }));
        }
      }
    }
  }
  return dedupeErrors(errors);
}

function validSha256(value) {
  return /^sha256:[a-f0-9]{64}$/.test(String(value || ''));
}

function validateRuntimeIdentity(evidence, observations) {
  if (!observations.some(({ result, dimension }) => result === 'pass' && ['visual', 'interaction', 'motion'].includes(dimension))) return [];
  const runtime = evidence.runtime || {};
  const missing = [
    'target',
    'sourceRevision',
    'artifactIdentity',
    'processIdentity',
    'instanceIdentity',
    'launchState',
    'captureSource',
    'staleInstanceCheck',
    'restartCheck',
  ].filter((field) => !String(runtime[field] || '').trim());
  return missing.length ? [blocker(
    'runtime_identity_incomplete',
    'Rendered or dynamic UI evidence must identify the actual target, revision, artifact, process/instance, capture source, stale-instance check, and restart result.',
    { fields: missing },
  )] : [];
}

function validateReview(review, contract) {
  const errors = [];
  if (!review || review.status !== 'pass') {
    errors.push(blocker('ui_quality_review_not_passed', 'UI evidence requires a separate quality-review phase with status pass.'));
    return errors;
  }
  for (const field of ['producerId', 'evaluatorId', 'gateId', 'largestResidual', 'nextRepairHypothesis']) {
    if (!String(review[field] || '').trim()) errors.push(blocker('ui_quality_review_incomplete', `UI quality review requires ${field}.`, { field }));
  }
  if (!Array.isArray(review.contradictions) || review.contradictions.length) {
    errors.push(blocker('ui_quality_review_contradiction', 'UI quality review must expose and resolve every contradiction before passing.'));
  }
  const roles = [review.producerId, review.evaluatorId, review.gateId];
  const independent = review.independence === 'independent' && new Set(roles).size === 3;
  const phaseSeparated = review.independence === 'phase_separated_self_review';
  if (contract?.review?.independentReviewRequired && !independent) {
    errors.push(blocker('independent_ui_review_required', 'The task contract requires producer, evaluator, and gate to be independently identified.'));
  } else if (!independent && !phaseSeparated) {
    errors.push(blocker('ui_review_roles_not_separated', 'UI production, evaluation, and gate roles must be independent or explicitly phase-separated.'));
  }
  return errors;
}

function validateConstraintChecks(checks, contract, observations, requireCoverage) {
  if (!requireCoverage || !contract) return [];
  const required = activeHardConstraintIds(contract);
  const byId = new Map((checks || []).map((item) => [item.constraintId, item]));
  const evidenceRefs = passingEvidenceRefs(observations);
  const errors = [];
  for (const id of required) {
    const check = byId.get(id);
    if (!check) {
      errors.push(blocker('ui_hard_constraint_not_checked', `Active hard constraint ${id} has no regression check.`, { constraintIds: [id] }));
    } else if (check.result !== 'pass' || !check.evidenceRefs.length) {
      errors.push(blocker('ui_hard_constraint_not_satisfied', `Active hard constraint ${id} is not supported by passing evidence.`, { constraintIds: [id] }));
    } else if (check.evidenceRefs.some((reference) => !evidenceRefs.has(reference))) {
      errors.push(blocker('ui_constraint_evidence_ref_unbound', `Active hard constraint ${id} references evidence outside the current observation set.`, { constraintIds: [id] }));
    }
  }
  for (const check of checks || []) {
    if (!UI_EVIDENCE_RESULTS.includes(check.result)) errors.push(blocker('ui_constraint_check_result_invalid', `Constraint check ${check.constraintId} has an invalid result.`));
  }
  return errors;
}

function validateTaskCoverage(coverage, contract, requireCoverage) {
  if (!requireCoverage || !contract?.targets?.some(({ fullContentRangeRequired }) => fullContentRangeRequired)) return [];
  const extremes = new Set(coverage?.observedExtremes || []);
  if (coverage?.fullContentRange !== true || !extremes.has('start') || !extremes.has('end')) {
    return [blocker(
      'full_content_range_not_observed',
      'The task contract requires the complete content/scroll range, including start and end, to be observed.',
    )];
  }
  return [];
}

function validateVariantComparison(comparison, contract, observations, requireCoverage) {
  if (!requireCoverage || !contract?.variants?.required) return [];
  const errors = [];
  if (!comparison || comparison.result !== 'pass') {
    return [blocker('perceptual_variant_comparison_missing', 'A multi-variant task requires a passing perceptual comparison receipt.')];
  }
  if (comparison.variantIds.length < contract.variants.minimumCount) {
    errors.push(blocker('perceptual_variant_count_insufficient', 'The comparison does not cover the required number of variants.'));
  }
  const meaningfulAxes = new Set(['shape', 'layout', 'material', 'motion', 'rhythm', 'identifier', 'interaction-model', 'spatial-model']);
  if (!comparison.differentiationAxes.some((axis) => meaningfulAxes.has(axis))) {
    errors.push(blocker(
      'variants_differ_only_superficially',
      'Variant evidence must show at least one perceptually meaningful difference beyond color, opacity, stroke, or parameter names.',
    ));
  }
  const requiredAxes = contract.variants.requiredDifferentiationAxes || [];
  const missingAxes = requiredAxes.filter((axis) => !comparison.differentiationAxes.includes(axis));
  if (missingAxes.length) errors.push(blocker('required_variant_axes_missing', 'Variant evidence omits contract-required differentiation axes.', { axes: missingAxes }));
  if (!comparison.evidenceRefs.length) errors.push(blocker('variant_evidence_unbound', 'Variant comparison requires evidence references.'));
  else if (comparison.evidenceRefs.some((reference) => !passingEvidenceRefs(observations).has(reference))) {
    errors.push(blocker('variant_evidence_unbound', 'Variant comparison references evidence outside the current observation set.'));
  }
  if (contract.variants.normalSpeedRequired) {
    const dynamicPass = observations.some(({ dimension, result, normalSpeed }) => dimension === 'motion' && result === 'pass' && normalSpeed === true);
    if (!comparison.normalSpeedObserved || !dynamicPass) {
      errors.push(blocker('variant_motion_not_observed_at_normal_speed', 'Perceptual motion variants require normal-speed dynamic evidence.'));
    }
  }
  return errors;
}

function isRenderedArtifact(value) {
  return /\.(?:png|jpe?g|webp|avif|gif)$/i.test(String(value || ''));
}

function isDynamicArtifact(value) {
  return /\.(?:mp4|mov|webm|m4v|gif)$/i.test(String(value || ''));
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
