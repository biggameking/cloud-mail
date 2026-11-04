import { normalizeBaseTaskContract as normalizeTaskContract } from './task-contract-normalization.mjs';
import { validateUiTaskContractShape, validateUiActivationInputShape, blockedTaskContractResult } from './task-contract-shape.mjs';
import { validateUiContractInputBoundary } from './work-product-boundary-gates.mjs';
import { validateUiRefinement, validateRefinementContinuity, validateRefinementArtifacts } from './refinement.mjs';
import {
  UI_EVIDENCE_DIMENSIONS,
  readJsonIfExists,
  readUiReport,
  resolveSafeRepoPath,
  stableHash,
  stableJson,
  writeUiReport,
} from './support.mjs';
import { commandSkillsDispatchResolve } from '../skills-dispatch-command.mjs';
import { visualProductionDigest, validateVisualProduction, validateVisualProductionContinuity } from './visual-production.mjs';
import { validateVisualProductionArtifacts } from './visual-production-artifacts.mjs';
import { hasUiClassificationInput, isClassifiedUiContract, uiClassificationDigest, validateUiClassification, validateUiClassificationContinuity } from './work-product.mjs';

const CONSTRAINT_GROUPS = [
  'mustPreserve',
  'mustRemove',
  'mustAdd',
  'mustNot',
  'mustChange',
  'locked',
  'terminology',
  'productFacts',
];
const HARD_GROUPS = new Set(CONSTRAINT_GROUPS);
const CONFLICTING_GROUPS = [
  ['mustPreserve', 'mustRemove'],
  ['mustAdd', 'mustNot'],
  ['mustChange', 'locked'],
];
const CONSTRAINT_STATUSES = new Set(['active', 'resolved', 'superseded']);
const TARGET_MODES = new Set(['surface', 'component', 'content', 'asset', 'behavior', 'global']);
const FEEDBACK_DISPOSITIONS = new Set(['active', 'resolved', 'superseded', 'rejected']);
const INTERACTION_KINDS = new Set(['direct-control', 'navigation', 'native-presentation', 'anchored-overlay']);
const ANCHORED_INTERACTION_POSITIONS = new Set(['top', 'middle', 'bottom']);

export async function compileUiTaskContract(repoPath, config, snapshot, options = {}) {
  if (!options.input) throw new Error('ui contract requires --input <repository-relative-json>');
  const inputPath = await resolveSafeRepoPath(repoPath, String(options.input), 'ui task-contract input');
  const input = await readJsonIfExists(inputPath);
  if (!input) throw new Error(`UI task-contract input not found: ${inputPath}`);
  const inputErrors = validateUiTaskContractShape(input, { input: true });
  if (inputErrors.length) return blockedTaskContractResult('contract', repoPath, options, config.taskContractReport, inputErrors);
  const previous = await readUiReport(repoPath, config.taskContractReport);
  const contract = normalizeTaskContract(input, snapshot.graph);
  const errors = [
    ...validateVisualProduction(input, { required: true }),
    ...validateUiTaskContract(contract, snapshot.graph),
    ...validateTaskContractContinuity(previous, contract),
  ];
  contract.taskContractDigest = taskContractDigest(contract);
  const apply = options.apply === true;
  // A structurally valid unresolved interpretation must invalidate the previous
  // activation target, rather than leave an older accepted contract usable.
  const recordable = errors.every((error) => error.code === 'ui_contract_alignment_unresolved');
  if (apply && recordable) await writeUiReport(repoPath, config.taskContractReport, contract);
  return {
    ok: errors.length === 0,
    command: 'contract',
    mode: apply ? 'apply' : 'dry-run',
    repo: repoPath,
    taskContractReportPath: config.taskContractReport,
    taskContractDigest: contract.taskContractDigest,
    visualProductionDigest: visualProductionDigest(contract),
    activeHardConstraints: activeHardConstraintIds(contract),
    status: errors.length ? 'approval_blocked' : 'ready',
    errors,
    actions: [{
      action: !recordable ? 'blocked_by_contract_validation' : apply ? 'write' : 'would_write',
      path: config.taskContractReport,
    }],
    exitCode: errors.length ? 2 : 0,
  };
}

