import { stableHash, stableJson } from './support.mjs';

export const UI_WORK_PRODUCT_KINDS = ['prototype', 'product_increment'];
export const UI_PROTOTYPE_FOCI = ['role', 'look_and_feel', 'implementation'];
export const UI_MATURITY_LEVELS = ['exploratory', 'evaluable', 'release_candidate', 'production'];
export const UI_EXPOSURE_LEVELS = ['local_only', 'internal', 'restricted_external', 'public'];
export const UI_DATA_MODES = ['synthetic', 'fixture', 'sandbox', 'live'];
export const UI_CLASSIFICATION_BASES = ['explicit', 'inherited', 'inferred', 'unresolved'];
export const UI_SURFACE_LANES = ['product', 'operations', 'developer_tooling', 'support', 'marketing'];
export const UI_SURFACE_AUDIENCES = ['consumer', 'business_user', 'operator', 'developer', 'support_agent'];
export const UI_TECHNICAL_DETAIL_POLICIES = ['hidden', 'progressive_disclosure', 'primary'];
export const UI_DEVELOPER_SURFACE_ISOLATION = ['not_applicable', 'isolated', 'exposed'];
export const UI_COMPLETION_CLAIMS = [
  'implementation_progress',
  'technical_prototype_validated',
  'product_prototype_evaluable',
  'affected_surface_implemented',
  'affected_surface_runtime_verified',
  'release_candidate_surface_verified',
  'production_surface_verified',
];

const CLAIM_RANK = new Map([
  ['implementation_progress', 0],
  ['technical_prototype_validated', 1],
  ['product_prototype_evaluable', 1],
  ['affected_surface_implemented', 2],
  ['affected_surface_runtime_verified', 3],
  ['release_candidate_surface_verified', 4],
  ['production_surface_verified', 5],
]);

const DEFAULT_HIDDEN_IMPLEMENTATION_CONCEPTS = [
  'api-route',
  'database-identifier',
  'deployment-environment',
  'internal-error',
  'internal-model-or-provider',
  'job-or-queue-name',
  'raw-log-or-stack-trace',
  'secret-or-credential',
];

export function hasUiClassificationInput(input) {
  return Boolean(
    Number(input?.schemaVersion) >= 2
    || input?.workProduct
    || input?.surfacePolicies
    || input?.completionClaim,
  );
}

export function isClassifiedUiContract(contract) {
  return Boolean(
    contract
    && (
      contract.classificationEnforcement === 'enforced'
      || contract.classificationSchemaVersion === 1
      || Number(contract.schemaVersion) >= 2
    )
  );
}

export function normalizeUiClassification(input, graph, context = {}) {
  const workProduct = normalizeWorkProduct(input?.workProduct, context);
  return {
    workProduct,
    surfacePolicies: normalizeSurfacePolicies(
      input?.surfacePolicies,
      context.surfaceIds || [],
      graph,
      workProduct,
      context.userRole || '',
    ),
    completionClaim: normalizeCompletionClaim(input?.completionClaim, workProduct),
  };
}

export function validateUiClassification(classification, graph, options = {}) {
  const workProduct = classification?.workProduct;
  return dedupe([
    ...validateWorkProduct(workProduct),
    ...validateSurfacePolicies(
      classification?.surfacePolicies || [],
      graph,
      options.surfaceIds || [],
      workProduct,
    ),
    ...validateCompletionClaim(classification?.completionClaim || {}, workProduct),
  ]);
}

