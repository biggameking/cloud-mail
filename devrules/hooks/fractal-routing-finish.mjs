import { collectHookTargets } from './cursor-routing-core.mjs';
import { normalizeActivationContract } from './workflow-activation-core.mjs';
import { isProtectedRoute, routeDisabledByFacts } from './fractal-routing-support.mjs';
import {
  assessRoute,
  completionGateGovernance,
  dependencyRef,
  evidenceStrength,
} from './fractal-routing-matching.mjs';

// Direct selection: rank order, one route per primary target, and the route
// budget for optional routes. Shared by finishRoute and by shadow comparison.
export function selectDirectMatches({ matches, context, prefix, maxRoutes, rejectedRoutes }) {
  const selected = [];
  const selectedTargets = new Set();
  const excludedCandidates = [];
  const rejectedIds = new Set(rejectedRoutes.map(({ id }) => id));
  const rejectedMatches = [];
  for (const match of matches) {
    if (rejectedIds.has(match.node.id)) {
      rejectedMatches.push({
        id: match.node.id,
        domain: match.node.domain,
        via: match.hits,
        reason: 'agent-rejected',
      });
      continue;
    }
    const targets = collectHookTargets(match.node, {
      prefix,
      context: { text: context.prompt, facts: context.facts },
    });
    const target = targets.primaryTarget;
    if (!target || selectedTargets.has(target)) continue;
    // The budget bounds optional routes only; a protected release, authority,
    // or core-invariant obligation is never evicted by lower-ranked matches.
    if (selected.length >= maxRoutes && !isProtectedRoute(match.node)) {
      excludedCandidates.push({
        id: match.node.id,
        domain: match.node.domain,
        target,
        via: match.hits,
        reason: 'route-budget',
      });
      continue;
    }
    selectedTargets.add(target);
    selected.push({ ...match, target, targets });
  }

  return { selected, excludedCandidates, rejectedMatches };
}

