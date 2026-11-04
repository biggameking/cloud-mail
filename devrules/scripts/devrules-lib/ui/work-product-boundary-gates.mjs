import { validateUiEvidenceShape } from './evidence-shape.mjs';
import { validateUiTaskContractShape } from './task-contract-shape.mjs';
import {
  readJsonIfExists,
  readUiReport,
  resolveSafeRepoPath,
  stableJson,
} from './support.mjs';
import {
  hasUiClassificationInput,
  isClassifiedUiContract,
  uiClassificationDigest,
  validateUiClassification,
} from './work-product.mjs';

import { validateUiFinalEvidenceBoundary } from './work-product-final-evidence.mjs';

const CLASSIFICATION_FIELDS = ['workProduct', 'surfacePolicies', 'completionClaim'];
const WORK_PRODUCT_FIELDS = [
  'kind',
  'prototypeFocus',
  'maturity',
  'exposure',
  'dataMode',
  'classificationBasis',
];
const SURFACE_POLICY_FIELDS = [
  'surfaceId',
  'lane',
  'audiences',
  'technicalDetailPolicy',
  'exposure',
  'dataMode',
  'visibleProductObjects',
  'hiddenImplementationConcepts',
  'classificationBasis',
];
const RUNTIME_IDENTITY_FIELDS = [
  'target',
  'sourceRevision',
  'artifactIdentity',
  'processIdentity',
  'instanceIdentity',
  'launchState',
  'captureSource',
  'staleInstanceCheck',
  'restartCheck',
];

const TECHNICAL_ONLY_TASK = /\b(?:proof[ -]of[ -]concept|poc|spike|technical validation|technical prototype|feasibility|benchmark|latency|throughput|load test|integration test|architecture proof)\b|技术原型|技术验证|概念验证|可行性|性能测试|压测|接口联调|架构验证/i;
const USER_OUTCOME_TASK = /\b(?:user|customer|consumer|operator|workflow|journey|onboarding|checkout|screen|page|surface|interface|product increment|release|ship|launch)\b|用户|客户|消费者|运营人员|用户流程|用户旅程|页面|界面|产品增量|发布|上线|交付/i;

export async function preflightUiContractInputBoundary(repoPath, graph, options = {}) {
  if (!options.input) return { input: null, errors: [] };
  const inputPath = await resolveSafeRepoPath(
    repoPath,
    String(options.input),
    'ui task-contract input',
  );
  const input = await readJsonIfExists(inputPath);
  if (!input) return { input: null, errors: [] };
  return {
    input,
    errors: validateUiContractInputBoundary(input, graph),
  };
}

export async function preflightUiActivationBoundary(repoPath, config, graph) {
  const contract = await readUiReport(repoPath, config.taskContractReport);
  return {
    contract,
    errors: validateUiClassificationBoundary(contract, graph),
  };
}

export async function preflightUiEvidenceInputBoundary(repoPath, config, graph, options = {}) {
  const contract = await readUiReport(repoPath, config.taskContractReport);
  const errors = validateUiClassificationBoundary(contract, graph);
  if (!options.input) return { contract, input: null, errors };
  const inputPath = await resolveSafeRepoPath(
    repoPath,
    String(options.input),
    'ui evidence input',
  );
  const input = await readJsonIfExists(inputPath);
  if (!input) return { contract, input: null, errors };
  if (!errors.length) errors.push(...preflightSemanticEvidence(input, contract, { input: true }));
  return { contract, input, errors: dedupe(errors) };
}

export async function preflightUiApprovalBoundary(repoPath, config, graph) {
  const [contract, evidence] = await Promise.all([
    readUiReport(repoPath, config.taskContractReport),
    readUiReport(repoPath, config.runtimeEvidenceReport),
  ]);
  const errors = validateUiClassificationBoundary(contract, graph);
  if (!errors.length) errors.push(...preflightSemanticEvidence(evidence, contract));
  return { contract, evidence, errors: dedupe(errors) };
}

function preflightSemanticEvidence(evidence, contract, options = {}) {
  // Reject unsafe supplied types first. Missing normalized collections may still
  // receive useful diagnostics from the defensive final-proof boundary.
  if (evidence != null) {
    const shapeErrors = validateUiEvidenceShape(evidence, { input: true });
    if (shapeErrors.length) return shapeErrors;
  }
  const errors = [
    ...(evidence != null && !options.input ? validateUiEvidenceShape(evidence) : []),
    ...validateUiFinalEvidenceBoundary(evidence, contract),
  ];
  return errors.length ? errors : validateSemanticEvidenceBoundary(evidence, contract);
}

