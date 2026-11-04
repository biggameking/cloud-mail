import { stableHash, stableJson } from './support.mjs';

const ROUTES = new Set(['existing-asset', 'generated-image', 'offline-3d', 'realtime-3d', 'native-geometry']);
const STAGES = new Set(['sample', 'integration']);
const CAPABILITIES = new Set(['available', 'unavailable', 'unverified']);
const BEHAVIORS = new Set(['static', 'timeline', 'spatial-interactive']);
const PLACEHOLDER = /\breplace-with\b|\bTODO\b|\bTBD\b|^<[^>]+>$/i;
export const visualProductionIssue = (code, message, regionId) => ({
  code, level: 'blocker', protectedClaim: 'UI visual production readiness', message,
  ...(regionId ? { regionId } : {}),
});
export const resolvedVisualText = (value) => typeof value === 'string'
  && Boolean(value.trim()) && !PLACEHOLDER.test(value);

// Preserve raw values: the boundary validator, not normalization, owns errors.
export function visualProductionFields(input) {
  return Object.hasOwn(input, 'visualProduction')
    ? { visualProduction: structuredClone(input.visualProduction) } : {};
}

export function visualProductionDigest(contract) {
  const plan = contract?.visualProduction;
  if (!plan || !Array.isArray(plan.regions)
    || plan.regions.some((region) => !region || typeof region !== 'object' || Array.isArray(region))) return '';
  const { stage, regions, ...intent } = plan;
  return `sha256:${stableHash(stableJson({
    intent,
    regions: regions.map(({ sample, ...region }) => region),
    taskId: contract.taskId,
    scope: contract.scope,
    targets: contract.targets,
    constraints: contract.constraints,
  }))}`;
}

export function isTechnicalVisualPrototype(contract) {
  const product = contract?.workProduct;
  return product?.kind === 'prototype'
    && ['explicit', 'inherited'].includes(product.classificationBasis)
    && Array.isArray(product.prototypeFocus)
    && product.prototypeFocus.length === 1
    && product.prototypeFocus[0] === 'implementation';
}

