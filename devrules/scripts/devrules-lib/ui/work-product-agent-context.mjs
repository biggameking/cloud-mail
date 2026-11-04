import { validateUiTaskContractShape } from './task-contract-shape.mjs';
import { stableHash, stableJson } from './support.mjs';
import { validateVisualProduction, visualProductionContext } from './visual-production.mjs';
import { validateUiRefinement } from './refinement.mjs';
import { taskContractDigest } from './task-contract.mjs';
import { isClassifiedUiContract } from './work-product.mjs';
import { validateUiClassificationBoundary, validateUiContractInputBoundary } from './work-product-boundary-gates.mjs';
import { validateUiFinalContractBoundary } from './work-product-final-contract.mjs';
import { validateUiReadinessContract } from './work-product-readiness-checks.mjs';
import { isClassifiedBoundary, resolvedText, resolvedStrings, nonEmptyStrings, blocker, dedupe } from './work-product-readiness-support.mjs';

export function attachUiAgentContext(plan, contract, graph) {
  const productContext = buildUiAgentContext(contract, graph);
  const checkedContract = productContext.status === 'contract_needs_repair' ? null : contract;
  const context = { ...productContext, visualProduction: visualProductionContext(checkedContract), uiRefinement: checkedContract?.uiRefinement || null };
  const contextDigest = `sha256:${stableHash(stableJson(context))}`;
  return {
    ...plan,
    agentContext: {
      ...context,
      contextDigest,
    },
    planDigest: `sha256:${stableHash(stableJson({
      basePlanDigest: plan?.planDigest || '',
      agentContextDigest: contextDigest,
    }))}`,
  };
}

