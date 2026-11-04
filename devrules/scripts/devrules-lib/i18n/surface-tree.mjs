import path from 'node:path';
import { normalizeRelPath, shortHash } from './support.mjs';

export function buildProductSurfaceTree({
  repoPath,
  source,
  resources,
  inventory,
  config,
  discovery,
}) {
  const nodes = new Map();
  nodes.set('product.root', {
    id: 'product.root',
    parentId: '',
    kind: 'product',
    label: path.basename(repoPath),
    route: '',
    platforms: discovery?.platforms || [],
    sourcePaths: [],
    childIds: [],
    sourceUnitIds: [],
    localizedKeyReferences: [],
    localeCoverage: {},
    states: ['default'],
    runtimeEvidenceRequired: false,
    ownStatus: 'complete',
    status: 'complete',
    issues: [],
  });

  for (const file of source.files) {
    const current = nodes.get(file.surfaceId) || {
      id: file.surfaceId,
      parentId: 'product.root',
      kind: file.surfaceKind,
      label: labelFromPath(file.path),
      route: file.route,
      platforms: discovery?.platforms || [],
      sourcePaths: [],
      childIds: [],
      sourceUnitIds: [],
      localizedKeyReferences: [],
      localeCoverage: {},
      states: inferStates(file.path),
      runtimeEvidenceRequired: runtimeEvidenceRequiredForKind(file.surfaceKind),
      ownStatus: 'complete',
      status: 'complete',
      issues: [],
    };
    current.sourcePaths.push(file.path);
    nodes.set(current.id, current);
  }

  applyOverrides(nodes, config.surfaceOverrides);
  assignParents(nodes);
  const recordsByKey = recordsForKey(resources.records);
  const inventoryByPath = groupBy(inventory.units, (unit) => unit.sourcePath);
  const referencesByPath = groupBy(source.keyReferences, (reference) => reference.sourcePath);
  const requiredTargets = config.requiredLocales.filter((locale) => locale !== config.sourceLocale);

  for (const node of nodes.values()) {
    if (node.id === 'product.root') continue;
    const units = node.sourcePaths.flatMap((sourcePath) => inventoryByPath.get(sourcePath) || []);
    const references = node.sourcePaths.flatMap((sourcePath) => referencesByPath.get(sourcePath) || []);
    node.sourceUnitIds = [...new Set(units.map((unit) => unit.id))].sort();
    node.localizedKeyReferences = [...new Set(references.map((reference) => reference.key))].sort();
    const hardcoded = units.filter((unit) => unit.origin === 'source_scan');
    if (hardcoded.length) {
      node.issues.push({
        code: 'surface_hardcoded_copy',
        count: hardcoded.length,
        unitIds: hardcoded.slice(0, 20).map((unit) => unit.id),
      });
    }
    for (const key of node.localizedKeyReferences) {
      const records = recordsByKey.get(key) || [];
      const locales = new Set(records.map((record) => record.locale));
      if (!records.some((record) => record.locale === config.sourceLocale)) {
        node.issues.push({ code: 'surface_missing_source_key', key, locale: config.sourceLocale });
      }
      for (const locale of requiredTargets) {
        const record = records.find((item) => item.locale === locale);
        if (!record || !record.value.trim()) node.issues.push({ code: 'surface_missing_locale_key', key, locale });
      }
    }
    for (const locale of config.requiredLocales) {
      const referenced = node.localizedKeyReferences.length;
      const translated = node.localizedKeyReferences.filter((key) => (
        (recordsByKey.get(key) || []).some((record) => record.locale === locale && record.value.trim())
      )).length;
      node.localeCoverage[locale] = { referenced, translated, complete: referenced === translated };
    }
    node.ownStatus = node.issues.length ? 'incomplete' : 'complete';
  }

  rebuildChildren(nodes);
  propagateStatus(nodes, 'product.root');
  const surfaces = [...nodes.values()].map(normalizeNode).sort(compareNodes);
  const leafSurfaces = surfaces.filter((node) => node.id !== 'product.root' && node.childIds.length === 0);
  const unresolved = [];
  for (const cycle of surfaceCycles(nodes)) {
    unresolved.push({
      code: 'surface_parent_cycle',
      surfaceIds: cycle,
      message: `Product surface parent cycle: ${cycle.join(' -> ')}`,
    });
  }
  const routed = surfaces.filter((node) => ['route', 'screen'].includes(node.kind));
  if (source.files.length > 0 && leafSurfaces.length === 0) {
    unresolved.push({
      code: 'surface_tree_has_no_leaf',
      message: 'Source files were scanned but no product surface leaf was classified.',
    });
  }
  if (routed.length > 1 && !config.surfaceOverrides.length) {
    unresolved.push({
      code: 'navigation_hierarchy_requires_confirmation',
      message: 'Multiple routes/screens were discovered. Confirm primary/secondary navigation with i18n.surfaceOverrides.',
      surfaceIds: routed.map((node) => node.id),
    });
  }
  const unassignedUnits = inventory.units.filter((unit) => (
    unit.origin === 'source_scan' && !surfaces.some((surface) => surface.sourceUnitIds.includes(unit.id))
  ));
  if (unassignedUnits.length) {
    unresolved.push({
      code: 'unassigned_source_units',
      count: unassignedUnits.length,
      unitIds: unassignedUnits.slice(0, 20).map((unit) => unit.id),
    });
  }

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    rootId: 'product.root',
    sourceLocale: config.sourceLocale,
    requiredLocales: config.requiredLocales,
    platforms: discovery?.platforms || [],
    frameworks: discovery?.frameworks || [],
    summary: {
      surfaces: Math.max(0, surfaces.length - 1),
      leaves: leafSurfaces.length,
      complete: surfaces.filter((node) => node.id !== 'product.root' && node.status === 'complete').length,
      incomplete: surfaces.filter((node) => node.id !== 'product.root' && node.status !== 'complete').length,
      sourceFiles: source.files.length,
      sourceUnits: inventory.units.length,
      unresolved: unresolved.length,
    },
    unresolved,
    surfaces,
  };
}

