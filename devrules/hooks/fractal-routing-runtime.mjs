import path from 'node:path';

import { classifyOutcomeMode } from './prompt-outcome-mode.mjs';
import { scopeRoutingPrompt } from './prompt-routing-scope.mjs';
import { mergeHookRegistries } from './cursor-routing-core.mjs';
import {
  attachFractalRecovery,
  normalizeRejectedRoutes,
} from './fractal-routing-recovery.mjs';
import {
  fileBytes,
  matchSignals,
  readJson,
} from './fractal-routing-support.mjs';
import {
  effectiveNode,
  matchNode,
  resolveDomainNodes,
  sortMatches,
} from './fractal-routing-matching.mjs';
import { finishRoute, selectDirectMatches } from './fractal-routing-finish.mjs';
import {
  injectLeafCards,
  leafCardDomains,
  leafCardLines,
} from './fractal-routing-cards.mjs';
import {
  applyPromptSelection,
  normalizePromptSelection,
  normalizeSelectedRoutes,
  selectionAgreement,
  selectionAssessment,
} from './fractal-routing-selection.mjs';

export { formatLeafCardAdvisory } from './fractal-routing-cards.mjs';
export {
  formatInvocationClosure,
  formatRouteInstruction,
  formatRoutingAdvisory,
  formatRoutingReceipt,
  ROUTING_REPLY_PRIVACY_NOTE,
} from './fractal-routing-format.mjs';

export const DEFAULT_DIRECT_ROUTE_BUDGET = 4;

// Applies the prompt-selection mode (and any recorded Agent choice) around
// finishRoute, then attaches the bounded leaf cards an Agent needs to choose
// when prompt routing is uncertain or unresolved.
function finishSelectedRoute(finishArgs, {
  promptSelection,
  selectedRoutes,
  resolveNode,
  nodesForDomain,
  rootDomains,
}) {
  const { matches, context } = finishArgs;
  const applied = applyPromptSelection({
    mode: promptSelection,
    matches,
    selectedRoutes,
    resolveNode,
  });
  const result = finishRoute({ ...finishArgs, matches: applied.matches });
  const receipt = result.receipt;
  let selection = applied.selection;
  if (selection?.status === 'agent-selected') {
    const lexicalSelected = selectDirectMatches({
      matches,
      context,
      prefix: finishArgs.prefix,
      maxRoutes: finishArgs.maxRoutes,
      rejectedRoutes: finishArgs.rejectedRoutes,
    }).selected.map(({ node }) => node.id);
    selection = {
      ...selection,
      lexicalSelected,
      ...selectionAgreement(lexicalSelected, receipt.selectedNodes.map(({ id }) => id)),
    };
  }
  receipt.promptSelection = promptSelection;
  receipt.agentSelection = selection;
  receipt.assessment = selectionAssessment(selection, receipt.assessment, {
    prompt: context.prompt,
    matchedDomains: finishArgs.matchedDomains,
  });
  receipt.leafCards = null;
  if (context.prompt && ['uncertain', 'unresolved'].includes(receipt.assessment.status)
    && selection?.status !== 'agent-selected') {
    const hints = selection?.hints || receipt.candidateRoutes;
    const domains = leafCardDomains({
      matchedDomains: finishArgs.matchedDomains,
      hints,
      rootDomains,
    });
    const cards = injectLeafCards(domains, (id) => leafCardLines(nodesForDomain(id)), finishArgs.prefix);
    if (cards.length > 0) {
      result.leafCards = { domains: cards };
      receipt.leafCards = {
        domains: cards.map(({ id }) => id),
        injected: cards.filter(({ lines }) => lines.length > 0).map(({ id }) => id),
        bytes: Buffer.byteLength(cards.flatMap(({ lines }) => lines).join('\n')),
      };
    }
  }
  return result;
}