export async function activateUiTask(repoPath, config, snapshot, options = {}) {
  const contract = await readUiReport(repoPath, config.taskContractReport);
  const shapeErrors = contract ? validateUiTaskContractShape(contract) : [];
  if (shapeErrors.length) return blockedTaskContractResult('activate', repoPath, options, config.activationReport, shapeErrors);
  const errors = contract ? validateUiTaskContract(contract, snapshot.graph) : [blocker(
    'missing_ui_task_contract',
    'UI activation requires a current task contract before implementation.',
  )];
  errors.push(...validateStoredClassification(contract, snapshot.graph));
  errors.push(...await validateRefinementArtifacts(repoPath, contract));
  errors.push(...await validateVisualProductionArtifacts(repoPath, contract));
  if (contract && contract.taskContractDigest !== taskContractDigest(contract)) {
    errors.push(blocker('stale_ui_task_contract_digest', 'The UI task contract digest is stale or malformed.'));
  }
  if (!options.input) throw new Error('ui activate requires --input <repository-relative-json>');
  const inputPath = await resolveSafeRepoPath(repoPath, String(options.input), 'ui activation input');
  const input = await readJsonIfExists(inputPath);
  if (!input) throw new Error(`UI activation input not found: ${inputPath}`);
  const inputErrors = validateUiActivationInputShape(input);
  if (inputErrors.length) return blockedTaskContractResult('activate', repoPath, options, config.activationReport, inputErrors);

  let dispatch = null;
  try {
    dispatch = await commandSkillsDispatchResolve(
      { ...options, skill: 'ui-visual-quality', json: true },
      { output: () => {} },
    );
  } catch (error) {
    errors.push(blocker('ui_skill_dispatch_unavailable', error.message));
  }
  const usage = normalizeSkillUsage(input.skillUsage);
  if (!usage.readComplete) {
    errors.push(blocker('ui_skill_not_read', 'UI activation must record that the selected Skill instructions were read completely.'));
  }
  if (!usage.usedFor.length) {
    errors.push(blocker('ui_skill_usage_missing', 'UI activation must name how the selected Skill governs this task.'));
  }
  if (dispatch && usage.skillId !== dispatch.skillId) {
    errors.push(blocker('ui_skill_identity_mismatch', 'The UI activation usage does not name the resolved Skill.'));
  }
  if (dispatch && usage.instructionDigest !== dispatch.skillMdDigest) {
    errors.push(blocker('ui_skill_digest_mismatch', 'The UI activation usage is not bound to the resolved Skill instructions.'));
  }
  if (snapshot.graph.authority.activationStatus !== 'active') {
    errors.push(blocker('design_authority_not_active', 'UI activation requires an explicitly active authority binding.'));
  }
  if (snapshot.graph.authority.mode === 'project_native' && !snapshot.graph.authority.paths.length) {
    errors.push(blocker('project_authority_empty', 'Active project-native authority must bind at least one current path.'));
  }

  const activation = {
    schemaVersion: 1,
    activatedAt: new Date().toISOString(),
    status: errors.length ? 'blocked' : 'ready',
    taskContractDigest: contract?.taskContractDigest || '',
    sourceDigest: snapshot.graph.sourceDigest,
    surfaceDigest: snapshot.graph.surfaceDigest,
    authority: snapshot.graph.authority,
    skillDispatch: dispatch ? {
      status: dispatch.status,
      skillId: dispatch.skillId,
      instructionPath: dispatch.instructionPath,
      closureDigest: dispatch.closureDigest,
      skillMdDigest: dispatch.skillMdDigest,
      sealedSkillMdDigest: dispatch.sealedSkillMdDigest,
      sealedCatalogDigest: dispatch.sealedCatalogDigest,
      metadataVerification: dispatch.metadataVerification,
      trust: dispatch.trust,
      usage,
    } : null,
    workflowObservation: dispatch ? {
      obligationId: 'ui-design-standards:ui-visual-quality',
      status: 'satisfied',
      proofKind: 'skill-receipt',
      reference: `receipt:skills-dispatch/${dispatch.skillId}@${dispatch.sealedCatalogDigest}`,
      digest: dispatch.closureDigest,
      reasonCode: '',
    } : null,
    errors,
  };
  activation.activationDigest = activationDigest(activation);
  const apply = options.apply === true;
  if (apply && !errors.length) await writeUiReport(repoPath, config.activationReport, activation);
  return {
    ok: errors.length === 0,
    command: 'activate',
    mode: apply ? 'apply' : 'dry-run',
    repo: repoPath,
    activationReportPath: config.activationReport,
    activationDigest: activation.activationDigest,
    status: activation.status,
    authorityMode: activation.authority.mode,
    skillDispatch: activation.skillDispatch,
    workflowObservation: activation.workflowObservation,
    errors,
    actions: [{
      action: errors.length ? 'blocked_by_activation_validation' : apply ? 'write' : 'would_write',
      path: config.activationReport,
    }],
    exitCode: errors.length ? 2 : 0,
  };
}

