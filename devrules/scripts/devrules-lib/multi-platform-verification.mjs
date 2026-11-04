import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { normalizeRelPath } from './i18n/support.mjs';

const MAX_SIGNALS = 5;
const MAX_CONTRACT_SOURCES = 40;
const GIT_READ_OPTIONS = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };

const PRODUCT_EXCLUDED_ROOTS_RE = /(^|\/)(devrules|docs?|rules|scripts|templates?|workflows?)(\/|$)/i;
const GENERATED_EXCLUDED_ROOTS_RE = /(^|\/)(?:dist|build|generated|out|target|node_modules|vendor|third[-_]?party|fixtures?)(\/|$)/i;
const TEMPLATE_ONLY_ROOTS_RE = /(^|\/)(?:\.selftest|memory|routing|registry|design-hub|design-styles|experience-packs|core-skills)(\/|$)/i;
const TEMPLATE_ONLY_FILES_RE = /^(?:DESIGN(?:\.[^/]*)?|design\.config\.json)$/i;
const TARGET_ASSET_ROOTS_RE = /(^|\/)(?:icons?|assets?|resources?|public)(\/|$)/i;

const PATH_CATEGORIES = {
  shared: /(^|\/)(shared|common(?:main|test)?|domain|contracts?|schemas?|protocols?|models?|repositories?|use[-_]?cases?|core)(\/|\.|$)|\.(?:proto|graphql|gql|jsonschema)$/i,
  desktop: /(^|\/)(desktop|electron|tauri|src-tauri|wails|native[-_]?shell|windows|linux|macos)(\/|$)|(?:\.sln|\.csproj|\.vcxproj)$/i,
  android: /(^|\/)(android|androidmain|androidtest)(\/|$)|(^|\/)AndroidManifest\.xml$|(?:build|settings)\.gradle(?:\.kts)?$|\.kt$|\.kts$/i,
  ios: /(^|\/)(ios|iosmain|iosapp)(\/|$)|(?:\.xcodeproj|\.xcworkspace|\.pbxproj)$/i,
  sync: /(^|\/)(sync|synchronization|remote|websocket|webhooks?|offline|reconnect|control[-_]?plane)(\/|\.|$)|(?:remote[-_]?commands?|command[-_]?plane|sync[-_]?(?:queue|worker|protocol|transport))/i,
  commerce: /(^|\/)(commerce|billing|payments?|checkout|subscriptions?|purchases?|entitlements?|invoices?|iap|storekit|revenuecat|play[-_]?billing)(\/|\.|$)|(?:StoreKit|Entitlement|Billing|Purchase)\.(?:swift|kt|kts|java|ts|tsx|js|mjs|rs)$/i,
  ui: /(^|\/)(ui|views?|screens?|components?|widgets?|layouts?|presentation|responsive|adaptive|design|styles?|themes?|accessibility)(\/|\.|$)|(?:View|Screen|Component|Layout|Theme|Style)\.(?:swift|kt|kts|java|tsx|jsx|dart|vue|svelte)$/i,
};

const CONTRACT_TOKEN_CATEGORIES = {
  shared: /shared|common|domain|contract|schema|protocol|model|repository|use[-_]?case|serialization|compatibility|kotlin[-_]?multiplatform|compose[-_]?multiplatform/i,
  desktop: /desktop|electron|tauri|wails|native[-_]?shell|windows|linux|macos/i,
  android: /android|androidmain|jetpack|kotlin|play[-_]?store|react[-_]?native|expo|flutter|capacitor/i,
  ios: /\bios\b|iphone|ipad|apple|swift|swiftui|xcode|storekit|react[-_]?native|expo|flutter|capacitor/i,
  sync: /sync|synchroni[sz]ation|remote[-_ ]?(?:command|control|device)|command[-_ ]?plane|websocket|webhook|offline[-_ ]?(?:sync|queue)|reconnect|conflict[-_ ]?resolution/i,
  commerce: /commerce|billing|payment|checkout|subscription|purchase|entitlement|invoice|refund|iap|storekit|revenuecat|stripe|play[-_ ]?billing/i,
  ui: /(?:ui|ux|uiadaptation|ui[-_ ]?adaptation|responsive|adaptive|breakpoint|inset|keyboard|accessibility|layout|component|screen|view|theme|design[-_ ]?system)/i,
};

