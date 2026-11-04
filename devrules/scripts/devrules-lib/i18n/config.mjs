import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_EXCLUDE_PATTERNS,
  DEFAULT_REPORT_DIR,
  DEFAULT_RESOURCE_PATTERNS,
  DEFAULT_SOURCE_EXTENSIONS,
  DEFAULT_SOURCE_ROOTS,
  REVIEW_RISK_KINDS,
  assertReportPath,
  assertSafeRelativePath,
  collectFiles,
  normalizeLocale,
  normalizeRelPath,
  pathExists,
  positiveInteger,
  readJsonIfExists,
  resolveRepoPath,
  toArray,
  uniqueStrings,
  writeJson,
} from './support.mjs';

const DEFAULT_LOCALIZATION_CALLS = [
  't', '$t', 'i18n.t', 'intl.formatMessage', 'formatMessage', 'defineMessage',
  'NSLocalizedString', 'String(localized:)', 'LocalizedStringResource',
  'localizedText', 'localizedString',
];

export async function discoverI18nProject(repoPath) {
  const manifest = await readJsonIfExists(path.join(repoPath, 'package.json'));
  const dependencies = {
    ...(manifest?.dependencies || {}),
    ...(manifest?.devDependencies || {}),
  };
  const probes = await collectFiles(repoPath, {
    includePatterns: [
      'package.json', 'pubspec.yaml', 'Package.swift', '**/*.xcodeproj/project.pbxproj',
      '**/build.gradle', '**/build.gradle.kts', '**/settings.gradle', '**/settings.gradle.kts',
      '**/*.{tsx,jsx,vue,svelte,astro,html}',
      ...DEFAULT_RESOURCE_PATTERNS,
    ],
    excludePatterns: DEFAULT_EXCLUDE_PATTERNS,
    maxFiles: 20000,
  });
  const files = probes.files;
  const platforms = [];
  const frameworks = [];
  const add = (array, value) => { if (!array.includes(value)) array.push(value); };

  if (dependencies.next) add(frameworks, 'next');
  if (dependencies.react || dependencies['react-dom']) add(frameworks, 'react');
  if (dependencies.vue || dependencies.nuxt) add(frameworks, dependencies.nuxt ? 'nuxt' : 'vue');
  if (dependencies.svelte || dependencies['@sveltejs/kit']) add(frameworks, 'svelte');
  if (dependencies.astro) add(frameworks, 'astro');
  if (dependencies['react-native']) {
    add(platforms, 'react-native');
    add(frameworks, 'react-native');
  } else if (
    ['next', 'react', 'nuxt', 'vue', 'svelte', 'astro'].some((framework) => frameworks.includes(framework))
    || files.some((file) => /\.(?:tsx|jsx|vue|svelte|astro|html)$/i.test(file))
  ) add(platforms, 'web');
  if (dependencies.electron || dependencies['@tauri-apps/api']) add(platforms, 'desktop');
  if (files.some((file) => file.endsWith('.xcodeproj/project.pbxproj') || file === 'Package.swift')) {
    add(platforms, 'apple');
    add(frameworks, 'swift');
  }
  if (files.some((file) => /(^|\/)(build|settings)\.gradle(?:\.kts)?$/.test(file))) {
    add(platforms, 'android');
    add(frameworks, 'kotlin');
  }
  if (files.includes('pubspec.yaml')) {
    add(platforms, 'flutter');
    add(frameworks, 'flutter');
  }
  if (manifest && platforms.length === 0) add(platforms, 'service');

  const resourceFiles = files.filter((file) => (
    /\.(?:xcstrings|strings|stringsdict|arb|jsonc?|ya?ml|po|pot)$/i.test(file)
    || /(^|\/)(?:strings|plurals)\.xml$/i.test(file)
  ));
  const locales = uniqueStrings(resourceFiles.flatMap(localeCandidatesFromPath).map(normalizeLocale));
  const sourceRoots = [];
  for (const candidate of DEFAULT_SOURCE_ROOTS) {
    if (await pathExists(path.join(repoPath, candidate))) sourceRoots.push(candidate);
  }

  return {
    schemaVersion: 1,
    platforms: platforms.sort(),
    frameworks: frameworks.sort(),
    sourceRoots,
    resourceFiles,
    detectedLocales: locales.sort(),
    issues: probes.issues,
  };
}

function localeCandidatesFromPath(relPath) {
  const normalized = normalizeRelPath(relPath);
  const output = [];
  for (const part of normalized.split('/')) {
    const lproj = part.match(/^(.+)\.lproj$/);
    if (lproj) output.push(lproj[1]);
    const values = part.match(/^values-(.+)$/);
    if (values) output.push(values[1].replace(/-r/g, '-'));
    if (/^[a-z]{2,3}(?:[-_][A-Za-z0-9]{2,8}){0,2}$/.test(part)) output.push(part);
  }
  const filename = path.posix.basename(normalized).replace(/\.(?:jsonc?|arb|ya?ml|po|pot)$/i, '');
  if (/^[a-z]{2,3}(?:[-_][A-Za-z0-9]{2,8}){0,2}$/.test(filename)) output.push(filename);
  return output;
}