export async function readUiTaskContext(repoPath, config, graph, options = {}) {
  const contract = await readUiReport(repoPath, config.taskContractReport);
  const shapeErrors = contract ? validateUiTaskContractShape(contract) : [];
  if (shapeErrors.length) return { contract: null, activation: null, errors: shapeErrors };
  const inputErrors = contract ? validateUiContractInputBoundary(contract, graph) : [];
  if (inputErrors.length) return { contract: null, activation: null, errors: inputErrors };
  const activation = await readUiReport(repoPath, config.activationReport);
  const errors = [];
  if (!contract) errors.push(blocker('missing_ui_task_contract', 'UI runtime approval requires a current task contract.'));
  else {
    errors.push(...validateUiTaskContract(contract, graph), ...validateStoredClassification(contract, graph));
    if (contract.taskContractDigest !== taskContractDigest(contract)) {
      errors.push(blocker('stale_ui_task_contract_digest', 'The UI task contract digest does not match its current content.'));
    }
  }
  if (!activation) errors.push(blocker('missing_ui_activation_receipt', 'UI runtime approval requires authority and Skill activation evidence.'));
  else {
    if (activation.activationDigest !== activationDigest(activation)) {
      errors.push(blocker('stale_ui_activation_digest', 'The UI activation digest does not match its current content.'));
    }
    if (activation.status !== 'ready') errors.push(blocker('ui_activation_not_ready', 'The current UI activation did not pass.'));
    if (activation.taskContractDigest !== contract?.taskContractDigest) {
      errors.push(blocker('ui_activation_contract_mismatch', 'UI activation is not bound to the current task contract.'));
    }
    if (activation.authority?.digest !== graph.authority.digest) {
      errors.push(blocker('stale_ui_activation_authority', 'UI activation is not bound to the current design authority.'));
    }
    const dispatch = activation.skillDispatch;
    if (!dispatch || dispatch.status !== 'ready' || dispatch.skillId !== 'ui-visual-quality') {
      errors.push(blocker('ui_skill_dispatch_receipt_missing', 'UI activation lacks a ready ui-visual-quality dispatch receipt.'));
    } else if (!dispatch.usage?.readComplete || dispatch.usage?.instructionDigest !== dispatch.skillMdDigest) {
      errors.push(blocker('ui_skill_usage_unverified', 'The UI Skill receipt does not prove the resolved instructions were read and applied.'));
    }
  }
  if (activation?.skillDispatch?.status === 'ready') {
    try {
      const current = await commandSkillsDispatchResolve(
        { ...options, skill: 'ui-visual-quality', json: true },
        { output: () => {} },
      );
      if (current.status !== 'ready' || current.skillMdDigest !== activation.skillDispatch.skillMdDigest
        || current.closureDigest !== activation.skillDispatch.closureDigest) {
        errors.push(blocker('stale_ui_skill_dispatch_receipt', 'UI acceptance requires the currently resolved Skill instructions and closure.'));
      }
    } catch (error) {
      errors.push(blocker('ui_skill_dispatch_unavailable', `Current UI Skill instructions could not be verified: ${error.message}`));
    }
  }
  return { contract, activation, errors: dedupe(errors) };
}

