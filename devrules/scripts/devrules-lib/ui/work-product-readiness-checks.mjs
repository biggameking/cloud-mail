import { isClassifiedBoundary, resolvedText, resolvedStrings, nonEmptyStrings, blocker, dedupe } from './work-product-readiness-support.mjs';
const HIGH_MATURITY = new Set(['release_candidate', 'production']);
const PRODUCT_INTENT_LANES = new Set(['product', 'operations', 'support', 'marketing']);
const AUTHORITATIVE_CLASSIFICATION_BASES = new Set(['explicit', 'inherited']);
const STRUCTURED_EVIDENCE = /\.(?:json|jsonl|ndjson|txt|log|md|csv|xml|ya?ml)$/i;
const NON_SEMANTIC_MEDIA = /\.(?:png|jpe?g|webp|avif|gif|mp4|mov|webm|m4v)$/i;
const TECHNICAL_ONLY_TASK = /\b(?:proof[ -]of[ -]concept|poc|spike|technical validation|technical prototype|feasibility|benchmark|latency|throughput|load test|integration test|architecture proof|database migration|api integration)\b|技术原型|技术验证|概念验证|可行性|性能测试|压测|接口联调|架构验证|数据库迁移/i;
const MEANINGFUL_USER_OUTCOME = /(?:\b(?:user|customer|consumer|operator|creator|reader|player|buyer|seller|member)\b.{0,100}\b(?:complete|create|submit|buy|sell|manage|review|resolve|recover|discover|compare|decide|understand|track|monitor|configure|onboard|checkout|publish|share|edit|search|navigate|finish)\b)|(?:用户|客户|消费者|运营人员|创作者|读者|玩家|买家|卖家|成员).{0,40}(?:完成|创建|提交|购买|出售|管理|审核|解决|恢复|发现|比较|决策|理解|跟踪|监控|配置|注册|结算|发布|分享|编辑|搜索|导航)/i;

const BASIS = Object.freeze({
  renderedSemantics: 'rendered_product_semantics',
  nonLiveDisclosed: 'non_live_data_disclosed',
  nonLiveNotRendered: 'non_live_data_not_rendered',
  liveReadback: 'live_data_source_readback',
  liveNotRendered: 'live_data_not_rendered',
  recoveryNotApplicable: 'recovery_not_applicable',
  targetBudgetPass: 'target_budget_pass',
});

