import { assertNoKnownSecrets } from '../retrospective-privacy.mjs';
import {
  MODULE_ACTIVATION_MODES, MODULE_ARCHETYPES, MODULE_BACKGROUND_MODES,
  MODULE_CREDENTIAL_MODES, MODULE_DISTRIBUTION_MODES, MODULE_EFFECTS,
  MODULE_EGRESS_MODES, MODULE_EVIDENCE_LEVELS, MODULE_GLOBAL_MUTATION_MODES,
  MODULE_PROJECTION_CHANNELS, MODULE_PROJECTION_STRATEGIES, MODULE_RESOURCE_KINDS,
  MODULE_RESOURCE_MODES, MODULE_SCHEMA_VERSION, MODULE_TEXT_EXTENSIONS,
  ModuleContractError, normalizeModuleRelativePath, safeCapabilityIdentity, safeModuleId,
} from './contract-core.mjs';
import { validateModuleDiscovery } from './discovery-contract.mjs';
export * from './contract-core.mjs';
const TOP_LEVEL_FIELDS = new Set([
  'schemaVersion', 'id', 'revision', 'archetypes', 'owner', 'summary',
  'provides', 'requires', 'resources', 'projections', 'activation', 'policy',
  'conformance', 'interfaces', 'compatibility', 'origin', 'lifecycle', 'discovery',
]);
const RESOURCE_FIELDS = new Set(['id', 'kind', 'mode', 'source', 'files', 'extensions']);
const PROJECTION_FIELDS = new Set([
  'strategy', 'channel', 'adapterId', 'minimumEvidenceLevel', 'distribution',
  'capabilities', 'requiredEvents', 'requiresModules', 'requiresCapabilities',
  'resources', 'registration', 'limitations',
]);
const PROJECTION_RESOURCE_FIELDS = new Set(['resource', 'target']);
const REGISTRATION_FIELDS = new Set(['resource', 'service', 'after']);
const ACTIVATION_FIELDS = new Set(['mode', 'routes', 'commands', 'capabilities']);
const POLICY_FIELDS = new Set([
  'effects', 'credentials', 'credentialRefs', 'dataEgress', 'globalMutation', 'background',
]);
const CONFORMANCE_FIELDS = new Set(['minimumEvidenceLevel', 'fixtures']);
const COMPATIBILITY_FIELDS = new Set(['aliases', 'conflicts', 'supersedes']);
const ORIGIN_FIELDS = new Set(['kind', 'source', 'sourceRevision', 'reviewedAt', 'evidenceRefs']);
const LIFECYCLE_FIELDS = new Set(['implementationId']);
const INTERFACE_FIELDS = new Set(['skill', 'mcp', 'workflow', 'connector']);
const SKILL_FIELDS = new Set([
  'id', 'resource', 'defaultEnabled', 'enabledSince', 'surfaces', 'files', 'legacyFileDigests',
]);
const MCP_FIELDS = new Set(['id', 'resource', 'transport', 'activation', 'toolPrefix', 'credentialRefs']);
const WORKFLOW_FIELDS = new Set(['id', 'resource', 'routes']);
const CONNECTOR_FIELDS = new Set([
  'id', 'resource', 'provider', 'mode', 'credentialRefs', 'dataEgress',
]);
const TEXT_EXTENSIONS = new Set(MODULE_TEXT_EXTENSIONS);

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function unknownFields(value, allowed, path, issues) {
  if (!object(value)) {
    issues.push(`${path} must be an object`);
    return false;
  }
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) issues.push(`${path}.${key} is not allowed`);
  }
  return true;
}

function exactFields(value, allowed, required, path, issues) {
  if (!unknownFields(value, allowed, path, issues)) return false;
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) issues.push(`${path}.${key} is required`);
  }
  return true;
}

function stringValue(value, path, issues, { min = 1, max = 300, pattern = null } = {}) {
  if (typeof value !== 'string' || value.length < min || value.length > max || (pattern && !pattern.test(value))) {
    issues.push(`${path} is invalid`);
    return false;
  }
  return true;
}