function applyOverrides(nodes, overrides) {
  for (const override of overrides || []) {
    if (!override || typeof override !== 'object') continue;
    const id = String(override.id || '').trim();
    if (!id) continue;
    const current = nodes.get(id) || {
      id,
      parentId: 'product.root',
      kind: 'surface',
      label: id,
      route: '',
      platforms: [],
      sourcePaths: [],
      childIds: [],
      sourceUnitIds: [],
      localizedKeyReferences: [],
      localeCoverage: {},
      states: ['default'],
      runtimeEvidenceRequired: false,
      ownStatus: 'complete',
      status: 'complete',
      issues: [],
    };
    for (const field of ['parentId', 'kind', 'label', 'route']) {
      if (override[field] != null) current[field] = String(override[field]);
    }
    if (override.parentId != null) current.parentOverridden = true;
    if (Array.isArray(override.sourcePaths)) current.sourcePaths = [...new Set(override.sourcePaths.map(normalizeRelPath))];
    if (Array.isArray(override.states)) current.states = [...new Set(override.states.map(String))];
    if (Array.isArray(override.platforms)) current.platforms = [...new Set(override.platforms.map(String))];
    if (override.runtimeEvidenceRequired != null) {
      current.runtimeEvidenceRequired = override.runtimeEvidenceRequired;
    } else if (override.kind != null) {
      current.runtimeEvidenceRequired = runtimeEvidenceRequiredForKind(current.kind);
    }
    nodes.set(id, current);
  }
}

function assignParents(nodes) {
  const routed = [...nodes.values()].filter((node) => node.route && ['route', 'screen'].includes(node.kind));
  for (const node of routed) {
    const parent = routed
      .filter((candidate) => candidate.id !== node.id && isParentRoute(candidate.route, node.route))
      .sort((left, right) => right.route.length - left.route.length)[0];
    if (parent && !node.parentOverridden) node.parentId = parent.id;
  }
  for (const node of nodes.values()) {
    if (node.id === 'product.root') continue;
    if (!nodes.has(node.parentId) || node.parentId === node.id) {
      node.issues.push({ code: 'invalid_surface_parent', parentId: node.parentId });
      node.parentId = 'product.root';
    }
  }
}

