import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  HOST_ADAPTER_EVENTS,
  hostCapabilityRegistry,
} from '../../../hooks/host-capability-registry.mjs';
import {
  MODULE_CATALOG_SCHEMA_VERSION,
  ModuleContractError,
  assertModuleManifest,
  canonicalModuleValue,
  moduleDigest,
} from './contract.mjs';
import { analyzeModuleDependencyGraph } from './dependency-graph.mjs';

export const MODULE_CATALOG_RECORD_TYPE = 'devrules-capability-module-catalog';

async function lstat(target) {
  try {
    return await fs.lstat(target);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

function slash(value) {
  return String(value).split(path.sep).join('/');
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function assertNoSymlinkTraversal(root, relativePath, label) {
  const segments = slash(relativePath).split('/').filter(Boolean);
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    const stat = await lstat(current);
    if (!stat) throw new ModuleContractError(`${label} is missing: ${slash(relativePath)}`);
    if (stat.isSymbolicLink()) throw new ModuleContractError(`${label} traverses a symbolic link: ${slash(relativePath)}`);
  }
  const resolved = await fs.realpath(current);
  if (!inside(root, resolved)) throw new ModuleContractError(`${label} resolves outside the repository: ${slash(relativePath)}`);
  return { target: current, resolved, stat: await fs.stat(resolved) };
}

async function readTextResource(root, sourceRelativePath, label) {
  const resolved = await assertNoSymlinkTraversal(root, sourceRelativePath, label);
  if (!resolved.stat.isFile()) throw new ModuleContractError(`${label} must be a regular file: ${sourceRelativePath}`);
  const content = await fs.readFile(resolved.resolved);
  if (content.includes(0)) throw new ModuleContractError(`${label} must be a text resource: ${sourceRelativePath}`);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    throw new ModuleContractError(`${label} must contain valid UTF-8 text: ${sourceRelativePath}`);
  }
  const contentDigest = `sha256:${crypto.createHash('sha256').update(content).digest('hex')}`;
  return {
    source: slash(sourceRelativePath),
    relativePath: path.posix.basename(slash(sourceRelativePath)),
    contentDigest,
    size: content.length,
    content: text,
  };
}

async function listTreeFiles(root, source, extensions, relative = '') {
  const sourceRelative = relative ? `${source}/${relative}` : source;
  const resolved = await assertNoSymlinkTraversal(root, sourceRelative, 'module tree resource');
  if (!resolved.stat.isDirectory()) throw new ModuleContractError(`module tree resource must be a directory: ${source}`);
  const entries = await fs.readdir(resolved.resolved, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    const childSource = `${source}/${child}`;
    if (entry.isSymbolicLink()) throw new ModuleContractError(`module tree resource contains a symbolic link: ${childSource}`);
    if (entry.isDirectory()) files.push(...await listTreeFiles(root, source, extensions, child));
    else if (entry.isFile()) {
      if (!extensions.has(path.posix.extname(entry.name))) continue;
      const file = await readTextResource(root, childSource, 'module tree file');
      file.relativePath = child;
      files.push(file);
    } else {
      throw new ModuleContractError(`module tree resource contains an unsupported entry: ${childSource}`);
    }
  }
  return files;
}

async function expandResource(root, resource) {
  let files;
  if (resource.mode === 'file') {
    files = [await readTextResource(root, resource.source, `module resource ${resource.id}`)];
  } else {
    const rootState = await assertNoSymlinkTraversal(root, resource.source, `module resource ${resource.id}`);
    if (!rootState.stat.isDirectory()) {
      throw new ModuleContractError(`module resource ${resource.id} source must be a directory: ${resource.source}`);
    }
    if (resource.mode === 'set') {
      files = [];
      for (const relativePath of resource.files) {
        const file = await readTextResource(root, `${resource.source}/${relativePath}`, `module resource ${resource.id}`);
        file.relativePath = relativePath;
        files.push(file);
      }
    } else {
      files = await listTreeFiles(root, resource.source, new Set(resource.extensions));
    }
  }
  files.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  if (!files.length) throw new ModuleContractError(`module resource ${resource.id} expands to no files`);
  const semantic = files.map(({ source, relativePath, contentDigest, size }) => ({
    source, relativePath, contentDigest, size,
  }));
  return {
    ...resource,
    files,
    digest: moduleDigest(semantic),
  };
}

function capabilityIdentitySet(registry) {
  return new Set(Object.entries(registry.capabilities || {}).map(([id, definition]) => `${id}@${definition.version}`));
}

/**
 * A template root may be compiled by a different runtime than its own — for
 * example the previous release validating a candidate through
 * collectManagedTemplateFiles, or a release audit against --source-root. The
 * root's modules must be validated against the capability registry the root
 * itself declares; using the running runtime's registry rejected every
 * release that introduced a capability it did not know yet, which deadlocked
 * the device updater on the v5.80 line. Fall back to the running registry
 * only when the root declares no registry module of its own.
 */
async function templateDeclaredCapabilityDefinitions(root) {
  try {
    const imported = await import(pathToFileURL(path.join(root, 'hooks', 'host-capability-registry.mjs')).href);
    const registry = typeof imported.hostCapabilityRegistry === 'function' ? imported.hostCapabilityRegistry() : null;
    if (!registry || typeof registry !== 'object') return null;
    return {
      registry,
      hostAdapterEvents: Array.isArray(imported.HOST_ADAPTER_EVENTS) ? imported.HOST_ADAPTER_EVENTS : null,
    };
  } catch {
    return null;
  }
}

function semanticCatalog(catalog) {
  return {
    schemaVersion: catalog.schemaVersion,
    recordType: catalog.recordType,
    revision: catalog.revision,
    modules: catalog.modules.map((module) => ({
      id: module.id,
      revision: module.revision,
      digest: module.digest,
      manifest: module.manifest,
      resources: module.resources.map((resource) => ({
        id: resource.id,
        digest: resource.digest,
        files: resource.files.map(({ source, relativePath, contentDigest, size }) => ({
          source, relativePath, contentDigest, size,
        })),
      })),
    })),
    dependencyOrder: [...catalog.graph.order],
  };
}

export async function compileModuleCatalog(templateRoot, options = {}) {
  const nominalRoot = path.resolve(String(templateRoot || ''));
  if (!templateRoot) throw new ModuleContractError('module catalog requires a template root');
  const rootStat = await lstat(nominalRoot);
  if (!rootStat?.isDirectory()) throw new ModuleContractError(`module catalog root is unavailable: ${nominalRoot}`);
  const root = await fs.realpath(nominalRoot);
  const modulesPath = path.join(root, 'modules');
  const modulesState = await lstat(modulesPath);
  if (!modulesState?.isDirectory() || modulesState.isSymbolicLink()) {
    throw new ModuleContractError('modules authority must be a real directory');
  }
  const declared = options.registry ? null : await templateDeclaredCapabilityDefinitions(root);
  const registry = options.registry || declared?.registry || hostCapabilityRegistry();
  const validation = {
    capabilityIds: capabilityIdentitySet(registry),
    hostIds: new Set(Object.keys(registry.hosts || {})),
    hostEvents: new Set(declared?.hostAdapterEvents || HOST_ADAPTER_EVENTS),
  };
  const entries = await fs.readdir(modulesPath, { withFileTypes: true });
  const modules = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (entry.isSymbolicLink()) throw new ModuleContractError(`modules authority contains a symbolic link: ${entry.name}`);
    if (!entry.isDirectory()) continue;
    const moduleRelativePath = `modules/${entry.name}`;
    await assertNoSymlinkTraversal(root, moduleRelativePath, 'module directory');
    const manifestRelativePath = `${moduleRelativePath}/module.json`;
    const manifestFile = await readTextResource(root, manifestRelativePath, 'module manifest');
    let manifest;
    try {
      manifest = JSON.parse(manifestFile.content);
    } catch {
      throw new ModuleContractError(`module manifest is not valid JSON: ${manifestRelativePath}`);
    }
    assertModuleManifest(manifest, validation);
    if (manifest.id !== entry.name) {
      throw new ModuleContractError(`module directory and manifest id differ: ${entry.name} != ${manifest.id}`);
    }
    await assertNoSymlinkTraversal(root, manifest.owner, `module ${manifest.id} owner`);
    const resources = [];
    for (const resource of manifest.resources) resources.push(await expandResource(root, resource));
    const digest = moduleDigest({
      manifest: canonicalModuleValue(manifest),
      resources: resources.map((resource) => ({
        id: resource.id,
        digest: resource.digest,
      })),
    });
    modules.push({
      id: manifest.id,
      revision: manifest.revision,
      manifestPath: manifestRelativePath,
      digest,
      manifest,
      resources,
    });
  }
  if (!modules.length) throw new ModuleContractError('module catalog contains no modules');
  const graph = analyzeModuleDependencyGraph(modules);
  if (graph.issues.length) throw new ModuleContractError(`Invalid module dependency graph: ${graph.issues.join('; ')}`, graph.issues);
  const catalog = {
    schemaVersion: MODULE_CATALOG_SCHEMA_VERSION,
    recordType: MODULE_CATALOG_RECORD_TYPE,
    revision: 1,
    modules,
    graph,
    digest: '',
  };
  catalog.digest = moduleDigest(semanticCatalog(catalog));
  return catalog;
}

