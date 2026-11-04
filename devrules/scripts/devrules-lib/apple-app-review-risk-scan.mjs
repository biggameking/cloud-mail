import fs from 'node:fs/promises';
import path from 'node:path';

const EXCLUDED_DIRECTORIES = new Set([
  '.git',
  '.build',
  '.dart_tool',
  '.gradle',
  '.idea',
  '.swiftpm',
  '.venv',
  'DerivedData',
  'Pods',
  'build',
  'dist',
  'node_modules',
  'vendor',
]);
const TEXT_EXTENSIONS = new Set([
  '.c', '.cc', '.cpp', '.dart', '.entitlements', '.h', '.hpp', '.html', '.java',
  '.js', '.json', '.jsx', '.kt', '.kts', '.m', '.mm', '.pbxproj', '.plist',
  '.py', '.rb', '.rs', '.strings', '.swift', '.toml', '.ts', '.tsx',
  '.xcprivacy', '.xcstrings', '.xml', '.yaml', '.yml',
]);
const NON_SHIPPING_PATH_PATTERNS = [
  /(^|\/)(docs?|documentation|examples?|fixtures?|samples?|snapshots?|testdata)(\/|$)/i,
  /(^|\/)(Tests?|__tests__)(\/|$)/i,
];
const DEPENDENCY_MANIFEST_PATTERN = /(^|\/)(Podfile\.lock|Package\.resolved|pubspec\.lock|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/;
const GENERATED_BUNDLE_DIRECTORY_PATTERN = /\.(app|dSYM|xcarchive|xcresult)$/i;

const AUTOMATED_RULES = {
  C05: {
    patterns: [/\b_private\b/i, /LSApplicationWorkspace/, /MobileGestalt/, /performSelector\s*\(\s*NSSelectorFromString/],
    reason: 'source contains private-API or dynamically constructed selector indicators',
  },
  C08: {
    patterns: [/\b(iXGuard|obfuscator|selector.?mangl|class.?dump.?protect)\b/i],
    reason: 'source or build configuration contains obfuscation indicators',
  },
  C09: {
    patterns: [/(download|fetch).{0,100}(execute|eval|loadBundle|dlopen)/is, /dlopen\s*\(/],
    reason: 'source contains download-and-execute indicators',
  },
  C10: {
    patterns: [/\b(JSContext|JavaScriptCore|LuaState|evaluateJavaScript)\b/],
    reason: 'embedded scripting or JavaScript execution requires a functionality-boundary review',
  },
  C12: {
    patterns: [/\b(Chromium|GeckoView|JSCWebView|flutter_inappwebview)\b/i],
    reason: 'embedded browser technology requires WebKit/entitlement applicability review',
  },
  C15: {
    patterns: [
      /\b(CFBundleDocumentTypes|UTExportedTypeDeclarations|LSSupportsOpeningDocumentsInPlace)\b/,
      /\b(UIDocumentPicker|fileImporter|fileExporter|startAccessingSecurityScopedResource)\b/,
    ],
    reason: 'document or Files integration indicators activate a Guideline 2.5.15 source/binary/runtime review',
  },
  C16: {
    patterns: [
      /\bplatform:\s*iOS\b/,
      /\bSDKROOT\s*=\s*iphoneos\b/,
      /\bSUPPORTS_(?:MAC|XR)_DESIGNED_FOR_IPHONE_IPAD\b/,
    ],
    reason: 'iOS targets require an explicit decision and provider readback for derived Mac/Apple Vision Pro compatibility destinations',
  },
  M06: {
    patterns: [/\b(Android|Google Play)\b/i],
    filePatterns: [
      /(^|\/)(fastlane\/metadata|metadata|app[-_ ]?store|store[-_ ]?listing)(\/|$)/i,
      /\.(strings|xcstrings)$/i,
    ],
    excludeFilePatterns: [DEPENDENCY_MANIFEST_PATTERN],
    includeNonShippingEvidence: true,
    reason: 'Apple-facing source or metadata contains another mobile platform name',
  },
  P02: {
    patterns: [/\bNS(?:Camera|Microphone|PhotoLibrary|Contacts|Location|Bluetooth|Calendars|Reminders|Motion|SpeechRecognition)\w*UsageDescription\b/],
    reason: 'one or more protected-resource purpose strings exist and require contextual wording review',
  },
  P07: {
    patterns: [/\b(ATTrackingManager|requestTrackingAuthorization|AdSupport|ASIdentifierManager)\b/],
    reason: 'tracking-related API usage requires code, SDK, ATT prompt, and App Privacy consistency',
  },
  P08: {
    patterns: [/\bNSUserTrackingUsageDescription\b/],
    reason: 'NSUserTrackingUsageDescription exists and must match actual tracking behavior',
  },
  P09: {
    patterns: [/\b(WKWebView|SFSafariViewController)\b[\s\S]{0,600}\b(cookie|analytics|pixel|tracker)\b/i],
    reason: 'embedded web content and tracking/cookie indicators coexist',
  },
  P10: {
    patterns: [/\b(device.?fingerprint|identifierForVendor|IDFV|uniqueDeviceId|Keychain).{0,120}\b(hash|persistent|unique|identifier)\b/i],
    reason: 'persistent or derived device identifier logic requires privacy review',
  },
  P12: {
    patterns: [
      /\b(?:sign.?up|create(?:New)?Account|register(?:User|Account)|registration(?:View|Flow|Screen)|SignUpView)\b/i,
      /\bregister\s*\(/i,
    ],
    negativePatterns: [/\b(delete.?account|account.?deletion|erase.?account)\b/i],
    reason: 'account creation indicators exist without a discovered in-app account deletion indicator',
  },
  P13: {
    patterns: [/\b(GoogleSignIn|FBSDKLogin|FacebookLogin|SignInWithGoogle|loginWithGoogle|OAuth)\b/],
    negativePatterns: [/\b(ASAuthorizationAppleID|SignInWithApple|AuthenticationServices)\b/],
    reason: 'third-party primary-login indicators exist without a discovered Apple/equivalent privacy login implementation',
  },
  P16: {
    patterns: [/\b(HealthKit|HKHealthStore|HealthFactory|health_kit_reporter|com\.apple\.developer\.healthkit)\b/],
    negativePatterns: [/\bNSHealth(?:Share|Update)UsageDescription\b/],
    reason: 'HealthKit indicators exist without all discovered usage-description indicators',
  },
  P18: {
    patterns: [/\b(HealthKit|HKHealthStore|HealthFactory|health_kit_reporter|com\.apple\.developer\.healthkit)\b/],
    reason: 'HealthKit is present and must be confirmed as intentionally required by the product',
  },
  B02: {
    patterns: [/\b(openURL|Linking\.openURL|url_launcher)\b[\s\S]{0,300}\b(subscribe|checkout|pricing|register|purchase)\b/i],
    reason: 'external-link and purchase/registration indicators coexist',
  },
  B09: {
    patterns: [
      /(?:iCloud|icloud)[\s\S]{0,240}(?:isProUser|proRequired|ProBadge|showsSubscription|SubscriptionView)/,
      /(?:isProUser|proRequired|ProBadge|showsSubscription|SubscriptionView)[\s\S]{0,240}(?:iCloud|icloud)/,
      /benefit\s*\([^)]*(?:iCloud|icloud)/i,
    ],
    excludeFilePatterns: [/(^|\/)(Tests?|__tests__)(\/|$)/i],
    reason: 'implementation indicators suggest an Apple capability or service may be gated by a paid entitlement',
  },
  S01: {
    patterns: [/\bNSAllowsArbitraryLoads\b[\s\S]{0,100}\b(true|YES|<true\/>)\b/i],
    reason: 'global ATS arbitrary loads appear enabled',
  },
  S04: {
    patterns: [/\bITSAppUsesNonExemptEncryption\b/],
    reason: 'export-compliance plist declaration exists and must match actual cryptography and provider answers',
  },
  U01: {
    patterns: [/\b(WKWebView|WebView|flutter_inappwebview|react-native-webview)\b/],
    reason: 'embedded web-view usage requires minimum-functionality review',
  },
  U04: {
    patterns: [/\b(GADBannerView|GADInterstitial|AppLovin|IronSource|UnityAds|AdMob)\b/],
    reason: 'advertising SDK or placement indicators require close, mis-tap, age, and reporting review',
  },
  U05: {
    patterns: [/\b(startUpdatingLocation|allowsBackgroundLocationUpdates|BGTaskScheduler|beginBackgroundTask)\b/],
    reason: 'background work indicators require device energy and thermal evidence',
  },
  T01: {
    patterns: [
      /\b(FirebaseAnalytics|AppsFlyer|Amplitude|Mixpanel|FacebookSDK|AppLovin|AdMob)\b/,
      /\b(import\s+Adjust|AdjustConfig|ADJConfig|com\.adjust\.sdk|pod\s+['"]Adjust['"])/,
    ],
    reason: 'analytics/ads SDK indicators require App Privacy data-map reconciliation',
  },
  T03: {
    patterns: [/\b(Firebase|Alamofire|AFNetworking|FacebookSDK|Flutter|ReactNative|SDWebImage)\b/i],
    negativePatterns: [/\bPrivacyInfo\.xcprivacy\b/],
    reason: 'third-party SDK indicators exist without a discovered privacy manifest',
  },
  T04: {
    patterns: [/\b(systemUptime|volumeAvailableCapacity|creationDate|contentModificationDate|UserDefaults)\b/],
    negativePatterns: [/\bNSPrivacyAccessedAPITypes\b/],
    reason: 'required-reason API indicators exist without a discovered accessed-API declaration',
  },
  T07: {
    patterns: [/\b(WKWebView|WebView)\b[\s\S]{0,600}\b(https?:\/\/|loadRequest|evaluateJavaScript|cookie)\b/i],
    reason: 'embedded cross-domain web content requires app-bound cookie, consent, and tracking review',
  },
  R01: {
    patterns: [
      /\b(ASAuthorizationController|AuthenticationServices|OAuth|LoginView|SignInView|loginWith\w*)\b/,
      /\b(?:sign|log)[-_ ]?in\s*\(/i,
    ],
    filePatterns: [/\.(c|cc|cpp|dart|h|hpp|java|js|jsx|kt|kts|m|mm|py|rb|rs|swift|ts|tsx|yaml|yml)$/i],
    reason: 'login indicators require a durable review account or full demo mode',
  },
  R06: {
    patterns: [/\b(review notes|App Store|metadata|description|subtitle|privacy policy)\b/i],
    filePatterns: [
      /(^|\/)(fastlane\/metadata|metadata|app[-_ ]?store|store[-_ ]?listing|review[-_ ]?notes)(\/|$)/i,
      /\.(strings|xcstrings)$/i,
    ],
    includeNonShippingEvidence: true,
    reason: 'listing/review artifacts exist and require cross-source consistency review',
  },
};

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function dateOnly(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function addDays(value, days) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return dateOnly(date);
}

function uniqueById(items, label) {
  const map = new Map();
  const duplicates = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!item?.controlId && !item?.id) continue;
    const id = item.controlId || item.id;
    if (map.has(id)) duplicates.push(id);
    map.set(id, item);
  }
  if (duplicates.length) throw new Error(`${label} contains duplicate IDs: ${[...new Set(duplicates)].join(', ')}`);
  return map;
}

export async function loadReviewRiskCatalog() {
  const catalog = JSON.parse(await fs.readFile(CATALOG_PATH, 'utf8'));
  const ids = new Set();
  for (const control of catalog.controls || []) {
    if (!/^[CMLPBSUTR][0-9]{2}$/.test(control.id)) throw new Error(`invalid review-risk control ID: ${control.id}`);
    if (ids.has(control.id)) throw new Error(`duplicate review-risk control ID: ${control.id}`);
    ids.add(control.id);
  }
  if (ids.size !== 98) throw new Error(`review-risk catalog must contain 98 unique controls, received ${ids.size}`);
  return catalog;
}

async function walkRepository(repo, options = {}) {
  const maxFiles = options.maxFiles || 20000;
  const files = [];
  let truncated = false;
  async function visit(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (files.length >= maxFiles) {
        truncated = true;
        return;
      }
      if (entry.isSymbolicLink()) continue;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRECTORIES.has(entry.name)
            && !GENERATED_BUNDLE_DIRECTORY_PATTERN.test(entry.name)) {
          await visit(absolute);
        }
      } else if (entry.isFile()) {
        if (entry.name === '.DS_Store' || entry.name.startsWith('._')) continue;
        files.push(path.relative(repo, absolute).replaceAll(path.sep, '/'));
      }
    }
  }
  await visit(repo);
  return { files: files.sort(), truncated };
}

function isNonShippingEvidencePath(file) {
  return NON_SHIPPING_PATH_PATTERNS.some((pattern) => pattern.test(file));
}

function packageInventory(files, contentByFile) {
  const manifests = files.filter((file) => (
    DEPENDENCY_MANIFEST_PATTERN.test(file) && !isNonShippingEvidencePath(file)
  ));
  const corpus = manifests.map((file) => contentByFile.get(file) || '').join('\n');
  const known = [
    'Firebase', 'RevenueCat', 'Alamofire', 'FacebookSDK', 'AppsFlyer', 'Adjust',
    'Amplitude', 'Mixpanel', 'AppLovin', 'AdMob', 'Flutter', 'ReactNative',
    'SDWebImage', 'HealthKit', 'GoogleSignIn',
  ].filter((name) => new RegExp(`\\b${name}\\b`, 'i').test(corpus));
  return { manifests, detectedNames: known };
}

export async function scanReviewRiskFacts(repo) {
  const walked = await walkRepository(repo);
  const selected = walked.files.filter((file) => {
    if (
      file.startsWith('devrules/')
      || file.includes('/review-risk/')
      || file.endsWith('/review-risk-plan.json')
    ) return false;
    const basename = path.posix.basename(file);
    return TEXT_EXTENSIONS.has(path.posix.extname(file).toLowerCase())
      || ['Podfile.lock', 'Package.resolved', 'pubspec.lock', 'package-lock.json', 'yarn.lock'].includes(basename);
  });
  const chunks = [];
  const scannedFiles = [];
  const contentByFile = new Map();
  for (const relative of selected) {
    const absolute = path.join(repo, relative);
    const stat = await fs.stat(absolute).catch(() => null);
    if (!stat || stat.size > 768 * 1024) continue;
    const content = await fs.readFile(absolute, 'utf8').catch(() => '');
    contentByFile.set(relative, content);
    chunks.push(`\n/* FILE:${relative} */\n${content}`);
    scannedFiles.push(relative);
  }
  const corpus = chunks.join('\n');
  const evaluations = {};
  for (const [controlId, rule] of Object.entries(AUTOMATED_RULES)) {
    const ruleFiles = scannedFiles.filter((relative) => (
      rule.includeNonShippingEvidence || !isNonShippingEvidencePath(relative)
    )).filter((relative) => (
      !rule.filePatterns || rule.filePatterns.some((pattern) => pattern.test(relative))
    )).filter((relative) => (
      !rule.excludeFilePatterns || !rule.excludeFilePatterns.some((pattern) => pattern.test(relative))
    ));
    const ruleCorpus = ruleFiles
      .map((relative) => `\n/* FILE:${relative} */\n${contentByFile.get(relative) || ''}`)
      .join('\n');
    const positive = rule.patterns.some((pattern) => pattern.test(ruleCorpus));
    const negativeSatisfied = Array.isArray(rule.negativePatterns)
      && rule.negativePatterns.some((pattern) => pattern.test(ruleCorpus));
    evaluations[controlId] = {
      status: positive && !negativeSatisfied ? 'awaiting_decision' : 'passed',
      confidence: positive && !negativeSatisfied ? 'heuristic' : 'bounded-static',
      reason: positive && !negativeSatisfied
        ? rule.reason
        : `no unresolved indicator found by the bounded ${controlId} scan`,
      evidence: positive && !negativeSatisfied
        ? ruleFiles.filter((relative) => {
          const segment = contentByFile.get(relative) || '';
          return rule.patterns.some((pattern) => pattern.test(segment));
        }).slice(0, 20)
        : [],
    };
  }
  const plistFiles = walked.files.filter((file) => /\.plist$/i.test(file));
  const entitlementFiles = walked.files.filter((file) => /\.entitlements$/i.test(file));
  const privacyManifests = walked.files.filter((file) => /(^|\/)PrivacyInfo\.xcprivacy$/i.test(file));
  const webViews = walked.files.filter((file) => (
    !isNonShippingEvidencePath(file)
    && /\.(swift|m|mm|kt|java|dart|js|jsx|ts|tsx)$/i.test(file)
  ))
    .filter((file) => {
      const marker = `/* FILE:${file} */`;
      const start = corpus.indexOf(marker);
      const end = corpus.indexOf('/* FILE:', start + marker.length);
      return /\b(WKWebView|WebView|flutter_inappwebview|react-native-webview)\b/.test(
        corpus.slice(start, end === -1 ? undefined : end),
      );
    });
  return {
    schemaVersion: 1,
    recordType: 'apple-app-review-risk-scan',
    scannedAt: new Date().toISOString(),
    complete: !walked.truncated,
    limits: { maxFiles: 20000, maxTextFileBytes: 768 * 1024 },
    inventory: {
      totalFiles: walked.files.length,
      scannedTextFiles: scannedFiles.length,
      plistFiles,
      entitlementFiles,
      privacyManifests,
      webViewSourceFiles: webViews,
      sdk: packageInventory(walked.files, contentByFile),
    },
    evaluations,
  };
}