function isParentRoute(parent, child) {
  if (!parent || !child || parent === child) return false;
  const normalizedParent = parent.endsWith('/') ? parent : `${parent}/`;
  return child.startsWith(normalizedParent);
}

function rebuildChildren(nodes) {
  for (const node of nodes.values()) node.childIds = [];
  for (const node of nodes.values()) {
    if (node.id === 'product.root') continue;
    nodes.get(node.parentId)?.childIds.push(node.id);
  }
  for (const node of nodes.values()) node.childIds.sort();
}

function surfaceCycles(nodes) {
  const cycles = [];
  const seenCycles = new Set();
  for (const start of nodes.keys()) {
    if (start === 'product.root') continue;
    const trail = [];
    const positions = new Map();
    let current = start;
    while (current && current !== 'product.root' && nodes.has(current)) {
      if (positions.has(current)) {
        const cycle = [...trail.slice(positions.get(current)), current];
        const identity = [...new Set(cycle)].sort().join(':');
        if (!seenCycles.has(identity)) {
          cycles.push(cycle);
          seenCycles.add(identity);
        }
        break;
      }
      positions.set(current, trail.length);
      trail.push(current);
      current = nodes.get(current)?.parentId;
    }
  }
  return cycles.sort((left, right) => left.join(':').localeCompare(right.join(':')));
}

function propagateStatus(nodes, id, visiting = new Set()) {
  const node = nodes.get(id);
  if (!node || visiting.has(id)) return 'incomplete';
  visiting.add(id);
  const childrenComplete = node.childIds.every((childId) => propagateStatus(nodes, childId, visiting) === 'complete');
  node.status = node.ownStatus === 'complete' && childrenComplete ? 'complete' : 'incomplete';
  visiting.delete(id);
  return node.status;
}

function recordsForKey(records) {
  return groupBy(records, (record) => record.key);
}

function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

function labelFromPath(relPath) {
  const basename = path.posix.basename(normalizeRelPath(relPath)).replace(/\.[^.]+$/, '');
  const cleaned = basename.replace(/(?:Screen|View|Page|Component)$/i, '').replace(/[-_]+/g, ' ').trim();
  return cleaned || 'Root';
}

function inferStates(relPath) {
  const lower = relPath.toLowerCase();
  const states = ['default'];
  if (/(form|input|editor|settings)/.test(lower)) states.push('validation-error', 'disabled');
  if (/(list|feed|dashboard|search|results)/.test(lower)) states.push('loading', 'empty', 'error');
  if (/(modal|dialog|sheet|alert|toast)/.test(lower)) states.push('presented');
  return [...new Set(states)];
}

function runtimeEvidenceRequiredForKind(kind) {
  return ['route', 'screen'].includes(String(kind));
}

function normalizeNode(node) {
  const { parentOverridden: _parentOverridden, ...publicNode } = node;
  return {
    ...publicNode,
    sourcePaths: [...new Set(node.sourcePaths)].sort(),
    childIds: [...new Set(node.childIds)].sort(),
    sourceUnitIds: [...new Set(node.sourceUnitIds)].sort(),
    localizedKeyReferences: [...new Set(node.localizedKeyReferences)].sort(),
    states: [...new Set(node.states)].sort(),
    issues: [...node.issues].sort((left, right) => (
      String(left.code).localeCompare(String(right.code))
      || String(left.key || '').localeCompare(String(right.key || ''))
      || String(left.locale || '').localeCompare(String(right.locale || ''))
    )),
  };
}

function compareNodes(left, right) {
  if (left.id === 'product.root') return -1;
  if (right.id === 'product.root') return 1;
  return left.route.localeCompare(right.route) || left.label.localeCompare(right.label) || left.id.localeCompare(right.id);
}

export function surfaceTreeDigest(tree) {
  return shortHash(JSON.stringify(tree.surfaces.map((surface) => ({
    id: surface.id,
    parentId: surface.parentId,
    kind: surface.kind,
    route: surface.route,
    status: surface.status,
    runtimeEvidenceRequired: surface.runtimeEvidenceRequired,
    sourcePaths: surface.sourcePaths,
    sourceUnitIds: surface.sourceUnitIds,
  }))));
}