export async function loadI18nConfig(repoPath, options = {}) {
  const configPath = options.config
    ? path.resolve(repoPath, String(options.config))
    : path.join(repoPath, 'devrules', 'config.json');
  const projectConfig = await readJsonIfExists(configPath);
  const input = projectConfig?.i18n || {};
  const reportDir = assertSafeRelativePath(options.out || input.reportDir || DEFAULT_REPORT_DIR, 'i18n.reportDir');
  const outputPath = (value, fallback, label) => assertReportPath(value || path.posix.join(reportDir, fallback), reportDir, label);
  const requiredLocales = uniqueStrings([
    ...toArray(input.requiredLocales),
    ...toArray(options.locale),
  ].map(normalizeLocale));
  const sourceLocale = normalizeLocale(options['source-locale'] || options.sourceLocale || input.sourceLocale);
  const sourceRoots = uniqueStrings([
    ...toArray(input.sourceRoots),
    ...toArray(projectConfig?.detection?.sourceRoots?.include),
    ...toArray(projectConfig?._lastDetected?.sourceRoots),
  ]).map((item) => assertSafeRelativePath(item, 'i18n.sourceRoots'));
  const sourceGlobs = uniqueStrings([
    ...toArray(input.sourceGlobs),
    ...toArray(options.source),
  ]).map((item) => assertSafeRelativePath(item, 'i18n.sourceGlobs'));
  const resourcePatterns = uniqueStrings([
    ...toArray(input.resourceFiles),
    ...toArray(options.resource),
  ]).map((item) => assertSafeRelativePath(item, 'i18n.resourceFiles'));
  const excludePatterns = uniqueStrings([
    ...DEFAULT_EXCLUDE_PATTERNS,
    ...toArray(input.excludeGlobs),
    ...toArray(options.exclude),
    ...toArray(projectConfig?.detection?.sourceRoots?.exclude).map((item) => `${normalizeRelPath(item)}/**`),
  ]).map((item) => assertSafeRelativePath(item, 'i18n.excludeGlobs'));
  const sourceExtensions = uniqueStrings([
    ...DEFAULT_SOURCE_EXTENSIONS,
    ...toArray(input.sourceExtensions).map((item) => item.startsWith('.') ? item : `.${item}`),
  ]).map((item) => item.toLowerCase());

  return {
    schemaVersion: 2,
    enabled: input.enabled === true,
    configPath,
    configExists: Boolean(projectConfig),
    projectConfig: projectConfig || { schemaVersion: 1 },
    sourceLocale,
    requiredLocales,
    sourceRoots,
    sourceGlobs,
    resourcePatterns: resourcePatterns.length ? resourcePatterns : DEFAULT_RESOURCE_PATTERNS,
    excludePatterns,
    sourceExtensions,
    platforms: uniqueStrings(toArray(input.platforms)),
    frameworks: uniqueStrings(toArray(input.frameworks)),
    localizationCalls: uniqueStrings([...DEFAULT_LOCALIZATION_CALLS, ...toArray(input.localizationCalls)]),
    reportDir,
    generatedInventory: outputPath(input.generatedInventory, 'source-units.json', 'i18n.generatedInventory'),
    approvedInventory: outputPath(input.approvedInventory, 'source-units.approved.json', 'i18n.approvedInventory'),
    diffReport: outputPath(input.diffReport, 'content-diff.json', 'i18n.diffReport'),
    validationReport: outputPath(input.validationReport, 'validation-report.json', 'i18n.validationReport'),
    jobPlan: outputPath(input.jobPlan, 'translation-jobs.json', 'i18n.jobPlan'),
    surfaceTree: outputPath(input.surfaceTree, 'product-surface-tree.json', 'i18n.surfaceTree'),
    auditReport: outputPath(input.auditReport, 'audit-report.json', 'i18n.auditReport'),
    runtimeEvidenceReport: outputPath(input.runtimeEvidenceReport, 'runtime-evidence.json', 'i18n.runtimeEvidenceReport'),
    reviewRiskKinds: uniqueStrings(toArray(input.reviewRiskKinds).length ? toArray(input.reviewRiskKinds) : REVIEW_RISK_KINDS),
    maxFiles: positiveInteger(input.maxFiles, 20000, 'i18n.maxFiles'),
    maxFileBytes: positiveInteger(input.maxFileBytes, 1024 * 1024, 'i18n.maxFileBytes'),
    maxKeysPerResourceFile: positiveInteger(input.maxKeysPerResourceFile, 1000, 'i18n.maxKeysPerResourceFile'),
    strict: input.strict !== false,
    runtimeEvidence: input.runtimeEvidence && typeof input.runtimeEvidence === 'object' ? input.runtimeEvidence : {},
    surfaceOverrides: normalizeSurfaceOverrides(input.surfaceOverrides),
  };
}