function stringArray(value, path, issues, {
  min = 0,
  max = 128,
  validate = (entry) => typeof entry === 'string' && entry.length > 0,
} = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    issues.push(`${path} must contain ${min}-${max} items`);
    return [];
  }
  const seen = new Set();
  for (const entry of value) {
    if (!validate(entry)) issues.push(`${path} contains an invalid item: ${String(entry)}`);
    const identity = JSON.stringify(entry);
    if (seen.has(identity)) issues.push(`${path} contains a duplicate item: ${String(entry)}`);
    seen.add(identity);
  }
  return value;
}

function enumValue(value, allowed, path, issues) {
  if (!allowed.includes(value)) {
    issues.push(`${path} must be one of ${allowed.join(', ')}`);
    return false;
  }
  return true;
}

function validateResource(resource, index, issues) {
  const label = `resources[${index}]`;
  if (!exactFields(resource, RESOURCE_FIELDS, ['id', 'kind', 'mode', 'source'], label, issues)) return;
  if (!safeModuleId(resource.id)) issues.push(`${label}.id is invalid`);
  enumValue(resource.kind, MODULE_RESOURCE_KINDS, `${label}.kind`, issues);
  enumValue(resource.mode, MODULE_RESOURCE_MODES, `${label}.mode`, issues);
  if (!normalizeModuleRelativePath(resource.source)) issues.push(`${label}.source must be a safe repository-relative path`);
  if (resource.mode === 'file') {
    if (resource.files !== undefined || resource.extensions !== undefined) {
      issues.push(`${label} file mode may not declare files or extensions`);
    }
  } else if (resource.mode === 'set') {
    stringArray(resource.files, `${label}.files`, issues, {
      min: 1, max: 256,
      validate: (entry) => Boolean(normalizeModuleRelativePath(entry)),
    });
    if (resource.extensions !== undefined) issues.push(`${label} set mode may not declare extensions`);
  } else if (resource.mode === 'tree') {
    stringArray(resource.extensions, `${label}.extensions`, issues, {
      min: 1,
      max: TEXT_EXTENSIONS.size,
      validate: (entry) => TEXT_EXTENSIONS.has(entry),
    });
    if (resource.files !== undefined) issues.push(`${label} tree mode may not declare files`);
  }
}