export function validateUiClassificationContinuity(previous, current) {
  if (!previous || previous.taskId !== current?.taskId) return [];
  const priorClassified = isClassifiedUiContract(previous);
  const currentClassified = isClassifiedUiContract(current);
  if (priorClassified && !currentClassified) {
    return [blocker(
      'ui_classification_history_dropped',
      'A classified UI task cannot remove its work-product, surface-policy, or completion-claim boundary.',
    )];
  }
  if (!priorClassified || !currentClassified) return [];

  const errors = [];
  if (stableJson(semanticWorkProduct(previous.workProduct))
    !== stableJson(semanticWorkProduct(current.workProduct))
    && !String(current.workProduct?.revisionReason || '').trim()) {
    errors.push(blocker(
      'ui_work_product_classification_rewritten',
      'Changing work-product kind, prototype focus, maturity, exposure, data mode, or classification basis requires an explicit revisionReason.',
    ));
  }

  const currentPolicies = new Map((current.surfacePolicies || []).map((item) => [item.surfaceId, item]));
  for (const prior of previous.surfacePolicies || []) {
    const next = currentPolicies.get(prior.surfaceId);
    if (!next) {
      errors.push(blocker(
        'ui_surface_policy_history_dropped',
        `Surface policy ${prior.surfaceId} was removed instead of being retained or explicitly revised.`,
        { surfaceIds: [prior.surfaceId] },
      ));
      continue;
    }
    if (stableJson(semanticSurfacePolicy(prior)) !== stableJson(semanticSurfacePolicy(next))
      && !String(next.revisionReason || '').trim()) {
      errors.push(blocker(
        'ui_surface_policy_rewritten',
        `Changing the audience, lane, technical-detail policy, exposure, or data mode for ${prior.surfaceId} requires an explicit revisionReason.`,
        { surfaceIds: [prior.surfaceId] },
      ));
    }
  }
  return dedupe(errors);
}

export function normalizeSemanticChecks(input) {
  if (input === undefined) return [];
  if (!Array.isArray(input)) throw new Error('UI evidence semanticChecks must be an array');
  return input.map((item) => ({
    surfaceId: String(item?.surfaceId || '').trim(),
    result: String(item?.result || '').trim(),
    audiencesObserved: unique(item?.audiencesObserved),
    technicalDetailPolicyObserved: String(item?.technicalDetailPolicyObserved || '').trim(),
    visibleTechnicalConcepts: unique(item?.visibleTechnicalConcepts),
    unjustifiedTechnicalConcepts: unique(item?.unjustifiedTechnicalConcepts),
    renderedDevelopmentMarkers: unique(item?.renderedDevelopmentMarkers),
    dataModeObserved: String(item?.dataModeObserved || '').trim(),
    primaryTaskUnderstandable: item?.primaryTaskUnderstandable === true,
    userLanguageObserved: item?.userLanguageObserved === true,
    recoveryPathApplicable: item?.recoveryPathApplicable !== false,
    recoveryPathObserved: item?.recoveryPathObserved === true,
    progressiveDisclosureObserved: item?.progressiveDisclosureObserved === true,
    technicalContentTaskRelevant: item?.technicalContentTaskRelevant === true,
    developerSurfaceIsolation: String(item?.developerSurfaceIsolation || 'not_applicable').trim(),
    evidenceRefs: unique(item?.evidenceRefs),
    notes: String(item?.notes || '').trim(),
  })).sort((left, right) => left.surfaceId.localeCompare(right.surfaceId));
}

