import { DESIGN_PROJECT_COMPILATION_CAPABILITY, ADAPTER_TARGETS, ADAPTER_KINDS, ADAPTER_CAPABILITIES, ADAPTER_PREREQUISITES, PRIORITIES, SOURCE_STATUSES, INTEGRATION_MODES, ADAPTER_STATUSES, RIGHTS_MODES, INSTALL_MODES, EXECUTION_MODES, NETWORK_MODES, PROJECT_WRITE_MODES, GENERATED_FILE_KINDS, fail, exact, string, numberValue, enumValue, array, stringArray, safeId, digest, date } from './adapter-contract-primitives.mjs';

export function validateGeneratedFilePolicy(value, contractPath) {
  exact(value, ['allowedKinds', 'owner', 'regeneration', 'commit'], [
    'allowedKinds', 'owner', 'regeneration', 'commit',
  ], contractPath);
  stringArray(value.allowedKinds, `${contractPath}.allowedKinds`, {
    max: GENERATED_FILE_KINDS.length,
    unique: true,
  }).forEach((entry, index) => enumValue(
    entry,
    GENERATED_FILE_KINDS,
    `${contractPath}.allowedKinds[${index}]`,
  ));
  enumValue(value.owner, [
    'project-native', 'adapter-specific-local-workflow', 'none',
  ], `${contractPath}.owner`);
  enumValue(value.regeneration, ['required', 'none'], `${contractPath}.regeneration`);
  enumValue(value.commit, [
    'explicit-project-workflow-only', 'forbidden',
  ], `${contractPath}.commit`);
  if (!value.allowedKinds.length && (
    value.regeneration !== 'none' || value.commit !== 'forbidden'
  )) fail('generated-file-empty-policy', contractPath);
  if (value.allowedKinds.length && (
    value.owner === 'none'
    || value.regeneration !== 'required'
    || value.commit !== 'explicit-project-workflow-only'
  )) fail('generated-file-owner-policy', contractPath);
}

export function validateProductionAdapterDescriptor(value, contractPath = '$') {
  exact(value, [
    'schemaVersion', 'id', 'name', 'capability', 'kind', 'priority', 'sourceId',
    'sourceStatus', 'integrationMode', 'status', 'supportedTargets',
    'capabilities', 'prerequisites', 'rightsMode', 'installMode', 'executionMode',
    'networkMode', 'projectWriteMode', 'generatedFilePolicy', 'fallback',
    'performanceEvidence', 'reducedMotion', 'notFor', 'reviewAfter',
  ], [
    'schemaVersion', 'id', 'name', 'capability', 'kind', 'priority', 'sourceId',
    'sourceStatus', 'integrationMode', 'status', 'supportedTargets',
    'capabilities', 'prerequisites', 'rightsMode', 'installMode', 'executionMode',
    'networkMode', 'projectWriteMode', 'generatedFilePolicy', 'fallback',
    'performanceEvidence', 'reducedMotion', 'notFor', 'reviewAfter',
  ], contractPath);
  if (value.schemaVersion !== 1) fail('schema-version', `${contractPath}.schemaVersion`);
  safeId(value.id, `${contractPath}.id`);
  string(value.name, `${contractPath}.name`, { min: 2, max: 160 });
  if (value.capability !== DESIGN_PROJECT_COMPILATION_CAPABILITY) {
    fail('capability-mismatch', `${contractPath}.capability`);
  }
  enumValue(value.kind, ADAPTER_KINDS, `${contractPath}.kind`);
  enumValue(value.priority, PRIORITIES, `${contractPath}.priority`);
  safeId(value.sourceId, `${contractPath}.sourceId`, { allowEmpty: true });
  enumValue(value.sourceStatus, SOURCE_STATUSES, `${contractPath}.sourceStatus`);
  enumValue(value.integrationMode, INTEGRATION_MODES, `${contractPath}.integrationMode`);
  enumValue(value.status, ADAPTER_STATUSES, `${contractPath}.status`);
  stringArray(value.supportedTargets, `${contractPath}.supportedTargets`, {
    min: 1, max: ADAPTER_TARGETS.length, unique: true,
  }).forEach((entry, index) => enumValue(
    entry,
    ADAPTER_TARGETS,
    `${contractPath}.supportedTargets[${index}]`,
  ));
  stringArray(value.capabilities, `${contractPath}.capabilities`, {
    min: 1, max: ADAPTER_CAPABILITIES.length, unique: true,
  }).forEach((entry, index) => enumValue(
    entry,
    ADAPTER_CAPABILITIES,
    `${contractPath}.capabilities[${index}]`,
  ));
  stringArray(value.prerequisites, `${contractPath}.prerequisites`, {
    max: ADAPTER_PREREQUISITES.length, unique: true,
  }).forEach((entry, index) => enumValue(
    entry,
    ADAPTER_PREREQUISITES,
    `${contractPath}.prerequisites[${index}]`,
  ));
  enumValue(value.rightsMode, RIGHTS_MODES, `${contractPath}.rightsMode`);
  enumValue(value.installMode, INSTALL_MODES, `${contractPath}.installMode`);
  enumValue(value.executionMode, EXECUTION_MODES, `${contractPath}.executionMode`);
  enumValue(value.networkMode, NETWORK_MODES, `${contractPath}.networkMode`);
  enumValue(value.projectWriteMode, PROJECT_WRITE_MODES, `${contractPath}.projectWriteMode`);
  validateGeneratedFilePolicy(value.generatedFilePolicy, `${contractPath}.generatedFilePolicy`);
  exact(value.fallback, ['mode', 'reason'], ['mode', 'reason'], `${contractPath}.fallback`);
  enumValue(value.fallback.mode, [
    'project-native', 'manual-project-native', 'unavailable',
  ], `${contractPath}.fallback.mode`);
  string(value.fallback.reason, `${contractPath}.fallback.reason`, { min: 20, max: 1200 });
  enumValue(value.performanceEvidence, [
    'project-owned', 'required-before-adoption', 'not-applicable',
  ], `${contractPath}.performanceEvidence`);
  enumValue(value.reducedMotion, [
    'project-owned', 'required-before-adoption', 'not-applicable',
  ], `${contractPath}.reducedMotion`);
  stringArray(value.notFor, `${contractPath}.notFor`, {
    min: 1, max: 32, unique: true, itemMax: 500,
  });
  date(value.reviewAfter, `${contractPath}.reviewAfter`);

  if (value.id === 'project-native') {
    if (value.kind !== 'project-native'
      || value.sourceId !== ''
      || value.sourceStatus !== 'project-owned'
      || value.integrationMode !== 'project-native'
      || value.status !== 'implemented-plan-only'
      || value.rightsMode !== 'project-owned'
      || value.installMode !== 'none'
      || value.executionMode !== 'read-only-plan'
      || value.networkMode !== 'none'
      || value.projectWriteMode !== 'none') {
      fail('project-native-policy', contractPath);
    }
  } else {
    if (!value.sourceId || value.kind === 'project-native') {
      fail('external-source-required', contractPath);
    }
    if (value.sourceStatus === 'project-owned'
      || value.integrationMode === 'project-native'
      || value.rightsMode === 'project-owned'
      || value.status === 'implemented-plan-only') {
      fail('external-project-ownership-forbidden', contractPath);
    }
    if (value.installMode === 'none'
      || value.executionMode === 'read-only-plan'
      || value.networkMode === 'none') {
      fail('external-implicit-runtime-forbidden', contractPath);
    }
  }

  if (['research-only', 'blocked'].includes(value.status)) {
    if (value.installMode !== 'forbidden'
      || value.executionMode !== 'forbidden'
      || value.networkMode !== 'forbidden'
      || value.projectWriteMode !== 'forbidden'
      || value.generatedFilePolicy.allowedKinds.length) {
      fail('non-adoptable-adapter-policy', contractPath);
    }
  }
  if (value.sourceStatus === 'research-only' && value.status !== 'research-only') {
    fail('research-status-mismatch', contractPath);
  }
  if (value.sourceStatus === 'blocked' && value.status !== 'blocked') {
    fail('blocked-status-mismatch', contractPath);
  }
  if (['motion-runtime', 'interactive-asset', 'graphics-runtime', 'creative-coding', 'research-tooling']
    .includes(value.kind)) {
    if (value.performanceEvidence !== 'required-before-adoption'
      || value.reducedMotion !== 'required-before-adoption') {
      fail('expressive-runtime-evidence-required', contractPath);
    }
  }
}

