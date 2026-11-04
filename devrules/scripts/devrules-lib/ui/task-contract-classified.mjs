import { normalizeBaseTaskContract } from './task-contract-normalization.mjs';
import { blockedTaskContractResult } from './task-contract-shape.mjs';
import { validateUiContractInputBoundary } from './work-product-boundary-gates.mjs';
import {
  UI_EVIDENCE_DIMENSIONS,
  readJsonIfExists,
  readUiReport,
  resolveSafeRepoPath,
  writeUiReport,
} from './support.mjs';
import {
  activateUiTask,
  activeHardConstraintIds,
  activationDigest,
  readUiTaskContext,
  taskContractDigest,
  validateTaskContractContinuity,
  validateUiTaskContract,
  compileUiTaskContract as compileLegacyUiTaskContract,
} from './task-contract.mjs';
import {
  hasUiClassificationInput,
  normalizeUiClassification,
  uiClassificationDigest,
  validateUiClassification,
} from './work-product.mjs';
import { visualProductionDigest, validateVisualProduction } from './visual-production.mjs';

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
const CONSTRAINT_STATUSES = new Set(['active', 'resolved', 'superseded']);
const TARGET_MODES = new Set(['surface', 'component', 'content', 'asset', 'behavior', 'global']);
const FEEDBACK_DISPOSITIONS = new Set(['active', 'resolved', 'superseded', 'rejected']);

export async function compileUiTaskContract(repoPath, config, snapshot, options = {}) {
  if (!options.input) throw new Error('ui contract requires --input <repository-relative-json>');
  const inputPath = await resolveSafeRepoPath(repoPath, String(options.input), 'ui task-contract input');
  const input = await readJsonIfExists(inputPath);
  if (!input) throw new Error(`UI task-contract input not found: ${inputPath}`);
  const inputErrors = validateUiContractInputBoundary(input, snapshot.graph);
  if (inputErrors.length) return blockedTaskContractResult('contract', repoPath, options, config.taskContractReport, inputErrors);
  if (!hasUiClassificationInput(input)) {
    return compileLegacyUiTaskContract(repoPath, config, snapshot, options);
  }

  const previous = await readUiReport(repoPath, config.taskContractReport);
  const contract = normalizeClassifiedTaskContract(input, snapshot.graph);
  const errors = [
    ...validateVisualProduction(input, { required: true }),
    ...validateUiTaskContract(contract, snapshot.graph),
    ...validateClassifiedBaseContract(contract),
    ...validateUiClassification(contract, snapshot.graph, { surfaceIds: contract.scope.surfaceIds }),
    ...validateTaskContractContinuity(previous, contract),
  ];
  contract.classificationDigest = uiClassificationDigest(contract);
  contract.taskContractDigest = taskContractDigest(contract);
  const apply = options.apply === true;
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
    classificationDigest: contract.classificationDigest,
    classificationEnforcement: contract.classificationEnforcement,
    workProduct: contract.workProduct,
    surfacePolicies: contract.surfacePolicies,
    completionClaim: contract.completionClaim,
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

export {
  activateUiTask,
  activeHardConstraintIds,
  activationDigest,
  readUiTaskContext,
  taskContractDigest,
  validateTaskContractContinuity,
  validateUiTaskContract,
};

function normalizeClassifiedTaskContract(input, graph) {
  const base = normalizeBaseTaskContract(input, graph, { nonFiniteNumber: null });
  const classification = normalizeUiClassification(input, graph, {
    surfaceIds: base.scope.surfaceIds,
    objective: base.objective,
    primaryTask: base.primaryTask,
    userRole: base.userRole,
  });
  return {
    ...base,
    classificationSchemaVersion: 1,
    classificationEnforcement: 'enforced',
    ...classification,
  };
}

function validateClassifiedBaseContract(contract) {
  const errors = [];
  if (contract.classificationSchemaVersion !== 1 || contract.classificationEnforcement !== 'enforced') {
    errors.push(blocker(
      'ui_classification_extension_invalid',
      'Classified UI task contracts require classificationSchemaVersion 1 and enforced classification.',
    ));
  }
  const constraints = CONSTRAINT_GROUPS.flatMap((group) =>
    (contract.constraints?.[group] || []).map((item) => ({ ...item, group })));
  const constraintIds = new Set();
  for (const constraint of constraints) {
    if (!constraint.id || constraintIds.has(constraint.id)) {
      errors.push(blocker('ui_contract_constraint_id_invalid', 'Every UI constraint must have a unique stable id.'));
    }
    constraintIds.add(constraint.id);
    if (!constraint.statement || !constraint.target) {
      errors.push(blocker('ui_contract_constraint_incomplete', `Constraint ${constraint.id || '<unknown>'} requires statement and target.`));
    }
    if (!CONSTRAINT_STATUSES.has(constraint.status)) {
      errors.push(blocker('ui_contract_constraint_status_invalid', `Constraint ${constraint.id} has invalid status.`));
    }
    if (!TARGET_MODES.has(constraint.targetType)) {
      errors.push(blocker('ui_contract_constraint_target_type_invalid', `Constraint ${constraint.id} has invalid targetType.`));
    }
  }
  for (const entry of contract.feedbackLedger || []) {
    if (!FEEDBACK_DISPOSITIONS.has(entry.disposition)) {
      errors.push(blocker('ui_feedback_disposition_invalid', `Feedback ${entry.id} has an invalid disposition.`));
    }
  }
  for (const criterion of [...(contract.acceptanceCriteria || []), ...(contract.regressionRisks || [])]) {
    const invalid = (criterion.evidenceDimensions || []).filter((dimension) => !UI_EVIDENCE_DIMENSIONS.includes(dimension));
    if (invalid.length) {
      errors.push(blocker(
        'ui_contract_criterion_dimension_invalid',
        `Criterion ${criterion.id} names unsupported evidence dimensions.`,
        { dimensions: invalid },
      ));
    }
  }
  return errors;
}

function blocker(code, message, extra = {}) {
  return { code, level: 'blocker', protectedClaim: 'current UI task completion', message, ...extra };
}
