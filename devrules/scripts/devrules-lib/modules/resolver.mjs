import {
  hostCapabilityProfile,
  resolveHostCapabilities,
} from '../../../hooks/host-capability-registry.mjs';
import {
  MODULE_EVIDENCE_LEVELS,
  moduleDigest,
  safeCapabilityIdentity,
} from './contract.mjs';
import { moduleConflicts } from './dependency-graph.mjs';

const EVIDENCE_RANK = new Map(MODULE_EVIDENCE_LEVELS.map((level, index) => [level, index]));
const DEFAULT_ALLOWED_EFFECTS = Object.freeze(['none', 'local-read']);

function projectionCapabilities(manifest, projection) {
  return [...(projection.capabilities || manifest.provides.capabilities || [])];
}

function strongestEvidence(...levels) {
  return levels.filter(Boolean).sort((left, right) => (
    (EVIDENCE_RANK.get(right) ?? -1) - (EVIDENCE_RANK.get(left) ?? -1)
  ))[0] || 'E1';
}

function policyCeiling(options) {
  return {
    allowedEffects: new Set(options.policy?.allowedEffects || DEFAULT_ALLOWED_EFFECTS),
    allowCredentialReferences: options.policy?.allowCredentialReferences === true,
    allowedDataEgress: new Set(options.policy?.allowedDataEgress || ['none']),
    allowBackground: options.policy?.allowBackground === true,
  };
}

function policyIssues(manifest, ceiling, options) {
  const issues = [];
  for (const effect of manifest.policy.effects) {
    if (!ceiling.allowedEffects.has(effect)) issues.push(`effect-not-allowed:${effect}`);
  }
  if (manifest.policy.credentials === 'reference-only' && !ceiling.allowCredentialReferences) {
    issues.push('credential-references-not-allowed');
  }
  if (!ceiling.allowedDataEgress.has(manifest.policy.dataEgress)) {
    issues.push(`data-egress-not-allowed:${manifest.policy.dataEgress}`);
  }
  if (options.requestBackground === true) {
    if (manifest.policy.background === 'forbidden') issues.push('background-forbidden');
    else if (!ceiling.allowBackground) issues.push('background-not-allowed');
  }
  return issues;
}

function requiredHostCapabilityResolution(catalog, manifest, projection, host, options) {
  const identities = [...new Set([
    ...manifest.requires.capabilities,
    ...(projection?.requiresCapabilities || []),
  ].filter((identity) => !catalog.graph.capabilityOwners.has(identity)))].sort();
  if (!identities.length) return null;
  return resolveHostCapabilities(host, identities, {
    minimumEvidenceLevel: strongestEvidence(
      projection?.minimumEvidenceLevel,
      manifest.conformance.minimumEvidenceLevel,
      options.minimumEvidenceLevel,
    ),
  });
}

function resolveAutoProjection(manifest, projection, demanded, host, options) {
  const capabilities = demanded.length ? demanded : projectionCapabilities(manifest, projection);
  const minimumEvidenceLevel = strongestEvidence(
    projection.minimumEvidenceLevel,
    manifest.conformance.minimumEvidenceLevel,
    options.minimumEvidenceLevel,
  );
  const resolution = resolveHostCapabilities(host, capabilities, { minimumEvidenceLevel });
  const mismatchedAdapters = resolution.capabilities.filter(({ mode, adapter }) => (
    mode === 'devrules-adapter' && adapter?.id !== projection.adapterId
  ));
  const unavailable = resolution.unknown.length
    + resolution.capabilities.filter(({ mode }) => mode === 'unavailable').length;
  const degraded = resolution.capabilities.filter(({ mode }) => mode === 'degraded').length;
  const native = resolution.capabilities.filter(({ mode }) => mode === 'native');
  const adapters = resolution.capabilities.filter(({ mode }) => mode === 'devrules-adapter');
  let mode;
  let status;
  if (mismatchedAdapters.length || unavailable) {
    mode = 'blocked';
    status = 'blocked';
  } else if (degraded) {
    mode = 'degraded';
    status = 'degraded';
  } else if (native.length === resolution.capabilities.length) {
    mode = 'native-map';
    status = 'pass';
  } else if (adapters.length && native.length) {
    mode = 'hybrid';
    status = 'pass';
  } else if (adapters.length === resolution.capabilities.length) {
    mode = 'adapter';
    status = 'pass';
  } else {
    mode = 'blocked';
    status = 'blocked';
  }
  return {
    status,
    mode,
    capabilities,
    minimumEvidenceLevel,
    hostResolution: resolution,
    issues: [
      ...mismatchedAdapters.map(({ capability, adapter }) => (
        `adapter-owner-mismatch:${capability.identity}:${String(adapter?.id || 'none')}`
      )),
      ...(unavailable ? ['capability-unavailable'] : []),
      ...(degraded ? ['capability-evidence-degraded'] : []),
    ],
  };
}