function validateProjection(projection, host, manifest, resourceIds, issues, options) {
  const label = `projections.${host}`;
  if (!exactFields(
    projection,
    PROJECTION_FIELDS,
    ['strategy', 'channel', 'distribution', 'resources'],
    label,
    issues,
  )) return;
  if (!safeModuleId(host)) issues.push(`${label} host id is invalid`);
  if (options.hostIds && !options.hostIds.has(host)) issues.push(`${label} names an unknown host`);
  enumValue(projection.strategy, MODULE_PROJECTION_STRATEGIES, `${label}.strategy`, issues);
  enumValue(projection.channel, MODULE_PROJECTION_CHANNELS, `${label}.channel`, issues);
  enumValue(projection.distribution, MODULE_DISTRIBUTION_MODES, `${label}.distribution`, issues);
  if (projection.minimumEvidenceLevel !== undefined) {
    enumValue(projection.minimumEvidenceLevel, MODULE_EVIDENCE_LEVELS, `${label}.minimumEvidenceLevel`, issues);
  }
  if (projection.strategy === 'auto') {
    if (!String(projection.adapterId || '').startsWith('devrules/')) {
      issues.push(`${label}.adapterId must identify a devrules adapter`);
    }
    if (!projection.minimumEvidenceLevel) issues.push(`${label}.minimumEvidenceLevel is required for auto strategy`);
  } else if (projection.adapterId !== undefined) {
    issues.push(`${label}.adapterId is only allowed for auto strategy`);
  }
  const capabilities = projection.capabilities === undefined
    ? manifest.provides.capabilities
    : stringArray(projection.capabilities, `${label}.capabilities`, issues, {
      validate: safeCapabilityIdentity,
    });
  for (const capability of capabilities || []) {
    if (!manifest.provides.capabilities.includes(capability)) {
      issues.push(`${label}.capabilities contains capability not provided by the module: ${capability}`);
    }
  }
  if (projection.strategy === 'auto' && !capabilities?.length) {
    issues.push(`${label} auto strategy requires at least one projected capability`);
  }
  if (projection.strategy === 'resource' && capabilities?.length) {
    issues.push(`${label} resource strategy may not claim canonical capabilities`);
  }
  if (projection.strategy === 'unsupported' && (projection.resources?.length || projection.registration)) {
    issues.push(`${label} unsupported strategy may not project resources or registration`);
  }
  stringArray(projection.requiredEvents || [], `${label}.requiredEvents`, issues, {
    validate: (entry) => options.hostEvents?.has(entry) ?? safeModuleId(entry),
  });
  stringArray(projection.requiresModules || [], `${label}.requiresModules`, issues, { validate: safeModuleId });
  stringArray(projection.requiresCapabilities || [], `${label}.requiresCapabilities`, issues, { validate: safeCapabilityIdentity });
  stringArray(projection.limitations || [], `${label}.limitations`, issues, {
    validate: (entry) => /^[a-z0-9][a-z0-9-]{0,119}$/.test(String(entry || '')),
  });
  if (!Array.isArray(projection.resources)) {
    issues.push(`${label}.resources must be an array`);
  } else {
    const targets = new Set();
    for (let index = 0; index < projection.resources.length; index += 1) {
      const mapping = projection.resources[index];
      const mappingLabel = `${label}.resources[${index}]`;
      if (!exactFields(mapping, PROJECTION_RESOURCE_FIELDS, ['resource', 'target'], mappingLabel, issues)) continue;
      if (!resourceIds.has(mapping.resource)) issues.push(`${mappingLabel}.resource is unknown: ${mapping.resource}`);
      const resource = manifest.resources.find(({ id }) => id === mapping.resource);
      const target = normalizeModuleRelativePath(mapping.target, { allowEmpty: resource?.mode !== 'file' });
      if (target === null) issues.push(`${mappingLabel}.target must be a safe projection-relative path`);
      if (resource?.mode === 'file' && target === '') issues.push(`${mappingLabel}.target may not be empty for file resources`);
      const identity = `${mapping.resource}\0${mapping.target}`;
      if (targets.has(identity)) issues.push(`${mappingLabel} duplicates a resource mapping`);
      targets.add(identity);
    }
  }
  if (projection.registration !== undefined) {
    const registration = projection.registration;
    if (exactFields(registration, REGISTRATION_FIELDS, ['resource', 'service', 'after'], `${label}.registration`, issues)) {
      if (!resourceIds.has(registration.resource)) issues.push(`${label}.registration.resource is unknown`);
      if (!safeModuleId(registration.service)) issues.push(`${label}.registration.service is invalid`);
      stringArray(registration.after, `${label}.registration.after`, issues, { validate: safeModuleId });
      if (registration.after.includes(registration.service)) issues.push(`${label}.registration may not order itself after its own service`);
      if (!projection.resources.some(({ resource }) => resource === registration.resource)) {
        issues.push(`${label}.registration.resource must be projected by the same host projection`);
      }
      const resource = manifest.resources.find(({ id }) => id === registration.resource);
      if (resource?.mode !== 'file') issues.push(`${label}.registration.resource must use file mode`);
      if (projection.channel !== 'pi-extension') {
        issues.push(`${label}.registration is only supported by the Pi extension channel in schema v1`);
      }
    }
  }
}