export async function preflightUiRuntimeAuditBoundary(repoPath, config, graph) {
  return preflightUiApprovalBoundary(repoPath, config, graph);
}

export function validateUiContractInputBoundary(input, graph) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return [blocker(
      'ui_contract_input_invalid',
      'UI task-contract input must be an object.',
    )];
  }
  const baseShapeErrors = validateUiTaskContractShape(input, { input: true });
  if (baseShapeErrors.length) return baseShapeErrors;
  if (!hasUiClassificationInput(input)) return [];

  const errors = [];
  if (input.schemaVersion !== 1) {
    errors.push(blocker(
      'unsupported_ui_task_contract_input_schema',
      'Classified UI task input currently supports schemaVersion 1 only; do not silently normalize another schema.',
      { schemaVersion: input.schemaVersion },
    ));
  }

  const missingClassificationFields = CLASSIFICATION_FIELDS.filter(
    (field) => !Object.prototype.hasOwnProperty.call(input, field),
  );
  if (missingClassificationFields.length) {
    errors.push(blocker(
      'ui_classification_input_incomplete',
      'Classified UI task input must provide workProduct, surfacePolicies, and completionClaim together.',
      { fields: missingClassificationFields },
    ));
  }

  if (!input.workProduct || typeof input.workProduct !== 'object' || Array.isArray(input.workProduct)) {
    errors.push(blocker(
      'ui_work_product_input_invalid',
      'Classified UI task input requires a workProduct object.',
    ));
  } else {
    const missingWorkProductFields = WORK_PRODUCT_FIELDS.filter(
      (field) => !Object.prototype.hasOwnProperty.call(input.workProduct, field),
    );
    if (missingWorkProductFields.length) {
      errors.push(blocker(
        'ui_work_product_input_incomplete',
        'workProduct must explicitly state kind, prototype focus, maturity, exposure, data mode, and classification basis.',
        { fields: missingWorkProductFields },
      ));
    }
    if (!Array.isArray(input.workProduct.prototypeFocus)) {
      errors.push(blocker(
        'ui_work_product_focus_input_invalid',
        'workProduct.prototypeFocus must be an array, including an empty array for a product increment.',
      ));
    }
  }
  if (!input.completionClaim || typeof input.completionClaim !== 'object' || Array.isArray(input.completionClaim)) {
    errors.push(blocker(
      'ui_completion_claim_input_invalid',
      'Classified UI task input requires a completionClaim object.',
    ));
  } else if (!Object.prototype.hasOwnProperty.call(input.completionClaim, 'requested')) {
    errors.push(blocker(
      'ui_completion_claim_input_incomplete',
      'completionClaim must explicitly state the requested completion level.',
      { fields: ['requested'] },
    ));
  }
  if (!Array.isArray(input.surfacePolicies)) {
    errors.push(blocker(
      'ui_surface_policy_input_invalid',
      'Classified UI task input requires a surfacePolicies array.',
    ));
    return dedupe(errors);
  }

  const rawScopeIds = Array.isArray(input.scope?.surfaceIds)
    ? input.scope.surfaceIds.map((item) => String(item).trim()).filter(Boolean)
    : [];
  const duplicateScopeIds = duplicates(rawScopeIds);
  if (duplicateScopeIds.length) {
    errors.push(blocker(
      'ui_contract_scope_surface_duplicate',
      'UI task scope contains duplicate surface IDs.',
      { surfaceIds: duplicateScopeIds },
    ));
  }
  const scopeIds = unique(rawScopeIds);
  if (!scopeIds.length) return dedupe(errors);

  const graphIds = new Set((graph?.nodes || []).map(({ id }) => id));
  const policyIds = [];
  for (const [index, policy] of input.surfacePolicies.entries()) {
    if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
      errors.push(blocker(
        'ui_surface_policy_entry_invalid',
        `surfacePolicies[${index}] must be an object.`,
      ));
      continue;
    }
    const missingPolicyFields = SURFACE_POLICY_FIELDS.filter(
      (field) => !Object.prototype.hasOwnProperty.call(policy, field),
    );
    if (missingPolicyFields.length) {
      errors.push(blocker(
        'ui_surface_policy_input_incomplete',
        `surfacePolicies[${index}] must explicitly state lane, audience, technical-detail policy, exposure, data mode, visible product objects, hidden implementation concepts, and classification basis.`,
        { fields: missingPolicyFields },
      ));
    }
    for (const field of ['audiences', 'visibleProductObjects', 'hiddenImplementationConcepts']) {
      if (!Array.isArray(policy[field])) {
        errors.push(blocker(
          'ui_surface_policy_array_input_invalid',
          `surfacePolicies[${index}].${field} must be an array.`,
          { fields: [field] },
        ));
      }
    }

    const surfaceId = String(policy.surfaceId || '').trim();
    if (!surfaceId) {
      errors.push(blocker(
        'ui_surface_policy_identity_invalid',
        `surfacePolicies[${index}] requires a non-empty surfaceId.`,
      ));
      continue;
    }
    policyIds.push(surfaceId);
    if (!scopeIds.includes(surfaceId)) {
      errors.push(blocker(
        'ui_surface_policy_outside_scope',
        `Surface policy ${surfaceId} is outside the current task scope and would otherwise be silently discarded.`,
        { surfaceIds: [surfaceId] },
      ));
    }
    if (graphIds.size && !graphIds.has(surfaceId)) {
      errors.push(blocker(
        'ui_surface_policy_unknown_surface',
        `Surface policy ${surfaceId} does not reference a current product surface.`,
        { surfaceIds: [surfaceId] },
      ));
    }
  }

  const duplicatePolicyIds = duplicates(policyIds);
  if (duplicatePolicyIds.length) {
    errors.push(blocker(
      'ui_surface_policy_duplicate',
      'Classified UI task input must define exactly one surface policy per affected surface.',
      { surfaceIds: duplicatePolicyIds },
    ));
  }
  const policyIdSet = new Set(policyIds);
  const missingPolicyIds = scopeIds.filter((surfaceId) => !policyIdSet.has(surfaceId));
  if (missingPolicyIds.length) {
    errors.push(blocker(
      'ui_surface_policy_input_missing',
      'Classified UI task input must explicitly classify every affected surface before implementation.',
      { surfaceIds: missingPolicyIds },
    ));
  }

  return dedupe(errors);
}

