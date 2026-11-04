import fs from 'node:fs/promises';
import path from 'node:path';

import { compileModuleCatalog } from './modules/catalog.mjs';
import { isSafeRelativePath, normalizeRel } from './template-path-safety.mjs';

function normalizedPaths(values) {
  return [...new Set((values || []).map(normalizeRel).filter(isSafeRelativePath))];
}

function isCovered(relativePath, directories, rootFiles) {
  return rootFiles.has(relativePath)
    || directories.includes(relativePath)
    || directories.some((directory) => relativePath.startsWith(`${directory}/`));
}

async function hasModuleAuthority(templateRoot) {
  const modulesRoot = path.join(templateRoot, 'modules');
  const stat = await fs.lstat(modulesRoot).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (!stat) return false;
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error('module authority must be a real directory before template sync can inspect declared resources');
  }
  return true;
}

/**
 * Extend the template sync scope from the module catalog's exact resource
 * files. Host projection declarations describe Agent homes; repository
 * synchronization needs the source files that project-local module selftests
 * import directly, including resources outside the historical directory list.
 */
export async function resolveTemplateSyncModuleResources(templateRoot, directoryNames, rootFiles) {
  const directories = normalizedPaths(directoryNames);
  const files = new Set(normalizedPaths(rootFiles));
  const moduleResourcePaths = new Set();
  if (await hasModuleAuthority(templateRoot)) {
    const catalog = await compileModuleCatalog(templateRoot);
    for (const module of catalog.modules) {
      for (const resource of module.resources) {
        for (const file of resource.files) {
          const relativePath = normalizeRel(file.source);
          if (!isSafeRelativePath(relativePath)) {
            throw new Error(`module ${module.id} resource ${resource.id} declares an unsafe source path: ${file.source}`);
          }
          moduleResourcePaths.add(relativePath);
          if (!isCovered(relativePath, directories, files)) files.add(relativePath);
        }
      }
    }
  }
  return {
    directoryNames: directories,
    rootFiles: [...files].sort(),
    moduleResourcePaths,
  };
}

export function markModuleResourceFiles(files, moduleResourcePaths) {
  if (!moduleResourcePaths?.size) return files;
  return files.map((file) => ({
    ...file,
    moduleResource: moduleResourcePaths.has(normalizeRel(file.relPath)),
  }));
}