function validateSkillInterface(value, manifest, issues) {
  const label = 'interfaces.skill';
  if (!exactFields(value, SKILL_FIELDS, [
    'id', 'resource', 'defaultEnabled', 'enabledSince', 'surfaces', 'files',
  ], label, issues)) return;
  if (!safeModuleId(value.id)) issues.push(`${label}.id is invalid`);
  if (!manifest.resources.some(({ id, kind }) => id === value.resource && kind === 'skill')) {
    issues.push(`${label}.resource must reference a skill resource`);
  }
  if (typeof value.defaultEnabled !== 'boolean') issues.push(`${label}.defaultEnabled must be boolean`);
  stringValue(value.enabledSince, `${label}.enabledSince`, issues, { pattern: /^\d+\.\d+\.\d+$/ });
  stringArray(value.surfaces, `${label}.surfaces`, issues, { min: 1, validate: safeModuleId });
  const files = stringArray(value.files, `${label}.files`, issues, {
    min: 1, max: 256,
    validate: (entry) => Boolean(normalizeModuleRelativePath(entry)),
  });
  if (value.legacyFileDigests !== undefined) {
    if (!object(value.legacyFileDigests)) issues.push(`${label}.legacyFileDigests must be an object`);
    else for (const [file, digests] of Object.entries(value.legacyFileDigests)) {
      if (!files.includes(file)) issues.push(`${label}.legacyFileDigests references an undeclared file: ${file}`);
      stringArray(digests, `${label}.legacyFileDigests.${file}`, issues, {
        validate: (entry) => /^[a-f0-9]{64}$/.test(String(entry || '')),
      });
    }
  }
}

function validateMcpInterface(value, manifest, issues) {
  const label = 'interfaces.mcp';
  if (!exactFields(value, MCP_FIELDS, [
    'id', 'resource', 'transport', 'activation', 'toolPrefix', 'credentialRefs',
  ], label, issues)) return;
  if (!safeModuleId(value.id)) issues.push(`${label}.id is invalid`);
  if (!manifest.resources.some(({ id, kind }) => id === value.resource && kind === 'mcp-server')) {
    issues.push(`${label}.resource must reference an mcp-server resource`);
  }
  if (value.transport !== 'stdio') issues.push(`${label}.transport must be stdio in schema v1`);
  if (value.activation !== 'explicit') issues.push(`${label}.activation must remain explicit`);
  stringValue(value.toolPrefix, `${label}.toolPrefix`, issues, { pattern: /^[a-z][a-z0-9_]{0,63}$/ });
  stringArray(value.credentialRefs, `${label}.credentialRefs`, issues, {
    validate: (entry) => /^[A-Z][A-Z0-9_]{1,127}$/.test(String(entry || '')),
  });
}

function validateWorkflowInterface(value, manifest, issues) {
  const label = 'interfaces.workflow';
  if (!exactFields(value, WORKFLOW_FIELDS, ['id', 'resource', 'routes'], label, issues)) return;
  if (!safeModuleId(value.id)) issues.push(`${label}.id is invalid`);
  if (!manifest.resources.some(({ id, kind }) => id === value.resource && kind === 'workflow')) {
    issues.push(`${label}.resource must reference a workflow resource`);
  }
  stringArray(value.routes, `${label}.routes`, issues, { min: 1, validate: safeModuleId });
}

function validateConnectorInterface(value, manifest, issues) {
  const label = 'interfaces.connector';
  if (!exactFields(value, CONNECTOR_FIELDS, [
    'id', 'resource', 'provider', 'mode', 'credentialRefs', 'dataEgress',
  ], label, issues)) return;
  if (!safeModuleId(value.id)) issues.push(`${label}.id is invalid`);
  if (!manifest.resources.some(({ id, kind }) => id === value.resource && kind === 'connector')) {
    issues.push(`${label}.resource must reference a connector resource`);
  }
  stringValue(value.provider, `${label}.provider`, issues, { pattern: /^[a-z0-9][a-z0-9._-]{0,79}$/ });
  if (!['read-only', 'read-write'].includes(value.mode)) issues.push(`${label}.mode is invalid`);
  stringArray(value.credentialRefs, `${label}.credentialRefs`, issues, {
    validate: (entry) => /^[A-Z][A-Z0-9_]{1,127}$/.test(String(entry || '')),
  });
  enumValue(value.dataEgress, MODULE_EGRESS_MODES, `${label}.dataEgress`, issues);
}