const LAYER_DEFINITIONS = [
  {
    id: 'shared-domain-contracts',
    level: 'contract',
    title: 'Shared domain/contracts',
    category: 'shared',
    checks: [
      'focused deterministic domain, serialization, error, and compatibility contract evidence',
      'compile or type-check every affected platform consumer; shared tests are not host proof',
    ],
    suggestions: [
      'verify the shared domain/model contract with deterministic fixtures, including unknown fields and failure cases',
      'verify each claimed platform consumer against the same contract and version boundary',
    ],
    gates: [
      'shared domain/contracts: focused contract and compatibility evidence',
      'shared domain/contracts: every claimed platform consumer checked independently',
    ],
  },
  {
    id: 'desktop',
    level: 'platform',
    title: 'Desktop host',
    category: 'desktop',
    checks: [
      'affected desktop host build/run or focused host invocation at the changed boundary',
      'native command, permission, lifecycle, window, and recovery behavior on the claimed desktop target',
    ],
    suggestions: [
      'use the project-native desktop feedback lane, then check the installed host boundary when native inputs changed',
      'exercise desktop IPC/native commands with success, denial, timeout, restart, and recovery cases',
    ],
    gates: [
      'desktop: affected host build/run plus native command and lifecycle evidence',
    ],
  },
  {
    id: 'android',
    level: 'platform',
    title: 'Android host',
    category: 'android',
    checks: [
      'affected Android variant/module build and exact application/target identity',
      'emulator or physical-device route evidence for the changed Android behavior',
    ],
    suggestions: [
      'use Compose Preview/Live Edit/Apply Changes only for supported changes, then run the affected Android host when required',
      'check Android lifecycle, permissions, back behavior, storage, and rejected incremental changes on the claimed variant',
    ],
    gates: [
      'android: affected variant/module build and target-bound runtime evidence',
    ],
  },
  {
    id: 'ios',
    level: 'platform',
    title: 'iOS host',
    category: 'ios',
    checks: [
      'affected iOS target/scheme or exported framework build inputs',
      'Simulator or physical-device route evidence for the changed iOS behavior',
    ],
    suggestions: [
      'use the project-native Preview/Simulator feedback lane, then rebuild the affected Apple host when executable inputs changed',
      'check iOS lifecycle, permissions, persistence, safe-area/input behavior, and unavailable-capability cases on the claimed scheme',
    ],
    gates: [
      'ios: affected scheme/target build and target-bound runtime evidence',
    ],
  },
  {
    id: 'sync-remote-command',
    level: 'integration',
    title: 'Sync/remote command',
    category: 'sync',
    checks: [
      'request/response, version, authorization, idempotency, retry, reconnect, and stale-work contract evidence',
      'disposable local or test endpoint evidence for offline, timeout, duplicate, denial, and recovery paths',
    ],
    suggestions: [
      'exercise the sync or remote-command envelope through a disposable endpoint without treating a local response as provider proof',
      'check reconnect, duplicate delivery, ordering, authorization denial, version skew, and recovery behavior',
    ],
    gates: [
      'sync/remote command: contract, authorization, retry/reconnect, compatibility, and readback evidence',
    ],
  },
  {
    id: 'commerce-entitlement',
    level: 'commerce',
    title: 'Commerce/entitlement',
    category: 'commerce',
    checks: [
      'sandbox/test purchase, restore, cancel, expiry, refund, and entitlement reconciliation evidence',
      'server-authoritative identity, idempotency, webhook/provider failure, and client gating evidence',
    ],
    suggestions: [
      'use provider sandbox or test products and a disposable account; do not infer entitlement from a client-only success state',
      'verify grant, revoke, restore, expiry, duplicate event, provider timeout, and offline cache behavior across every claimed host',
    ],
    gates: [
      'commerce/entitlement: sandbox lifecycle plus server-authoritative reconciliation evidence',
    ],
  },
  {
    id: 'ui-adaptation',
    level: 'adaptation',
    title: 'UI adaptation',
    category: 'ui',
    checks: [
      'adaptive layout, typography, input, keyboard, insets, accessibility, localization, and state-preservation evidence',
      'representative size/input-mode checks on every claimed platform rather than one host screenshot',
    ],
    suggestions: [
      'check representative desktop and mobile sizes, input modes, safe areas/insets, keyboard behavior, and accessibility semantics',
      'verify platform-specific visual and interaction adaptation while preserving shared presentation and domain contracts',
    ],
    gates: [
      'UI adaptation: target-specific visual, interaction, accessibility, and representative-size evidence',
    ],
  },
];

function readText(repo, relativePath) {
  try {
    return readFileSync(path.join(repo, relativePath), 'utf8');
  } catch {
    return '';
  }
}