export function validateUiTaskContract(contract, graph) {
  if (!contract) return [blocker('missing_ui_task_contract', 'UI task contract is missing.')];
  const shapeErrors = validateUiTaskContractShape(contract);
  if (shapeErrors.length) return shapeErrors;
  const errors = [...validateVisualProduction(contract), ...validateUiRefinement(contract, graph)];
  if (contract.schemaVersion !== 1) errors.push(blocker('unsupported_ui_task_contract_schema', 'UI task contract must use schemaVersion 1.'));
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(String(contract.taskId || ''))) {
    errors.push(blocker('ui_contract_task_id_invalid', 'UI task contract taskId must be a stable lowercase identifier.'));
  }
  if (!['active', 'accepted', 'superseded', 'needs-alignment'].includes(contract.status)) {
    errors.push(blocker('ui_contract_status_invalid', 'UI task contract status is invalid.'));
  }
  for (const field of ['taskId', 'objective', 'userRole', 'primaryTask']) {
    if (!String(contract[field] || '').trim()) errors.push(blocker(`ui_contract_${field}_missing`, `UI task contract requires ${field}.`));
  }
  if (contract.status === 'needs-alignment') {
    errors.push(blocker('ui_contract_alignment_unresolved', 'Resolve the user-visible interpretation before UI activation; do not treat an assumption as an accepted target.'));
  }
  const validSurfaceIds = new Set(graph.nodes.map(({ id }) => id));
  if (!(contract.scope?.surfaceIds || []).length) errors.push(blocker('ui_contract_scope_missing', 'UI task contract requires at least one affected surface.'));
  for (const id of contract.scope?.surfaceIds || []) {
    if (!validSurfaceIds.has(id)) errors.push(blocker('ui_contract_unknown_surface', `UI task contract references unknown surface ${id}.`));
  }
  if (!(contract.targets || []).length) errors.push(blocker('ui_contract_targets_missing', 'UI task contract requires at least one target platform/device and state set.'));
  for (const [index, target] of (contract.targets || []).entries()) {
    if (!target.platform || !target.viewportOrDevice || !target.states.length) {
      errors.push(blocker('ui_contract_target_incomplete', `UI target ${index} requires platform, viewportOrDevice, and states.`));
    }
  }
  if (!(contract.acceptanceCriteria || []).length) errors.push(blocker('ui_contract_acceptance_missing', 'UI task contract requires explicit acceptance criteria.'));
  const criteria = [...(contract.acceptanceCriteria || []), ...(contract.regressionRisks || [])];
  const interactionContracts = Array.isArray(contract.interactionContracts) ? contract.interactionContracts : [];
  const interactionIds = new Set();
  for (const [index, interaction] of interactionContracts.entries()) {
    if (!interaction.id || interactionIds.has(interaction.id)) {
      errors.push(blocker('ui_contract_interaction_id_invalid', 'Every interaction contract must have a unique stable id.'));
    }
    interactionIds.add(interaction.id);
    if (!INTERACTION_KINDS.has(interaction.kind)) {
      errors.push(blocker('ui_contract_interaction_kind_invalid', `Interaction contract ${interaction.id || `<${index}>`} has an invalid kind.`));
    }
    if (!interaction.owner) {
      errors.push(blocker('ui_contract_interaction_owner_missing', `Interaction contract ${interaction.id || `<${index}>`} requires an explicit owner.`));
    }
    if (!interaction.surfaceIds.length) {
      errors.push(blocker('ui_contract_interaction_surface_missing', `Interaction contract ${interaction.id || `<${index}>`} requires surfaceIds.`));
    }
    for (const surfaceId of interaction.surfaceIds) {
      if (surfaceId !== '*' && !validSurfaceIds.has(surfaceId)) {
        errors.push(blocker('ui_contract_interaction_unknown_surface', `Interaction contract ${interaction.id || `<${index}>`} references unknown surface ${surfaceId}.`));
      }
      if (surfaceId !== '*' && !(contract.scope?.surfaceIds || []).includes('*')
        && !(contract.scope?.surfaceIds || []).includes(surfaceId)) {
        errors.push(blocker('ui_contract_interaction_surface_outside_scope', `Interaction contract ${interaction.id || `<${index}>`} exceeds the task scope with ${surfaceId}.`));
      }
    }
    if (interaction.kind !== 'anchored-overlay') continue;
    for (const [field, expected] of [
      ['anchorSource', 'trigger-view'],
      ['coordinateSpace', 'presentation-host-local'],
      ['coordinateConversion', 'source-view-to-presentation-host'],
      ['invalidAnchorBehavior', 'suppress'],
      ['motionOrigin', 'trigger-frame'],
      ['placement', 'clamp-near-trigger'],
      ['widthPolicy', 'content-fit-with-trigger-floor'],
      ['attachmentPolicy', 'connector-or-flush-edge'],
    ]) {
      if (interaction[field] !== expected) {
        errors.push(blocker(
          'ui_contract_anchored_field_invalid',
          `Anchored interaction ${interaction.id || `<${index}>`} requires ${field}=${expected}.`,
          { interactionId: interaction.id, field, expected },
        ));
      }
    }
    if (!Number.isFinite(interaction.maxContentWidth) || interaction.maxContentWidth <= 0) {
      errors.push(blocker(
        'ui_contract_anchored_content_width_invalid',
        `Anchored interaction ${interaction.id || `<${index}>`} requires a positive maxContentWidth.`,
      ));
    }
    if (!['final-rect-edge-reveal', 'none'].includes(interaction.motionModel)) {
      errors.push(blocker(
        'ui_contract_anchored_motion_model_invalid',
        `Anchored interaction ${interaction.id || `<${index}>`} requires motionModel=final-rect-edge-reveal or none.`,
      ));
    }
    if (!['no-spatial-transform', 'not-applicable'].includes(interaction.reducedMotionBehavior)) {
      errors.push(blocker(
        'ui_contract_anchored_reduced_motion_invalid',
        `Anchored interaction ${interaction.id || `<${index}>`} requires an explicit reducedMotionBehavior.`,
      ));
    }
    if (interaction.noReflow !== true) {
      errors.push(blocker('ui_contract_anchored_reflow_not_forbidden', `Anchored interaction ${interaction.id || `<${index}>`} must forbid page reflow.`));
    }
    if (!Number.isFinite(interaction.spatialTolerance) || interaction.spatialTolerance <= 0) {
      errors.push(blocker('ui_contract_anchored_tolerance_invalid', `Anchored interaction ${interaction.id || `<${index}>`} requires a positive spatialTolerance.`));
    }
    if (!Number.isFinite(interaction.maxAttachmentGap) || interaction.maxAttachmentGap < 0) {
      errors.push(blocker('ui_contract_anchored_gap_invalid', `Anchored interaction ${interaction.id || `<${index}>`} requires a non-negative maxAttachmentGap.`));
    }
    if (!Number.isFinite(interaction.maxReflow) || interaction.maxReflow < 0) {
      errors.push(blocker('ui_contract_anchored_reflow_tolerance_invalid', `Anchored interaction ${interaction.id || `<${index}>`} requires a non-negative maxReflow.`));
    }
    const missingPositions = [...ANCHORED_INTERACTION_POSITIONS].filter(
      (position) => !interaction.requiredPositions.includes(position),
    );
    if (missingPositions.length) {
      errors.push(blocker(
        'ui_contract_anchored_positions_missing',
        `Anchored interaction ${interaction.id || `<${index}>`} must cover top, middle, and bottom trigger positions.`,
        { interactionId: interaction.id, missingPositions },
      ));
    }
  }
  if (criteria.some((criterion) => (criterion.evidenceDimensions || []).includes('interaction'))
    && !interactionContracts.length) {
    errors.push(blocker(
      'ui_contract_interaction_model_missing',
      'Any UI task that claims interaction evidence must declare its interaction owner/model, including whether popovers are anchored overlays.',
    ));
  }

  const constraints = allConstraints(contract);
  const ids = new Set();
  for (const constraint of constraints) {
    if (!constraint.id || ids.has(constraint.id)) errors.push(blocker('ui_contract_constraint_id_invalid', 'Every UI constraint must have a unique stable id.'));
    ids.add(constraint.id);
    if (!constraint.statement || !constraint.target) errors.push(blocker('ui_contract_constraint_incomplete', `Constraint ${constraint.id || '<unknown>'} requires statement and target.`));
    if (!CONSTRAINT_STATUSES.has(constraint.status)) errors.push(blocker('ui_contract_constraint_status_invalid', `Constraint ${constraint.id} has invalid status.`));
    if (!TARGET_MODES.has(constraint.targetType)) errors.push(blocker('ui_contract_constraint_target_type_invalid', `Constraint ${constraint.id} has invalid targetType.`));
  }
  for (const [leftGroup, rightGroup] of CONFLICTING_GROUPS) {
    const left = new Map((contract.constraints?.[leftGroup] || []).filter(active).map((item) => [canonicalTarget(item.target), item]));
    for (const right of (contract.constraints?.[rightGroup] || []).filter(active)) {
      if (left.has(canonicalTarget(right.target))) {
        errors.push(blocker(
          'ui_contract_constraint_conflict',
          `Active ${leftGroup} and ${rightGroup} constraints conflict for ${right.target}.`,
          { constraintIds: [left.get(canonicalTarget(right.target)).id, right.id] },
        ));
      }
    }
  }
  for (const entry of contract.feedbackLedger || []) {
    if (!entry.id || !entry.statement || !(entry.constraintRefs || []).length) {
      errors.push(blocker('ui_feedback_entry_incomplete', 'Every feedback entry requires id, statement, and constraintRefs.'));
    }
    const unknown = (entry.constraintRefs || []).filter((id) => !ids.has(id));
    if (unknown.length) errors.push(blocker('ui_feedback_constraint_unknown', `Feedback ${entry.id} references unknown constraints.`, { constraintIds: unknown }));
    if (entry.disposition === 'rejected' && entry.regressionCheckRequired !== true) {
      errors.push(blocker('ui_rejected_feedback_without_regression', `Rejected feedback alternative ${entry.id} must remain a regression check.`));
    }
    if (!FEEDBACK_DISPOSITIONS.has(entry.disposition)) {
      errors.push(blocker('ui_feedback_disposition_invalid', `Feedback ${entry.id} has an invalid disposition.`));
    }
  }
  const boundConstraints = new Set(criteria.flatMap((item) => item.constraintRefs || []));
  for (const entry of contract.feedbackLedger || []) {
    if (!['active', 'rejected'].includes(entry.disposition)) continue;
    const missing = (entry.constraintRefs || []).filter((id) => !boundConstraints.has(id));
    if (missing.length) errors.push(blocker('ui_feedback_acceptance_unbound', `Feedback ${entry.id} requires acceptance or regression criteria for each referenced constraint.`, { constraintIds: missing }));
  }
  const criterionIds = new Set();
  for (const criterion of [...(contract.acceptanceCriteria || []), ...(contract.regressionRisks || [])]) {
    if (criterionIds.has(criterion.id)) errors.push(blocker('ui_contract_criterion_id_duplicate', 'Acceptance and regression criteria require unique ids.'));
    criterionIds.add(criterion.id);
    if (!criterion.id || !criterion.statement) errors.push(blocker('ui_contract_criterion_incomplete', 'Every acceptance criterion and regression risk requires id and statement.'));
    const unknownRefs = (criterion.constraintRefs || []).filter((id) => !ids.has(id));
    if (unknownRefs.length) errors.push(blocker('ui_criterion_constraint_unknown', `Criterion ${criterion.id} references unknown constraints.`, { constraintIds: unknownRefs }));
    const invalid = (criterion.evidenceDimensions || []).filter((dimension) => !UI_EVIDENCE_DIMENSIONS.includes(dimension));
    if (invalid.length) errors.push(blocker('ui_contract_criterion_dimension_invalid', `Criterion ${criterion.id} names unsupported evidence dimensions.`, { dimensions: invalid }));
  }
  if (contract.variants?.required) {
    if (!Number.isSafeInteger(contract.variants.minimumCount) || contract.variants.minimumCount < 2) {
      errors.push(blocker('ui_variant_count_invalid', 'A multi-variant task requires minimumCount of at least 2.'));
    }
    if (!(contract.variants.requiredDifferentiationAxes || []).length) {
      errors.push(blocker('ui_variant_axes_missing', 'A multi-variant task must name perceptual differentiation axes.'));
    }
  }
  return dedupe(errors);
}

