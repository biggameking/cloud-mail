import path from 'node:path';

export const CREDENTIAL_BACKENDS = new Set([
  'external-secret-manager',
  'runtime-environment',
  'system-keychain',
  'tool-profile',
]);
export const CREDENTIAL_ACTIVATION_MODES = new Set([
  'materialized-env-file',
  'process-env',
  'protected-file',
  'tool-profile',
]);

const ENVIRONMENT_VARIABLE_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const CREDENTIAL_ID_PATTERN = /^[a-z][a-z0-9-]*:[a-z0-9][a-z0-9._:-]*$/;
const RESERVED_ACTIVATION_VARIABLES = new Set([
  'COMSPEC',
  'HOME',
  'HOMEDRIVE',
  'HOMEPATH',
  'PATH',
  'PATHEXT',
  'SHELL',
  'SYSTEMROOT',
  'TEMP',
  'TMP',
  'TMPDIR',
  'USER',
  'USERPROFILE',
  'WINDIR',
]);

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function credentialReferenceErrors(reference) {
  const errors = [];
  if (!isObject(reference)) return ['credentialRef must be a structured object'];
  if (reference.schemaVersion !== 1) errors.push('credentialRef.schemaVersion must be 1');
  if (!hasText(reference.credentialId) || !CREDENTIAL_ID_PATTERN.test(reference.credentialId)) {
    errors.push('credentialRef.credentialId must be a stable provider:account:purpose identifier');
  }
  if (!isObject(reference.storage) || !CREDENTIAL_BACKENDS.has(reference.storage?.backend)) {
    errors.push(`credentialRef.storage.backend must be one of: ${[...CREDENTIAL_BACKENDS].join(', ')}`);
  }
  if (
    ['external-secret-manager', 'runtime-environment', 'tool-profile'].includes(reference.storage?.backend)
    && !hasText(reference.storage?.locator)
  ) {
    errors.push(`credentialRef.storage.locator is required for ${reference.storage?.backend || 'this backend'}`);
  }
  if (
    reference.storage?.encoding !== undefined
    && !['base64', 'utf8'].includes(reference.storage.encoding)
  ) {
    errors.push('credentialRef.storage.encoding must be base64 or utf8 when declared');
  }
  if (!isObject(reference.activation)) {
    errors.push('credentialRef.activation must be an object');
    return errors;
  }
  const allowedModes = reference.activation.allowedModes;
  if (
    !Array.isArray(allowedModes)
    || allowedModes.length === 0
    || allowedModes.some((mode) => !CREDENTIAL_ACTIVATION_MODES.has(mode))
    || new Set(allowedModes).size !== allowedModes.length
  ) {
    errors.push(`credentialRef.activation.allowedModes must contain unique values from: ${[...CREDENTIAL_ACTIVATION_MODES].join(', ')}`);
  }
  if (!CREDENTIAL_ACTIVATION_MODES.has(reference.activation.defaultMode)) {
    errors.push(`credentialRef.activation.defaultMode must be one of: ${[...CREDENTIAL_ACTIVATION_MODES].join(', ')}`);
  } else if (Array.isArray(allowedModes) && !allowedModes.includes(reference.activation.defaultMode)) {
    errors.push('credentialRef.activation.defaultMode must appear in allowedModes');
  }
  const needsEnvironmentVariable = Array.isArray(allowedModes) && allowedModes.some((mode) => (
    ['materialized-env-file', 'process-env', 'protected-file'].includes(mode)
  ));
  if (
    needsEnvironmentVariable
    && !ENVIRONMENT_VARIABLE_PATTERN.test(String(reference.activation.environmentVariable || ''))
  ) {
    errors.push('credentialRef.activation.environmentVariable must be a valid environment-variable name');
  } else if (
    needsEnvironmentVariable
    && RESERVED_ACTIVATION_VARIABLES.has(reference.activation.environmentVariable.toUpperCase())
  ) {
    errors.push('credentialRef.activation.environmentVariable may not replace a system process variable');
  }
  if (
    allowedModes?.includes('tool-profile')
    && !hasText(reference.activation.toolProfileRef)
    && !hasText(reference.storage?.locator)
  ) {
    errors.push('tool-profile activation requires activation.toolProfileRef or storage.locator');
  }
  if (
    reference.activation.fileName !== undefined
    && (
      !hasText(reference.activation.fileName)
      || path.basename(reference.activation.fileName) !== reference.activation.fileName
    )
  ) {
    errors.push('credentialRef.activation.fileName must be a single non-empty file name');
  }
  return errors;
}

export function validateCredentialReference(reference) {
  const errors = credentialReferenceErrors(reference);
  return { valid: errors.length === 0, errors };
}

export function credentialReferenceSummary(reference) {
  if (typeof reference === 'string') {
    return {
      schemaVersion: 0,
      status: 'migration-required',
      legacyReferencePresent: reference.length > 0,
    };
  }
  const validation = validateCredentialReference(reference);
  return {
    schemaVersion: reference?.schemaVersion ?? null,
    credentialId: reference?.credentialId || '',
    backend: reference?.storage?.backend || '',
    encoding: reference?.storage?.encoding || 'utf8',
    activation: {
      defaultMode: reference?.activation?.defaultMode || '',
      allowedModes: reference?.activation?.allowedModes || [],
      environmentVariable: reference?.activation?.environmentVariable || '',
      toolProfileRef: reference?.activation?.toolProfileRef || '',
    },
    status: validation.valid ? 'structured' : 'invalid',
    errors: validation.errors,
  };
}