function legacyRoute(rulesDir, context, {
  prefix,
  maxRoutes,
  fallbackReason,
  rejectedRoutes,
  promptSelection,
  selectedRoutes,
  eventIndexBytes = 0,
}) {
  const sharedPath = path.join(rulesDir, 'hooks', 'hooks.json');
  const localPath = path.join(rulesDir, 'hooks', 'hooks.local.json');
  const shared = readJson(sharedPath);
  const local = readJson(localPath);
  const sharedById = new Map((shared?.hooks || []).map((node) => [node.id, node]));
  const nodes = mergeHookRegistries(shared, local).map((node, order) => ({
    invocation_policy: sharedById.get(node.id)?.invocation_policy,
    disabledByFacts: sharedById.get(node.id)?.disabledByFacts,
    ...node,
    domain: node.domain || 'legacy',
    order,
  }));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const matches = sortMatches(nodes
    .map((node) => ({ node, hits: matchNode(node, context) }))
    .filter(({ hits }) => hits.length > 0));
  return finishSelectedRoute({
    mode: 'legacy',
    reason: fallbackReason,
    context,
    prefix,
    maxRoutes,
    matches,
    nodeById,
    loadDependency: (dependency) => nodeById.get(dependency.id) || null,
    matchedDomains: [],
    loadedDomains: [],
    domainCount: 0,
    evaluatedNodeCount: nodes.length,
    loadMetrics: {
      loadedNodeCount: nodes.length,
      catalogBytesRead: fileBytes(sharedPath) + fileBytes(localPath) + eventIndexBytes,
    },
    rejectedRoutes,
  }, {
    promptSelection,
    selectedRoutes,
    resolveNode: (id) => nodeById.get(id) || null,
    nodesForDomain: (domainId) => nodes.filter((node) => node.domain === domainId),
    rootDomains: [],
  });
}

