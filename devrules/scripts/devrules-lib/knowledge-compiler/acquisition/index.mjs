export {
  ACQUISITION_AUTHORITY,
  ACQUISITION_KINDS,
  ACQUISITION_RECORD_TYPE,
  ACQUISITION_SCHEMA_VERSION,
  ACQUISITION_STATUSES,
  acquisitionRecordDigest,
  normalizeCanonicalUrl,
  sealAcquisitionRecord,
  validateAcquisitionRecord,
} from './contract.mjs';

export {
  normalizeArticleInternalizerSnapshot,
  normalizeResearchAcquisition,
} from './normalize.mjs';

export {
  acquisitionReadiness,
  toKnowledgeCompilerAcquisitionBundle,
} from './compatibility.mjs';