function readJson(repo, relativePath) {
  try {
    return JSON.parse(readText(repo, relativePath));
  } catch {
    return null;
  }
}

function matchingFiles(files, expression) {
  return files.filter((file) => expression.test(file));
}

function unique(values) {
  return [...new Set(values.filter((value) => typeof value === 'string' && value.length > 0))];
}

function isProductPath(relativePath, templateRepository = false) {
  if (/^devrules\/config\.json$/i.test(relativePath)) return true;
  if (/^docs\/architecture\/(?:multi-platform-product-contract|platform-capability-matrix)\.(?:md|json|ya?ml)$/i.test(relativePath)) return true;
  if (PRODUCT_EXCLUDED_ROOTS_RE.test(relativePath) || GENERATED_EXCLUDED_ROOTS_RE.test(relativePath)) return false;
  if (templateRepository && TEMPLATE_ONLY_ROOTS_RE.test(relativePath)) return false;
  if (templateRepository && TEMPLATE_ONLY_FILES_RE.test(relativePath)) return false;
  return true;
}

function flattenTokens(value, output = []) {
  if (typeof value === 'string') {
    output.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) flattenTokens(item, output);
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (item === false || item === null || item === undefined) continue;
      output.push(key);
      flattenTokens(item, output);
    }
  }
  return output;
}

function contractSourceCandidates(repo, files, templateRepository) {
  const normalized = unique(files.map(normalizeRelPath));
  const candidates = normalized.filter((file) => {
    if (!isProductPath(file, templateRepository)) return false;
    return /^devrules\/config\.json$/i.test(file)
      || /(^|\/)multi-platform-product-contract\.(?:json|ya?ml|md|mdx)$/i.test(file)
      || /(^|\/)(?:product|platform|architecture|contract|schema|project|manifest)[^/]*\.(?:json|ya?ml|toml|md|mdx)$/i.test(file)
      || /(^|\/)(?:package\.json|Cargo\.toml|pubspec\.yaml|settings\.gradle(?:\.kts)?|build\.gradle(?:\.kts)?|Podfile(?:\.lock)?|Package\.resolved|project\.pbxproj)$/i.test(file)
      || /(^|\/)(?:AndroidManifest\.xml|Info\.plist|[^/]+\.entitlements)$/i.test(file);
  });
  const known = [
    'devrules/config.json',
    'package.json',
    'Cargo.toml',
    'pubspec.yaml',
    'settings.gradle',
    'settings.gradle.kts',
    'Podfile',
    'Package.swift',
  ].filter((file) => !candidates.includes(file) && readText(repo, file));
  return unique([...candidates, ...known]).slice(0, MAX_CONTRACT_SOURCES);
}

function categoryMatches(text) {
  return Object.entries(CONTRACT_TOKEN_CATEGORIES)
    .filter(([, expression]) => expression.test(text))
    .map(([category]) => category);
}

function productContractSignals(repo, files, templateRepository) {
  const sources = [];
  for (const file of contractSourceCandidates(repo, files, templateRepository)) {
    const text = readText(repo, file);
    if (!text) continue;
    const parsed = readJson(repo, file);
    const explicitContract = /(?:multi[-_ ]?platform|platform[-_ ]?(?:capability|product)|product[-_ ]?contract)/i.test(file);
    const tokenValue = /^devrules\/config\.json$/i.test(file)
      ? parsed?.product
      : explicitContract
        ? parsed
        : null;
    const tokenText = tokenValue ? flattenTokens(tokenValue).join(' ') : '';
    const categories = unique([
      ...categoryMatches(file),
      ...(tokenText ? categoryMatches(tokenText) : []),
    ]);
    if (categories.length === 0 && !explicitContract) continue;
    sources.push({ file, categories });
  }

  const declaredTargets = unique(sources.flatMap(({ categories }) => categories))
    .filter((category) => ['desktop', 'android', 'ios'].includes(category));
  const declaredCapabilities = unique(sources.flatMap(({ categories }) => categories))
    .filter((category) => ['shared', 'sync', 'commerce', 'ui'].includes(category));
  return {
    sources: sources.map(({ file }) => file),
    declarations: sources,
    declaredTargets,
    declaredCapabilities,
  };
}

function gitState(repo) {
  try {
    const gitOptions = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
    const branch = execFileSync('git', ['-C', repo, 'branch', '--show-current'], gitOptions).trim();
    const status = execFileSync('git', ['-C', repo, 'status', '--porcelain=v1', '--untracked-files=all'], gitOptions).trim();
    return {
      gitAvailable: true,
      branch: branch || null,
      workingTree: status ? 'dirty' : 'clean',
      statusSource: 'read-only git status',
    };
  } catch {
    return {
      gitAvailable: false,
      branch: null,
      workingTree: 'unknown',
      statusSource: 'git status unavailable',
    };
  }
}

