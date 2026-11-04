export const STATE_SCHEMA_VERSION = 1;
export const STATE_RECORD_TYPE = 'devrules-project-lifecycle-state';
export const DEFAULT_STATE_DIR = '.devrules/project-lifecycle';

export const DIMENSIONS = Object.freeze([
  'product_definition',
  'experience_content',
  'engineering',
  'quality_reliability',
  'security_privacy_compliance',
  'packaging_distribution',
  'operations_commercial',
]);

export const DIMENSION_STATUSES = new Set([
  'not_started',
  'in_progress',
  'evidence_ready',
  'blocked',
  'stale',
  'not_applicable',
]);

export const RECEIPT_STATUSES = new Set([
  'passed',
  'failed',
  'blocked',
  'not_applicable',
]);

export const ACTIONABLE_TASK_STATES = new Set(['runnable', 'diagnosis_required', 'repair_required']);

export const AUTHORITY_CLASSES = Object.freeze({
  A0: 'read-only observation',
  A1: 'reversible local control-plane write',
  A2: 'bounded repository or project mutation owned by an existing workflow',
  A3: 'provider or account mutation requiring the existing specialist gate',
  A4: 'protected human-only decision such as submission, public release, payment, legal acceptance, identity, credential disclosure, destructive or irreversible action',
});

export const A4_GATES = Object.freeze({
  'apple.testflight-formal-candidate': 'candidate-selection',
  'apple.materials-approval': 'materials',
  'apple.review-submission': 'review-submission',
  'apple.store-release': 'store-release',
});

export const EVENT_TYPES = new Set([
  'apple_policy_changed',
  'candidate_identity_changed',
  'dependency_changed',
  'design_or_experience_changed',
  'implementation_changed',
  'privacy_or_entitlements_changed',
  'product_scope_changed',
  'provider_state_changed',
  'release_material_changed',
  'repository_identity_changed',
  'repository_structure_changed',
  'source_identity_changed',
  'test_or_quality_changed',
]);

export const BROAD_SOURCE_EVENT = 'source_identity_changed';

export const EVENT_PATH_RULES = Object.freeze([
  {
    event: 'product_scope_changed',
    patterns: [/(^|\/)prd([./_-]|$)/i, /(^|\/)requirements?([./_-]|$)/i, /(^|\/)product([./_-].*)?\.md$/i],
  },
  {
    event: 'design_or_experience_changed',
    patterns: [/(^|\/)(design|ui|ux|assets?|resources?|localization|locales?|l10n)(\/|$)/i, /\.(storyboard|xcassets)$/i],
  },
  {
    event: 'privacy_or_entitlements_changed',
    patterns: [/(privacyinfo\.xcprivacy|entitlements|privacy|data[-_ ]?safety)/i],
  },
  {
    event: 'dependency_changed',
    patterns: [/(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|package\.resolved|podfile\.lock|cartfile\.resolved|gradle\.lockfile|cargo\.lock|requirements.*\.txt|pyproject\.toml)$/i],
  },
  {
    event: 'candidate_identity_changed',
    patterns: [/(project\.pbxproj|info\.plist|manifest\.json|version|build[-_ ]?number|pubspec\.yaml)$/i],
  },
  {
    event: 'release_material_changed',
    patterns: [/(^|\/)(app-store|testflight|release|store-listing|marketing)(\/|$)/i],
  },
  {
    event: 'test_or_quality_changed',
    patterns: [/(^|\/)(tests?|specs?|__tests__|qa|audit)(\/|$)/i, /\.(test|spec)\.[^.]+$/i],
  },
  {
    event: 'implementation_changed',
    patterns: [/\.(c|cc|cpp|cs|go|java|js|jsx|kt|kts|m|mm|php|py|rb|rs|swift|ts|tsx|vue|svelte|gd|shader)$/i],
  },
]);

export const GENERATED_OR_HEAVY_PREFIXES = Object.freeze([
  '.git/', '.devrules/project-lifecycle/', 'node_modules/', 'dist/', 'build/', '.build/',
  '.gradle/', '.cache/', '.tmp/', 'DerivedData/', '.dart_tool/', 'target/', 'vendor/',
]);