export function validateVisualProduction(contract, { required = false } = {}) {
  if (!contract) return [];
  const plan = contract.visualProduction;
  if (plan === undefined && !required) return [];
  const errors = [];
  const add = (code, text, id) => errors.push(visualProductionIssue(code, text, id));
  if (!plan || typeof plan !== 'object' || Array.isArray(plan) || plan.schemaVersion !== 1) {
    return [visualProductionIssue('ui_visual_production_missing',
      'Record visualProduction schemaVersion 1 with a region-level production decision before UI activation.')];
  }
  if (!STAGES.has(plan.stage)) add('ui_visual_stage_invalid', 'Visual production stage must be sample or integration.');
  if (!['delivery', 'technical-prototype'].includes(plan.intent)) add('ui_visual_intent_invalid', 'Declare delivery or technical-prototype visual intent.');
  if (!resolvedVisualText(plan.brief)) add('ui_visual_brief_missing', 'Describe the visual authority and what makes the affected composition work.');
  if (plan.reference !== undefined && (!resolvedVisualText(plan.reference?.path)
    || !/^sha256:[a-f0-9]{64}$/.test(plan.reference?.sha256 || ''))) {
    add('ui_visual_reference_invalid', 'Bind the supplied design reference to its path and SHA-256.');
  }
  const prototype = plan.intent === 'technical-prototype' && isTechnicalVisualPrototype(contract);
  if (plan.intent === 'technical-prototype' && !prototype) {
    add('ui_visual_prototype_unjustified', 'Geometry stand-ins require an explicit implementation-only prototype; look-and-feel prototypes still need visual quality.');
  }
  if (prototype) {
    const authority = Object.values(contract.constraints || {}).flat().find((item) =>
      item?.id === plan.prototypeAuthority && item.status === 'active'
      && /^(active-user-request|user(?:$|:)|request:)/.test(item.source || '')
      && resolvedVisualText(item.statement));
    if (!authority) add('ui_visual_prototype_authority_unbound', 'prototypeAuthority must name an active user constraint authorizing the implementation-only prototype.');
    if (!resolvedVisualText(plan.prototypeExit)) add('ui_visual_prototype_exit_missing', 'Name the replacement or exit condition for prototype stand-ins.');
  }
  if (!Array.isArray(plan.regions) || !plan.regions.length) {
    add('ui_visual_regions_missing', 'Identify core visual assets and ordinary interface regions, including simple designs.');
    return errors;
  }
  const ids = new Set();
  const surfaces = new Set(contract.scope?.surfaceIds || []);
  const covered = new Set();
  for (const region of plan.regions) {
    if (!region || typeof region !== 'object' || Array.isArray(region)) {
      add('ui_visual_region_invalid', 'Each visual region must be an object.');
      continue;
    }
    const id = region.id;
    if (!resolvedVisualText(id) || ids.has(id)) add('ui_visual_region_id_invalid', 'Visual region IDs must be resolved and unique.', id);
    ids.add(id);
    if (!surfaces.has(region.surfaceId)) add('ui_visual_region_surface_invalid', 'Bind each region to an affected surface.', id);
    covered.add(region.surfaceId);
    if (!['simple', 'complex'].includes(region.visualDemand)) add('ui_visual_demand_invalid', 'Classify the visible demand as simple or complex.', id);
    if (!['core-asset', 'interface'].includes(region.role)) add('ui_visual_role_invalid', 'Distinguish core visual assets from ordinary interface regions.', id);
    for (const field of ['appearance', 'reason', 'tool', 'provenance']) {
      if (!resolvedVisualText(region[field])) add('ui_visual_decision_incomplete', `Region requires concrete ${field}.`, id);
    }
    if (!ROUTES.has(region.route)) add('ui_visual_route_invalid', 'Choose a supported visual production route.', id);
    if (!BEHAVIORS.has(region.behavior)) add('ui_visual_behavior_invalid', 'Declare static, timeline or spatial-interactive behavior.', id);
    if (!CAPABILITIES.has(region.capability)) add('ui_visual_capability_invalid', 'Record observed tool availability, including unverified or unavailable.', id);
    if (typeof region.placeholder !== 'boolean') add('ui_visual_placeholder_unknown', 'Explicitly identify whether this region is a stand-in.', id);
    if (!Array.isArray(region.acceptance) || !region.acceptance.length || !region.acceptance.every(resolvedVisualText)) {
      add('ui_visual_acceptance_missing', 'Name observable region-level quality requirements.', id);
    }
    if (region.visualDemand === 'complex' && region.route === 'native-geometry' && !prototype) {
      add('ui_visual_complex_geometry_substitute', 'Do not substitute assembled basic shapes for a complex required visual, regardless of renderer.', id);
    }
    if (region.placeholder === true && !prototype) add('ui_visual_placeholder_forbidden', 'Delivery visuals cannot use stand-ins for the required subject or material.', id);
    if (region.behavior === 'spatial-interactive' && !['realtime-3d', 'native-geometry'].includes(region.route) && !prototype) {
      add('ui_visual_spatial_route_mismatch', 'A still image or offline render cannot satisfy live spatial manipulation.', id);
    }
    if (plan.stage === 'integration' && region.capability !== 'available') {
      add('ui_visual_tool_not_ready', 'Resolve the asset route capability before integration; do not silently downgrade.', id);
    }
    if (prototype && (!resolvedVisualText(plan.prototypeExit) || !resolvedVisualText(plan.prototypeAuthority))) {
      add('ui_visual_prototype_exit_missing', 'Bind the prototype exception to its explicit authority and replacement/exit condition.', id);
    }
  }
  for (const id of surfaces) if (!covered.has(id)) add('ui_visual_surface_unclassified', `Surface ${id} has no visual production decision.`);
  return errors;
}

export function validateVisualProductionContinuity(previous, current) {
  if (!previous?.visualProduction || previous.taskId !== current?.taskId) return [];
  if (!current.visualProduction) return [visualProductionIssue('ui_visual_plan_dropped', 'Retain the visual production contract when revising the same task.')];
  const before = previous.visualProduction;
  const after = current.visualProduction;
  if (!Array.isArray(before.regions) || !Array.isArray(after.regions)) return [];
  const semantic = ({ stage, regions, revisionReason, ...rest }) => ({
    ...rest, regions: regions.map((region) => {
      if (!region || typeof region !== 'object') return region;
      const { sample, ...decision } = region;
      return decision;
    }),
  });
  const changed = stableJson(semantic(before)) !== stableJson(semantic(after))
    || (before.stage === 'integration' && after.stage !== 'integration');
  return changed && !resolvedVisualText(after.revisionReason)
    ? [visualProductionIssue('ui_visual_intent_change_unexplained', 'Explain a visual decision or integration-stage revision; it cannot silently remove a failed asset requirement.')]
    : [];
}

export function visualProductionContext(contract) {
  const plan = contract?.visualProduction;
  return {
    status: plan ? 'declared' : 'decision-required',
    stage: plan?.stage || 'unplanned',
    nextAction: plan?.stage === 'integration'
      ? 'Use the reviewed assets in the real UI; capture and review the final composition.'
      : 'Explain region-level routes, then produce and inspect core assets in a representative target-size composition before expansion.',
    claimBoundary: 'A hash or pass field proves binding, not beauty. Inspect pixels; change the asset route when the dominant defect requires it.',
    regions: Array.isArray(plan?.regions) ? plan.regions.map(({ id, route, capability, visualDemand }) => ({ id, route, capability, visualDemand })) : [],
  };
}
