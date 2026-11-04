import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertDesignHubPublicSafe,
  designHubDigest,
} from './contract.mjs';
import {
  DesignAdapterContractError,
  validateDesignAdapterContract,
} from './adapter-contract.mjs';
import { loadDesignHubSourceRegistry } from './source-registry.mjs';

async function readJson(filePath, label) {
  let content;
  try {
    content = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') throw new Error(`${label} is unavailable`);
    throw error;
  }
  try {
    return JSON.parse(content);
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
}

function fail(code, contractPath = '$') {
  throw new DesignAdapterContractError(code, contractPath);
}

function publicDescriptor(value) {
  return {
    schemaVersion: value.schemaVersion,
    id: value.id,
    name: value.name,
    capability: value.capability,
    kind: value.kind,
    priority: value.priority,
    sourceId: value.sourceId,
    sourceStatus: value.sourceStatus,
    integrationMode: value.integrationMode,
    status: value.status,
    supportedTargets: [...value.supportedTargets],
    capabilities: [...value.capabilities],
    prerequisites: [...value.prerequisites],
    rightsMode: value.rightsMode,
    installMode: value.installMode,
    executionMode: value.executionMode,
    networkMode: value.networkMode,
    projectWriteMode: value.projectWriteMode,
    generatedFilePolicy: structuredClone(value.generatedFilePolicy),
    fallback: structuredClone(value.fallback),
    performanceEvidence: value.performanceEvidence,
    reducedMotion: value.reducedMotion,
    notFor: [...value.notFor],
    reviewAfter: value.reviewAfter,
  };
}

function expectedAdapterStatus(sourceStatus) {
  if (sourceStatus === 'research-only') return 'research-only';
  if (sourceStatus === 'blocked') return 'blocked';
  if (['tool-adapter', 'runtime-candidate'].includes(sourceStatus)) return 'descriptor-only';
  return '';
}

export async function loadDesignProductionAdapterRegistry(templateRoot) {
  const root = path.resolve(String(templateRoot || ''));
  const registry = await readJson(
    path.join(root, 'design-hub', 'adapter-registry.json'),
    'Design Hub production adapter registry',
  );
  validateDesignAdapterContract('production-adapter-registry', registry);
  const sources = await loadDesignHubSourceRegistry(root);
  if (registry.sourceAtlasDigest !== sources.atlasDigest) {
    fail('adapter-source-atlas-digest-mismatch', '$.sourceAtlasDigest');
  }

  const sourceById = new Map(sources.atlas.sources.map((source) => [source.id, source]));
  for (const [index, descriptor] of registry.adapters.entries()) {
    if (descriptor.id === 'project-native') continue;
    const source = sourceById.get(descriptor.sourceId);
    if (!source) fail('adapter-source-unknown', `$.adapters[${index}].sourceId`);
    if (descriptor.sourceStatus !== source.status
      || descriptor.integrationMode !== source.integrationMode
      || descriptor.reviewAfter !== source.reviewAfter) {
      fail('adapter-source-metadata-drift', `$.adapters[${index}]`);
    }
    const expectedStatus = expectedAdapterStatus(source.status);
    if (!expectedStatus || descriptor.status !== expectedStatus) {
      fail('adapter-source-status-drift', `$.adapters[${index}].status`);
    }
    if (source.status === 'blocked' && descriptor.status !== 'blocked') {
      fail('blocked-source-adapter-enabled', `$.adapters[${index}]`);
    }
    if (source.integrationMode === 'no-ingestion'
      && descriptor.integrationMode !== 'no-ingestion') {
      fail('source-ingestion-policy-drift', `$.adapters[${index}]`);
    }
  }

  return {
    registry,
    registryDigest: designHubDigest(registry),
    sourceRegistryDigest: sources.registryDigest,
    sourceAtlasDigest: sources.atlasDigest,
    sources,
  };
}

export async function designProductionAdapterList(templateRoot) {
  const loaded = await loadDesignProductionAdapterRegistry(templateRoot);
  const result = {
    schemaVersion: 1,
    command: 'design-hub adapter list',
    status: 'ready',
    capability: loaded.registry.capability,
    registryDigest: loaded.registryDigest,
    sourceAtlasDigest: loaded.sourceAtlasDigest,
    adapterCount: loaded.registry.adapterCount,
    defaultPolicy: structuredClone(loaded.registry.defaultPolicy),
    adapters: loaded.registry.adapters.map((adapter) => ({
      id: adapter.id,
      name: adapter.name,
      kind: adapter.kind,
      priority: adapter.priority,
      sourceId: adapter.sourceId,
      status: adapter.status,
      supportedTargets: [...adapter.supportedTargets],
      rightsMode: adapter.rightsMode,
      adoptionRequired: adapter.id !== 'project-native',
      installAuthorized: false,
      executionAuthorized: adapter.id === 'project-native'
        && adapter.executionMode === 'read-only-plan',
      projectWriteAuthorized: false,
    })),
    cloudBoundary: {
      installAuthorized: false,
      externalExecutionAuthorized: false,
      networkAuthorized: false,
      projectWriteAuthorized: false,
      authorityPromotionAuthorized: false,
    },
  };
  assertDesignHubPublicSafe(result);
  return result;
}

export async function designProductionAdapterInspect(templateRoot, adapterId) {
  const loaded = await loadDesignProductionAdapterRegistry(templateRoot);
  const adapter = loaded.registry.adapters.find(({ id }) => id === adapterId);
  if (!adapter) fail('adapter-unknown', '$adapterId');
  const source = adapter.sourceId
    ? loaded.sources.atlas.sources.find(({ id }) => id === adapter.sourceId)
    : null;
  const result = {
    schemaVersion: 1,
    command: 'design-hub adapter inspect',
    status: 'ready',
    capability: loaded.registry.capability,
    registryDigest: loaded.registryDigest,
    sourceAtlasDigest: loaded.sourceAtlasDigest,
    adapter: publicDescriptor(adapter),
    source: source ? {
      id: source.id,
      name: source.name,
      category: source.category,
      license: source.license,
      status: source.status,
      integrationMode: source.integrationMode,
      useFor: [...source.useFor],
      notFor: [...source.notFor],
      rightsNotes: source.rightsNotes,
      reviewAfter: source.reviewAfter,
    } : {
      id: 'project-native',
      name: 'Project-owned sources',
      category: 'project-native',
      license: 'project-owned',
      status: 'project-owned',
      integrationMode: 'project-native',
      useFor: ['structured project discovery', 'owner-preserving implementation planning'],
      notFor: ['automatic project redesign', 'automatic stack migration'],
      rightsNotes: 'Project rights and repository policy remain authoritative.',
      reviewAfter: adapter.reviewAfter,
    },
    permissions: {
      listed: true,
      adopted: adapter.id === 'project-native',
      installAuthorized: false,
      externalExecutionAuthorized: false,
      networkAuthorized: false,
      projectWriteAuthorized: false,
      authorityPromotionAuthorized: false,
    },
  };
  assertDesignHubPublicSafe(result);
  return result;
}