export function validateDefaultPolicy(value, contractPath) {
  exact(value, [
    'selection', 'structuredSourcePriority', 'externalAdoption', 'install',
    'execution', 'network', 'projectWrites', 'healthyStackMigration',
    'designIntentOwner', 'projectAuthorityOwner',
  ], [
    'selection', 'structuredSourcePriority', 'externalAdoption', 'install',
    'execution', 'network', 'projectWrites', 'healthyStackMigration',
    'designIntentOwner', 'projectAuthorityOwner',
  ], contractPath);
  const expected = {
    selection: 'project-native-first',
    structuredSourcePriority: 'structured-before-pixels',
    externalAdoption: 'explicit',
    install: 'forbidden-cloud',
    execution: 'forbidden-cloud',
    network: 'forbidden-cloud',
    projectWrites: 'forbidden-cloud',
    healthyStackMigration: 'forbidden',
    designIntentOwner: 'preserve',
    projectAuthorityOwner: 'preserve',
  };
  for (const [key, expectedValue] of Object.entries(expected)) {
    if (value[key] !== expectedValue) fail('default-policy-mismatch', `${contractPath}.${key}`);
  }
}

export function validateProductionAdapterRegistry(value) {
  exact(value, [
    'schemaVersion', 'id', 'capability', 'sourceAtlasDigest', 'adapterCount',
    'defaultPolicy', 'adapters',
  ], [
    'schemaVersion', 'id', 'capability', 'sourceAtlasDigest', 'adapterCount',
    'defaultPolicy', 'adapters',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.id, '$.id');
  if (value.capability !== DESIGN_PROJECT_COMPILATION_CAPABILITY) {
    fail('capability-mismatch', '$.capability');
  }
  digest(value.sourceAtlasDigest, '$.sourceAtlasDigest');
  numberValue(value.adapterCount, '$.adapterCount', { min: 1, max: 128, integer: true });
  validateDefaultPolicy(value.defaultPolicy, '$.defaultPolicy');
  const adapters = array(value.adapters, '$.adapters', { min: 1, max: 128 });
  if (adapters.length !== value.adapterCount) fail('adapter-count-mismatch', '$.adapters');
  const ids = new Set();
  const sourceIds = new Set();
  adapters.forEach((entry, index) => {
    validateProductionAdapterDescriptor(entry, `$.adapters[${index}]`);
    if (ids.has(entry.id)) fail('adapter-id-duplicate', `$.adapters[${index}].id`);
    ids.add(entry.id);
    if (entry.sourceId) {
      if (sourceIds.has(entry.sourceId)) {
        fail('adapter-source-id-duplicate', `$.adapters[${index}].sourceId`);
      }
      sourceIds.add(entry.sourceId);
    }
  });
  if (adapters[0]?.id !== 'project-native'
    || adapters.filter(({ id }) => id === 'project-native').length !== 1) {
    fail('project-native-first-required', '$.adapters');
  }
}