const TECHNICAL_CONCEPT_ALIASES = Object.freeze({
  'api-route': [/\bapi\b/i, /endpoint/i, /api[- _]?route/i, /route handler/i, /https?\s+(?:method|path)/i, /\b(?:get|post|put|patch|delete)\s+\//i],
  'database-identifier': [/database/i, /\btable\b/i, /\bcolumn\b/i, /schema/i, /tenant[_ -]?id/i, /record[_ -]?id/i],
  'deployment-environment': [/deploy/i, /deployment environment/i, /release environment/i, /staging/i, /production cluster/i, /build number/i],
  'internal-error': [/stack trace/i, /exception/i, /internal error/i, /error object/i],
  'internal-model-or-provider': [/model provider/i, /provider name/i, /embedding model/i, /internal model/i],
  'job-or-queue-name': [/\bqueue\b/i, /job name/i, /job id/i, /worker id/i, /internal task id/i],
  'raw-log-or-stack-trace': [/raw log/i, /server log/i, /debug log/i, /stack trace/i, /stderr/i, /stdout/i],
  'secret-or-credential': [/secret/i, /credential/i, /api key/i, /access token/i],
});

export function validateUiReadinessContract(contract, graph = null) {
  if (!isClassifiedBoundary(contract)) return [];
  const errors = [];
  const workProduct = contract.workProduct || {};
  const policies = Array.isArray(contract.surfacePolicies) ? contract.surfacePolicies : [];
  const requiresProductIntent = workProduct.kind === 'product_increment'
    || (workProduct.prototypeFocus || []).some((focus) => ['role', 'look_and_feel'].includes(focus));

  if (requiresProductIntent) {
    if (!resolvedText(contract.objective)) {
      errors.push(blocker(
        'ui_user_visible_outcome_missing',
        'Product-facing UI work must state the concrete user-visible outcome before implementation.',
      ));
    }
    if (!resolvedText(contract.userRole)) {
      errors.push(blocker(
        'ui_target_user_missing',
        'Product-facing UI work must identify the target user or operator before implementation.',
      ));
    }
    if (!resolvedText(contract.primaryTask)) {
      errors.push(blocker(
        'ui_primary_user_task_missing',
        "Product-facing UI work must state the target user's primary task before implementation.",
      ));
    }
    const architecture = contract.informationArchitecture || {};
    if (!resolvedText(architecture.purpose)) {
      errors.push(blocker(
        'ui_product_purpose_missing',
        'Product-facing UI work must state why the affected surface exists before implementation.',
      ));
    }
    if (!resolvedStrings(architecture.hierarchy).length) {
      errors.push(blocker(
        'ui_information_hierarchy_missing',
        'Product-facing UI work must define the user-visible information hierarchy before implementation.',
      ));
    }
    if (!resolvedStrings(architecture.primaryActions).length) {
      errors.push(blocker(
        'ui_primary_action_missing',
        'Product-facing UI work must define at least one primary user action before implementation.',
      ));
    }
  }

  const taskText = `${contract.objective || ''} ${contract.primaryTask || ''}`;
  if (workProduct.classificationBasis === 'inferred'
    && workProduct.kind === 'product_increment'
    && TECHNICAL_ONLY_TASK.test(taskText)
    && !MEANINGFUL_USER_OUTCOME.test(taskText)) {
    errors.push(blocker(
      'ui_technical_task_lacks_user_outcome',
      'A technically framed task cannot be treated as a product increment until a concrete user outcome is stated or the classification is made explicit.',
    ));
  }

  if (HIGH_MATURITY.has(workProduct.maturity)) {
    if (!AUTHORITATIVE_CLASSIFICATION_BASES.has(workProduct.classificationBasis)) {
      errors.push(blocker(
        'ui_high_maturity_requires_authoritative_classification',
        'Release-candidate and production UI maturity require explicit or inherited work-product classification.',
      ));
    }
    if (!resolvedText(contract.completionClaim?.rationale)) {
      errors.push(blocker(
        'ui_high_maturity_claim_rationale_missing',
        'Release-candidate and production UI claims require a concrete rationale tied to the current acceptance boundary.',
      ));
    }
  }

  const graphIds = new Set((graph?.nodes || []).map(({ id }) => id));
  for (const policy of policies) {
    const surfaceId = String(policy?.surfaceId || '').trim();
    if (HIGH_MATURITY.has(workProduct.maturity)
      && !AUTHORITATIVE_CLASSIFICATION_BASES.has(policy?.classificationBasis)) {
      errors.push(blocker(
        'ui_high_maturity_surface_requires_authoritative_policy',
        `Surface ${surfaceId || '<unknown>'} requires an explicit or inherited audience and technical-detail policy before a high-maturity claim.`,
        { surfaceIds: surfaceId ? [surfaceId] : [] },
      ));
    }
    if (requiresProductIntent && PRODUCT_INTENT_LANES.has(policy?.lane)
      && !resolvedStrings(policy?.visibleProductObjects).length) {
      errors.push(blocker(
        'ui_visible_product_objects_missing',
        `Surface ${surfaceId || '<unknown>'} must name the product objects the target user should see instead of inheriting backend objects by accident.`,
        { surfaceIds: surfaceId ? [surfaceId] : [] },
      ));
    }
    if (policy?.technicalDetailPolicy !== 'primary'
      && !resolvedStrings(policy?.hiddenImplementationConcepts).length) {
      errors.push(blocker(
        'ui_hidden_implementation_boundary_missing',
        `Surface ${surfaceId || '<unknown>'} must explicitly name implementation concepts that stay out of the ordinary user hierarchy.`,
        { surfaceIds: surfaceId ? [surfaceId] : [] },
      ));
    }
    if (surfaceId && graphIds.size && !graphIds.has(surfaceId)) {
      errors.push(blocker(
        'ui_readiness_unknown_surface',
        `Surface ${surfaceId} is not present in the current product-surface graph.`,
        { surfaceIds: [surfaceId] },
      ));
    }
  }

  return dedupe(errors);
}

export function validateUiReadinessEvidence(evidence, contract, options = {}) {
  if (!evidence || !isClassifiedBoundary(contract)) return [];
  const errors = [];
  const observations = Array.isArray(evidence.observations) ? evidence.observations : [];
  const semanticChecks = Array.isArray(evidence.semanticChecks) ? evidence.semanticChecks : [];
  const policies = Array.isArray(contract.surfacePolicies) ? contract.surfacePolicies : [];
  const requireCoverage = options.requireCoverage === true;
  const passingSemantic = observations.filter(({ dimension, result }) => (
    dimension === 'semantic' && result === 'pass'
  ));

  for (const [index, observation] of passingSemantic.entries()) {
    errors.push(...validateStructuredObservation(
      observation,
      index,
      'semantic_runtime_review',
      BASIS.renderedSemantics,
      'semantic',
    ));
  }

  const checksBySurface = new Map();
  for (const check of semanticChecks) {
    const surfaceId = String(check?.surfaceId || '').trim();
    if (surfaceId && !checksBySurface.has(surfaceId)) checksBySurface.set(surfaceId, check);
  }

  for (const policy of policies) {
    const surfaceId = String(policy?.surfaceId || '').trim();
    const check = checksBySurface.get(surfaceId);
    if (!check) continue;
    const linked = passingSemantic.filter((observation) => (
      coversSurface(observation, surfaceId)
      && referencesOverlap(observation, check.evidenceRefs || [])
    ));
    const tokens = new Set(linked.flatMap(basisTokens));

    const recoveryApplicable = check.recoveryPathApplicable !== false;
    if (!recoveryApplicable && check.recoveryPathObserved === true) {
      errors.push(blocker(
        'ui_recovery_path_evidence_contradiction',
        `Surface ${surfaceId} declares recovery as not applicable while also claiming an observed recovery path.`,
        { surfaceIds: [surfaceId] },
      ));
    }
    if (!recoveryApplicable) {
      if (!tokens.has(BASIS.recoveryNotApplicable) || !String(check.notes || '').trim()) {
        errors.push(blocker(
          'ui_recovery_path_unverified',
          `Surface ${surfaceId} declares recovery as not applicable but lacks recovery_not_applicable evidence and a concrete explanation.`,
          { surfaceIds: [surfaceId] },
        ));
      }
    } else if (check.recoveryPathObserved !== true) {
      errors.push(blocker(
        'ui_recovery_path_unverified',
        `Surface ${surfaceId} must show an applicable recovery path or explicitly classify recovery as not applicable.`,
        { surfaceIds: [surfaceId] },
      ));
    }

    if (policy.dataMode === 'live') {
      if (!tokens.has(BASIS.liveReadback) && !tokens.has(BASIS.liveNotRendered)) {
        errors.push(blocker(
          'ui_live_data_provenance_unverified',
          `Surface ${surfaceId} must bind visible live data to current source readback, or explicitly record that no live data is rendered.`,
          { surfaceIds: [surfaceId] },
        ));
      }
    } else if (!tokens.has(BASIS.nonLiveDisclosed) && !tokens.has(BASIS.nonLiveNotRendered)) {
      errors.push(blocker(
        'ui_non_live_data_disclosure_unverified',
        `Surface ${surfaceId} must show that ${policy.dataMode} data is disclosed as non-live, or explicitly record that no such data is rendered.`,
        { surfaceIds: [surfaceId] },
      ));
    }

    const visibleConcepts = nonEmptyStrings(check.visibleTechnicalConcepts);
    const hiddenConcepts = nonEmptyStrings(policy.hiddenImplementationConcepts);
    const forbiddenVisible = visibleConcepts.filter((concept) => (
      hiddenConcepts.some((hidden) => technicalConceptMatches(hidden, concept))
    ));
    if (forbiddenVisible.length) {
      errors.push(blocker(
        'ui_explicitly_hidden_technical_concept_visible',
        `Surface ${surfaceId} renders a technical concept that its own surface policy explicitly hides.`,
        { surfaceIds: [surfaceId], concepts: forbiddenVisible },
      ));
    }
  }

  if (requireCoverage && HIGH_MATURITY.has(contract.workProduct?.maturity)) {
    const passingPerformance = observations.filter(({ dimension, result }) => (
      dimension === 'performance' && result === 'pass'
    ));
    for (const policy of policies) {
      const surfaceId = String(policy?.surfaceId || '').trim();
      const matching = passingPerformance.filter((observation) => coversSurface(observation, surfaceId));
      if (!matching.length) {
        errors.push(blocker(
          'ui_high_maturity_performance_evidence_missing',
          `Surface ${surfaceId} requires current performance evidence before release-candidate or production UI approval.`,
          { surfaceIds: [surfaceId] },
        ));
        continue;
      }
      for (const [index, observation] of matching.entries()) {
        errors.push(...validateStructuredObservation(
          observation,
          index,
          'performance_run',
          BASIS.targetBudgetPass,
          'performance',
          surfaceId,
        ));
      }
    }
  }

  return dedupe(errors);
}

function validateStructuredObservation(observation, index, method, basisToken, dimension, surfaceId = '') {
  const errors = [];
  const label = surfaceId ? `${dimension} evidence for ${surfaceId}` : `${dimension} observation ${index}`;
  if (observation.method !== method) {
    errors.push(blocker(
      `ui_${dimension}_evidence_method_invalid`,
      `${label} must use ${method}; screenshots or generic commands cannot prove this dimension.`,
      surfaceId ? { surfaceIds: [surfaceId] } : {},
    ));
  }
  if (!String(observation.command || '').trim()) {
    errors.push(blocker(
      `ui_${dimension}_evidence_command_missing`,
      `${label} requires a repeatable command or bounded procedure.`,
      surfaceId ? { surfaceIds: [surfaceId] } : {},
    ));
  }
  const artifact = currentArtifact(observation);
  if (!artifact || NON_SEMANTIC_MEDIA.test(artifact) || !STRUCTURED_EVIDENCE.test(artifact)) {
    errors.push(blocker(
      `ui_${dimension}_structured_artifact_missing`,
      `${label} requires a current structured text/data artifact; an image or video may only supplement it.`,
      surfaceId ? { surfaceIds: [surfaceId] } : {},
    ));
  }
  if (!basisTokens(observation).includes(basisToken)) {
    errors.push(blocker(
      `ui_${dimension}_evidence_basis_incomplete`,
      `${label} must record the basis token ${basisToken}.`,
      surfaceId ? { surfaceIds: [surfaceId] } : {},
    ));
  }
  return errors;
}

function currentArtifact(observation) {
  return String(observation?.currentEvidence || observation?.evidence || '').trim();
}

function coversSurface(observation, surfaceId) {
  const surfaceIds = nonEmptyStrings(observation?.surfaceIds);
  return surfaceIds.includes('*') || surfaceIds.includes(surfaceId);
}

function referencesOverlap(observation, references) {
  const expected = new Set(nonEmptyStrings(references));
  if (!expected.size) return false;
  return observationReferences(observation).some((reference) => expected.has(reference));
}

function observationReferences(observation) {
  return nonEmptyStrings([
    observation?.evidence,
    observation?.currentEvidence,
    observation?.diffEvidence,
    observation?.verdictEvidence,
  ]);
}

function basisTokens(observation) {
  return String(observation?.basis || '')
    .toLowerCase()
    .split(/[^a-z0-9_-]+/)
    .filter(Boolean);
}

function technicalConceptMatches(hidden, visible) {
  const normalizedHidden = normalizeConcept(hidden);
  const normalizedVisible = normalizeConcept(visible);
  if (!normalizedHidden || !normalizedVisible) return false;
  if (normalizedHidden === normalizedVisible
    || normalizedVisible.includes(normalizedHidden)) return true;
  return (TECHNICAL_CONCEPT_ALIASES[normalizedHidden] || [])
    .some((pattern) => pattern.test(String(visible)));
}

function normalizeConcept(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[_\s/]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-');
}

