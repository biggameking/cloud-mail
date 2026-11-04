import { resolveCompletionGateMode } from './workflow-completion-policy.mjs';
import {
  matchSignals,
  routeDisabledByFacts,
} from './fractal-routing-support.mjs';

export function resolveDomainNodes(domain, source, root) {
  const defaults = source?.defaults && typeof source.defaults === 'object'
    ? source.defaults
    : {};
  return (Array.isArray(source?.nodes) ? source.nodes : []).map((node, index) => ({
    invocation_policy: root?.defaultInvocationPolicy || 'evidence_triggered',
    ...defaults,
    ...node,
    domain: domain.id,
    order: Number.isSafeInteger(node?.order) ? node.order : index,
    requires: Array.isArray(node?.requires) ? node.requires : (defaults.requires || []),
    outputs: Array.isArray(node?.outputs) ? node.outputs : (defaults.outputs || []),
    verification: Array.isArray(node?.verification) ? node.verification : (defaults.verification || []),
  }));
}

export function dependencyRef(value, defaultDomain) {
  if (typeof value === 'string' && value) return { id: value, domain: defaultDomain };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = String(value.id || '').trim();
  if (!id) return null;
  return {
    id,
    domain: String(value.domain || defaultDomain || '').trim(),
  };
}

function routePriority(node) {
  return Number.isSafeInteger(node?.routingPriority) ? node.routingPriority : 0;
}

export function completionGateGovernance(node) {
  const enforcement = String(node?.enforcement || 'advisory');
  const governs = String(node?.governs || 'agent');
  const sideEffects = String(node?.side_effects || 'none');
  const completionGateMode = resolveCompletionGateMode({
    explicitMode: node?.completionGate?.mode || '',
    enforcement,
  });
  return {
    enforcement,
    governs,
    sideEffects,
    completionGateMode,
    completionEvidence: 'machine-observable',
  };
}

export function sortMatches(matches) {
  return matches.sort((left, right) =>
    routePriority(right.node) - routePriority(left.node)
    || left.node.order - right.node.order
    || left.node.id.localeCompare(right.node.id));
}

export function evidenceStrength(hits) {
  return hits.length > 1 ? 'corroborated' : 'direct';
}

export function assessRoute({
  selected,
  matchedDomains,
  excludedCandidates,
  unresolvedDependencies,
  rejectedMatchCount,
}) {
  if (selected.length === 0) {
    return {
      status: 'unresolved',
      reason: rejectedMatchCount > 0
        ? 'all-direct-matches-rejected'
        : matchedDomains.length > 0
        ? 'matched-domain-without-leaf'
        : 'no-domain-or-leaf-match',
      advisory: true,
    };
  }
  if (unresolvedDependencies.length > 0) {
    return {
      status: 'uncertain',
      reason: 'unresolved-dependency',
      advisory: true,
    };
  }
  if (excludedCandidates.length > 0) {
    return {
      status: 'uncertain',
      reason: 'route-budget-exclusion',
      advisory: true,
    };
  }
  if (rejectedMatchCount > 0) {
    return {
      status: 'uncertain',
      reason: 'direct-match-rejected',
      advisory: true,
    };
  }
  return {
    status: 'direct',
    reason: 'signals-selected',
    advisory: true,
  };
}

export function effectiveNode(node, localById) {
  const local = localById.get(node.id);
  if (!local) return node;
  return {
    ...local,
    id: node.id,
    domain: local.domain || node.domain,
    order: node.order,
    kind: local.kind || node.kind,
    invocation_policy: local.invocation_policy || node.invocation_policy,
    impactScope: local.impactScope || node.impactScope,
    requires: Array.isArray(local.requires) ? local.requires : node.requires,
    disabledByFacts: local.disabledByFacts ?? node.disabledByFacts,
  };
}

export function matchNode(node, context) {
  if (routeDisabledByFacts(node, context.facts)) return [];
  const hits = matchSignals({
    id: node?.id,
    promptPatterns: node?.promptPatterns,
    pathPatterns: node?.pathPatterns,
    commandPatterns: node?.commandPatterns,
    outcomeSignals: node?.outcomeSignals,
    excludedOutcomeModes: node?.excludedOutcomeModes,
  }, node?.invocation_policy === 'explicit_protected'
    ? { ...context, scopedPrompt: context.prompt } : context);
  if (node?.event && context.events?.includes(node.event)) hits.push('event');
  return [...new Set(hits)];
}