function moduleResolution(manifest, projection, demanded, host, options) {
  if (!projection) {
    return {
      status: 'blocked', mode: 'unsupported', capabilities: demanded,
      issues: ['host-projection-missing'], hostResolution: null,
    };
  }
  if (projection.strategy === 'unsupported') {
    return {
      status: 'blocked', mode: 'unsupported', capabilities: demanded,
      issues: ['host-projection-unsupported'], hostResolution: null,
    };
  }
  if (projection.strategy === 'resource') {
    return {
      status: 'pass', mode: 'resource', capabilities: [], issues: [], hostResolution: null,
      minimumEvidenceLevel: projection.minimumEvidenceLevel || manifest.conformance.minimumEvidenceLevel,
    };
  }
  return resolveAutoProjection(manifest, projection, demanded, host, options);
}

function addReason(selected, id, reason) {
  if (!selected.has(id)) selected.set(id, new Set());
  const before = selected.get(id).size;
  selected.get(id).add(reason);
  return selected.get(id).size !== before;
}

function demandCapability(demands, id, capability) {
  if (!demands.has(id)) demands.set(id, new Set());
  const before = demands.get(id).size;
  demands.get(id).add(capability);
  return demands.get(id).size !== before;
}

function safeHost(host) {
  return String(host || 'generic').trim().toLowerCase();
}