export async function buildInitPlan(repoPath, options = {}) {
  const discovery = await discoverI18nProject(repoPath);
  const existing = await loadI18nConfig(repoPath, options);
  const sourceLocale = normalizeLocale(options['source-locale'] || existing.sourceLocale || (
    discovery.detectedLocales.includes('en') ? 'en' : discovery.detectedLocales[0] || ''
  ));
  const requestedLocales = uniqueStrings([
    ...toArray(options.locale).map(normalizeLocale),
    ...existing.requiredLocales,
    ...discovery.detectedLocales,
  ]);
  const requiredLocales = uniqueStrings([sourceLocale, ...requestedLocales].filter(Boolean));
  const issues = [...discovery.issues];
  if (!sourceLocale) {
    issues.push({
      code: 'missing_source_locale_decision',
      message: 'No authoritative source locale was detected. Provide --source-locale <locale>.',
    });
  }
  if (requiredLocales.filter((locale) => locale !== sourceLocale).length === 0) {
    issues.push({
      code: 'missing_target_locale_decision',
      message: 'No target locale was detected. Repeat --locale <locale> for each supported locale.',
    });
  }
  if (discovery.platforms.length === 0) {
    issues.push({
      code: 'unknown_product_platform',
      message: 'No supported Web, Apple, Android, Flutter, or desktop product platform was detected.',
    });
  }

  const i18n = {
    ...(existing.projectConfig.i18n || {}),
    enabled: true,
    sourceLocale,
    requiredLocales,
    sourceRoots: existing.sourceRoots.length ? existing.sourceRoots : discovery.sourceRoots,
    resourceFiles: existing.resourcePatterns,
    excludeGlobs: uniqueStrings(toArray(existing.projectConfig.i18n?.excludeGlobs)),
    localizationCalls: existing.localizationCalls,
    reportDir: existing.reportDir,
    generatedInventory: existing.generatedInventory,
    approvedInventory: existing.approvedInventory,
    diffReport: existing.diffReport,
    validationReport: existing.validationReport,
    jobPlan: existing.jobPlan,
    surfaceTree: existing.surfaceTree,
    auditReport: existing.auditReport,
    runtimeEvidenceReport: existing.runtimeEvidenceReport,
    maxKeysPerResourceFile: existing.maxKeysPerResourceFile,
    strict: true,
    platforms: discovery.platforms,
    frameworks: discovery.frameworks,
  };
  const nextConfig = { ...existing.projectConfig, i18n };
  return {
    schemaVersion: 1,
    repo: repoPath,
    discovery,
    configPath: normalizeRelPath(path.relative(repoPath, existing.configPath)),
    current: existing.projectConfig.i18n || null,
    proposed: i18n,
    nextConfig,
    issues,
    readyToApply: issues.length === 0,
  };
}

export async function applyInitPlan(repoPath, plan) {
  if (!plan.readyToApply) throw new Error('i18n init is not ready to apply; resolve reported decisions first');
  const configPath = resolveRepoPath(repoPath, plan.configPath, 'i18n config path');
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await writeJson(configPath, plan.nextConfig);
  return configPath;
}

function normalizeSurfaceOverrides(value) {
  if (!Array.isArray(value)) return [];
  const ids = new Set();
  return value.map((override, index) => {
    if (!override || typeof override !== 'object') throw new Error(`i18n.surfaceOverrides[${index}] must be an object`);
    const id = String(override.id || '').trim();
    if (!id) throw new Error(`i18n.surfaceOverrides[${index}].id is required`);
    if (ids.has(id)) throw new Error(`Duplicate i18n.surfaceOverrides id: ${id}`);
    ids.add(id);
    const normalized = { ...override, id };
    if (override.parentId != null) normalized.parentId = String(override.parentId).trim();
    if (Array.isArray(override.sourcePaths)) {
      normalized.sourcePaths = override.sourcePaths.map((item) => assertSafeRelativePath(item, `i18n.surfaceOverrides[${index}].sourcePaths`));
    }
    if (Array.isArray(override.states)) normalized.states = uniqueStrings(override.states.map(String));
    if (Array.isArray(override.platforms)) normalized.platforms = uniqueStrings(override.platforms.map(String));
    if (override.runtimeEvidenceRequired != null) {
      if (typeof override.runtimeEvidenceRequired !== 'boolean') {
        throw new Error(`i18n.surfaceOverrides[${index}].runtimeEvidenceRequired must be boolean`);
      }
      normalized.runtimeEvidenceRequired = override.runtimeEvidenceRequired;
    }
    return normalized;
  });
}