export function validateModuleManifest(manifest, options = {}) {
  const issues = [];
  if (!exactFields(manifest, TOP_LEVEL_FIELDS, [
    'schemaVersion', 'id', 'revision', 'archetypes', 'owner', 'summary',
    'provides', 'requires', 'resources', 'projections', 'activation', 'policy',
    'conformance', 'interfaces', 'compatibility', 'origin',
  ], 'module', issues)) return issues;
  if (manifest.schemaVersion !== MODULE_SCHEMA_VERSION) issues.push('module.schemaVersion is unsupported');
  if (!safeModuleId(manifest.id)) issues.push('module.id is invalid');
  if (!Number.isSafeInteger(manifest.revision) || manifest.revision < 1) issues.push('module.revision must be a positive integer');
  stringArray(manifest.archetypes, 'module.archetypes', issues, {
    min: 1,
    max: MODULE_ARCHETYPES.length,
    validate: (entry) => MODULE_ARCHETYPES.includes(entry),
  });
  if (!normalizeModuleRelativePath(manifest.owner)) issues.push('module.owner must be a safe repository-relative path');
  stringValue(manifest.summary, 'module.summary', issues, { min: 1, max: 500 });

  if (manifest.discovery !== undefined) validateModuleDiscovery(manifest.discovery, issues);

  if (exactFields(manifest.provides, new Set(['capabilities']), ['capabilities'], 'provides', issues)) {
    stringArray(manifest.provides.capabilities, 'provides.capabilities', issues, { validate: safeCapabilityIdentity });
    for (const identity of manifest.provides.capabilities || []) {
      if (options.capabilityIds && !options.capabilityIds.has(identity)) {
        issues.push(`provides.capabilities names unknown canonical capability: ${identity}`);
      }
    }
    if (manifest.archetypes.includes('capability') && !manifest.provides.capabilities.length) {
      issues.push('capability archetype must provide at least one canonical capability');
    }
  }
  if (exactFields(
    manifest.requires,
    new Set(['modules', 'capabilities', 'optionalCapabilities']),
    ['modules', 'capabilities', 'optionalCapabilities'],
    'requires',
    issues,
  )) {
    stringArray(manifest.requires.modules, 'requires.modules', issues, { validate: safeModuleId });
    stringArray(manifest.requires.capabilities, 'requires.capabilities', issues, { validate: safeCapabilityIdentity });
    stringArray(manifest.requires.optionalCapabilities, 'requires.optionalCapabilities', issues, { validate: safeCapabilityIdentity });
    for (const identity of [...manifest.requires.capabilities, ...manifest.requires.optionalCapabilities]) {
      if (options.capabilityIds && !options.capabilityIds.has(identity)) {
        issues.push(`requires names unknown canonical capability: ${identity}`);
      }
    }
  }

  if (!Array.isArray(manifest.resources) || !manifest.resources.length) issues.push('module.resources must be a non-empty array');
  else manifest.resources.forEach((resource, index) => validateResource(resource, index, issues));
  const resourceIds = new Set();
  for (const resource of manifest.resources || []) {
    if (resourceIds.has(resource?.id)) issues.push(`resource id is duplicated: ${resource?.id}`);
    resourceIds.add(resource?.id);
  }

  if (!object(manifest.projections)) issues.push('module.projections must be an object');
  else for (const [host, projection] of Object.entries(manifest.projections)) {
    validateProjection(projection, host, manifest, resourceIds, issues, options);
  }

  if (exactFields(manifest.activation, ACTIVATION_FIELDS, [
    'mode', 'routes', 'commands', 'capabilities',
  ], 'activation', issues)) {
    enumValue(manifest.activation.mode, MODULE_ACTIVATION_MODES, 'activation.mode', issues);
    stringArray(manifest.activation.routes, 'activation.routes', issues, { validate: safeModuleId });
    stringArray(manifest.activation.commands, 'activation.commands', issues, {
      validate: (entry) => /^[a-z0-9][a-z0-9-]{0,79}$/.test(String(entry || '')),
    });
    stringArray(manifest.activation.capabilities, 'activation.capabilities', issues, { validate: safeCapabilityIdentity });
    for (const capability of manifest.activation.capabilities || []) {
      if (!manifest.provides.capabilities.includes(capability)) {
        issues.push(`activation.capabilities contains capability not provided by the module: ${capability}`);
      }
    }
  }

  if (exactFields(manifest.policy, POLICY_FIELDS, [
    'effects', 'credentials', 'credentialRefs', 'dataEgress', 'globalMutation', 'background',
  ], 'policy', issues)) {
    const effects = stringArray(manifest.policy.effects, 'policy.effects', issues, {
      min: 1,
      max: MODULE_EFFECTS.length,
      validate: (entry) => MODULE_EFFECTS.includes(entry),
    });
    if (effects.includes('none') && effects.length > 1) issues.push('policy.effects none may not be combined with another effect');
    enumValue(manifest.policy.credentials, MODULE_CREDENTIAL_MODES, 'policy.credentials', issues);
    const credentialRefs = stringArray(manifest.policy.credentialRefs, 'policy.credentialRefs', issues, {
      validate: (entry) => /^[A-Z][A-Z0-9_]{1,127}$/.test(String(entry || '')),
    });
    if (manifest.policy.credentials === 'none' && credentialRefs.length) {
      issues.push('policy.credentials none may not declare credentialRefs');
    }
    if (manifest.policy.credentials === 'reference-only' && !credentialRefs.length) {
      issues.push('policy.credentials reference-only requires at least one credential reference name');
    }
    enumValue(manifest.policy.dataEgress, MODULE_EGRESS_MODES, 'policy.dataEgress', issues);
    enumValue(manifest.policy.globalMutation, MODULE_GLOBAL_MUTATION_MODES, 'policy.globalMutation', issues);
    enumValue(manifest.policy.background, MODULE_BACKGROUND_MODES, 'policy.background', issues);
  }

  if (exactFields(manifest.conformance, CONFORMANCE_FIELDS, [
    'minimumEvidenceLevel', 'fixtures',
  ], 'conformance', issues)) {
    enumValue(manifest.conformance.minimumEvidenceLevel, MODULE_EVIDENCE_LEVELS, 'conformance.minimumEvidenceLevel', issues);
    stringArray(manifest.conformance.fixtures, 'conformance.fixtures', issues, {
      min: 1,
      validate: (entry) => /^(?:test|repo|artifact|receipt|workflow):[a-zA-Z0-9._:/#@-]+$/.test(String(entry || '')),
    });
  }

  if (unknownFields(manifest.interfaces, INTERFACE_FIELDS, 'interfaces', issues)) {
    if (manifest.interfaces.skill !== undefined) validateSkillInterface(manifest.interfaces.skill, manifest, issues);
    if (manifest.interfaces.mcp !== undefined) validateMcpInterface(manifest.interfaces.mcp, manifest, issues);
    if (manifest.interfaces.workflow !== undefined) validateWorkflowInterface(manifest.interfaces.workflow, manifest, issues);
    if (manifest.interfaces.connector !== undefined) validateConnectorInterface(manifest.interfaces.connector, manifest, issues);
  }
  for (const archetype of ['skill', 'mcp', 'workflow', 'connector']) {
    if (manifest.archetypes.includes(archetype) && !manifest.interfaces?.[archetype]) {
      issues.push(`${archetype} archetype requires interfaces.${archetype}`);
    }
  }
  if (manifest.interfaces?.mcp) {
    for (const reference of manifest.interfaces.mcp.credentialRefs || []) {
      if (!manifest.policy.credentialRefs.includes(reference)) {
        issues.push(`interfaces.mcp credential reference is not declared by module policy: ${reference}`);
      }
    }
    if (manifest.activation.mode !== 'explicit') issues.push('mcp modules must use explicit module activation');
  }
  if (manifest.interfaces?.connector) {
    for (const reference of manifest.interfaces.connector.credentialRefs || []) {
      if (!manifest.policy.credentialRefs.includes(reference)) {
        issues.push(`interfaces.connector credential reference is not declared by module policy: ${reference}`);
      }
    }
    if (manifest.interfaces.connector.mode === 'read-only'
      && !manifest.policy.effects.includes('provider-read')) {
      issues.push('read-only connector requires provider-read in module policy');
    }
    if (manifest.interfaces.connector.mode === 'read-write'
      && !manifest.policy.effects.includes('provider-write')) {
      issues.push('read-write connector requires provider-write in module policy');
    }
  }
  if (manifest.interfaces?.workflow) {
    for (const route of manifest.interfaces.workflow.routes || []) {
      if (!manifest.activation.routes.includes(route)) {
        issues.push(`interfaces.workflow route is absent from module activation: ${route}`);
      }
    }
  }

  if (exactFields(manifest.compatibility, COMPATIBILITY_FIELDS, [
    'aliases', 'conflicts', 'supersedes',
  ], 'compatibility', issues)) {
    stringArray(manifest.compatibility.aliases, 'compatibility.aliases', issues, { validate: safeModuleId });
    stringArray(manifest.compatibility.conflicts, 'compatibility.conflicts', issues, { validate: safeModuleId });
    stringArray(manifest.compatibility.supersedes, 'compatibility.supersedes', issues, {
      validate: (entry) => /^(?:npm|devrules|host-native):[a-zA-Z0-9@/._:-]+$/.test(String(entry || '')),
    });
    if (manifest.compatibility.aliases.includes(manifest.id)) issues.push('module may not alias itself');
    if (manifest.compatibility.conflicts.includes(manifest.id)) issues.push('module may not conflict with itself');
  }

  if (exactFields(manifest.origin, ORIGIN_FIELDS, [
    'kind', 'source', 'sourceRevision', 'reviewedAt', 'evidenceRefs',
  ], 'origin', issues)) {
    if (!['devrules-native', 'absorbed-external'].includes(manifest.origin.kind)) issues.push('origin.kind is invalid');
    stringValue(manifest.origin.source, 'origin.source', issues, {
      max: 220,
      pattern: /^(?:npm|devrules|repo):[a-zA-Z0-9@/._:-]+$/,
    });
    stringValue(manifest.origin.sourceRevision, 'origin.sourceRevision', issues, {
      max: 80,
      pattern: /^(?:[a-f0-9]{40}|sha256:[a-f0-9]{64}|revision:[1-9]\d*)$/,
    });
    stringValue(manifest.origin.reviewedAt, 'origin.reviewedAt', issues, {
      pattern: /^\d{4}-\d{2}-\d{2}$/,
    });
    stringArray(manifest.origin.evidenceRefs, 'origin.evidenceRefs', issues, {
      min: 1,
      validate: (entry) => /^(?:test|repo|artifact|receipt|workflow):[a-zA-Z0-9._:/#@-]+$/.test(String(entry || '')),
    });
    if (manifest.origin.kind === 'absorbed-external' && !manifest.compatibility.supersedes.includes(manifest.origin.source.replace(/@\d+\.\d+\.\d+.*$/, ''))) {
      const unversioned = manifest.origin.source.replace(/@\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/, '');
      if (!manifest.compatibility.supersedes.includes(unversioned)) {
        issues.push('absorbed external origin must be named by compatibility.supersedes');
      }
    }
  }

  if (manifest.lifecycle !== undefined) {
    if (exactFields(manifest.lifecycle, LIFECYCLE_FIELDS, ['implementationId'], 'lifecycle', issues)
      && !safeModuleId(manifest.lifecycle.implementationId)) {
      issues.push('lifecycle.implementationId is invalid');
    }
  }

  for (const issue of assertNoKnownSecrets(JSON.stringify(manifest))) {
    issues.push(`module manifest contains prohibited private data (${issue})`);
  }
  return [...new Set(issues)];
}

export function assertModuleManifest(manifest, options = {}) {
  const issues = validateModuleManifest(manifest, options);
  if (issues.length) {
    throw new ModuleContractError(`Invalid DevRules module ${String(manifest?.id || 'unknown')}: ${issues.join('; ')}`, issues);
  }
  return manifest;
}
