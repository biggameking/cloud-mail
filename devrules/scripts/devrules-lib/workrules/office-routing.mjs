import fs from 'node:fs';
import path from 'node:path';

import { collectHookTargets } from '../../../hooks/cursor-routing-core.mjs';
import { routeDisabledByFacts } from '../../../hooks/fractal-routing-support.mjs';
import { normalizeActivationContract } from '../../../hooks/workflow-activation-core.mjs';
import { classifyWorkRulesOfficeIntent } from './office-intent.mjs';

const DOMAIN_MANIFEST = 'routing/domains/content-localization.json';
const ROUTE_ID = 'workrules-office-task';

function readOfficeNode(root) {
  const manifestPath = path.join(root, DOMAIN_MANIFEST);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.schemaVersion !== 1 || manifest.id !== 'content-localization') {
    throw new Error(`${DOMAIN_MANIFEST} is not the canonical content-localization domain`);
  }
  const node = (manifest.nodes || []).find((candidate) => candidate?.id === ROUTE_ID);
  if (!node) throw new Error(`${DOMAIN_MANIFEST} does not declare ${ROUTE_ID}`);
  return {
    invocation_policy: 'evidence_triggered',
    ...(manifest.defaults || {}),
    ...node,
    domain: 'content-localization',
  };
}

function completionGovernance(node) {
  return {
    enforcement: String(node.enforcement || 'advisory'),
    governs: String(node.governs || 'agent'),
    sideEffects: String(node.side_effects || 'none'),
    completionGateMode: node.completionGate?.mode || 'advisory',
    completionEvidence: 'machine-observable',
  };
}

