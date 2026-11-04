import { EVENT_PATH_RULES } from './constants.mjs';

export function anyPath(files, patterns) {
  return files.some((file) => patterns.some((pattern) => pattern.test(file)));
}

function matchingPaths(files, patterns, limit = 20) {
  return files.filter((file) => patterns.some((pattern) => pattern.test(file))).slice(0, limit);
}

export function detectProductKinds(files) {
  const kinds = [];
  const ios = anyPath(files, [/\.xcodeproj\//i, /\.xcworkspace\//i, /project\.pbxproj$/i, /\.swift$/i, /info\.plist$/i]);
  const android = anyPath(files, [/androidmanifest\.xml$/i, /(^|\/)build\.gradle(\.kts)?$/i, /\.kt$/i]);
  const godot = anyPath(files, [/(^|\/)project\.godot$/i, /\.gd$/i]);
  const web = anyPath(files, [/(^|\/)package\.json$/i, /\.(tsx?|jsx?|vue|svelte)$/i]);
  const python = anyPath(files, [/(^|\/)(pyproject\.toml|requirements.*\.txt)$/i, /\.py$/i]);
  const rust = anyPath(files, [/(^|\/)cargo\.toml$/i, /\.rs$/i]);
  if (ios) kinds.push('apple');
  if (android) kinds.push('android');
  if (godot) kinds.push('godot-game');
  if (web) kinds.push('web');
  if (python) kinds.push('python');
  if (rust) kinds.push('rust');
  if (!kinds.length) kinds.push('unknown');
  return [...new Set(kinds)];
}

function observedDimension(id, matchedPaths, rationale) {
  return {
    id,
    status: matchedPaths.length ? 'in_progress' : 'not_started',
    confidence: matchedPaths.length ? 'observed' : 'unknown',
    rationale,
    evidencePaths: matchedPaths,
    completionEvidence: [],
  };
}

export function scanDimensions(files) {
  const definitions = matchingPaths(files, [/(^|\/)(prd|requirements?|product)([./_-]|$)/i, /(^|\/)docs\/.*(brief|specification).*\.md$/i]);
  const experience = matchingPaths(files, [/(^|\/)(design|ui|ux|assets?|resources?|localization|locales?)(\/|$)/i, /design\.md$/i]);
  const engineering = matchingPaths(files, [/\.(c|cc|cpp|cs|go|java|js|jsx|kt|kts|m|mm|php|py|rb|rs|swift|ts|tsx|vue|svelte|gd)$/i]);
  const quality = matchingPaths(files, [/(^|\/)(tests?|specs?|__tests__|qa|audit)(\/|$)/i, /\.(test|spec)\.[^.]+$/i]);
  const security = matchingPaths(files, [/(privacyinfo\.xcprivacy|entitlements|privacy|security|threat|data[-_ ]?safety)/i]);
  const distribution = matchingPaths(files, [/(^|\/)(app-store|testflight|release|distribution|deploy|store-listing)(\/|$)/i, /(fastfile|exportoptions\.plist)$/i]);
  const operations = matchingPaths(files, [/(^|\/)(analytics|marketing|growth|pricing|monetization|operations|runbook)(\/|$)/i]);
  return Object.fromEntries([
    observedDimension('product_definition', definitions, 'Repository scan found requirement/product-definition signals; file presence proves only that work exists.'),
    observedDimension('experience_content', experience, 'Repository scan found design/content/localization signals; rendered or reviewed acceptance remains separate.'),
    observedDimension('engineering', engineering, 'Repository scan found implementation files; existence does not prove correctness or completeness.'),
    observedDimension('quality_reliability', quality, 'Repository scan found tests/audit material; only current command or runtime evidence can complete this dimension.'),
    observedDimension('security_privacy_compliance', security, 'Repository scan found security/privacy material; policy and implementation verification remain required.'),
    observedDimension('packaging_distribution', distribution, 'Repository scan found release/distribution material; provider state and exact-build proof remain separate.'),
    observedDimension('operations_commercial', operations, 'Repository scan found operations/commercial material; launch and live readback remain separate.'),
  ].map((entry) => [entry.id, entry]));
}

export function classifyEvents(paths, options = {}) {
  const events = new Set();
  const evidenceOnlyPatterns = [
    /(^|\/)docs\/audit(\/|$)/i,
    /(^|\/)docs\/app-store\/releases\/[^/]+\/(assurance|review-risk\/generated|generated)(\/|$)/i,
    /(^|\/)docs\/testflight\/(device-sessions|logs)(\/|$)/i,
    /(^|\/)delivery\/changes(\/|$)/i,
  ];
  for (const relative of paths || []) {
    if (evidenceOnlyPatterns.some((pattern) => pattern.test(relative))) {
      events.add('control_plane_evidence_changed');
      continue;
    }
    let matched = false;
    for (const rule of EVENT_PATH_RULES) {
      if (rule.patterns.some((pattern) => pattern.test(relative))) {
        events.add(rule.event);
        matched = true;
      }
    }
    if (!matched) events.add('repository_structure_changed');
  }
  if (options.broad) events.add('source_identity_changed');
  return [...events].sort();
}
