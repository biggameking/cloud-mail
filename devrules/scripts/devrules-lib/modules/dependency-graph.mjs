import { safeCapabilityIdentity, safeModuleId } from './contract.mjs';

function moduleManifest(value) {
  return value?.manifest || value;
}

function sorted(values) {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

function cyclePath(dependencies, ids) {
  const visiting = new Set();
  const visited = new Set();
  const stack = [];
  let discovered = null;

  function visit(id) {
    if (discovered) return;
    if (visiting.has(id)) {
      const start = stack.indexOf(id);
      discovered = [...stack.slice(start), id];
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    stack.push(id);
    for (const dependency of dependencies.get(id) || []) visit(dependency);
    stack.pop();
    visiting.delete(id);
    visited.add(id);
  }

  for (const id of ids) visit(id);
  return discovered;
}

function topologicalOrder(dependencies, ids) {
  const visited = new Set();
  const order = [];
  function visit(id) {
    if (visited.has(id)) return;
    visited.add(id);
    for (const dependency of sorted(dependencies.get(id) || [])) visit(dependency);
    order.push(id);
  }
  for (const id of sorted(ids)) visit(id);
  return order;
}

export function analyzeModuleDependencyGraph(moduleValues) {
  const issues = [];
  const modules = new Map();
  const aliases = new Map();
  const capabilityOwners = new Map();
  const lifecycleOwners = new Map();

  for (const value of moduleValues || []) {
    const manifest = moduleManifest(value);
    if (!safeModuleId(manifest?.id)) {
      issues.push(`invalid module id in dependency graph: ${String(manifest?.id || '')}`);
      continue;
    }
    if (modules.has(manifest.id)) issues.push(`duplicate module id: ${manifest.id}`);
    modules.set(manifest.id, value);
  }

  for (const [id, value] of modules) {
    const manifest = moduleManifest(value);
    for (const alias of manifest.compatibility?.aliases || []) {
      if (modules.has(alias)) issues.push(`${id} alias collides with module id: ${alias}`);
      const previous = aliases.get(alias);
      if (previous && previous !== id) issues.push(`module alias has multiple owners: ${alias}`);
      aliases.set(alias, id);
    }
    for (const capability of manifest.provides?.capabilities || []) {
      if (!safeCapabilityIdentity(capability)) continue;
      const previous = capabilityOwners.get(capability);
      if (previous && previous !== id) {
        issues.push(`canonical capability has multiple module owners: ${capability} (${previous}, ${id})`);
      }
      capabilityOwners.set(capability, id);
    }
    const lifecycleId = manifest.lifecycle?.implementationId;
    if (lifecycleId) {
      const previous = lifecycleOwners.get(lifecycleId);
      if (previous && previous !== id) issues.push(`lifecycle implementation has multiple module owners: ${lifecycleId}`);
      lifecycleOwners.set(lifecycleId, id);
    }
  }

  const resolveId = (input) => modules.has(input) ? input : aliases.get(input) || null;
  const dependencies = new Map([...modules.keys()].map((id) => [id, new Set()]));
  for (const [id, value] of modules) {
    const manifest = moduleManifest(value);
    const declaredModules = [
      ...(manifest.requires?.modules || []),
      ...Object.values(manifest.projections || {}).flatMap((projection) => projection.requiresModules || []),
    ];
    for (const dependency of declaredModules) {
      const resolved = resolveId(dependency);
      if (!resolved) issues.push(`${id} requires unknown module: ${dependency}`);
      else if (resolved === id) issues.push(`${id} may not depend on itself`);
      else dependencies.get(id).add(resolved);
    }
    const requiredCapabilities = [
      ...(manifest.requires?.capabilities || []),
      ...Object.values(manifest.projections || {}).flatMap((projection) => projection.requiresCapabilities || []),
    ];
    for (const capability of requiredCapabilities) {
      const owner = capabilityOwners.get(capability);
      if (owner && owner !== id) dependencies.get(id).add(owner);
    }
    for (const conflict of manifest.compatibility?.conflicts || []) {
      if (!resolveId(conflict)) issues.push(`${id} conflicts with unknown module: ${conflict}`);
    }
  }

  const ids = [...modules.keys()];
  const cycle = cyclePath(dependencies, ids);
  if (cycle) issues.push(`module dependency cycle: ${cycle.join(' -> ')}`);
  const order = cycle ? [] : topologicalOrder(dependencies, ids);

  return {
    issues: [...new Set(issues)],
    modules,
    aliases,
    capabilityOwners,
    lifecycleOwners,
    dependencies,
    order,
    resolveId,
  };
}

export function moduleDependencyClosure(graph, requested) {
  const selected = new Set();
  function visit(input) {
    const id = graph.resolveId(input);
    if (!id) throw new Error(`unknown module: ${input}`);
    if (selected.has(id)) return;
    selected.add(id);
    for (const dependency of graph.dependencies.get(id) || []) visit(dependency);
  }
  for (const id of requested || []) visit(id);
  return graph.order.filter((id) => selected.has(id));
}

export function moduleConflicts(graph, selectedIds) {
  const selected = new Set(selectedIds);
  const conflicts = [];
  for (const id of selected) {
    const manifest = moduleManifest(graph.modules.get(id));
    for (const input of manifest.compatibility?.conflicts || []) {
      const conflict = graph.resolveId(input);
      if (conflict && selected.has(conflict)) {
        conflicts.push([id, conflict].sort().join(' <-> '));
      }
    }
  }
  return sorted(conflicts);
}