export function resolveCapabilityModules(catalog, options = {}) {
  const host = safeHost(options.host);
  const profile = hostCapabilityProfile(host);
  const mode = options.mode === 'distribution' ? 'distribution' : 'activation';
  const issues = [];
  const selected = new Map();
  const demands = new Map();
  const directlyRequested = new Set();

  const selectModule = (input, reason, demandAll = false) => {
    const id = catalog.graph.resolveId(String(input || ''));
    if (!id) {
      issues.push(`unknown-module:${String(input || '')}`);
      return null;
    }
    addReason(selected, id, reason);
    if (demandAll) {
      const module = catalog.graph.modules.get(id);
      const projection = module.manifest.projections[host];
      for (const capability of projection ? projectionCapabilities(module.manifest, projection) : module.manifest.provides.capabilities) {
        demandCapability(demands, id, capability);
      }
    }
    return id;
  };

  if (mode === 'distribution') {
    for (const module of catalog.modules) {
      const projection = module.manifest.projections[host];
      if (projection?.distribution === 'default') selectModule(module.id, 'distribution:default', true);
    }
  } else {
    for (const module of catalog.modules) {
      if (module.manifest.activation.mode === 'always' && module.manifest.projections[host]) {
        selectModule(module.id, 'activation:always');
        for (const capability of module.manifest.activation.capabilities) demandCapability(demands, module.id, capability);
      }
    }
  }

  for (const input of options.requestedModules || []) {
    const id = selectModule(input, 'request:module', true);
    if (id) directlyRequested.add(id);
  }
  for (const capability of options.requestedCapabilities || []) {
    if (!safeCapabilityIdentity(capability)) {
      issues.push(`invalid-capability:${String(capability)}`);
      continue;
    }
    const owner = catalog.graph.capabilityOwners.get(capability);
    if (!owner) {
      issues.push(`capability-has-no-module-owner:${capability}`);
      continue;
    }
    selectModule(owner, `request:capability:${capability}`);
    directlyRequested.add(owner);
    demandCapability(demands, owner, capability);
  }
  for (const route of options.routes || []) {
    let matched = false;
    for (const module of catalog.modules) {
      if (!module.manifest.activation.routes.includes(route)) continue;
      matched = true;
      selectModule(module.id, `request:route:${route}`);
      directlyRequested.add(module.id);
      for (const capability of module.manifest.activation.capabilities) demandCapability(demands, module.id, capability);
    }
    if (!matched) issues.push(`route-has-no-module:${route}`);
  }

  let changed = true;
  const interim = new Map();
  while (changed) {
    changed = false;
    for (const id of catalog.graph.order) {
      if (!selected.has(id)) continue;
      const module = catalog.graph.modules.get(id);
      const manifest = module.manifest;
      const projection = manifest.projections[host];
      const demanded = [...(demands.get(id) || [])].sort();
      const resolved = moduleResolution(manifest, projection, demanded, host, options);
      interim.set(id, resolved);
      if (!['adapter', 'hybrid', 'resource'].includes(resolved.mode)) continue;
      const requiredModules = [
        ...manifest.requires.modules,
        ...(projection?.requiresModules || []),
      ];
      for (const dependency of requiredModules) {
        const dependencyId = catalog.graph.resolveId(dependency);
        if (!dependencyId) {
          issues.push(`${id}:unknown-dependency:${dependency}`);
          continue;
        }
        if (addReason(selected, dependencyId, `dependency:${id}`)) changed = true;
      }
      const requiredCapabilities = [
        ...manifest.requires.capabilities,
        ...(projection?.requiresCapabilities || []),
      ];
      for (const capability of requiredCapabilities) {
        const owner = catalog.graph.capabilityOwners.get(capability);
        if (!owner) continue;
        if (addReason(selected, owner, `dependency-capability:${id}:${capability}`)) changed = true;
        if (demandCapability(demands, owner, capability)) changed = true;
      }
    }
  }

  const conflictList = moduleConflicts(catalog.graph, selected.keys());
  for (const conflict of conflictList) issues.push(`module-conflict:${conflict}`);
  const ceiling = policyCeiling(options);
  const selectedModules = [];
  const capabilitySlice = [];
  for (const id of catalog.graph.order) {
    if (!selected.has(id)) continue;
    const module = catalog.graph.modules.get(id);
    const manifest = module.manifest;
    const projection = manifest.projections[host];
    const demanded = [...(demands.get(id) || [])].sort();
    const resolved = moduleResolution(manifest, projection, demanded, host, options);
    const requiredHostResolution = ['adapter', 'hybrid', 'resource'].includes(resolved.mode)
      ? requiredHostCapabilityResolution(catalog, manifest, projection, host, options)
      : null;
    const eventIssues = (projection?.requiredEvents || [])
      .filter((event) => !profile.events.includes(event))
      .map((event) => `host-event-unavailable:${event}`);
    const adapterPolicyIssues = mode === 'activation' && ['adapter', 'hybrid', 'resource'].includes(resolved.mode)
      ? policyIssues(manifest, ceiling, {
        ...options,
        requestBackground: options.requestBackground === true && directlyRequested.has(id),
      })
      : [];
    const requiredCapabilityBlockedIssues = requiredHostResolution?.status === 'blocked'
      ? requiredHostResolution.unknown.map(({ id: capabilityId, version }) => (
        `required-capability-unavailable:${capabilityId}@${version}`
      )).concat(requiredHostResolution.capabilities
        .filter(({ mode: capabilityMode }) => capabilityMode === 'unavailable')
        .map(({ capability }) => `required-capability-unavailable:${capability.identity}`))
      : [];
    const requiredCapabilityDegradedIssues = requiredHostResolution?.status === 'degraded'
      ? requiredHostResolution.capabilities
        .filter(({ mode: capabilityMode }) => capabilityMode === 'degraded')
        .map(({ capability }) => `required-capability-evidence-degraded:${capability.identity}`)
      : [];
    const moduleIssues = [
      ...resolved.issues,
      ...requiredCapabilityBlockedIssues,
      ...requiredCapabilityDegradedIssues,
      ...eventIssues,
      ...adapterPolicyIssues,
    ];
    const moduleStatus = resolved.status === 'blocked'
      || requiredCapabilityBlockedIssues.length
      || eventIssues.length
      || adapterPolicyIssues.length
      ? 'blocked'
      : resolved.status === 'degraded' || requiredCapabilityDegradedIssues.length
        ? 'degraded'
        : 'pass';
    if (resolved.hostResolution) {
      for (const capability of resolved.hostResolution.capabilities) {
        if (demanded.length && !demanded.includes(capability.capability.identity)) continue;
        capabilitySlice.push({
          moduleId: id,
          requiredByModuleId: null,
          role: 'provided',
          identity: capability.capability.identity,
          mode: capability.mode,
          adapter: capability.adapter,
          conformance: capability.conformance,
          limitations: capability.limitations,
          fallback: capability.fallback,
        });
      }
    }
    if (requiredHostResolution) {
      for (const capability of requiredHostResolution.capabilities) {
        capabilitySlice.push({
          moduleId: null,
          requiredByModuleId: id,
          role: 'dependency',
          identity: capability.capability.identity,
          mode: capability.mode,
          adapter: capability.adapter,
          conformance: capability.conformance,
          limitations: capability.limitations,
          fallback: capability.fallback,
        });
      }
    }
    selectedModules.push({
      id,
      revision: module.revision,
      moduleDigest: module.digest,
      reasons: [...selected.get(id)].sort(),
      directlyRequested: directlyRequested.has(id),
      status: moduleStatus,
      resolution: resolved.mode,
      projection: projection ? {
        strategy: projection.strategy,
        channel: projection.channel,
        distribution: projection.distribution,
        adapterId: projection.adapterId || null,
      } : null,
      capabilities: demanded,
      minimumEvidenceLevel: resolved.minimumEvidenceLevel || null,
      requiredHostCapabilities: requiredHostResolution ? {
        status: requiredHostResolution.status,
        minimumEvidenceLevel: requiredHostResolution.minimumEvidenceLevel,
        identities: requiredHostResolution.capabilities.map(({ capability }) => capability.identity),
        unknown: requiredHostResolution.unknown,
      } : null,
      policy: resolved.mode === 'native-map' ? {
        owner: 'host-native',
        issues: [],
      } : {
        owner: 'module-adapter',
        effects: [...manifest.policy.effects],
        credentials: manifest.policy.credentials,
        dataEgress: manifest.policy.dataEgress,
        background: manifest.policy.background,
        issues: adapterPolicyIssues,
      },
      issues: moduleIssues,
    });
  }

  const blocked = issues.length || selectedModules.some(({ status }) => status === 'blocked');
  const degraded = selectedModules.some(({ status }) => status === 'degraded');
  const semantic = {
    catalogDigest: catalog.digest,
    host,
    mode,
    selectedModules: selectedModules.map(({ id, revision, moduleDigest, resolution, capabilities }) => ({
      id, revision, moduleDigest, resolution, capabilities,
    })),
    capabilitySlice: capabilitySlice.map(({
      moduleId, requiredByModuleId, role, identity, mode: capabilityMode, adapter, conformance,
    }) => ({
      moduleId, requiredByModuleId, role, identity, mode: capabilityMode, adapter, conformance,
    })),
    issues,
  };
  return {
    schemaVersion: 1,
    command: 'module resolve',
    status: blocked ? 'blocked' : degraded ? 'degraded' : 'pass',
    mode,
    host: {
      id: profile.id,
      tier: profile.tier,
      adapterStatus: profile.adapterStatus,
      registryRevision: profile.registryRevision,
      registryDigest: profile.registryDigest,
    },
    catalogDigest: catalog.digest,
    selectedModules,
    capabilitySlice,
    issues: [...new Set(issues)],
    summary: {
      selected: selectedModules.length,
      nativeMapped: selectedModules.filter(({ resolution }) => resolution === 'native-map').length,
      adapters: selectedModules.filter(({ resolution }) => ['adapter', 'hybrid'].includes(resolution)).length,
      resources: selectedModules.filter(({ resolution }) => resolution === 'resource').length,
      degraded: selectedModules.filter(({ status }) => status === 'degraded').length,
      blocked: selectedModules.filter(({ status }) => status === 'blocked').length,
      capabilitySlice: capabilitySlice.length,
    },
    sliceDigest: moduleDigest(semantic),
  };
}
