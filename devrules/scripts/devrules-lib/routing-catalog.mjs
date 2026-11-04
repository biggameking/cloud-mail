import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteFile } from './safe-files.mjs';
import {
  bootstrapImpact,
  HOOK_DOMAIN,
  HOOK_KIND,
  HOOK_REQUIRES,
  ROUTING_DOMAIN_DEFINITIONS,
  ROUTING_OWNERSHIP_SCHEMA,
} from './routing-catalog-bootstrap.mjs';
import { validateActivationContract } from '../../hooks/workflow-activation-core.mjs';
import {
  LEAF_CARD_DIR,
  leafCardPath,
  renderLeafCardFile,
} from '../../hooks/fractal-routing-cards.mjs';

const ROOT_REL = 'routing/root.json';
const DOMAIN_DIR_REL = 'routing/domains';
const REGISTRY_REL = 'hooks/hooks.json';
const RECOVERY_INDEX_REL = 'routing/recovery-index.json';
const IMPACT_SCOPES = new Set(['local', 'cross-domain', 'global']);
const NODE_KINDS = new Set(['domain', 'workflow', 'policy', 'check', 'adapter']);
const INVOCATION_POLICIES = new Set([
  'core_invariant',
  'default_standard',
  'evidence_triggered',
  'suggested_asset',
  'explicit_protected',
]);
const COMPLETION_GATE_MODES = new Set(['advisory', 'enforced']);

function jsonText(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function readJson(filePath) {
  const content = await fs.readFile(filePath, 'utf8');
  try {
    return JSON.parse(content);
  } catch (error) {
    throw new Error(`${filePath} is not valid JSON: ${error.message}`);
  }
}

function domainManifestRel(domainId) {
  return `${DOMAIN_DIR_REL}/${domainId}.json`;
}

function normalizeRequires(value) {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => typeof entry === 'string' ? entry : entry?.id).filter(Boolean);
}

function normalizeDependencyRefs(value, defaultDomain) {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    if (typeof entry === 'string') return { id: entry, domain: defaultDomain, explicitDomain: false };
    return {
      id: String(entry?.id || ''),
      domain: String(entry?.domain || defaultDomain || ''),
      explicitDomain: Boolean(entry?.domain),
    };
  }).filter((entry) => entry.id);
}

function resolveNode(domain, defaults, node, root) {
  return {
    invocation_policy: root.defaultInvocationPolicy || 'evidence_triggered',
    ...defaults,
    ...node,
    domain: domain.id,
    requires: Array.isArray(node.requires) ? node.requires : (defaults.requires || []),
    outputs: Array.isArray(node.outputs) ? node.outputs : (defaults.outputs || []),
    verification: Array.isArray(node.verification) ? node.verification : (defaults.verification || []),
  };
}

export async function loadRoutingCatalog(devrulesRoot) {
  const rootPath = path.join(devrulesRoot, ROOT_REL);
  const root = await readJson(rootPath);
  if (root.schemaVersion !== 1 || !Array.isArray(root.domains)) {
    throw new Error(`${ROOT_REL} must use schemaVersion 1 and declare domains`);
  }
  const domains = [];
  const nodes = [];
  for (const rootDomain of root.domains) {
    const manifest = String(rootDomain?.manifest || '');
    if (!/^routing\/domains\/[a-z0-9-]+\.json$/.test(manifest)) {
      throw new Error(`routing domain ${rootDomain?.id || '<unknown>'} has unsafe manifest path: ${manifest || '<empty>'}`);
    }
    const source = await readJson(path.join(devrulesRoot, manifest));
    const domain = { ...rootDomain, source };
    domains.push(domain);
    for (const node of source.nodes || []) {
      nodes.push(resolveNode(rootDomain, source.defaults || {}, node, root));
    }
  }
  return { root, domains, nodes };
}

function compiledHook(node) {
  const { order, ...hook } = node;
  return {
    ...hook,
    requires: normalizeRequires(hook.requires),
  };
}

