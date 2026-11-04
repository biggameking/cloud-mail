import { readFileSync } from 'node:fs';
import path from 'node:path';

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

function packageDependencies(repo, files) {
  const names = new Set();
  for (const file of matchingFiles(files, /(^|\/)package\.json$/i)) {
    const value = readJson(repo, file);
    if (!value) continue;
    for (const name of Object.keys({
      ...(value.dependencies || {}),
      ...(value.devDependencies || {}),
      ...(value.optionalDependencies || {}),
    })) names.add(name);
  }
  return names;
}

export function mobileAppVerification(repo, files) {
  const has = (expression) => files.some((file) => expression.test(file));
  const dependencies = packageDependencies(repo, files);
  const buildFiles = matchingFiles(
    files,
    /(^|\/)(settings|build)\.gradle(?:\.kts)?$|(^|\/)gradle\/libs\.versions\.toml$|(^|\/)pubspec\.yaml$|(^|\/)app\.(?:json|config\.[^/]+)$/i,
  );
  const buildText = buildFiles.map((file) => readText(repo, file)).join('\n');

  const androidShape = has(/(^|\/)AndroidManifest\.xml$/i)
    || has(/(^|\/)android\/(app|src|build\.gradle|settings\.gradle)(\/|\.|$)/i)
    || /(?:com\.android\.application|com\.android\.library|id\(["']com\.android\.)/i.test(buildText);
  const appleShape = has(/(^|\/)(ios|macos)\/(Runner|[^/]+App|[^/]+\.xcodeproj|[^/]+\.xcworkspace)(\/|\.|$)/i)
    || has(/\.xcodeproj\/|\.xcworkspace\/|project\.pbxproj$|\.swift$/i);
  const kotlinMultiplatformShape = /(?:org\.jetbrains\.kotlin\.multiplatform|kotlin\(["']multiplatform["']\)|kotlinMultiplatform)/i.test(buildText)
    || has(/(^|\/)(commonMain|commonTest|iosMain|androidMain)(\/|$)/i);
  const composeMultiplatformShape = kotlinMultiplatformShape
    && /(?:org\.jetbrains\.compose|compose\.multiplatform|composeApp)/i.test(buildText + files.join('\n'));
  const flutterShape = has(/(^|\/)\.metadata$/i)
    || has(/(^|\/)lib\/main\.dart$/i)
    || (has(/(^|\/)pubspec\.yaml$/i) && /\bflutter\s*:/i.test(buildText));
  const reactNativeShape = dependencies.has('react-native') || dependencies.has('expo');
  const expoShape = dependencies.has('expo') || dependencies.has('expo-dev-client');

  const enabled = androidShape
    || kotlinMultiplatformShape
    || flutterShape
    || reactNativeShape;
  if (!enabled) {
    return {
      enabled: false,
      toolchains: [],
      targets: [],
      boundaries: [],
      feedbackLanes: [],
    };
  }

  const toolchains = [];
  if (androidShape && !kotlinMultiplatformShape && !flutterShape && !reactNativeShape) toolchains.push('android-native');
  if (androidShape && appleShape && !kotlinMultiplatformShape && !flutterShape && !reactNativeShape) toolchains.push('paired-native');
  if (kotlinMultiplatformShape) toolchains.push('kotlin-multiplatform');
  if (composeMultiplatformShape) toolchains.push('compose-multiplatform');
  if (flutterShape) toolchains.push('flutter');
  if (reactNativeShape) toolchains.push('react-native');
  if (expoShape) toolchains.push('expo-development-build');

  const targets = [];
  if (androidShape || has(/(^|\/)android(\/|$)/i)) targets.push('android');
  if (appleShape || has(/(^|\/)ios(\/|$)/i)) targets.push('ios');
  if (has(/(^|\/)macos(\/|$)/i)) targets.push('macos');
  if (has(/(^|\/)web(\/|$)/i)) targets.push('web');
  if (has(/(^|\/)(windows|linux)(\/|$)/i)) targets.push('desktop');

  const definitions = [
    {
      id: 'shared-domain-data',
      pattern: /(^|\/)(commonMain|shared|domain|core|data|repositories?|models?|usecases?|use-cases)(\/|\.|$)/i,
      checks: ['focused deterministic contracts and serialization/migration compatibility', 'compile every affected platform consumer instead of treating common tests as platform proof'],
    },
    {
      id: 'portable-ui-presentation',
      pattern: /(^|\/)(composeApp\/src\/commonMain|sharedUI|lib\/(?:screens?|widgets?|ui)|src\/(?:screens?|components?|ui)|presentation)(\/|\.|$)/i,
      checks: ['project-native Preview, Hot Reload, or Fast Refresh with a visible version marker', 'independent Android and Apple route evidence for every claimed mobile target'],
    },
    {
      id: 'android-host-ui',
      pattern: /(^|\/)android(\/|$)|(^|\/)(AndroidManifest\.xml|[^/]*(?:Activity|Fragment|Screen|View)\.kt)$/i,
      checks: ['affected Android variant/module build plus exact application ID and target identity', 'Compose Preview/Live Edit/Apply Changes/full Run selected by the actual change boundary'],
    },
    {
      id: 'apple-host-ui',
      pattern: /(^|\/)(ios|macos)(\/|$)|\.xcodeproj\/|\.xcworkspace\/|project\.pbxproj$|\.swift$/i,
      checks: ['affected Apple target/scheme or exported framework build', 'project-native Preview/Simulator/device evidence under Apple resource ownership'],
    },
    {
      id: 'native-capability-bridge',
      pattern: /(^|\/)(native|bridges?|plugins?|platform|adapters?|capabilities?|permissions?|entitlements?)(\/|\.|$)|AndroidManifest\.xml$|Info\.plist$|\.entitlements$/i,
      checks: ['allow, deny, unavailable, lifecycle, threading, and error behavior for the native capability', 'rebuild every affected native development client or platform host'],
    },
    {
      id: 'data-lifecycle',
      pattern: /(^|\/)(database|persistence|storage|migrations?|offline|cache|sessions?)(\/|\.|$)|\.sql$/i,
      checks: ['cold start, process recreation, upgrade/interrupted migration, and recovery on disposable data', 'platform serialization and storage-adapter compatibility'],
    },
    {
      id: 'build-distribution',
      pattern: /(^|\/)(package\.json|pubspec\.yaml|settings\.gradle(?:\.kts)?|build\.gradle(?:\.kts)?|gradle\/libs\.versions\.toml|Podfile(?:\.lock)?|Package\.resolved|project\.pbxproj|app\.(?:json|config\.[^/]+))$/i,
      checks: ['native dependency/generated-project integrity and affected release-mode build inputs', 'exact identifiers, variants/schemes, versions, permissions/entitlements, signing boundary, and candidate contents'],
    },
  ];
  const boundaries = definitions.flatMap(({ id, pattern, checks }) => {
    const signals = matchingFiles(files, pattern);
    return signals.length > 0 ? [{ id, checks, signals: signals.slice(0, 5) }] : [];
  });

  const feedbackLanes = [];
  if (androidShape) {
    feedbackLanes.push(
      { id: 'android-compose-preview', behavior: 'isolated composable preview; fixture evidence only' },
      { id: 'android-live-edit', behavior: 'supported Compose body edits on an API 30+ debug target; full Run after unsupported or stale changes' },
      { id: 'android-apply-changes', behavior: 'supported method/resource changes on an API 26+ debug target; activity/app restart varies' },
      { id: 'android-full-run', behavior: 'manifest, dependency, signature, class, lifecycle, native initialization, and rejected incremental changes' },
    );
  }
  if (kotlinMultiplatformShape) {
    feedbackLanes.push({ id: 'kmp-common-contracts', behavior: 'focused common tests/watch followed by compilation of every affected platform consumer' });
  }
  if (composeMultiplatformShape) {
    feedbackLanes.push({ id: 'compose-desktop-hot-reload', behavior: 'desktop JVM sandbox for shared Compose UI; never Android or Apple mobile proof' });
  }
  if (flutterShape) {
    feedbackLanes.push(
      { id: 'flutter-hot-reload', behavior: 'Dart/widget update with state preservation; main and initState do not rerun' },
      { id: 'flutter-hot-restart', behavior: 'Dart app restart with state loss for initialization/state changes' },
      { id: 'flutter-full-platform-restart', behavior: 'required for Kotlin, Java, Swift, Objective-C, plugins, manifests, entitlements, or runner configuration' },
    );
  }
  if (reactNativeShape) {
    feedbackLanes.push(
      { id: 'react-native-fast-refresh', behavior: 'near-instant JS/TS component feedback with safe state preservation only' },
      { id: 'react-native-full-reload', behavior: 'module graph, initialization, or state reset without changing the installed native contract' },
      { id: 'native-development-build', behavior: 'rebuild Android and/or Apple clients after native library, plugin, app config, or SDK changes' },
    );
  }

  return {
    enabled: true,
    toolchains: [...new Set(toolchains)],
    targets: [...new Set(targets)],
    boundaries,
    feedbackLanes,
  };
}