export function activeHardConstraintIds(contract) {
  return CONSTRAINT_GROUPS
    .filter((group) => HARD_GROUPS.has(group))
    .flatMap((group) => contract?.constraints?.[group] || [])
    .filter(active)
    .map(({ id }) => id)
    .sort();
}

export function validateTaskContractContinuity(previous, current) {
  const shapeErrors = validateUiTaskContractShape(current);
  if (shapeErrors.length) return shapeErrors;
  if (!previous || previous.taskId !== current.taskId) return [];
  const previousErrors = validateUiTaskContractShape(previous);
  if (previousErrors.length) return previousErrors;
  const classificationErrors = [
    ...validateUiContractInputBoundary(current),
    ...validateUiContractInputBoundary(previous),
  ];
  if (classificationErrors.length) return classificationErrors;
  const errors = [...validateRefinementContinuity(previous, current), ...validateVisualProductionContinuity(previous, current), ...validateUiClassificationContinuity(previous, current)];
  const currentConstraints = new Map(allConstraints(current).map((item) => [item.id, item]));
  for (const prior of allConstraints(previous)) {
    const next = currentConstraints.get(prior.id);
    if (!next) {
      errors.push(blocker(
        'ui_constraint_history_dropped',
        `Existing constraint ${prior.id} was removed instead of being retained and marked resolved or superseded.`,
        { constraintIds: [prior.id] },
      ));
    } else if (next.statement !== prior.statement || next.target !== prior.target
      || next.targetType !== prior.targetType || next.source !== prior.source || next.group !== prior.group) {
      errors.push(blocker(
        'ui_constraint_identity_rewritten',
        `Existing constraint ${prior.id} changed meaning; add a new constraint and supersede the old one instead.`,
        { constraintIds: [prior.id] },
      ));
    }
  }
  const currentFeedback = new Map((current.feedbackLedger || []).map((item) => [item.id, item]));
  for (const prior of previous.feedbackLedger || []) {
    const next = currentFeedback.get(prior.id);
    if (!next) {
      errors.push(blocker('ui_feedback_history_dropped', `Existing feedback ${prior.id} was removed from the task ledger.`));
    } else if (next.statement !== prior.statement) {
      errors.push(blocker('ui_feedback_identity_rewritten', `Existing feedback ${prior.id} changed meaning; append a superseding entry instead.`));
    } else if (prior.disposition === 'rejected' && next.regressionCheckRequired !== true) {
      errors.push(blocker('ui_rejected_feedback_regression_removed', `Rejected feedback ${prior.id} lost its required regression check.`));
    }
  }
  return dedupe(errors);
}

