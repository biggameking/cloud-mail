export const PRIVATE_CANDIDATE_BUNDLE_RECORD_TYPE = 'devrules-private-candidate-bundle';
export const PRIVATE_CANDIDATE_BUNDLE_SCHEMA_VERSION = 1;

export const PRIVATE_CANDIDATE_FILES = Object.freeze([
  'SKILL.md',
  'candidate-package.json',
  'coverage.json',
  'evaluation.json',
  'manifest.json',
  'provenance.json',
  'references/knowledge-units.md',
  'rights-report.json',
  'security-report.json',
]);

export const IMMUTABLE_CANDIDATE_CONTENT_FILES = Object.freeze([
  'SKILL.md',
  'coverage.json',
  'provenance.json',
  'references/knowledge-units.md',
]);

export const ASSESSMENT_FILES = Object.freeze([
  'candidate-package.json',
  'evaluation.json',
  'manifest.json',
  'rights-report.json',
  'security-report.json',
]);

export const CANDIDATE_OUTCOMES = Object.freeze(new Set([
  'PRIVATE_SOURCE_BOUND_CANDIDATE',
  'GENERALIZED_OPERATIONAL_CANDIDATE',
  'HYBRID_CANDIDATE',
]));

export const KNOWN_RIGHTS_LANES = Object.freeze(new Set([
  'private-candidate',
  'project-specific-candidate',
  'maintained-private-review',
  'public-review-required',
]));

export const PUBLIC_SOURCE_RIGHTS = Object.freeze(new Set([
  'user-authored',
  'openly-licensed',
  'public-domain',
]));

export const BUNDLE_AUTHORITY = Object.freeze({
  filesystemWrite: false,
  install: false,
  updateExistingSkill: false,
  mutateCatalog: false,
  promote: false,
  project: false,
  publish: false,
  network: false,
  credentials: false,
  globalMutation: false,
  productionWrite: false,
});
