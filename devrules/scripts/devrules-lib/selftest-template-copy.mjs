import path from 'node:path';

const EXCLUDED_TEMPLATE_FIXTURE_ROOTS = new Set([
  '.git',
  '.codegraph',
  '.devrules-source-journal',
  '.selftest',
  '.selftest-out',
  'node_modules',
  'releases',
]);

export function templateFixtureCopyAllowed(templateRoot, sourcePath) {
  const relative = path.relative(templateRoot, sourcePath).replaceAll('\\', '/');
  const root = relative.split('/')[0];
  return !EXCLUDED_TEMPLATE_FIXTURE_ROOTS.has(root);
}
