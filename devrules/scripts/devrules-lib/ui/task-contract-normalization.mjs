import { assertUiRelativePath, stableHash } from './support.mjs';
import { refinementFields } from './refinement.mjs';
import { visualProductionFields } from './visual-production.mjs';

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

// Legacy geometry defaults to zero; classified geometry retains null for missing/non-finite input.
export function normalizeBaseTaskContract(input, graph, { nonFiniteNumber = 0 } = {}) {
  const contract = {
    ...visualProductionFields(input),
    ...refinementFields(input),
    schemaVersion: 1,
    compiledAt: new Date().toISOString(),
    taskId: String(input.taskId || '').trim(),
    status: String(input.status || 'active'),
    objective: String(input.objective || '').trim(),
    userRole: String(input.userRole || '').trim(),
    primaryTask: String(input.primaryTask || '').trim(),
    scope: {
      surfaceIds: unique((input.scope?.surfaceIds || []).map(String)),
      sourcePaths: unique((input.scope?.sourcePaths || []).map(String))
        .map((item) => assertUiRelativePath(item, 'ui task-contract scope.sourcePaths')),
    },
    constraints: {},
    informationArchitecture: {
      purpose: String(input.informationArchitecture?.purpose || '').trim(),
      hierarchy: (input.informationArchitecture?.hierarchy || []).map(String),
      primaryActions: (input.informationArchitecture?.primaryActions || []).map(String),
      secondaryActions: (input.informationArchitecture?.secondaryActions || []).map(String),
    },
    visualDirection: String(input.visualDirection || '').trim(),
    motion: {
      material: input.motion?.material === true,
      requirements: (input.motion?.requirements || []).map(String),
      reducedMotion: String(input.motion?.reducedMotion || '').trim(),
    },
    interactionContracts: (input.interactionContracts || []).map((item) => normalizeInteractionContract(item, nonFiniteNumber)),
    targets: (input.targets || []).map((target) => ({
      platform: String(target.platform || '').trim(),
      viewportOrDevice: String(target.viewportOrDevice || '').trim(),
      states: unique((target.states || []).map(String)),
      fullContentRangeRequired: target.fullContentRangeRequired === true,
      runtimeIdentityRequired: target.runtimeIdentityRequired !== false,
    })),
    acceptanceCriteria: (input.acceptanceCriteria || []).map(normalizeCriterion),
    regressionRisks: (input.regressionRisks || []).map(normalizeCriterion),
    feedbackLedger: (input.feedbackLedger || []).map(normalizeFeedback),
    variants: {
      required: input.variants?.required === true,
      minimumCount: Number(input.variants?.minimumCount || 0),
      requiredDifferentiationAxes: unique((input.variants?.requiredDifferentiationAxes || []).map(String)),
      normalSpeedRequired: input.variants?.normalSpeedRequired === true,
    },
    review: {
      independentReviewRequired: input.review?.independentReviewRequired !== false,
    },
    authorityDigestAtCompilation: graph.authority.digest,
    sourceDigestAtCompilation: graph.sourceDigest,
    surfaceDigestAtCompilation: graph.surfaceDigest,
  };
  for (const group of CONSTRAINT_GROUPS) {
    contract.constraints[group] = (input.constraints?.[group] || [])
      .map((item) => normalizeConstraint(item, group));
  }
  return contract;
}

function normalizeConstraint(item, group) {
  const value = typeof item === 'string' ? { statement: item, target: item } : item || {};
  const statement = String(value.statement || '').trim();
  return {
    id: String(value.id || `${group}-${stableHash(statement).slice(0, 12)}`).trim(),
    statement,
    target: String(value.target || statement).trim(),
    targetType: String(value.targetType || 'global'),
    source: String(value.source || 'active-user-request'),
    status: String(value.status || 'active'),
  };
}

function normalizeCriterion(item) {
  const value = typeof item === 'string' ? { statement: item } : item || {};
  const statement = String(value.statement || '').trim();
  return {
    id: String(value.id || `criterion-${stableHash(statement).slice(0, 12)}`).trim(),
    statement,
    evidenceDimensions: unique((value.evidenceDimensions || []).map(String)),
    ...(value.constraintRefs === undefined ? {} : { constraintRefs: unique(value.constraintRefs.map(String)) }),
  };
}

function normalizeFeedback(item) {
  return {
    id: String(item?.id || '').trim(),
    statement: String(item?.statement || '').trim(),
    disposition: String(item?.disposition || 'active'),
    constraintRefs: unique((item?.constraintRefs || []).map(String)),
    regressionCheckRequired: item?.regressionCheckRequired === true,
    supersedes: unique((item?.supersedes || []).map(String)),
  };
}

function normalizeInteractionContract(item, nonFiniteNumber) {
  const value = item && typeof item === 'object' && !Array.isArray(item) ? item : {};
  return {
    id: String(value.id || '').trim(),
    kind: String(value.kind || '').trim(),
    surfaceIds: unique((value.surfaceIds || []).map(String)),
    owner: String(value.owner || '').trim(),
    anchorSource: String(value.anchorSource || '').trim(),
    coordinateSpace: String(value.coordinateSpace || '').trim(),
    coordinateConversion: String(value.coordinateConversion || '').trim(),
    invalidAnchorBehavior: String(value.invalidAnchorBehavior || '').trim(),
    motionOrigin: String(value.motionOrigin || '').trim(),
    placement: String(value.placement || '').trim(),
    widthPolicy: String(value.widthPolicy || '').trim(),
    maxContentWidth: finiteNumber(value.maxContentWidth, nonFiniteNumber),
    attachmentPolicy: String(value.attachmentPolicy || '').trim(),
    motionModel: String(value.motionModel || '').trim(),
    reducedMotionBehavior: String(value.reducedMotionBehavior || '').trim(),
    noReflow: value.noReflow === true,
    spatialTolerance: finiteNumber(value.spatialTolerance, nonFiniteNumber),
    maxAttachmentGap: finiteNumber(value.maxAttachmentGap, nonFiniteNumber),
    maxReflow: finiteNumber(value.maxReflow, nonFiniteNumber),
    requiredPositions: unique((value.requiredPositions || []).map(String)),
  };
}

function finiteNumber(value, nonFiniteNumber) {
  const number = Number(value);
  return Number.isFinite(number) ? number : nonFiniteNumber;
}

function unique(items) {
  return [...new Set(items.filter(Boolean))].sort();
}
