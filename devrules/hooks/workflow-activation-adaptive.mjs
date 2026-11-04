import {
  createAdaptiveAssuranceFallback,
  mergeAdaptiveAssuranceReceipts,
  resolveAdaptiveAssurance,
  validateAdaptiveAssuranceReceipt,
} from './adaptive-assurance-core.mjs';
import {
  applyAdaptiveAssuranceToPlan,
} from './adaptive-assurance-plan.mjs';

export * from './workflow-activation-core.mjs';

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function routesFromPlan(plan) {
  return (plan?.activations || []).map((activation) => ({
    id: activation.routeId,
    routeId: activation.routeId,
    domain: activation.domain,
    target: activation.target,
    dependency: activation.dependency === true,
    governance: activation.governance,
  }));
}

export function applyAdaptiveAssuranceToWorkflowActivationPlan(
  plan,
  context = {},
) {
  if (!isObject(plan)) return plan;
  const routes = Array.isArray(context.routes) && context.routes.length
    ? context.routes
    : routesFromPlan(plan);
  let receipt = context.receipt || null;

  if (receipt) {
    const validation = validateAdaptiveAssuranceReceipt(receipt);
    if (!validation.valid) {
      receipt = createAdaptiveAssuranceFallback(
        {
          routes,
          stage: context.stage || plan.stage || 'activation',
        },
        'invalid-explicit-assurance-receipt',
      );
    }
  } else {
    receipt = resolveAdaptiveAssurance({
      routes,
      facts: context.facts || context.assuranceFacts || {},
      stage: context.stage || plan.stage || 'activation',
      explicitProfile: context.explicitProfile,
    });
  }

  return applyAdaptiveAssuranceToPlan(plan, routes, receipt);
}

export function mergeAdaptiveWorkflowActivationPlans(
  plan,
  sourcePlans = [],
) {
  if (!isObject(plan)) return plan;
  const routes = routesFromPlan(plan);
  const receipts = (Array.isArray(sourcePlans) ? sourcePlans : [])
    .map((entry) => entry?.assurance)
    .filter(Boolean);
  const receipt = receipts.length
    ? mergeAdaptiveAssuranceReceipts(receipts)
    : createAdaptiveAssuranceFallback(
        { routes, stage: plan.stage || 'activation' },
        'missing-source-assurance-receipts',
      );
  return applyAdaptiveAssuranceToPlan(plan, receipt.routes, receipt);
}
