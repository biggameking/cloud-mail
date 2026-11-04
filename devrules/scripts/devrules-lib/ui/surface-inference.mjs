import path from 'node:path';
import { routeFromPath } from '../product-surface/identity.mjs';
import { uniqueStrings } from './support.mjs';

export function refineSurfaceDescriptor(relPath, text, descriptor) {
  if (path.posix.extname(relPath).toLowerCase() !== '.swift') return descriptor;
  const name = componentName(relPath);
  const declaredViews = [...text.matchAll(/\b(?:struct|class)\s+([A-Z][A-Za-z0-9_]*)\b[^{]*:\s*[^{]*\bView\b/g)]
    .map((match) => match[1]);
  if (/@main\b/.test(text)) return reclassifySurface(descriptor, 'shell', '');
  if (/^(?:Root|Main|AppShell)(?:Tab)?View$|RootView$/i.test(name)) {
    return reclassifySurface(descriptor, 'shell', '');
  }
  if (/(?:Commands?|Coordinator|Request|PreviewHelpers?|PreviewSupport)$/i.test(name) && !declaredViews.includes(name)) {
    return reclassifySurface(descriptor, 'support', '');
  }
  if (
    /(?:VisualSystem|Presentation|Capsule|Row|Card|Tile|Panel|Banner|Chip|Badge|Button|Background|Style|Theme|Tokens?|Palette|Modifier|PreviewView)$/i.test(name)
    || (declaredViews.length > 0 && !declaredViews.includes(name))
  ) {
    return reclassifySurface(descriptor, 'component', '');
  }
  if (declaredViews.includes(name) || (/View$/i.test(name) && declaredViews.length > 0)) {
    return reclassifySurface(descriptor, 'screen', routeFromPath(relPath, 'screen'));
  }
  if (/(?:Presentation|Palette|Tokens?|Theme|Style)$/i.test(name)) {
    return reclassifySurface(descriptor, 'component', '');
  }
  return descriptor;
}

export function inferReferenceParents(nodes, files) {
  const references = collectSurfaceReferences(nodes, files)
    .filter((reference) => ['composes_surface', 'navigates_to'].includes(reference.type));
  const candidatesByTarget = new Map();
  for (const reference of references) {
    const values = candidatesByTarget.get(reference.to) || [];
    values.push(reference);
    candidatesByTarget.set(reference.to, values);
  }
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  for (const node of nodes) {
    if (node.id === 'product.root' || node.parentBasis !== 'default') continue;
    const candidates = (candidatesByTarget.get(node.id) || [])
      .filter((reference) => {
        const source = nodeById.get(reference.from);
        if (!source || source.id === node.id) return false;
        if (node.kind === 'shell') return source.kind === 'shell';
        return node.kind === 'screen' && ['shell', 'screen'].includes(source.kind);
      })
      .sort((left, right) => (
        referenceParentRank(left, nodeById) - referenceParentRank(right, nodeById)
        || left.from.localeCompare(right.from)
      ));
    for (const candidate of candidates) {
      if (wouldCreateParentCycle(node.id, candidate.from, nodeById)) continue;
      node.parentId = candidate.from;
      node.parentBasis = candidate.type === 'composes_surface'
        ? 'surface_composition'
        : 'navigation_reference';
      break;
    }
  }
}

export function collectSurfaceReferences(nodes, files) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const textByNode = new Map();
  for (const file of files) {
    textByNode.set(file.surfaceId, `${textByNode.get(file.surfaceId) || ''}\n${file.text}`);
  }
  const targets = nodes.filter((node) => ['screen', 'shell'].includes(node.kind));
  const references = [];
  for (const [sourceId, text] of textByNode) {
    const source = nodeById.get(sourceId);
    if (!source || !['screen', 'shell'].includes(source.kind)) continue;
    for (const target of targets) {
      if (source.id === target.id) continue;
      const names = surfaceSymbolNames(target, textByNode);
      const referencedName = names.find((name) => (
        name.length >= 3
        && new RegExp(`\\b${escapeRegex(name)}\\s*\\(`).test(text)
      ));
      if (!referencedName) continue;
      references.push({
        from: source.id,
        to: target.id,
        type: source.kind === 'shell'
          ? 'composes_surface'
          : isNavigationReference(text, referencedName)
            ? 'navigates_to'
            : 'references_surface',
      });
    }
  }
  return references;
}

export function surfaceSymbolNames(node, textByNode) {
  const names = node.sourcePaths.map(componentName);
  const text = textByNode.get(node.id) || '';
  for (const match of text.matchAll(/\b(?:struct|class|enum|protocol)\s+([A-Z][A-Za-z0-9_]*)\b/g)) {
    names.push(match[1]);
  }
  return uniqueStrings(names);
}

function reclassifySurface(descriptor, kind, route) {
  const identityHash = descriptor.surfaceId.split('.').at(-1);
  return {
    surfaceId: `surface.${kind}.${identityHash}`,
    surfaceKind: kind,
    route,
  };
}

function isNavigationReference(text, name) {
  const symbol = escapeRegex(name);
  return [
    new RegExp(`\\bNavigationLink\\b[\\s\\S]{0,600}\\b${symbol}\\s*\\(`),
    new RegExp(`\\b(?:navigationDestination|sheet|fullScreenCover|popover)\\b[\\s\\S]{0,600}\\b${symbol}\\s*\\(`),
  ].some((pattern) => pattern.test(text));
}

function referenceParentRank(reference, nodeById) {
  const source = nodeById.get(reference.from);
  const appEntry = source?.sourcePaths.some((sourcePath) => /App\.swift$/i.test(sourcePath));
  if (source?.kind === 'shell' && appEntry) return 0;
  if (source?.kind === 'shell') return 1;
  return reference.type === 'navigates_to' ? 2 : 3;
}

function wouldCreateParentCycle(nodeId, candidateParentId, nodeById) {
  let cursor = candidateParentId;
  const seen = new Set([nodeId]);
  while (cursor) {
    if (seen.has(cursor)) return true;
    seen.add(cursor);
    cursor = nodeById.get(cursor)?.parentId || '';
  }
  return false;
}

function componentName(relPath) {
  const basename = path.posix.basename(relPath).replace(/\.[^.]+$/, '');
  return basename.replace(/\.(?:component|view)$/i, '');
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