export function taskContractDigest(contract) {
  if (!contract) return '';
  const { taskContractDigest: ignored, compiledAt: ignoredTime, ...semantic } = contract;
  return `sha256:${stableHash(stableJson(semantic))}`;
}

export function activationDigest(activation) {
  if (!activation) return '';
  const { activationDigest: ignored, activatedAt: ignoredTime, ...semantic } = activation;
  return `sha256:${stableHash(stableJson(semantic))}`;
}

function normalizeSkillUsage(input) {
  return {
    skillId: String(input?.skillId || '').trim(),
    instructionDigest: String(input?.instructionDigest || '').trim(),
    readComplete: input?.readComplete === true,
    usedFor: unique((input?.usedFor || []).map(String)),
  };
}

function allConstraints(contract) {
  return CONSTRAINT_GROUPS.flatMap((group) => (contract.constraints?.[group] || []).map((item) => ({ ...item, group })));
}

function active(item) {
  return item.status === 'active';
}

function canonicalTarget(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function unique(items) {
  return [...new Set(items.filter(Boolean))].sort();
}

function blocker(code, message, extra = {}) {
  return { code, level: 'blocker', protectedClaim: 'current UI task completion', message, ...extra };
}

function dedupe(errors) {
  return [...new Map(errors.map((item) => [`${item.code}\0${stableJson(item.constraintIds || [])}\0${item.message}`, item])).values()]
    .sort((left, right) => left.code.localeCompare(right.code));
}

function validateStoredClassification(contract, graph) {
  if (!isClassifiedUiContract(contract) && !hasUiClassificationInput(contract) && !contract?.classificationDigest) return [];
  const shapeErrors = validateUiContractInputBoundary(contract, graph);
  if (shapeErrors.length) return shapeErrors;
  const errors = validateUiClassification(contract, graph, { surfaceIds: contract.scope?.surfaceIds || [] });
  if (contract.classificationSchemaVersion !== 1 || contract.classificationEnforcement !== 'enforced') {
    errors.push(blocker('ui_classification_extension_invalid', 'Stored classification requires its schema and enforcement markers.'));
  }
  if (contract.classificationDigest !== uiClassificationDigest(contract)) {
    errors.push(blocker('stale_ui_classification_digest', 'Stored UI classification must match its current digest.'));
  }
  return errors;
}
