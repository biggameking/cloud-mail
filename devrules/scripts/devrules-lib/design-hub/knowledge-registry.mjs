import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertDesignHubPublicSafe,
  assertDesignHubRelativePath,
  designHubDigest,
} from './contract.mjs';
import { validateDesignKnowledgeContract } from './knowledge-contract.mjs';
import { loadDesignHubSourceRegistry } from './source-registry.mjs';

const MAX_CATALOG_BYTES = 4 * 1024 * 1024;

function byteDigest(content) {
  return `sha256:${crypto.createHash('sha256').update(content).digest('hex')}`;
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === ''
    || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function resolveSafeFile(root, relativePath) {
  const safe = assertDesignHubRelativePath(relativePath, '$catalog.path');
  let current = root;
  for (const segment of safe.split('/')) {
    current = path.join(current, segment);
    const state = await fs.lstat(current).catch(() => null);
    if (!state || state.isSymbolicLink()) throw new Error('Design Hub knowledge catalog is unavailable or unsafe');
  }
  const real = await fs.realpath(current);
  if (!inside(root, real)) throw new Error('Design Hub knowledge catalog escapes the template root');
  const stat = await fs.stat(real);
  if (!stat.isFile() || stat.size > MAX_CATALOG_BYTES) {
    throw new Error('Design Hub knowledge catalog is unavailable or too large');
  }
  return real;
}

async function readJsonCatalog(root, relativePath, label) {
  const filePath = await resolveSafeFile(root, relativePath);
  const content = await fs.readFile(filePath, 'utf8');
  try {
    return {
      value: JSON.parse(content),
      content,
      digest: byteDigest(content),
    };
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
}

export async function loadDesignKnowledgeRegistry(templateRoot) {
  const nominal = path.resolve(String(templateRoot || ''));
  const state = await fs.lstat(nominal).catch(() => null);
  if (!state?.isDirectory() || state.isSymbolicLink()) {
    throw new Error('Design Hub template root is unavailable or unsafe');
  }
  const root = await fs.realpath(nominal);
  const registryRead = await readJsonCatalog(
    root,
    'design-hub/knowledge-registry.json',
    'Design Hub knowledge registry',
  );
  const ontologyRead = await readJsonCatalog(
    root,
    'design-hub/ontology-crosswalk.json',
    'Design Hub ontology crosswalk',
  );
  validateDesignKnowledgeContract('knowledge-registry', registryRead.value);
  validateDesignKnowledgeContract('ontology-crosswalk', ontologyRead.value);

  const ids = new Set();
  const paths = new Set();
  const catalogs = [];
  for (const definition of registryRead.value.catalogs) {
    if (ids.has(definition.id)) throw new Error('Design Hub knowledge catalog id is duplicated');
    if (paths.has(definition.path)) throw new Error('Design Hub knowledge catalog path is duplicated');
    ids.add(definition.id);
    paths.add(definition.path);

    if (definition.normalizer === 'source-atlas') {
      const loaded = await loadDesignHubSourceRegistry(root);
      if (definition.path !== loaded.registry.atlas.path) {
        throw new Error('Design Hub knowledge source-atlas path does not match the reviewed source registry');
      }
      catalogs.push({
        definition,
        value: loaded.atlas,
        digest: loaded.atlasDigest,
      });
      continue;
    }
    const read = await readJsonCatalog(root, definition.path, `Design Hub catalog ${definition.id}`);
    catalogs.push({
      definition,
      value: read.value,
      digest: read.digest,
    });
  }

  return {
    root,
    registry: registryRead.value,
    ontology: ontologyRead.value,
    registryDigest: registryRead.digest,
    ontologyDigest: ontologyRead.digest,
    catalogs,
    catalogDigests: Object.fromEntries(catalogs.map(({ definition, digest }) => [definition.id, digest])),
  };
}

export async function designKnowledgeRegistryStatus(templateRoot) {
  const loaded = await loadDesignKnowledgeRegistry(templateRoot);
  const result = {
    schemaVersion: 1,
    command: 'design-hub knowledge status',
    status: 'ready',
    capability: loaded.registry.capability,
    registryDigest: loaded.registryDigest,
    ontologyDigest: loaded.ontologyDigest,
    catalogCount: loaded.catalogs.length,
    catalogs: loaded.catalogs.map(({ definition, digest }) => ({
      id: definition.id,
      owner: definition.owner,
      normalizer: definition.normalizer,
      rightsMode: definition.rightsMode,
      status: definition.status,
      digest,
    })),
    policies: {
      projectAuthorityFirst: true,
      defaultRightsMode: loaded.registry.defaultRightsMode,
      noNetwork: loaded.registry.queryPolicy.noNetwork,
      noSourceByteIngestion: loaded.registry.queryPolicy.noSourceByteIngestion,
      deterministic: true,
    },
    digest: designHubDigest({
      registryDigest: loaded.registryDigest,
      ontologyDigest: loaded.ontologyDigest,
      catalogDigests: loaded.catalogDigests,
    }),
  };
  assertDesignHubPublicSafe(result);
  return result;
}