export function validateSemanticChecks(checks, contract, observations, options = {}) {
  if (!options.requireCoverage || !isClassifiedUiContract(contract)) return [];
  const errors = [];
  const policies = contract.surfacePolicies || [];
  const bySurface = new Map();
  for (const check of checks || []) {
    if (!check.surfaceId || bySurface.has(check.surfaceId)) {
      errors.push(blocker('ui_semantic_check_identity_invalid', 'Semantic checks require one unique affected surfaceId.'));
      continue;
    }
    bySurface.set(check.surfaceId, check);
  }

  const semanticEvidenceRefs = new Set((observations || [])
    .filter(({ dimension, result }) => dimension === 'semantic' && result === 'pass')
    .flatMap(observationEvidenceRefs));

  for (const policy of policies) {
    const check = bySurface.get(policy.surfaceId);
    if (!check) {
      errors.push(blocker(
        'ui_semantic_surface_not_checked',
        `Surface ${policy.surfaceId} has no runtime semantic check.`,
        { surfaceIds: [policy.surfaceId] },
      ));
      continue;
    }
    if (check.result !== 'pass') {
      errors.push(blocker(
        'ui_semantic_surface_not_satisfied',
        `Surface ${policy.surfaceId} did not pass runtime semantic review.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
    const missingAudiences = policy.audiences.filter((item) => !check.audiencesObserved.includes(item));
    if (missingAudiences.length) {
      errors.push(blocker(
        'ui_semantic_audience_not_observed',
        `Surface ${policy.surfaceId} lacks runtime review for its declared audience.`,
        { surfaceIds: [policy.surfaceId], audiences: missingAudiences },
      ));
    }
    if (check.technicalDetailPolicyObserved !== policy.technicalDetailPolicy) {
      errors.push(blocker(
        'ui_semantic_technical_policy_mismatch',
        `Surface ${policy.surfaceId} runtime review does not match its technical-detail policy.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
    const recoverySatisfied = check.recoveryPathApplicable === false || check.recoveryPathObserved;
    if (!check.primaryTaskUnderstandable || !check.userLanguageObserved || !recoverySatisfied) {
      errors.push(blocker(
        'ui_semantic_product_meaning_incomplete',
        `Surface ${policy.surfaceId} must make the primary task, user-language state, and applicable recovery path understandable.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
    if (check.unjustifiedTechnicalConcepts.length) {
      errors.push(blocker(
        'ui_unjustified_technical_detail_visible',
        `Surface ${policy.surfaceId} exposes implementation detail without a target-user need.`,
        { surfaceIds: [policy.surfaceId], concepts: check.unjustifiedTechnicalConcepts },
      ));
    }
    if (check.renderedDevelopmentMarkers.length) {
      errors.push(blocker(
        'ui_rendered_development_marker_visible',
        `Surface ${policy.surfaceId} renders development-only markers or annotations.`,
        { surfaceIds: [policy.surfaceId], markers: check.renderedDevelopmentMarkers },
      ));
    }
    if (policy.technicalDetailPolicy === 'hidden' && check.visibleTechnicalConcepts.length) {
      errors.push(blocker(
        'ui_hidden_technical_detail_visible',
        `Surface ${policy.surfaceId} must keep implementation concepts out of the ordinary user-visible hierarchy.`,
        { surfaceIds: [policy.surfaceId], concepts: check.visibleTechnicalConcepts },
      ));
    }
    if (policy.technicalDetailPolicy === 'progressive_disclosure'
      && check.visibleTechnicalConcepts.length
      && !check.progressiveDisclosureObserved) {
      errors.push(blocker(
        'ui_technical_detail_not_progressively_disclosed',
        `Surface ${policy.surfaceId} exposes optional technical detail in the primary hierarchy.`,
        { surfaceIds: [policy.surfaceId], concepts: check.visibleTechnicalConcepts },
      ));
    }
    if (policy.technicalDetailPolicy === 'primary' && !check.technicalContentTaskRelevant) {
      errors.push(blocker(
        'ui_primary_technical_content_not_task_relevant',
        `Surface ${policy.surfaceId} treats technical detail as primary without proving it is the target user's work object.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
    if (check.dataModeObserved !== policy.dataMode) {
      errors.push(blocker(
        'ui_runtime_data_mode_mismatch',
        `Surface ${policy.surfaceId} runtime data mode does not match the task contract.`,
        { surfaceIds: [policy.surfaceId], expected: policy.dataMode, observed: check.dataModeObserved },
      ));
    }
    if (check.developerSurfaceIsolation === 'exposed') {
      errors.push(blocker(
        'ui_developer_surface_exposed',
        `Surface ${policy.surfaceId} exposes development tooling through the governed product path.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
    if (requiresDeveloperIsolation(policy) && check.developerSurfaceIsolation !== 'isolated') {
      errors.push(blocker(
        'ui_developer_surface_not_isolated',
        `Internal developer tooling ${policy.surfaceId} must be isolated from ordinary product navigation and production reachability.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
    if (!check.evidenceRefs.length || check.evidenceRefs.some((ref) => !semanticEvidenceRefs.has(ref))) {
      errors.push(blocker(
        'ui_semantic_evidence_unbound',
        `Surface ${policy.surfaceId} semantic check requires current passing semantic artifact references.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
  }

  for (const surfaceId of bySurface.keys()) {
    if (!policies.some((item) => item.surfaceId === surfaceId)) {
      errors.push(blocker(
        'ui_semantic_check_outside_contract',
        `Semantic check ${surfaceId} is not declared by the current UI task contract.`,
        { surfaceIds: [surfaceId] },
      ));
    }
  }
  return dedupe(errors);
}

export function deriveUiClaimCeiling(contract, evidence, options = {}) {
  if (!isClassifiedUiContract(contract)) {
    const maximum = options.approvalReady
      ? 'affected_surface_runtime_verified'
      : 'implementation_progress';
    return {
      schemaVersion: 1,
      mode: 'legacy_compatibility',
      requested: '',
      classificationMaximum: maximum,
      evidenceMaximum: maximum,
      maximum,
      compatible: true,
      reasonCodes: ['legacy-ui-task-contract'],
    };
  }

  const requested = String(contract.completionClaim?.requested || '').trim();
  const classificationMaximum = classificationClaimMaximum(contract.workProduct);
  const semanticVerified = semanticCoverageVerified(contract, evidence);
  const evidenceMaximum = options.approvalReady && semanticVerified
    ? evidenceClaimMaximum(contract.workProduct)
    : 'implementation_progress';
  const maximum = lowerClaim(classificationMaximum, evidenceMaximum);
  const compatible = !requested || claimCompatible(requested, maximum, contract.workProduct);
  const reasonCodes = [];
  if (contract.workProduct?.classificationBasis === 'unresolved') reasonCodes.push('classification-unresolved');
  if (!options.approvalReady) reasonCodes.push('runtime-approval-not-ready');
  if (!semanticVerified) reasonCodes.push('semantic-runtime-evidence-not-verified');
  if (contract.workProduct?.maturity === 'production' && contract.workProduct?.dataMode !== 'live') {
    reasonCodes.push('production-claim-requires-live-data-mode');
  }
  if (!compatible) reasonCodes.push('requested-claim-exceeds-current-evidence');
  return {
    schemaVersion: 1,
    mode: 'classified',
    requested,
    classificationMaximum,
    evidenceMaximum,
    maximum,
    compatible,
    reasonCodes: unique(reasonCodes),
  };
}

export function validateRequestedUiClaim(claimCeiling) {
  if (!claimCeiling || claimCeiling.compatible !== false) return [];
  return [blocker(
    'ui_completion_claim_exceeds_evidence',
    `Requested UI completion claim ${claimCeiling.requested} exceeds the current supported ceiling ${claimCeiling.maximum}.`,
    {
      requestedClaim: claimCeiling.requested,
      claimCeiling: claimCeiling.maximum,
      reasonCodes: claimCeiling.reasonCodes,
    },
  )];
}

export function uiClassificationDigest(contract) {
  if (!isClassifiedUiContract(contract)) return '';
  return `sha256:${stableHash(stableJson({
    workProduct: semanticWorkProduct(contract.workProduct),
    surfacePolicies: (contract.surfacePolicies || []).map(semanticSurfacePolicy),
    completionClaim: contract.completionClaim,
  }))}`;
}

function normalizeWorkProduct(input, context) {
  const value = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const inferred = inferWorkProduct(context);
  return {
    kind: String(value.kind || inferred.kind),
    prototypeFocus: unique(value.prototypeFocus || inferred.prototypeFocus),
    maturity: String(value.maturity || inferred.maturity),
    exposure: String(value.exposure || inferred.exposure),
    dataMode: String(value.dataMode || inferred.dataMode),
    classificationBasis: String(value.classificationBasis || (input ? 'explicit' : inferred.classificationBasis)),
    revisionReason: String(value.revisionReason || '').trim(),
  };
}

function inferWorkProduct(context) {
  const text = `${context.objective || ''} ${context.primaryTask || ''}`.toLowerCase();
  const prototype = /\b(?:prototype|proof[ -]of[ -]concept|poc|spike|demo|mockup|wireframe)\b|原型|技术验证|概念验证|演示/.test(text);
  const technical = /\b(?:technical|implementation|feasibility|latency|throughput|integration)\b|技术|可行性|性能|接口/.test(text);
  return {
    kind: prototype ? 'prototype' : 'product_increment',
    prototypeFocus: prototype
      ? technical ? ['implementation'] : ['role', 'look_and_feel']
      : [],
    maturity: 'evaluable',
    exposure: 'internal',
    dataMode: 'fixture',
    classificationBasis: 'inferred',
  };
}

function normalizeSurfacePolicies(input, surfaceIds, graph, workProduct, userRole) {
  const provided = Array.isArray(input) ? input : [];
  const byId = new Map(provided.map((item) => [String(item?.surfaceId || '').trim(), item]));
  return unique(surfaceIds).map((surfaceId) => {
    const value = byId.get(surfaceId) || {};
    const graphNode = graph?.nodes?.find((node) => node.id === surfaceId) || {};
    const inferred = inferSurfacePolicy(userRole, graphNode);
    const technicalDetailPolicy = String(
      value.technicalDetailPolicy
      || graphNode.technicalDetailPolicy
      || inferred.technicalDetailPolicy,
    );
    return {
      surfaceId,
      lane: String(value.lane || graphNode.lane || inferred.lane),
      audiences: unique(value.audiences || graphNode.audiences || inferred.audiences),
      technicalDetailPolicy,
      exposure: String(value.exposure || graphNode.exposure || workProduct.exposure),
      dataMode: String(value.dataMode || graphNode.dataMode || workProduct.dataMode),
      visibleProductObjects: unique(value.visibleProductObjects || graphNode.visibleProductObjects),
      hiddenImplementationConcepts: unique(
        value.hiddenImplementationConcepts
        || graphNode.hiddenImplementationConcepts
        || (technicalDetailPolicy === 'primary' ? [] : DEFAULT_HIDDEN_IMPLEMENTATION_CONCEPTS),
      ),
      classificationBasis: String(
        value.classificationBasis
        || graphNode.classificationBasis
        || (byId.has(surfaceId) ? 'explicit' : graphNode.lane ? 'inherited' : 'inferred'),
      ),
      revisionReason: String(value.revisionReason || '').trim(),
    };
  }).sort((left, right) => left.surfaceId.localeCompare(right.surfaceId));
}

function inferSurfacePolicy(userRole, graphNode) {
  const text = `${userRole || ''} ${graphNode.label || ''} ${graphNode.route || ''}`.toLowerCase();
  if (/\b(?:support|customer service|helpdesk)\b|客服|支持人员/.test(text)) {
    return { lane: 'support', audiences: ['support_agent'], technicalDetailPolicy: 'progressive_disclosure' };
  }
  if (/\b(?:operator|operations|moderator|reviewer|admin)\b|运营|审核|管理员/.test(text)) {
    return { lane: 'operations', audiences: ['operator'], technicalDetailPolicy: 'progressive_disclosure' };
  }
  if (/\b(?:developer|engineer|programmer)\b|开发者|工程师/.test(text)) {
    return { lane: 'developer_tooling', audiences: ['developer'], technicalDetailPolicy: 'primary' };
  }
  if (/\b(?:consumer|personal|individual)\b|消费者|个人用户/.test(text)) {
    return { lane: 'product', audiences: ['consumer'], technicalDetailPolicy: 'hidden' };
  }
  return { lane: 'product', audiences: ['business_user'], technicalDetailPolicy: 'hidden' };
}

function normalizeCompletionClaim(input, workProduct) {
  const value = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  return {
    requested: String(value.requested || classificationClaimMaximum(workProduct)).trim(),
    rationale: String(value.rationale || '').trim(),
  };
}

function validateWorkProduct(workProduct) {
  if (!workProduct || typeof workProduct !== 'object') {
    return [blocker('ui_work_product_missing', 'Classified UI tasks require workProduct classification.')];
  }
  const errors = [];
  enumField(errors, workProduct, 'kind', UI_WORK_PRODUCT_KINDS, 'ui_work_product_kind_invalid');
  enumField(errors, workProduct, 'maturity', UI_MATURITY_LEVELS, 'ui_work_product_maturity_invalid');
  enumField(errors, workProduct, 'exposure', UI_EXPOSURE_LEVELS, 'ui_work_product_exposure_invalid');
  enumField(errors, workProduct, 'dataMode', UI_DATA_MODES, 'ui_work_product_data_mode_invalid');
  enumField(errors, workProduct, 'classificationBasis', UI_CLASSIFICATION_BASES, 'ui_work_product_basis_invalid');
  const invalidFocus = (workProduct.prototypeFocus || []).filter((item) => !UI_PROTOTYPE_FOCI.includes(item));
  if (invalidFocus.length) {
    errors.push(blocker('ui_prototype_focus_invalid', 'prototypeFocus contains unsupported values.', { values: invalidFocus }));
  }
  if (workProduct.kind === 'prototype' && !(workProduct.prototypeFocus || []).length) {
    errors.push(blocker(
      'ui_prototype_focus_missing',
      'A prototype must state whether it validates role, look_and_feel, implementation, or a combination.',
    ));
  }
  if (workProduct.kind === 'product_increment' && (workProduct.prototypeFocus || []).length) {
    errors.push(blocker('ui_product_increment_has_prototype_focus', 'A product increment cannot retain prototypeFocus values.'));
  }
  if (workProduct.kind === 'prototype' && ['release_candidate', 'production'].includes(workProduct.maturity)) {
    errors.push(blocker('ui_prototype_maturity_overstated', 'A prototype cannot classify itself as release_candidate or production.'));
  }
  return errors;
}

function validateSurfacePolicies(policies, graph, surfaceIds, workProduct) {
  const errors = [];
  const validSurfaceIds = new Set(graph?.nodes?.map(({ id }) => id) || []);
  const requiredSurfaceIds = new Set(surfaceIds || []);
  const seen = new Set();
  for (const policy of policies || []) {
    if (!policy.surfaceId || seen.has(policy.surfaceId)) {
      errors.push(blocker('ui_surface_policy_identity_invalid', 'Surface policies require unique non-empty surfaceId values.'));
      continue;
    }
    seen.add(policy.surfaceId);
    if (!validSurfaceIds.has(policy.surfaceId) || !requiredSurfaceIds.has(policy.surfaceId)) {
      errors.push(blocker(
        'ui_surface_policy_scope_invalid',
        `Surface policy ${policy.surfaceId} must reference a current affected surface.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
    enumField(errors, policy, 'lane', UI_SURFACE_LANES, 'ui_surface_lane_invalid');
    enumField(errors, policy, 'technicalDetailPolicy', UI_TECHNICAL_DETAIL_POLICIES, 'ui_surface_technical_policy_invalid');
    enumField(errors, policy, 'exposure', UI_EXPOSURE_LEVELS, 'ui_surface_exposure_invalid');
    enumField(errors, policy, 'dataMode', UI_DATA_MODES, 'ui_surface_data_mode_invalid');
    enumField(errors, policy, 'classificationBasis', UI_CLASSIFICATION_BASES, 'ui_surface_basis_invalid');
    if (!(policy.audiences || []).length
      || policy.audiences.some((item) => !UI_SURFACE_AUDIENCES.includes(item))) {
      errors.push(blocker(
        'ui_surface_audience_invalid',
        `Surface ${policy.surfaceId} requires supported audiences.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
    if (policy.technicalDetailPolicy === 'primary'
      && !policy.audiences.some((item) => ['developer', 'operator', 'support_agent'].includes(item))) {
      errors.push(blocker(
        'ui_primary_technical_detail_without_audience',
        `Surface ${policy.surfaceId} cannot make technical detail primary for an ordinary consumer/business-user audience.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
    if (policy.dataMode !== workProduct?.dataMode) {
      errors.push(blocker(
        'ui_surface_data_mode_conflicts_with_work_product',
        `Surface ${policy.surfaceId} dataMode must match the current work-product evidence boundary.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
  }
  for (const surfaceId of requiredSurfaceIds) {
    if (!seen.has(surfaceId)) {
      errors.push(blocker(
        'ui_surface_policy_missing',
        `Classified UI task requires a surface policy for ${surfaceId}.`,
        { surfaceIds: [surfaceId] },
      ));
    }
  }
  return errors;
}

function validateCompletionClaim(completionClaim, workProduct) {
  const requested = String(completionClaim?.requested || '').trim();
  if (!UI_COMPLETION_CLAIMS.includes(requested)) {
    return [blocker('ui_completion_claim_invalid', 'completionClaim.requested is unsupported.', { requestedClaim: requested })];
  }
  const maximum = classificationClaimMaximum(workProduct);
  if (!claimCompatible(requested, maximum, workProduct)) {
    return [blocker(
      'ui_completion_claim_conflicts_with_classification',
      `Requested UI completion claim ${requested} exceeds or conflicts with classification ceiling ${maximum}.`,
      { requestedClaim: requested, classificationCeiling: maximum },
    )];
  }
  return [];
}

function classificationClaimMaximum(workProduct) {
  if (!workProduct || workProduct.classificationBasis === 'unresolved') return 'implementation_progress';
  if (workProduct.kind === 'prototype') {
    if (workProduct.maturity === 'exploratory') return 'implementation_progress';
    const focus = new Set(workProduct.prototypeFocus || []);
    return focus.size === 1 && focus.has('implementation')
      ? 'technical_prototype_validated'
      : 'product_prototype_evaluable';
  }
  if (workProduct.maturity === 'exploratory') return 'affected_surface_implemented';
  if (workProduct.maturity === 'evaluable') return 'affected_surface_runtime_verified';
  if (workProduct.maturity === 'release_candidate') return 'release_candidate_surface_verified';
  if (workProduct.maturity === 'production') {
    return workProduct.dataMode === 'live'
      ? 'production_surface_verified'
      : 'release_candidate_surface_verified';
  }
  return 'implementation_progress';
}

function evidenceClaimMaximum(workProduct) {
  return classificationClaimMaximum(workProduct);
}

function claimCompatible(requested, maximum, workProduct) {
  if (!CLAIM_RANK.has(requested) || !CLAIM_RANK.has(maximum)) return false;
  if (CLAIM_RANK.get(requested) > CLAIM_RANK.get(maximum)) return false;
  if (requested === 'technical_prototype_validated') {
    return workProduct?.kind === 'prototype'
      && (workProduct.prototypeFocus || []).includes('implementation');
  }
  if (requested === 'product_prototype_evaluable') {
    return workProduct?.kind === 'prototype'
      && (workProduct.prototypeFocus || []).some((focus) => ['role', 'look_and_feel'].includes(focus));
  }
  if (requested.startsWith('affected_')
    || requested.startsWith('release_')
    || requested.startsWith('production_')) {
    return workProduct?.kind === 'product_increment';
  }
  return true;
}

function lowerClaim(left, right) {
  return CLAIM_RANK.get(left) <= CLAIM_RANK.get(right) ? left : right;
}

function semanticCoverageVerified(contract, evidence) {
  if (!evidence || !Array.isArray(evidence.semanticChecks)) return false;
  const expected = new Set((contract.surfacePolicies || []).map(({ surfaceId }) => surfaceId));
  const passed = new Set(evidence.semanticChecks
    .filter(({ result }) => result === 'pass')
    .map(({ surfaceId }) => surfaceId));
  return expected.size > 0 && [...expected].every((surfaceId) => passed.has(surfaceId));
}

function requiresDeveloperIsolation(policy) {
  return policy.lane === 'developer_tooling'
    && ['local_only', 'internal'].includes(policy.exposure);
}

function observationEvidenceRefs(observation) {
  return [
    observation.evidence,
    observation.currentEvidence,
    observation.diffEvidence,
    observation.verdictEvidence,
  ].filter(Boolean);
}

function semanticWorkProduct(workProduct) {
  return {
    kind: workProduct?.kind || '',
    prototypeFocus: unique(workProduct?.prototypeFocus),
    maturity: workProduct?.maturity || '',
    exposure: workProduct?.exposure || '',
    dataMode: workProduct?.dataMode || '',
    classificationBasis: workProduct?.classificationBasis || '',
  };
}

function semanticSurfacePolicy(policy) {
  return {
    surfaceId: policy?.surfaceId || '',
    lane: policy?.lane || '',
    audiences: unique(policy?.audiences),
    technicalDetailPolicy: policy?.technicalDetailPolicy || '',
    exposure: policy?.exposure || '',
    dataMode: policy?.dataMode || '',
    visibleProductObjects: unique(policy?.visibleProductObjects),
    hiddenImplementationConcepts: unique(policy?.hiddenImplementationConcepts),
    classificationBasis: policy?.classificationBasis || '',
  };
}

function enumField(errors, value, field, allowed, code) {
  if (!allowed.includes(value?.[field])) {
    errors.push(blocker(code, `${field} must be one of: ${allowed.join(', ')}.`, { field, value: value?.[field] }));
  }
}

function unique(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(String).map((item) => item.trim()).filter(Boolean))].sort();
}

function blocker(code, message, extra = {}) {
  return {
    code,
    level: 'blocker',
    protectedClaim: 'current UI task completion',
    message,
    ...extra,
  };
}

function dedupe(errors) {
  return [...new Map(errors.map((item) => [
    `${item.code}\0${stableJson(item.surfaceIds || [])}\0${item.message}`,
    item,
  ])).values()].sort((left, right) => left.code.localeCompare(right.code));
}