function layerSignals(definition, productFiles, contract) {
  const pathSignals = matchingFiles(productFiles, PATH_CATEGORIES[definition.category])
    .filter((file) => definition.category !== 'commerce' || !/\.plist$/i.test(file))
    .filter((file) => !['android', 'ios'].includes(definition.category) || !TARGET_ASSET_ROOTS_RE.test(file));
  const contractSignals = contract.declarations
    .filter(({ categories }) => categories.includes(definition.category))
    .map(({ file }) => `product-contract:${file}`);
  return unique([...pathSignals, ...contractSignals]).slice(0, MAX_SIGNALS);
}

function buildLayer(definition, signals, applicable, reason = '') {
  return {
    id: definition.id,
    level: definition.level,
    title: definition.title,
    applicable,
    status: applicable ? 'not-run' : 'not-applicable',
    signals,
    checks: applicable ? definition.checks : [],
    suggestions: applicable ? definition.suggestions : [],
    gates: applicable ? definition.gates : [],
    ...(applicable ? {} : { reason }),
  };
}

function trackedFilesForRepo(repo) {
  try {
    return execFileSync('git', ['-C', repo, 'ls-files'], GIT_READ_OPTIONS)
      .split('\n')
      .map((file) => file.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function multiPlatformVerification(repo, files, options = {}) {
  const changedFiles = unique((options.changedFiles || files).map(normalizeRelPath));
  const trackedFiles = unique((options.trackedFiles || trackedFilesForRepo(repo)).map(normalizeRelPath));
  const normalizedFiles = unique([...trackedFiles, ...changedFiles]);
  const templateRepository = normalizedFiles.includes('always-readme.md')
    && normalizedFiles.includes('scripts/verification-plan.mjs');
  const productFiles = normalizedFiles.filter((file) => isProductPath(file, templateRepository));
  const contract = productContractSignals(repo, normalizedFiles, templateRepository);
  const repository = {
    ...gitState(repo),
    changedFileCount: changedFiles.length,
    trackedFileCount: trackedFiles.length,
    profileFileCount: normalizedFiles.length,
  };
  const targetLayers = LAYER_DEFINITIONS.filter(({ category }) => ['desktop', 'android', 'ios'].includes(category));
  const targets = unique(targetLayers
    .filter((definition) => (
      layerSignals(definition, productFiles, contract).length > 0
      || contract.declaredTargets.includes(definition.category)
    ))
    .map(({ category }) => category));
  const multiTargetSignal = targets.length > 1 ? ['repository: multiple product platform targets detected'] : [];

  const layers = LAYER_DEFINITIONS.map((definition) => {
    const signals = layerSignals(definition, productFiles, contract);
    const inferredShared = definition.category === 'shared' && targets.length > 1;
    const applicable = signals.length > 0 || inferredShared;
    return buildLayer(
      definition,
      unique([...signals, ...(inferredShared ? multiTargetSignal : [])]).slice(0, MAX_SIGNALS),
      applicable,
      'no matching product contract or repository signal',
    );
  });

  const applicableLayers = layers.filter(({ applicable }) => applicable);
  const reviewSignals = [];
  if (targets.length > 1) reviewSignals.push('cross-platform target matrix detected; one host or desktop sandbox cannot prove another platform');
  if (repository.workingTree === 'dirty') reviewSignals.push('repository worktree is dirty; this plan does not settle ownership or claim a clean candidate');
  if (!repository.gitAvailable) reviewSignals.push('Git repository state is unavailable; path and contract inputs are advisory only');

  return {
    enabled: applicableLayers.length > 0,
    mode: 'plan-only',
    evidenceStatus: 'not-run',
    advisory: true,
    note: 'This profile proposes verification and gates only; it does not run or claim product builds, tests, device sessions, provider writes, or remote commands.',
    targets,
    productContract: {
      sources: contract.sources,
      declaredTargets: contract.declaredTargets,
      declaredCapabilities: contract.declaredCapabilities,
    },
    repository,
    layers,
    applicableLayers: applicableLayers.map(({ id }) => id),
    notApplicableLayers: layers.filter(({ applicable }) => !applicable).map(({ id }) => id),
    reviewSignals,
    gates: unique(applicableLayers.flatMap(({ gates }) => gates)),
    scope: 'tracked-repository-signals',
  };
}
