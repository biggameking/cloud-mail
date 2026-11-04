import path from 'node:path';
import { normalizeSurfaceOverrides } from './surface-overrides.mjs';
import { uniqueStrings } from './support.mjs';
import { collectSurfaceReferences, inferReferenceParents, surfaceSymbolNames } from './surface-inference.mjs';

export function buildNodes(files, config, discovery) {
  const byId = new Map();
  for (const file of files) {
    const current = byId.get(file.surfaceId) || {
      id: file.surfaceId,
      label: surfaceLabel(file.path),
      kind: file.surfaceKind,
      route: file.route,
      parentId: 'product.root',
      parentBasis: 'default',
      childIds: [],
      sourcePaths: [],
      states: [],
      primaryTask: '',
      primaryActions: [],
      regions: [],
      componentIds: [],
      platforms: platformsForFile(file.path, discovery.platforms),
    };
    current.sourcePaths.push(file.path);
    current.states.push(...detectStates(file.text));
    current.primaryActions.push(...detectPrimaryActions(file.text));
    current.regions.push(...detectRegions(file.text));
    byId.set(file.surfaceId, current);
  }
  for (const override of normalizeSurfaceOverrides(config.surfaceOverrides)) {
    const current = byId.get(override.id) || {
      id: override.id,
      label: String(override.label || override.id),
      kind: String(override.kind || 'logical'),
      route: String(override.route || ''),
      parentId: 'product.root',
      parentBasis: 'default',
      childIds: [],
      sourcePaths: [],
      states: [],
      primaryTask: '',
      primaryActions: [],
      regions: [],
      componentIds: [],
      platforms: discovery.platforms,
    };
    const hasExplicitParent = Object.prototype.hasOwnProperty.call(override, 'parentId');
    Object.assign(current, {
      label: String(override.label || current.label),
      kind: String(override.kind || current.kind),
      route: String(override.route ?? current.route),
      parentId: hasExplicitParent
        ? String(override.parentId || 'product.root')
        : current.parentId,
      parentBasis: hasExplicitParent ? 'override' : current.parentBasis,
      primaryTask: String(override.primaryTask || current.primaryTask),
    });
    for (const field of ['sourcePaths', 'states', 'primaryActions', 'regions', 'componentIds', 'platforms']) {
      current[field] = uniqueStrings([...(current[field] || []), ...(override[field] || [])]);
    }
    byId.set(current.id, current);
  }
  const nodes = [{
    id: 'product.root',
    label: 'Product',
    kind: 'root',
    route: '',
    parentId: '',
    parentBasis: 'root',
    childIds: [],
    sourcePaths: [],
    states: [],
    primaryTask: '',
    primaryActions: [],
    regions: [],
    componentIds: [],
    platforms: discovery.platforms,
  }, ...byId.values()];
  inferParents(nodes, files);
  for (const node of nodes) {
    node.sourcePaths = uniqueStrings(node.sourcePaths).sort();
    node.states = uniqueStrings(node.states).sort();
    node.primaryActions = uniqueStrings(node.primaryActions).sort();
    node.regions = uniqueStrings(node.regions).sort();
    node.componentIds = uniqueStrings(node.componentIds).sort();
    node.platforms = uniqueStrings(node.platforms).sort();
    node.childIds = [];
  }
  const nodeIds = new Set(nodes.map((node) => node.id));
  for (const node of nodes) {
    if (node.id === 'product.root' || !nodeIds.has(node.parentId)) continue;
    nodes.find((candidate) => candidate.id === node.parentId)?.childIds.push(node.id);
  }
  for (const node of nodes) node.childIds.sort();
  return nodes.sort(compareNode);
}

function inferParents(nodes, files) {
  const routeNodes = nodes.filter((node) => ['route', 'screen', 'shell'].includes(node.kind) && node.route);
  const routeMap = new Map(routeNodes.map((node) => [node.route, node]));
  for (const node of routeNodes) {
    if (node.parentBasis === 'override' || (node.parentId && node.parentId !== 'product.root')) continue;
    const parts = node.route.split('/').filter(Boolean);
    while (parts.length > 1) {
      parts.pop();
      const candidate = routeMap.get(`/${parts.join('/')}`);
      if (candidate && candidate.id !== node.id) {
        node.parentId = candidate.id;
        node.parentBasis = 'route';
        break;
      }
    }
  }

  inferReferenceParents(nodes, files);
}

