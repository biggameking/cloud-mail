import * as base from './external-capability-sidecar-contract-base.mjs';

export {
  EXTERNAL_SIDECAR_SCHEMA_VERSION,
  EXTERNAL_SIDECAR_CATALOG_RECORD_TYPE,
  EXTERNAL_SIDECAR_DEVICE_RECORD_TYPE,
  ExternalSidecarError,
  externalSidecarDigest,
  zeroExternalSidecarAuthority,
  normalizeExternalSidecarDistribution,
  inferExternalSidecarDistribution,
  normalizeExternalSidecarSource,
  sealExternalSidecarCatalog,
  emptyExternalSidecarCatalog,
  privacySafeDevicePath,
  sealExternalSidecarDeviceOverlay,
  emptyExternalSidecarDeviceOverlay,
} from './external-capability-sidecar-contract-base.mjs';

function assertCanonicalSource(record, label = 'sidecar') {
  const normalized = base.normalizeExternalSidecarSource(record.source.canonical, {
    distribution: record.distribution,
  });
  for (const key of ['canonical', 'identity', 'type', 'version', 'ref']) {
    if (record.source[key] !== normalized[key]) {
      throw new base.ExternalSidecarError(
        'external-sidecar-source-invalid',
        `${label}.source.${key} contradicts canonical source`,
      );
    }
  }
}

export function validateExternalSidecarRecord(record, options = {}) {
  const value = base.validateExternalSidecarRecord(record, options);
  assertCanonicalSource(value, options.label || 'sidecar');
  return value;
}

export function buildExternalSidecarRecord(options) {
  return validateExternalSidecarRecord(base.buildExternalSidecarRecord(options));
}

export function validateExternalSidecarCatalog(catalog) {
  const value = base.validateExternalSidecarCatalog(catalog);
  value.sidecars.forEach((record, index) => validateExternalSidecarRecord(record, {
    label: `sidecar catalog.sidecars[${index}]`,
  }));
  return value;
}

export async function loadExternalSidecarCatalog(filePath) {
  return validateExternalSidecarCatalog(await base.loadExternalSidecarCatalog(filePath));
}

export function buildExternalSidecarRealization(options) {
  validateExternalSidecarRecord(options.sidecar);
  return base.buildExternalSidecarRealization(options);
}

export function validateExternalSidecarDeviceOverlay(overlay, catalog) {
  const value = base.validateExternalSidecarDeviceOverlay(overlay, catalog);
  value.deviceLocalSidecars.forEach((record, index) => validateExternalSidecarRecord(record, {
    label: `sidecar device overlay.deviceLocalSidecars[${index}]`,
  }));
  return value;
}

export async function loadExternalSidecarDeviceOverlay(filePath, catalog, options = {}) {
  const value = await base.loadExternalSidecarDeviceOverlay(filePath, catalog, options);
  return value === null ? null : validateExternalSidecarDeviceOverlay(value, catalog);
}

export function resolveExternalSidecarIntent(catalog, overlay, sidecarId, distribution = 'universal') {
  validateExternalSidecarCatalog(catalog);
  validateExternalSidecarDeviceOverlay(overlay, catalog);
  return base.resolveExternalSidecarIntent(catalog, overlay, sidecarId, distribution);
}