export function buildUiAgentContext(contract, graph) {
  if (contract == null) {
    return {
      schemaVersion: 1,
      status: 'awaiting_task_contract',
      implementationInstruction: 'Compile the UI task contract before product-facing implementation; do not infer page structure from backend code.',
      productReadOrder: PRODUCT_READ_ORDER,
      engineeringBoundary: ENGINEERING_BOUNDARY,
      surfaces: [],
    };
  }
  const shapeErrors = validateUiTaskContractShape(contract, { code: 'ui_agent_context_shape_invalid' });
  if (shapeErrors.length) return repairContext(contract, shapeErrors);
  const visualErrors = validateVisualProduction(contract);
  if (visualErrors.length) return repairContext(contract, visualErrors);
  if (!isClassifiedBoundary(contract)) {
    return {
      schemaVersion: 1,
      status: 'legacy_task_contract',
      taskId: String(contract.taskId || ''),
      implementationInstruction: 'Preserve legacy behavior, but do not claim classified prototype, audience, data-truth, or production readiness until the task contract is migrated.',
      productReadOrder: PRODUCT_READ_ORDER,
      engineeringBoundary: ENGINEERING_BOUNDARY,
      surfaces: [],
    };
  }

  const inputErrors = validateUiContractInputBoundary(contract, graph);
  if (inputErrors.length) return repairContext(contract, inputErrors);
  const integrityErrors = [
    ...validateUiClassificationBoundary(contract, graph),
    ...validateUiFinalContractBoundary(contract),
    ...validateUiRefinement(contract, graph),
  ];
  if (!isClassifiedUiContract(contract)) integrityErrors.push(blocker(
    'ui_classification_extension_invalid', 'Compile classification before projecting implementation context.',
  ));
  if (contract.taskContractDigest !== taskContractDigest(contract)) integrityErrors.push(blocker(
    'stale_ui_task_contract_digest', 'The UI task contract digest is stale or malformed.',
  ));
  if (contract.status === 'needs-alignment') integrityErrors.push(blocker(
    'ui_contract_alignment_unresolved', 'Resolve the contract interpretation before implementation.',
  ));
  if (integrityErrors.length) return repairContext(contract, dedupe(integrityErrors));

  const readinessErrors = validateUiReadinessContract(contract, graph);
  const graphById = new Map((graph?.nodes || []).map((node) => [node.id, node]));
  const requiredStates = nonEmptyStrings((contract.targets || []).flatMap(({ states }) => states || []));
  const activeConstraints = Object.entries(contract.constraints || {})
    .flatMap(([group, entries]) => (entries || [])
      .filter(({ status }) => status === 'active')
      .map((entry) => ({
        group,
        id: entry.id,
        statement: entry.statement,
        target: entry.target,
        targetType: entry.targetType,
      })));
  const surfaces = (contract.surfacePolicies || []).map((policy) => {
    const node = graphById.get(policy.surfaceId) || {};
    return {
      surfaceId: policy.surfaceId,
      label: String(node.label || ''),
      route: String(node.route || ''),
      lane: policy.lane,
      audiences: nonEmptyStrings(policy.audiences),
      userTask: String(node.primaryTask || contract.primaryTask || ''),
      visibleProductObjects: resolvedStrings(policy.visibleProductObjects),
      hiddenImplementationConcepts: resolvedStrings(policy.hiddenImplementationConcepts),
      technicalDetailPolicy: policy.technicalDetailPolicy,
      exposure: policy.exposure,
      dataMode: policy.dataMode,
      requiredStates,
      copyInstruction: policy.technicalDetailPolicy === 'primary'
        ? 'Use technical language only where it is the declared audience\'s actual work object; still organize it as a usable product experience.'
        : 'Write in the target user\'s product language. Translate implementation state into user-meaningful status, action, and recovery.',
    };
  });

  return {
    schemaVersion: 1,
    status: readinessErrors.length ? 'contract_needs_repair' : 'ready_for_product_first_implementation',
    implementationInstruction: readinessErrors.length
      ? 'Repair the unresolved product contract before product-facing implementation.'
      : 'Design the user task, visible product objects, hierarchy, states, and copy before mapping them to backend implementation. Backend structures cannot redefine the product surface without revising the task contract.',
    taskId: String(contract.taskId || ''),
    objective: resolvedText(contract.objective) ? String(contract.objective).trim() : '',
    userRole: resolvedText(contract.userRole) ? String(contract.userRole).trim() : '',
    primaryTask: resolvedText(contract.primaryTask) ? String(contract.primaryTask).trim() : '',
    workProduct: {
      kind: contract.workProduct?.kind || '',
      prototypeFocus: nonEmptyStrings(contract.workProduct?.prototypeFocus),
      maturity: contract.workProduct?.maturity || '',
      exposure: contract.workProduct?.exposure || '',
      dataMode: contract.workProduct?.dataMode || '',
      classificationBasis: contract.workProduct?.classificationBasis || '',
    },
    informationArchitecture: {
      purpose: resolvedText(contract.informationArchitecture?.purpose) ? String(contract.informationArchitecture.purpose).trim() : '',
      hierarchy: resolvedStrings(contract.informationArchitecture?.hierarchy),
      primaryActions: resolvedStrings(contract.informationArchitecture?.primaryActions),
      secondaryActions: resolvedStrings(contract.informationArchitecture?.secondaryActions),
    },
    activeConstraints,
    productReadOrder: PRODUCT_READ_ORDER,
    implementationSequence: [
      'Define the user task and visible product objects.',
      'Define hierarchy, actions, states, recovery, and copy in product language.',
      'Select components and visual treatment from the active project design authority.',
      'Map the approved product model onto APIs, storage, services, and state management.',
      'Render and collect visual, interaction, semantic, accessibility, and applicable performance evidence.',
    ],
    engineeringBoundary: ENGINEERING_BOUNDARY,
    completionBoundary: {
      requested: String(contract.completionClaim?.requested || ''),
      instruction: 'Visual fidelity, working controls, or implementation completeness cannot promote the work product beyond its classified maturity and fresh evidence.',
    },
    surfaces,
    readinessErrors,
  };
}

const PRODUCT_READ_ORDER = Object.freeze([
  'active user request and accepted feedback',
  'project product truth and PRD',
  'current task contract and surface policies',
  'active design authority and rendered product evidence',
  'backend APIs, schemas, services, queues, logs, and deployment details only as implementation inputs',
]);

const ENGINEERING_BOUNDARY = Object.freeze({
  rule: 'The product model governs the UI; the implementation model serves it.',
  allowedEngineeringUse: [
    'map approved product objects and states to data and services',
    'implement loading, error, permission, offline, empty, success, and recovery behavior',
    'preserve security, privacy, performance, and platform constraints',
  ],
  forbiddenProjection: [
    'do not turn database tables, API routes, service topology, queue names, provider names, raw identifiers, logs, or stack traces into ordinary user navigation or copy',
    'do not render developer comments, TODO/FIXME/DEBUG markers, test instructions, implementation notes, or raw error objects on product surfaces',
    'do not use technical feasibility as proof that a product flow, interaction model, or production-ready experience has been completed',
  ],
});

function repairContext(contract, readinessErrors) {
  return {
    schemaVersion: 1,
    status: 'contract_needs_repair',
    taskId: typeof contract?.taskId === 'string' ? contract.taskId : '',
    implementationInstruction: 'Repair and recompile the stored task contract before projecting implementation context.',
    productReadOrder: PRODUCT_READ_ORDER,
    engineeringBoundary: ENGINEERING_BOUNDARY,
    surfaces: [],
    readinessErrors,
  };
}