export function finishRoute({
  mode,
  reason = '',
  context,
  prefix,
  maxRoutes,
  matches,
  nodeById,
  loadDependency,
  matchedDomains,
  loadedDomains,
  domainCount,
  evaluatedNodeCount,
  loadMetrics,
  rejectedRoutes,
}) {
  const { selected, excludedCandidates, rejectedMatches } = selectDirectMatches({
    matches,
    context,
    prefix,
    maxRoutes,
    rejectedRoutes,
  });
  const rejectedIds = new Set(rejectedRoutes.map(({ id }) => id));
  const directIds = new Set(selected.map(({ node }) => node.id));
  const orderedNodes = [];
  const visited = new Set();
  const visiting = new Set();
  const unresolvedDependencies = [];
  function visit(node) {
    if (!node || visited.has(node.id)) return;
    if (visiting.has(node.id)) {
      unresolvedDependencies.push({ id: node.id, reason: 'runtime-cycle' });
      return;
    }
    visiting.add(node.id);
    for (const value of Array.isArray(node.requires) ? node.requires : []) {
      const dependency = dependencyRef(value, node.domain);
      if (!dependency) continue;
      if (rejectedIds.has(dependency.id)) {
        unresolvedDependencies.push({ ...dependency, requiredBy: node.id, reason: 'rejected-dependency' });
        continue;
      }
      let required = nodeById.get(dependency.id);
      if (!required) {
        required = loadDependency(dependency);
        if (required) nodeById.set(required.id, required);
      }
      if (!required) {
        unresolvedDependencies.push({
          id: dependency.id,
          domain: dependency.domain,
          requiredBy: node.id,
          reason: 'missing-dependency',
        });
        continue;
      }
      if (routeDisabledByFacts(required, context.facts)) {
        unresolvedDependencies.push({ ...dependency, requiredBy: node.id, reason: 'disabled-dependency' });
        continue;
      }
      visit(required);
    }
    visiting.delete(node.id);
    visited.add(node.id);
    orderedNodes.push(node);
  }
  for (const { node } of selected) visit(node);
  // A budget-excluded candidate that the dependency closure still routes is not excluded.
  const closureIds = new Set(orderedNodes.map((node) => node.id));
  for (let index = excludedCandidates.length - 1; index >= 0; index -= 1) {
    if (closureIds.has(excludedCandidates[index].id)) excludedCandidates.splice(index, 1);
  }
  const assessment = assessRoute({
    selected,
    matchedDomains,
    excludedCandidates,
    unresolvedDependencies,
    rejectedMatchCount: rejectedMatches.length,
  });
  const candidateRoutes = [
    ...selected.map(({ node, hits, target, targets }) => ({
      id: node.id,
      domain: node.domain,
      target,
      disposition: 'selected',
      via: hits,
      evidenceStrength: evidenceStrength(hits),
      invocationPolicy: targets.invocationPolicy,
    })),
    ...excludedCandidates.map((candidate) => ({
      id: candidate.id,
      domain: candidate.domain,
      target: candidate.target,
      disposition: 'excluded',
      via: candidate.via,
      evidenceStrength: evidenceStrength(candidate.via),
      reason: candidate.reason,
    })),
  ];

  const matchById = new Map(selected.map((match) => [match.node.id, match]));
  const routes = [];
  const routedTargets = new Set();
  for (const node of orderedNodes) {
    const targets = matchById.get(node.id)?.targets || collectHookTargets(node, {
      prefix,
      context: { text: context.prompt, facts: context.facts },
    });
    const target = targets.primaryTarget;
    if (!target || routedTargets.has(target)) continue;
    routedTargets.add(target);
    routes.push({
      id: node.id,
      domain: node.domain,
      target,
      invocationPolicy: targets.invocationPolicy,
      requiredReads: targets.requiredReads,
      conditionalRoutes: targets.conditionalRoutes,
      suggestedAssets: targets.suggestedAssets,
      authorityGates: targets.authorityGates,
      skipPolicy: targets.skipPolicy,
      protectedAction: targets.protectedAction,
      activationContract: normalizeActivationContract(node.activationContract),
      governance: completionGateGovernance(node),
      dependency: !directIds.has(node.id),
      hit: matchById.get(node.id)?.hits?.join(',') || `required-by:${orderedNodes.find(
        (candidate) => (candidate.requires || []).some((value) => dependencyRef(value, candidate.domain)?.id === node.id),
      )?.id || 'selected-route'}`,
    });
  }

  const requiredConsiderations = [];
  const requiredReads = [];
  const conditionalRoutes = [];
  const suggestedAssets = [];
  const authorityGates = [];
  const activationContracts = [];
  const bucketSeen = new Set();
  function addTarget(bucket, kind, route, target) {
    const key = `${kind}:${target}`;
    if (bucketSeen.has(key)) return;
    bucketSeen.add(key);
    bucket.push({ id: route.id, domain: route.domain, target });
  }
  for (const route of routes) {
    if (['core_invariant', 'default_standard'].includes(route.invocationPolicy)) {
      requiredConsiderations.push({
        id: route.id,
        domain: route.domain,
        invocationPolicy: route.invocationPolicy,
        skipPolicy: route.skipPolicy,
      });
    }
    addTarget(requiredReads, 'required', route, route.target);
    for (const target of route.requiredReads) addTarget(requiredReads, 'required', route, target);
    for (const target of route.conditionalRoutes) addTarget(conditionalRoutes, 'conditional', route, target);
    for (const target of route.suggestedAssets) addTarget(suggestedAssets, 'suggested', route, target);
    for (const target of route.authorityGates) addTarget(authorityGates, 'authority', route, target);
    if (route.activationContract) {
      activationContracts.push({ id: route.id, domain: route.domain, contract: route.activationContract });
    }
  }

  return {
    routes,
    receipt: {
      schemaVersion: 3,
      mode,
      reason,
      assessment,
      promptIntent: {
        outcomeMode: context.outcomeMode,
        excludedSpans: context.excludedPromptSpans,
        semanticValidation: context.prompt ? 'agent-required' : 'not-applicable',
        reasoningEffort: 'host-owned',
      },
      matchedDomains,
      loadedDomains,
      domainCount,
      evaluatedNodeCount,
      loadedNodeCount: loadMetrics.loadedNodeCount,
      catalogBytesRead: loadMetrics.catalogBytesRead,
      selectedNodes: selected.map(({ node, hits }) => ({
        id: node.id,
        domain: node.domain,
        via: hits,
      })),
      dependencyClosure: orderedNodes.filter((node) => !directIds.has(node.id)).map((node) => ({
        id: node.id,
        domain: node.domain,
      })),
      candidateRoutes,
      excludedCandidates,
      rejectedRoutes,
      rejectedMatches,
      unresolvedDependencies,
      requiredConsiderations,
      requiredReads,
      conditionalRoutes,
      suggestedAssets,
      authorityGates,
      activationContracts,
      protectedAction: routes
        .filter(({ protectedAction }) => protectedAction)
        .map(({ id, domain, protectedAction: action }) => ({ id, domain, ...action })),
    },
  };
}