export function routeFractalContext(rulesDir, {
  prompt = '',
  relPaths = [],
  command = '',
  prefix = '',
  maxRoutes = DEFAULT_DIRECT_ROUTE_BUDGET,
  recoveryMode = 'off',
  rejectedRoutes = [],
  promptSelection = 'lexical',
  selectedRoutes = [],
  facts = {},
  events = [],
} = {}) {
  const context = {
    prompt: String(prompt || ''),
    relPaths: (Array.isArray(relPaths) ? relPaths : []).map(String),
    command: String(command || ''),
    facts: facts && typeof facts === 'object' && !Array.isArray(facts) ? { ...facts } : {},
    events: (Array.isArray(events) ? events : [events]).map(String).filter(Boolean),
  };
  const scoped = scopeRoutingPrompt(context.prompt);
  context.scopedPrompt = scoped.activePrompt;
  context.excludedPromptSpans = scoped.excluded;
  context.outcomeMode = classifyOutcomeMode(context.prompt);
  const normalizedRejectedRoutes = normalizeRejectedRoutes(rejectedRoutes);
  const selectionOptions = {
    promptSelection: normalizePromptSelection(promptSelection),
    selectedRoutes: normalizeSelectedRoutes(selectedRoutes),
  };
  const root = readJson(path.join(rulesDir, 'routing', 'root.json'));
  const eventIndexPath = path.join(rulesDir, 'routing', 'recovery-index.json');
  const eventIndex = context.events.length ? readJson(eventIndexPath) : null;
  const eventIndexBytes = context.events.length ? fileBytes(eventIndexPath) : 0;
  const catalogUnavailable = root?.schemaVersion !== 1 || !Array.isArray(root.domains);
  const eventIndexUnavailable = context.events.length
    && (eventIndex?.schemaVersion !== 1 || eventIndex?.eventIndexVersion !== 1 || !Array.isArray(eventIndex.nodes));
  if (catalogUnavailable || eventIndexUnavailable) {
    const result = legacyRoute(rulesDir, context, {
      prefix,
      maxRoutes,
      fallbackReason: catalogUnavailable ? 'routing-catalog-unavailable' : 'event-index-unavailable',
      rejectedRoutes: normalizedRejectedRoutes,
      ...selectionOptions,
      eventIndexBytes,
    });
    return attachFractalRecovery(rulesDir, result, {
      context,
      prefix,
      recoveryMode,
      rejectedRoutes: normalizedRejectedRoutes,
    });
  }

  const eventDomainIds = new Set((eventIndex?.nodes || [])
    .filter((node) => node.event && context.events.includes(node.event)).map((node) => node.domain));
  const matchedDomains = root.domains
    .map((domain) => ({
      id: domain.id,
      via: [...matchSignals(domain.signals, { ...context, scopedPrompt: context.prompt }),
        ...(eventDomainIds.has(domain.id) ? ['event'] : [])],
    }))
    .filter(({ via }) => via.length > 0);
  const domainById = new Map(root.domains.map((domain) => [domain.id, domain]));
  const loadedDomains = [];
  const loadedDomainIds = new Set();
  const nodeById = new Map();
  const rootPath = path.join(rulesDir, 'routing', 'root.json');
  const localPath = path.join(rulesDir, 'hooks', 'hooks.local.json');
  const localRegistry = readJson(localPath);
  const loadMetrics = {
    loadedNodeCount: 0,
    catalogBytesRead: fileBytes(rootPath) + fileBytes(localPath) + eventIndexBytes,
  };
  const localNodes = (Array.isArray(localRegistry?.hooks) ? localRegistry.hooks : [])
    .filter((node) => node?.id)
    .map((node, index) => ({
      ...node,
      domain: node.domain || 'local',
      order: Number.isSafeInteger(node.order) ? node.order : 1_000_000 + index,
    }));
  const localById = new Map(localNodes.map((node) => [node.id, node]));

  function loadDomain(domainId) {
    if (loadedDomainIds.has(domainId)) return;
    const domain = domainById.get(domainId);
    if (!domain) return;
    const manifest = String(domain.manifest || '');
    if (!/^routing\/domains\/[a-z0-9-]+\.json$/.test(manifest)) return;
    const manifestPath = path.join(rulesDir, manifest);
    const source = readJson(manifestPath);
    if (source?.schemaVersion !== 1 || source.id !== domain.id) return;
    loadedDomainIds.add(domainId);
    loadedDomains.push(domainId);
    const nodes = resolveDomainNodes(domain, source, root);
    loadMetrics.loadedNodeCount += nodes.length;
    loadMetrics.catalogBytesRead += fileBytes(manifestPath);
    for (const node of nodes) {
      nodeById.set(node.id, effectiveNode(node, localById));
    }
  }

  for (const domain of matchedDomains) loadDomain(domain.id);
  const matches = [];
  const evaluatedIds = new Set();
  for (const node of nodeById.values()) {
    evaluatedIds.add(node.id);
    const hits = matchNode(node, context);
    if (hits.length > 0) matches.push({ node, hits });
  }
  for (const localNode of localNodes) {
    if (evaluatedIds.has(localNode.id)) continue;
    evaluatedIds.add(localNode.id);
    const hits = matchNode(localNode, context);
    if (hits.length > 0) matches.push({ node: localNode, hits });
  }

  let ownerIndex = eventIndex;
  function resolveNode(id) {
    if (nodeById.has(id)) return nodeById.get(id);
    if (localById.has(id)) return localById.get(id);
    if (!ownerIndex) {
      ownerIndex = readJson(eventIndexPath);
      loadMetrics.catalogBytesRead += fileBytes(eventIndexPath);
    }
    const owner = (ownerIndex?.nodes || []).find((node) => node.id === id)?.domain;
    if (owner) loadDomain(owner);
    return nodeById.get(id) || null;
  }

  const result = finishSelectedRoute({
    mode: 'fractal',
    context,
    prefix,
    maxRoutes,
    matches: sortMatches(matches),
    nodeById,
    loadDependency: (dependency) => {
      if (dependency.domain && dependency.domain !== 'local') loadDomain(dependency.domain);
      return nodeById.get(dependency.id) || localById.get(dependency.id) || null;
    },
    matchedDomains,
    loadedDomains,
    domainCount: root.domains.length,
    evaluatedNodeCount: evaluatedIds.size,
    loadMetrics,
    rejectedRoutes: normalizedRejectedRoutes,
  }, {
    ...selectionOptions,
    resolveNode,
    nodesForDomain: (domainId) => {
      loadDomain(domainId);
      return [...nodeById.values()].filter((node) => node.domain === domainId);
    },
    rootDomains: root.domains,
  });
  return attachFractalRecovery(rulesDir, result, {
    context,
    prefix,
    recoveryMode,
    rejectedRoutes: normalizedRejectedRoutes,
  });
}