export function buildEdges(nodes, files) {
  const edges = [];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  for (const node of nodes) {
    if (node.parentId && nodeById.has(node.parentId)) {
      edges.push({ from: node.parentId, to: node.id, type: 'contains' });
    }
  }
  const textByNode = new Map();
  for (const file of files) {
    textByNode.set(file.surfaceId, `${textByNode.get(file.surfaceId) || ''}\n${file.text}`);
  }
  const components = nodes.filter((node) => node.kind === 'component');
  for (const component of components) {
    const names = surfaceSymbolNames(component, textByNode).filter((name) => name.length >= 3);
    if (!names.length) continue;
    const matcher = new RegExp(`\\b(?:${names.map(escapeRegex).join('|')})\\b`);
    for (const node of nodes) {
      if (node.id === component.id || node.id === 'product.root') continue;
      if (!matcher.test(textByNode.get(node.id) || '')) continue;
      node.componentIds.push(component.id);
      edges.push({ from: node.id, to: component.id, type: 'uses_component' });
    }
  }
  for (const reference of collectSurfaceReferences(nodes, files)) {
    edges.push(reference);
  }
  for (const node of nodes) node.componentIds = uniqueStrings(node.componentIds).sort();
  return [...new Map(edges.map((edge) => [`${edge.from}\0${edge.to}\0${edge.type}`, edge])).values()]
    .sort((left, right) => left.from.localeCompare(right.from) || left.to.localeCompare(right.to) || left.type.localeCompare(right.type));
}

export function validateTopology(nodes) {
  const issues = [];
  const ids = new Set(nodes.map((node) => node.id));
  for (const node of nodes) {
    if (node.id !== 'product.root' && !ids.has(node.parentId)) {
      issues.push({
        code: 'invalid_surface_parent',
        level: 'review',
        surfaceId: node.id,
        parentId: node.parentId,
        message: `Surface parent ${node.parentId} does not exist.`,
        protectedClaim: 'approved product-surface topology',
      });
    }
  }
  const parentById = new Map(nodes.map((node) => [node.id, node.parentId]));
  for (const node of nodes) {
    const seen = new Set([node.id]);
    let cursor = node.parentId;
    while (cursor) {
      if (seen.has(cursor)) {
        issues.push({
          code: 'surface_parent_cycle',
          level: 'review',
          surfaceId: node.id,
          message: 'Surface parent relationships contain a cycle.',
          protectedClaim: 'approved product-surface topology',
        });
        break;
      }
      seen.add(cursor);
      cursor = parentById.get(cursor) || '';
    }
  }
  return issues;
}

function detectStates(text) {
  const states = [];
  const patterns = {
    loading: /\b(?:loading|isLoading|progress|skeleton|ActivityIndicator|ProgressView|CircularProgressIndicator)\b/i,
    empty: /\b(?:emptyState|isEmpty|ContentUnavailableView|EmptyView)\b/i,
    error: /\b(?:error|failure|failed|Alert)\b/i,
    success: /\b(?:success|completed|saved)\b/i,
    disabled: /\bdisabled\b|\.disabled\s*\(/i,
    selected: /\b(?:selected|isSelected|activeTab)\b/i,
    expanded: /\b(?:expanded|collapsed|disclosure)\b/i,
  };
  for (const [state, matcher] of Object.entries(patterns)) if (matcher.test(text)) states.push(state);
  return states;
}

function detectPrimaryActions(text) {
  const values = [];
  const patterns = [
    /<button\b(?=[^>]*(?:class\s*=\s*["'][^"']*\bprimary\b|data-primary|type\s*=\s*["']submit["']))[^>]*>([^<{]{1,80})</gi,
    /\b(?:primaryAction|primaryButton)\s*[:=]\s*["']([^"']{1,80})["']/gi,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) values.push(match[1].replace(/\s+/g, ' ').trim());
  }
  return values.filter(Boolean);
}

function detectRegions(text) {
  const regions = [];
  const patterns = {
    header: /<header\b|\bToolbar\b|\bnavigationTitle\b/i,
    navigation: /<nav\b|\bNavigationStack\b|\bNavigationSplitView\b|\bNavigationRail\b/i,
    main: /<main\b|\bScaffold\b/i,
    sidebar: /<aside\b|\bsidebar\b|\bNavigationSplitView\b/i,
    footer: /<footer\b|\bBottomNavigation\b|\bTabView\b/i,
    form: /<form\b|\bForm\s*\{/i,
  };
  for (const [region, matcher] of Object.entries(patterns)) if (matcher.test(text)) regions.push(region);
  return regions;
}

function platformsForFile(relPath, detected) {
  const extension = path.posix.extname(relPath).toLowerCase();
  if (['.swift', '.m', '.mm', '.storyboard', '.xib'].includes(extension)) return ['apple'];
  if (['.kt', '.kts', '.java'].includes(extension) || /\/res\//.test(relPath)) return ['android'];
  if (extension === '.dart') return ['flutter'];
  if (['.tsx', '.jsx', '.vue', '.svelte', '.astro', '.html', '.htm', '.css', '.scss', '.sass', '.less'].includes(extension)) {
    return detected.includes('react-native') ? ['react-native'] : ['web'];
  }
  return detected;
}

function componentName(relPath) {
  const basename = path.posix.basename(relPath).replace(/\.[^.]+$/, '');
  return basename.replace(/\.(?:component|view)$/i, '');
}

function surfaceLabel(relPath) {
  const name = componentName(relPath)
    .replace(/^\[|\]$/g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  return name ? name.replace(/\b\w/g, (letter) => letter.toUpperCase()) : 'Surface';
}

function compareNode(left, right) {
  if (left.id === 'product.root') return -1;
  if (right.id === 'product.root') return 1;
  return left.kind.localeCompare(right.kind) || left.route.localeCompare(right.route) || left.id.localeCompare(right.id);
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
