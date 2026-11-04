import {
  obligationIdentity,
} from '../../hooks/adaptive-assurance-obligations.mjs';

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function normalizeTarget(value) {
  return String(value || '')
    .trim()
    .replaceAll('\\', '/')
    .replace(/^\.\//, '')
    .replace(/^devrules\//, '');
}

function targetOf(obligation) {
  return normalizeTarget(
    obligation.target
      || obligation.description
      || obligation.id
      || obligationIdentity(obligation),
  );
}

function actionIdentity(action) {
  if (typeof action === 'string') return normalizeTarget(action);
  if (!isObject(action)) return '';
  return normalizeTarget(
    action.target || action.path || action.id || action.description,
  );
}

function obligationForAction(action, obligations) {
  const identity = actionIdentity(action);
  if (!identity) return null;
  return obligations.find((obligation) => (
    [
      obligation.target,
      obligation.path,
      obligation.id,
      obligation.description,
      obligationIdentity(obligation),
    ]
      .map(normalizeTarget)
      .filter(Boolean)
      .includes(identity)
  )) || null;
}

function obligationAction(obligation, shape = null) {
  const target = targetOf(obligation);
  if (typeof shape === 'string') return target;
  return {
    ...(isObject(shape) ? shape : {}),
    id: obligation.obligationId || obligation.id,
    type: obligation.kind,
    kind: obligation.kind,
    target: target || undefined,
    description: obligation.description || undefined,
    requirement: obligation.requirement,
    blocking: obligation.requirement === 'required',
    sourceRouteIds: [
      ...(obligation.sourceRouteIds || [obligation.routeId]),
    ],
  };
}

function isSatisfied(obligation) {
  return ['satisfied', 'complete', 'completed', 'verified', 'passed', 'skipped']
    .includes(String(obligation.status || obligation.state || '').toLowerCase());
}

function uniqueObligations(obligations) {
  const selected = new Map();
  for (const obligation of obligations) {
    const key = obligationIdentity(obligation);
    const current = selected.get(key);
    if (!current || obligation.requirement === 'required') {
      selected.set(key, obligation);
    }
  }
  return [...selected.values()];
}

export function applyAdaptiveAssuranceToFlowProjection(
  projection,
  activationPlan = null,
) {
  if (!isObject(projection)) return projection;
  const obligations = uniqueObligations(
    Array.isArray(activationPlan?.obligations)
      ? activationPlan.obligations
      : [],
  );
  if (obligations.length === 0) return projection;

  const pending = obligations.filter((obligation) => !isSatisfied(obligation));
  const required = pending.filter(
    ({ requirement }) => requirement === 'required',
  );
  const recommended = pending.filter(
    ({ requirement }) => requirement === 'recommended',
  );
  const output = structuredClone(projection);
  const nextActionKeys = [
    'nextAction',
    'recommendedNextAction',
    'next',
    'currentAction',
  ];

  for (const key of nextActionKeys) {
    if (!(key in output)) continue;
    const current = obligationForAction(output[key], obligations);
    if (current?.requirement === 'recommended') {
      output[key] = required.length
        ? obligationAction(required[0], output[key])
        : null;
    } else if (!output[key] && required.length) {
      output[key] = obligationAction(required[0], output[key]);
    } else if (current) {
      output[key] = obligationAction(current, output[key]);
    }
  }

  output.nextRequiredAction = required.length
    ? obligationAction(required[0])
    : null;
  output.requiredPendingActions = required.map((obligation) => (
    obligationAction(obligation)
  ));
  output.suggestedNonBlockingActions = recommended.map((obligation) => (
    obligationAction(obligation)
  ));
  output.assurance = {
    status: activationPlan?.assurance?.status || null,
    profile: activationPlan?.assurance?.profile || null,
    requiredPendingCount: required.length,
    recommendedPendingCount: recommended.length,
    recommendedItemsBlockCompletion: false,
    nextActionSelection: 'required-first',
  };
  return output;
}