export function moduleCatalogInventory(catalog) {
  return {
    schemaVersion: MODULE_CATALOG_SCHEMA_VERSION,
    recordType: MODULE_CATALOG_RECORD_TYPE,
    revision: catalog.revision,
    digest: catalog.digest,
    moduleCount: catalog.modules.length,
    capabilityCount: catalog.graph.capabilityOwners.size,
    resourceCount: catalog.modules.reduce((sum, module) => sum + module.resources.length, 0),
    fileCount: catalog.modules.reduce((sum, module) => (
      sum + module.resources.reduce((resourceSum, resource) => resourceSum + resource.files.length, 0)
    ), 0),
    dependencyOrder: [...catalog.graph.order],
    modules: catalog.graph.order.map((id) => {
      const module = catalog.graph.modules.get(id);
      return {
        id,
        revision: module.revision,
        digest: module.digest,
        archetypes: [...module.manifest.archetypes],
        capabilities: [...module.manifest.provides.capabilities],
        projections: Object.keys(module.manifest.projections).sort(),
        resourceCount: module.resources.length,
        fileCount: module.resources.reduce((sum, resource) => sum + resource.files.length, 0),
      };
    }),
  };
}

export function moduleFromCatalog(catalog, input) {
  const id = catalog.graph.resolveId(String(input || ''));
  return id ? catalog.graph.modules.get(id) || null : null;
}