function uniqueById(entries) {
  const seen = new Set();
  return entries.filter((entry) => {
    const key = entry?.id || JSON.stringify(entry);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Compose the authored WorkRules node into the official routing-query result.
 *
 * This is intentionally a facade overlay rather than a thirteenth root domain.
 * The route definition still lives in the canonical content-localization domain
 * manifest. The overlay only makes that one cross-domain facade node eligible
 * before root-domain pruning would otherwise hide it.
 */
export function composeWorkRulesOfficeRoute({
  root,
  result,
  prompt,
  prefix = '',
  facts = {},
  maxRoutes = Number.POSITIVE_INFINITY,
} = {}) {
  let classification = classifyWorkRulesOfficeIntent(prompt);
  const node = classification.matched ? readOfficeNode(root) : null;
  if (routeDisabledByFacts(node, facts)) {
    classification = classifyWorkRulesOfficeIntent(prompt, { workrulesEnabled: false });
  }
  const baseResult = result && typeof result === 'object'
    ? result
    : { routes: [], receipt: null };
  if (!classification.matched) {
    return {
      ...baseResult,
      workrules: classification,
    };
  }
  if (baseResult.receipt?.rejectedRoutes?.some(({ id }) => id === ROUTE_ID)) {
    return { ...baseResult, workrules: { ...classification, routeDisposition: 'agent-rejected' } };
  }
  const composition = {
    family: classification.family,
    compositionRole: classification.compositionRole,
    primaryOwner: classification.primaryOwner,
    externalEffectRequested: classification.externalEffectRequested,
  };
  if ((baseResult.routes || []).some((route) => route.id === ROUTE_ID)) {
    return {
      ...baseResult,
      routes: baseResult.routes.map((route) => route.id === ROUTE_ID ? {
        ...route,
        compositionRole: classification.compositionRole,
        officeFamily: classification.family,
        primaryOwner: classification.primaryOwner,
      } : route),
      receipt: baseResult.receipt ? { ...baseResult.receipt, workrulesComposition: composition } : null,
      workrules: {
        ...classification,
        routeDisposition: 'already-selected',
      },
    };
  }

  const priorRoutes = [...(baseResult.routes || [])];
  const parsedRouteBudget = Number(maxRoutes);
  const routeBudget = Number.isInteger(parsedRouteBudget) && parsedRouteBudget >= 0
    ? parsedRouteBudget
    : Number.POSITIVE_INFINITY;
  if (priorRoutes.filter((route) => !route.dependency).length >= routeBudget) {
    return {
      ...baseResult,
      workrules: {
        ...classification,
        routeDisposition: 'deferred-route-budget',
      },
    };
  }

  const targets = collectHookTargets(node, {
    prefix,
    context: { text: prompt, facts },
  });
  const route = {
    id: node.id,
    domain: node.domain,
    target: targets.primaryTarget,
    invocationPolicy: targets.invocationPolicy,
    requiredReads: targets.requiredReads,
    conditionalRoutes: targets.conditionalRoutes,
    suggestedAssets: targets.suggestedAssets,
    authorityGates: targets.authorityGates,
    skipPolicy: targets.skipPolicy,
    protectedAction: targets.protectedAction,
    activationContract: normalizeActivationContract(node.activationContract),
    governance: completionGovernance(node),
    dependency: false,
    hit: `workrules-office-intent:${classification.family}`,
    compositionRole: classification.compositionRole,
    officeFamily: classification.family,
    primaryOwner: classification.primaryOwner,
  };

  const routes = classification.compositionRole === 'primary'
    ? [route, ...priorRoutes]
    : [...priorRoutes, route];
  const receipt = baseResult.receipt
    ? {
      ...baseResult.receipt,
      assessment: priorRoutes.length === 0
        ? { status: 'direct', reason: 'workrules-office-composition', advisory: true }
        : baseResult.receipt.assessment,
      selectedNodes: uniqueById([
        ...(baseResult.receipt.selectedNodes || []),
        { id: ROUTE_ID, domain: 'content-localization', via: ['workrules-office-intent'] },
      ]),
      candidateRoutes: uniqueById([
        ...(baseResult.receipt.candidateRoutes || []),
        {
          id: ROUTE_ID,
          domain: 'content-localization',
          target: route.target,
          disposition: 'selected',
          via: ['workrules-office-intent'],
          evidenceStrength: 'direct',
          invocationPolicy: route.invocationPolicy,
        },
      ]),
      workrulesComposition: {
        family: classification.family,
        compositionRole: classification.compositionRole,
        primaryOwner: classification.primaryOwner,
        externalEffectRequested: classification.externalEffectRequested,
      },
    }
    : {
      schemaVersion: 3,
      mode: 'workrules-facade',
      reason: 'workrules-office-composition',
      assessment: { status: 'direct', reason: 'workrules-office-composition', advisory: true },
      matchedDomains: [],
      loadedDomains: ['content-localization'],
      domainCount: null,
      evaluatedNodeCount: 1,
      loadedNodeCount: 1,
      catalogBytesRead: 0,
      selectedNodes: [{ id: ROUTE_ID, domain: 'content-localization', via: ['workrules-office-intent'] }],
      dependencyClosure: [],
      candidateRoutes: [{
        id: ROUTE_ID,
        domain: 'content-localization',
        target: route.target,
        disposition: 'selected',
        via: ['workrules-office-intent'],
        evidenceStrength: 'direct',
        invocationPolicy: route.invocationPolicy,
      }],
      excludedCandidates: [],
      rejectedRoutes: [],
      rejectedMatches: [],
      unresolvedDependencies: [],
      requiredConsiderations: [],
      requiredReads: [],
      conditionalRoutes: [],
      suggestedAssets: [],
      authorityGates: [],
      activationContracts: [],
      protectedAction: [],
      workrulesComposition: {
        family: classification.family,
        compositionRole: classification.compositionRole,
        primaryOwner: classification.primaryOwner,
        externalEffectRequested: classification.externalEffectRequested,
      },
    };

  return {
    ...baseResult,
    routes,
    receipt,
    workrules: {
      ...classification,
      routeDisposition: 'selected',
    },
  };
}
