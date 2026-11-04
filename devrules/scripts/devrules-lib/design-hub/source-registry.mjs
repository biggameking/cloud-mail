import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertDesignHubPublicSafe,
  designHubDigest,
  validateDesignHubContract,
} from './contract.mjs';

async function readJson(filePath, label) {
  let content;
  try {
    content = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') throw new Error(`${label} is unavailable`);
    throw error;
  }
  try {
    return { value: JSON.parse(content), content };
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
}

function byteDigest(content) {
  return `sha256:${crypto.createHash('sha256').update(content).digest('hex')}`;
}

function sameSet(left, right) {
  return left.length === right.length
    && [...left].sort().every((entry, index) => entry === [...right].sort()[index]);
}

function publicSource(source) {
  return {
    id: source.id,
    name: source.name,
    category: source.category,
    canonicalUrl: source.canonicalUrl,
    repository: source.repository,
    license: source.license,
    status: source.status,
    integrationMode: source.integrationMode,
    priority: source.priority,
    useFor: [...source.useFor],
    notFor: [...source.notFor],
    rightsNotes: source.rightsNotes,
    reviewAfter: source.reviewAfter,
  };
}

export async function loadDesignHubSourceRegistry(templateRoot) {
  const root = path.resolve(String(templateRoot || ''));
  const registryPath = path.join(root, 'design-hub', 'source-registry.json');
  const registryRead = await readJson(registryPath, 'Design Hub source registry');
  validateDesignHubContract('source-registry', registryRead.value);

  const atlasPath = path.join(root, ...registryRead.value.atlas.path.split('/'));
  const atlasRead = await readJson(atlasPath, 'Design Hub source atlas');
  const atlasByteDigest = byteDigest(atlasRead.content);
  if (atlasByteDigest !== registryRead.value.atlas.sha256) {
    throw new Error('Design Hub source atlas digest mismatch');
  }
  validateDesignHubContract('source-atlas', atlasRead.value);
  if (atlasRead.value.id !== registryRead.value.atlas.recordId) {
    throw new Error('Design Hub source atlas identity mismatch');
  }
  if (atlasRead.value.defaultRightsMode !== registryRead.value.defaultRightsMode) {
    throw new Error('Design Hub source rights mode mismatch');
  }
  if (!sameSet(atlasRead.value.allowedStatuses, registryRead.value.allowedStatuses)
    || !sameSet(atlasRead.value.allowedIntegrationModes, registryRead.value.allowedIntegrationModes)) {
    throw new Error('Design Hub source vocabulary mismatch');
  }

  return {
    registry: registryRead.value,
    atlas: atlasRead.value,
    registryDigest: designHubDigest(registryRead.value),
    atlasDigest: atlasByteDigest,
  };
}

export async function designHubSourceList(templateRoot) {
  const loaded = await loadDesignHubSourceRegistry(templateRoot);
  const result = {
    schemaVersion: 1,
    command: 'design-hub source list',
    status: 'ready',
    rightsMode: loaded.registry.defaultRightsMode,
    atlasDigest: loaded.atlasDigest,
    sourceCount: loaded.atlas.sources.length,
    sources: loaded.atlas.sources.map((source) => ({
      id: source.id,
      name: source.name,
      category: source.category,
      status: source.status,
      integrationMode: source.integrationMode,
      priority: source.priority,
      reviewAfter: source.reviewAfter,
    })),
  };
  assertDesignHubPublicSafe(result);
  return result;
}

export async function designHubSourceInspect(templateRoot, sourceId) {
  const loaded = await loadDesignHubSourceRegistry(templateRoot);
  const source = loaded.atlas.sources.find(({ id }) => id === sourceId);
  if (!source) throw new Error('Design Hub source is unknown');
  const result = {
    schemaVersion: 1,
    command: 'design-hub source inspect',
    status: 'ready',
    rightsMode: loaded.registry.defaultRightsMode,
    atlasDigest: loaded.atlasDigest,
    source: publicSource(source),
    ingestionAllowed: false,
  };
  assertDesignHubPublicSafe(result);
  return result;
}