export function compileHookRegistry(catalog) {
  const orderedNodes = [...catalog.nodes].sort((left, right) => left.order - right.order);
  return {
    schemaVersion: 3,
    description: 'Generated compatibility registry compiled from routing/root.json and routing/domains/*.json; edit the routing catalog, not this file.',
    generatedFrom: ROOT_REL,
    catalogSchemaVersion: catalog.root.schemaVersion,
    ownershipSchema: catalog.root.ownershipSchema,
    hooks: orderedNodes.map(compiledHook),
  };
}

function recoveryTarget(node) {
  const workflow = (node.workflows || []).find((entry) =>
    entry?.primary === true && entry.activation === 'always');
  if (workflow?.target) {
    const target = String(workflow.target).replace(/\\/g, '/').replace(/^\.\//, '');
    return target.startsWith('workflows/') || target.startsWith('devrules/')
      ? target
      : `workflows/${target}`;
  }
  const read = (node.read || []).find((entry) =>
    entry?.primary === true && entry.activation === 'always');
  return String(read?.target || 'always-readme.md').replace(/\\/g, '/').replace(/^\.\//, '');
}

export function compileRecoveryIndex(catalog) {
  const orderedNodes = [...catalog.nodes].sort((left, right) =>
    left.order - right.order || left.id.localeCompare(right.id));
  return {
    schemaVersion: 1,
    eventIndexVersion: 1,
    description: 'Generated recovery and exact-event ownership metadata compiled from the authored routing catalog; edit domain manifests, not this file.',
    generatedFrom: ROOT_REL,
    catalogSchemaVersion: catalog.root.schemaVersion,
    nodes: orderedNodes.map((node) => ({
      id: node.id,
      domain: node.domain,
      ...(node.event ? { event: node.event } : {}),
      kind: node.kind,
      impactScope: node.impactScope,
      order: node.order,
      routingPriority: Number.isSafeInteger(node.routingPriority) ? node.routingPriority : 0,
      target: recoveryTarget(node),
      when: String(node.when || ''),
      promptPatterns: Array.isArray(node.promptPatterns) ? node.promptPatterns : [],
      ...(node.outcomeSignals ? { outcomeSignals: node.outcomeSignals } : {}),
      ...(node.excludedOutcomeModes ? { excludedOutcomeModes: node.excludedOutcomeModes } : {}),
      ...(node.disabledByFacts ? { disabledByFacts: node.disabledByFacts, invocation_policy: node.invocation_policy } : {}),
      pathPatterns: Array.isArray(node.pathPatterns) ? node.pathPatterns : [],
      commandPatterns: Array.isArray(node.commandPatterns) ? node.commandPatterns : [],
    })),
  };
}

// One generated leaf card per domain: the compact choice surface an Agent reads
// instead of the full domain manifest.
export function compileLeafCards(catalog) {
  return catalog.domains.map((domain) => ({
    relPath: leafCardPath(domain.id),
    content: renderLeafCardFile(domain, catalog.nodes.filter((node) => node.domain === domain.id)),
  }));
}

async function orphanLeafCards(devrulesRoot, cards) {
  const expected = new Set(cards.map(({ relPath }) => path.basename(relPath)));
  const names = await fs.readdir(path.join(devrulesRoot, LEAF_CARD_DIR)).catch(() => []);
  return names.filter((name) => name.endsWith('.md') && name !== 'README.md' && !expected.has(name))
    .map((name) => `${LEAF_CARD_DIR}/${name}`);
}

function outcomeSignalIssues(signals, label) {
  const issues = [];
  const modes = new Set(['executable', 'read_only', 'unspecified']);
  const checkModes = (value, name) => {
    if (!Array.isArray(value) || !value.length
      || value.some((mode) => !modes.has(mode)) || new Set(value).size !== value.length) {
      issues.push(`${label} ${name} needs unique supported outcome modes`);
    }
  };
  if (signals?.excludedOutcomeModes !== undefined) checkModes(signals.excludedOutcomeModes, 'excludedOutcomeModes');
  const outcome = signals?.outcomeSignals;
  if (outcome === undefined) return issues;
  if (!outcome || typeof outcome !== 'object' || Array.isArray(outcome)) return [`${label} outcomeSignals must be an object`];
  for (const key of Object.keys(outcome)) {
    if (!['modes', 'promptPatterns', 'excludePromptPatterns', 'phases'].includes(key)) issues.push(`${label} outcomeSignals has unsupported field ${key}`);
  }
  checkModes(outcome.modes, 'outcomeSignals.modes');
  if (outcome.phases !== undefined && (!Array.isArray(outcome.phases) || !outcome.phases.length
    || outcome.phases.some((phase) => !['diagnose', 'implement', 'verify'].includes(phase))
    || new Set(outcome.phases).size !== outcome.phases.length)) {
    issues.push(`${label} outcomeSignals.phases needs unique outcome phases (diagnose|implement|verify)`);
  }
  for (const field of ['promptPatterns', 'excludePromptPatterns']) {
    const patterns = outcome[field];
    if (field === 'excludePromptPatterns' && patterns === undefined) continue;
    if (field === 'promptPatterns' && patterns === undefined && outcome.phases !== undefined) continue;
    if (!Array.isArray(patterns) || (field === 'promptPatterns' && !patterns.length)) {
      issues.push(`${label} outcomeSignals.${field} needs a pattern array`);
      continue;
    }
    for (const pattern of patterns) {
      if (typeof pattern !== 'string' || !pattern.trim()) {
        issues.push(`${label} outcomeSignals.${field} has an empty or non-string pattern`);
        continue;
      }
      try { new RegExp(pattern, 'i'); } catch {
        issues.push(`${label} outcomeSignals.${field} has an invalid pattern`);
      }
    }
  }
  return issues;
}

function dependencyCycles(nodesById) {
  const cycles = [];
  const visiting = new Set();
  const visited = new Set();
  const stack = [];
  function visit(id) {
    if (visiting.has(id)) {
      const start = stack.indexOf(id);
      cycles.push([...stack.slice(start), id]);
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    stack.push(id);
    const node = nodesById.get(id);
    for (const dependency of normalizeRequires(node?.requires)) {
      if (nodesById.has(dependency)) visit(dependency);
    }
    stack.pop();
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of nodesById.keys()) visit(id);
  return cycles;
}

export function validateRoutingCatalog(catalog) {
  const issues = [];
  const domainIds = catalog.domains.map((domain) => domain.id);
  if (new Set(domainIds).size !== domainIds.length) {
    issues.push('root domain ids must be unique');
  }
  if (
    !catalog.root.ownershipSchema
    || JSON.stringify(catalog.root.ownershipSchema) !== JSON.stringify(ROUTING_OWNERSHIP_SCHEMA)
  ) {
    issues.push('root ownershipSchema must match the supported shared/seed/local contract');
  }
  if (catalog.root.defaultInvocationPolicy
    && !INVOCATION_POLICIES.has(catalog.root.defaultInvocationPolicy)) {
    issues.push('root defaultInvocationPolicy must be a supported invocation policy');
  }
  if (
    catalog.root.invocationPolicySchema
    && JSON.stringify(Object.keys(catalog.root.invocationPolicySchema))
      !== JSON.stringify([...INVOCATION_POLICIES])
  ) {
    issues.push('root invocationPolicySchema must declare every supported invocation lane in stable order');
  }
  // The bound is a review signal, not a target: it exists so that adding a domain is a
  // deliberate act instead of a side effect of appending a node. It moved from 12 to 13 for
  // the trading domain, which the catalog was missing — trading has its own authority, so
  // its rules were otherwise absorbed into the general engineering layer and would have
  // drifted there. Raise it again only with the same kind of reason.
  if (domainIds.length > 13) {
    issues.push(`root domain count ${domainIds.length} exceeds the 13-domain review signal`);
  }
  const orders = new Set();
  const nodesById = new Map();
  for (const domain of catalog.root.domains) issues.push(...outcomeSignalIssues(domain.signals, `domain ${domain.id}`));
  for (const domain of catalog.domains) {
    if (domain.source.schemaVersion !== 1) {
      issues.push(`${domain.manifest} must use schemaVersion 1`);
    }
    if (domain.source.id !== domain.id) {
      issues.push(`${domain.manifest} id must equal root domain ${domain.id}`);
    }
    if (!String(domain.description || '').trim() || !String(domain.primaryTarget || '').trim()) {
      issues.push(`domain ${domain.id} needs description and primaryTarget`);
    }
  }
  for (const node of catalog.nodes) {
    const label = node.id || '<unknown>';
    issues.push(...outcomeSignalIssues(node, `node ${label}`));
    if (node.disabledByFacts !== undefined) {
      const keys = node.disabledByFacts;
      if (!Array.isArray(keys) || !keys.length
        || keys.some((key) => typeof key !== 'string' || !/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/.test(key))
        || new Set(keys).size !== keys.length) {
        issues.push(`routing node ${label} disabledByFacts needs unique non-empty fact keys`);
      }
      if (['core_invariant', 'explicit_protected'].includes(node.invocation_policy)) {
        issues.push(`routing node ${label} disabledByFacts cannot disable protected obligations`);
      }
    }
    if (!node.id || nodesById.has(node.id)) issues.push(`routing node id must be unique: ${label}`);
    else nodesById.set(node.id, node);
    if (!Number.isSafeInteger(node.order) || node.order < 0 || orders.has(node.order)) {
      issues.push(`routing node ${label} needs a unique non-negative integer order`);
    }
    orders.add(node.order);
    if (!NODE_KINDS.has(node.kind)) issues.push(`routing node ${label} has invalid kind`);
    if (!INVOCATION_POLICIES.has(node.invocation_policy)) {
      issues.push(`routing node ${label} has invalid invocation_policy`);
    }
    if (node.invocation_policy === 'core_invariant' && node.side_effects !== 'none') {
      issues.push(`routing node ${label} core_invariant must have side_effects none`);
    }
    if (node.invocation_policy === 'explicit_protected' && node.activation !== 'explicit') {
      issues.push(`routing node ${label} explicit_protected must use activation explicit`);
    }
    if (node.completionGate !== undefined) {
      if (!node.completionGate || typeof node.completionGate !== 'object' || Array.isArray(node.completionGate)) {
        issues.push(`routing node ${label} completionGate must be an object`);
      } else {
        const supported = new Set(['mode', 'evidence', 'reason']);
        for (const key of Object.keys(node.completionGate)) {
          if (!supported.has(key)) issues.push(`routing node ${label} completionGate has unsupported field ${key}`);
        }
        if (!COMPLETION_GATE_MODES.has(node.completionGate.mode)) {
          issues.push(`routing node ${label} completionGate.mode must be advisory or enforced`);
        }
        if (node.completionGate.evidence !== 'machine-observable') {
          issues.push(`routing node ${label} completionGate.evidence must be machine-observable`);
        }
        if (!String(node.completionGate.reason || '').trim()) {
          issues.push(`routing node ${label} completionGate.reason is required`);
        }
      }
    }
    if (!IMPACT_SCOPES.has(node.impactScope)) issues.push(`routing node ${label} has invalid impactScope`);
    if (node.impactScope !== 'local' && !String(node.impactRationale || '').trim()) {
      issues.push(`routing node ${label} needs impactRationale for ${node.impactScope} impact`);
    }
    if (!Array.isArray(node.outputs) || node.outputs.length === 0) {
      issues.push(`routing node ${label} needs at least one output contract`);
    }
    if (!Array.isArray(node.verification) || node.verification.length === 0) {
      issues.push(`routing node ${label} needs at least one verification contract`);
    }
    for (const entry of [...(node.read || []), ...(node.workflows || [])]) {
      if (entry?.invocation_policy && !INVOCATION_POLICIES.has(entry.invocation_policy)) {
        issues.push(`routing node ${label} route entry ${entry.target || '<unknown>'} has invalid invocation_policy`);
      }
    }
    issues.push(...validateActivationContract(node.activationContract, {
      label: `routing node ${label} activationContract`,
    }));
  }
  for (const node of catalog.nodes) {
    for (const dependencyRef of normalizeDependencyRefs(node.requires, node.domain)) {
      const dependency = nodesById.get(dependencyRef.id);
      if (!dependency) {
        issues.push(`routing node ${node.id} requires missing node ${dependencyRef.id}`);
      } else if (node.impactScope === 'local' && dependency.domain !== node.domain) {
        issues.push(`local routing node ${node.id} cannot require cross-domain node ${dependencyRef.id}`);
      } else if (dependency.domain !== node.domain && !dependencyRef.explicitDomain) {
        issues.push(`cross-domain dependency ${node.id} -> ${dependencyRef.id} must declare domain ${dependency.domain}`);
      } else if (dependencyRef.domain !== dependency.domain) {
        issues.push(`routing dependency ${node.id} -> ${dependencyRef.id} declares domain ${dependencyRef.domain}, expected ${dependency.domain}`);
      }
    }
    for (const decision of node.activationContract?.decisions || []) {
      const transition = decision?.activateRoute;
      if (!transition) continue;
      const target = nodesById.get(transition.routeId);
      if (!target) {
        issues.push(`routing node ${node.id} activates missing route ${transition.routeId}`);
      } else if (transition.domain !== target.domain) {
        issues.push(`routing activation ${node.id} -> ${transition.routeId} declares domain ${transition.domain}, expected ${target.domain}`);
      } else if (target.domain !== node.domain && node.impactScope === 'local') {
        issues.push(`local routing node ${node.id} cannot activate cross-domain route ${transition.routeId}`);
      }
    }
  }
  for (const cycle of dependencyCycles(nodesById)) {
    issues.push(`routing dependency cycle: ${cycle.join(' -> ')}`);
  }
  return issues;
}

export async function auditRoutingCatalog(devrulesRoot) {
  let catalog;
  try {
    catalog = await loadRoutingCatalog(devrulesRoot);
  } catch (error) {
    return {
      status: 'error',
      issues: [error instanceof Error ? error.message : String(error)],
      domainCount: 0,
      nodeCount: 0,
      registryCurrent: false,
      recoveryIndexCurrent: false,
      leafCardsCurrent: false,
    };
  }
  const issues = validateRoutingCatalog(catalog);
  const expected = jsonText(compileHookRegistry(catalog));
  const registryPath = path.join(devrulesRoot, REGISTRY_REL);
  const current = await fs.readFile(registryPath, 'utf8').catch(() => '');
  if (current !== expected) issues.push(`${REGISTRY_REL} is stale; run node scripts/routing-catalog.mjs compile --apply`);
  const expectedRecoveryIndex = jsonText(compileRecoveryIndex(catalog));
  const recoveryIndexPath = path.join(devrulesRoot, RECOVERY_INDEX_REL);
  const currentRecoveryIndex = await fs.readFile(recoveryIndexPath, 'utf8').catch(() => '');
  if (currentRecoveryIndex !== expectedRecoveryIndex) {
    issues.push(`${RECOVERY_INDEX_REL} is stale; run node scripts/routing-catalog.mjs compile --apply`);
  }
  const cards = compileLeafCards(catalog);
  let leafCardsCurrent = true;
  for (const card of cards) {
    const current = await fs.readFile(path.join(devrulesRoot, card.relPath), 'utf8').catch(() => '');
    if (current === card.content) continue;
    leafCardsCurrent = false;
    issues.push(`${card.relPath} is stale; run node scripts/routing-catalog.mjs compile --apply`);
  }
  for (const orphan of await orphanLeafCards(devrulesRoot, cards)) {
    leafCardsCurrent = false;
    issues.push(`${orphan} has no routing domain; run node scripts/routing-catalog.mjs compile --apply`);
  }
  return {
    status: issues.length ? 'error' : 'pass',
    issues,
    domainCount: catalog.domains.length,
    nodeCount: catalog.nodes.length,
    registryCurrent: current === expected,
    recoveryIndexCurrent: currentRecoveryIndex === expectedRecoveryIndex,
    leafCardsCurrent,
  };
}

export async function compileRoutingCatalog(devrulesRoot, { apply = false } = {}) {
  const catalog = await loadRoutingCatalog(devrulesRoot);
  const issues = validateRoutingCatalog(catalog);
  if (issues.length) throw new Error(`routing catalog is invalid:\n- ${issues.join('\n- ')}`);
  const registry = compileHookRegistry(catalog);
  const recoveryIndex = compileRecoveryIndex(catalog);
  const leafCards = compileLeafCards(catalog);
  const outputs = [
    { relPath: REGISTRY_REL, content: jsonText(registry) },
    { relPath: RECOVERY_INDEX_REL, content: jsonText(recoveryIndex) },
    ...leafCards,
  ];
  const actions = [];
  for (const orphan of await orphanLeafCards(devrulesRoot, leafCards)) {
    if (apply) await fs.rm(path.join(devrulesRoot, orphan), { force: true });
    actions.push({ action: 'remove', path: orphan, mode: apply ? 'applied' : 'dry-run' });
  }
  for (const output of outputs) {
    const target = path.join(devrulesRoot, output.relPath);
    const current = await fs.readFile(target, 'utf8').catch(() => '');
    const changed = current !== output.content;
    if (apply && changed) await atomicWriteFile(target, output.content);
    actions.push({
      action: changed ? 'write' : 'current',
      path: output.relPath,
      mode: changed ? (apply ? 'applied' : 'dry-run') : 'current',
    });
  }
  return {
    apply,
    changed: actions.some(({ action }) => action !== 'current'),
    domainCount: catalog.domains.length,
    nodeCount: catalog.nodes.length,
    targets: outputs.map(({ relPath }) => relPath),
    actions,
  };
}

function bootstrapNode(hook, order) {
  return {
    order,
    kind: HOOK_KIND[hook.id] || 'workflow',
    ...bootstrapImpact(hook.id),
    requires: [...(HOOK_REQUIRES[hook.id] || [])],
    ...hook,
  };
}

export async function migrateRoutingCatalog(devrulesRoot, { apply = false } = {}) {
  const rootTarget = path.join(devrulesRoot, ROOT_REL);
  const rootExists = await fs.access(rootTarget).then(() => true).catch(() => false);
  if (rootExists) throw new Error(`${ROOT_REL} already exists; migration is bootstrap-only`);
  const registry = await readJson(path.join(devrulesRoot, REGISTRY_REL));
  const hooks = Array.isArray(registry.hooks) ? registry.hooks : [];
  const unknown = hooks.map((hook) => hook.id).filter((id) => !HOOK_DOMAIN[id]);
  if (unknown.length) throw new Error(`bootstrap domain mapping is missing hooks: ${unknown.join(', ')}`);
  const root = {
    schemaVersion: 1,
    description: 'Stable root domain index for hierarchical devrules routing.',
    ownershipSchema: ROUTING_OWNERSHIP_SCHEMA,
    domains: ROUTING_DOMAIN_DEFINITIONS.map((domain) => ({
      ...domain,
      manifest: domainManifestRel(domain.id),
    })),
  };
  const files = new Map([[ROOT_REL, jsonText(root)]]);
  for (const domain of ROUTING_DOMAIN_DEFINITIONS) {
    files.set(domainManifestRel(domain.id), jsonText({
      schemaVersion: 1,
      id: domain.id,
      description: domain.description,
      defaults: {
        kind: 'workflow',
        impactScope: 'local',
        requires: [],
        outputs: ['selected primary target and applicable route guidance'],
        verification: ['scripts/routing-architecture-selftest.mjs'],
      },
      nodes: hooks
        .map((hook, order) => ({ hook, order }))
        .filter(({ hook }) => HOOK_DOMAIN[hook.id] === domain.id)
        .map(({ hook, order }) => bootstrapNode(hook, order)),
    }));
  }
  if (apply) {
    for (const [relPath, content] of files) {
      const target = path.join(devrulesRoot, relPath);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await atomicWriteFile(target, content);
    }
  }
  return {
    apply,
    domainCount: ROUTING_DOMAIN_DEFINITIONS.length,
    nodeCount: hooks.length,
    actions: [...files.keys()].map((relPath) => ({
      action: 'write',
      path: relPath,
      mode: apply ? 'applied' : 'dry-run',
    })),
  };
}
