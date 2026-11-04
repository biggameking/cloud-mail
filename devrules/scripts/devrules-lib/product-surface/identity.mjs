import crypto from 'node:crypto';

function normalizeRelPath(value) {
  return String(value || '').replaceAll('\\', '/').replace(/^\.\/+/, '').replace(/\/+/g, '/');
}

function shortHash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 12);
}

/**
 * Return the stable product-surface identity shared by UI and i18n tooling.
 *
 * Identity intentionally depends on the repository-relative semantic path, not
 * line numbers or file contents. Editing copy or layout therefore keeps the
 * same surface ID, while an explicit move is visible as a topology change.
 */
export function describeSurfaceFile(relPath) {
  const normalized = normalizeRelPath(relPath);
  const lower = normalized.toLowerCase();
  let kind = 'module';
  if (/(^|\/)(app|pages?|routes?)\//.test(lower) && /(?:layout|shell)\.[^.]+$/.test(lower)) kind = 'shell';
  else if (/(^|\/)(screens?|views?)\//.test(lower) || /(?:screen|view)\.[^.]+$/i.test(normalized)) kind = 'screen';
  else if (/(^|\/)(app|pages?|routes?)\//.test(lower)) kind = 'route';
  else if (/(^|\/)(components?|ui)\//.test(lower) || /component\.[^.]+$/i.test(normalized)) kind = 'component';
  else if (/\.(?:md|mdx)$/.test(lower)) kind = 'content';
  const route = routeFromPath(normalized, kind);
  const identity = normalized.replace(/\.[^.]+$/, '').replace(/\/(?:index|page)$/, '') || 'root';
  return {
    surfaceId: `surface.${kind}.${shortHash(identity)}`,
    surfaceKind: kind,
    route,
  };
}

export function routeFromPath(relPath, kind) {
  if (!['route', 'screen'].includes(kind)) return '';
  const parts = normalizeRelPath(relPath).replace(/\.[^.]+$/, '').split('/');
  const rootIndex = parts.findIndex((part) => /^(app|pages?|routes?|screens?|views?)$/i.test(part));
  if (kind === 'screen' && rootIndex < 0) {
    const basename = parts.at(-1)?.replace(/(?:Screen|View)$/i, '') || 'screen';
    return `/${basename}`;
  }
  const routeParts = (rootIndex >= 0 ? parts.slice(rootIndex + 1) : parts)
    .filter((part) => !/^(index|page|screen|view|layout)$/i.test(part))
    .map((part) => part.replace(/^\[(.+)]$/, ':$1'));
  return `/${routeParts.join('/')}`.replace(/\/+/g, '/') || '/';
}