export function validateUiClassificationBoundary(contract, graph) {
  if (!contract) return [];
  const baseShapeErrors = validateUiTaskContractShape(contract);
  if (baseShapeErrors.length) return baseShapeErrors;
  if (!isClassifiedUiContract(contract)) return [];

  const shapeErrors = validateUiContractInputBoundary(contract, graph);
  if (shapeErrors.length) return shapeErrors;
  const errors = [];
  if (contract.classificationSchemaVersion !== 1
    || contract.classificationEnforcement !== 'enforced') {
    errors.push(blocker(
      'ui_classification_extension_invalid',
      'Classified UI tasks require classificationSchemaVersion 1 and enforced classification.',
    ));
  }

  errors.push(...validateUiClassification(
    contract,
    graph,
    { surfaceIds: contract.scope?.surfaceIds || [] },
  ));

  const currentDigest = uiClassificationDigest(contract);
  if (!currentDigest || contract.classificationDigest !== currentDigest) {
    errors.push(blocker(
      'stale_ui_classification_digest',
      'UI work-product or surface classification changed after compilation.',
    ));
  }

  const taskText = `${contract.objective || ''} ${contract.primaryTask || ''}`;
  if (contract.workProduct?.classificationBasis === 'inferred'
    && contract.workProduct?.kind === 'product_increment'
    && TECHNICAL_ONLY_TASK.test(taskText)
    && !USER_OUTCOME_TASK.test(taskText)) {
    errors.push(blocker(
      'ui_inferred_technical_task_requires_explicit_classification',
      'A technically framed task cannot be inferred as a product increment without an explicit work-product decision.',
    ));
  }

  for (const policy of contract.surfacePolicies || []) {
    if (policy.classificationBasis === 'inferred'
      && policy.lane === 'developer_tooling') {
      errors.push(blocker(
        'ui_inferred_developer_tooling_requires_explicit_policy',
        `Surface ${policy.surfaceId} cannot become internal developer tooling solely from developer-oriented wording; classify the product lane and exposure explicitly.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
    if (policy.lane === 'developer_tooling'
      && !['local_only', 'internal'].includes(policy.exposure)) {
      errors.push(blocker(
        'ui_developer_tooling_exposure_invalid',
        `Surface ${policy.surfaceId} is externally reachable and must be classified as a developer-facing product rather than internal developer tooling.`,
        { surfaceIds: [policy.surfaceId] },
      ));
    }
  }

  return dedupe(errors);
}

export function validateSemanticEvidenceBoundary(evidence, contract) {
  if (!evidence || !isClassifiedUiContract(contract)) return [];

  const errors = [];
  const observations = Array.isArray(evidence.observations) ? evidence.observations : [];
  const passingSemantic = observations.filter(
    ({ dimension, result }) => dimension === 'semantic' && result === 'pass',
  );

  if (passingSemantic.length) {
    const missingRuntimeFields = RUNTIME_IDENTITY_FIELDS.filter(
      (field) => !String(evidence.runtime?.[field] || '').trim(),
    );
    if (missingRuntimeFields.length) {
      errors.push(blocker(
        'semantic_runtime_identity_incomplete',
        'Passing semantic UI evidence must identify the actual target, revision, artifact, process, instance, capture source, stale-instance check, and restart result.',
        { fields: missingRuntimeFields },
      ));
    }
  }

  const surfacesByEvidenceRef = new Map();
  const observationScopesByEvidenceRef = new Map();
  for (const observation of passingSemantic) {
    const surfaceIds = unique((observation.surfaceIds || []).map(String));
    const scopeFingerprint = stableJson(surfaceIds);
    for (const reference of observationEvidenceRefs(observation)) {
      const covered = surfacesByEvidenceRef.get(reference) || new Set();
      for (const surfaceId of surfaceIds) covered.add(surfaceId);
      surfacesByEvidenceRef.set(reference, covered);
      const scopes = observationScopesByEvidenceRef.get(reference) || new Set();
      scopes.add(scopeFingerprint);
      observationScopesByEvidenceRef.set(reference, scopes);
    }
  }
  for (const [reference, scopes] of observationScopesByEvidenceRef) {
    if (scopes.size <= 1) continue;
    errors.push(blocker(
      'ui_semantic_evidence_reused_across_surfaces',
      `Semantic evidence ${reference} is attached to conflicting surface scopes; use one observation that explicitly names every surface covered by the artifact.`,
      {
        evidenceRefs: [reference],
        surfaceIds: [...(surfacesByEvidenceRef.get(reference) || [])].sort(),
      },
    ));
  }

  const declaredSurfaceIds = new Set(
    (contract.surfacePolicies || []).map(({ surfaceId }) => surfaceId),
  );
  for (const check of evidence.semanticChecks || []) {
    const surfaceId = String(check?.surfaceId || '').trim();
    if (!surfaceId || !declaredSurfaceIds.has(surfaceId)) continue;
    for (const reference of unique((check.evidenceRefs || []).map(String))) {
      const covered = surfacesByEvidenceRef.get(reference);
      if (!covered || (!covered.has(surfaceId) && !covered.has('*'))) {
        errors.push(blocker(
          'ui_semantic_evidence_surface_mismatch',
          `Semantic evidence ${reference} does not come from a passing semantic observation covering ${surfaceId}.`,
          { surfaceIds: [surfaceId], evidenceRefs: [reference] },
        ));
      }
    }
  }

  return dedupe(errors);
}

function observationEvidenceRefs(observation) {
  return unique([
    observation.evidence,
    observation.referenceEvidence,
    observation.currentEvidence,
    observation.diffEvidence,
    observation.verdictEvidence,
  ].filter(Boolean).map(String));
}

function duplicates(values) {
  const seen = new Set();
  const duplicated = new Set();
  for (const value of values) {
    if (seen.has(value)) duplicated.add(value);
    seen.add(value);
  }
  return [...duplicated].sort();
}

function unique(values) {
  return [...new Set((values || []).filter(Boolean))].sort();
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
  return [...new Map((errors || []).map((item) => [
    [
      item.code,
      stableJson(item.surfaceIds || []),
      stableJson(item.fields || []),
      stableJson(item.evidenceRefs || []),
      item.message,
    ].join('\0'),
    item,
  ])).values()].sort((left, right) => left.code.localeCompare(right.code));
}
