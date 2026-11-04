import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_APPROVAL_DIMENSIONS,
  DEFAULT_UI_EXCLUDE_PATTERNS,
  DEFAULT_UI_REPORT_DIR,
  DEFAULT_UI_SOURCE_EXTENSIONS,
  DEFAULT_UI_SOURCE_ROOTS,
  UI_EVIDENCE_DIMENSIONS,
  assertUiRelativePath,
  assertUiReportPath,
  collectFiles,
  globToRegExp,
  normalizeRelPath,
  pathExists,
  positiveInteger,
  readJsonIfExists,
  resolveSafeRepoPath,
  toArray,
  uniqueStrings,
  writeUiJson,
} from './support.mjs';
import { selectUiGovernancePolicy } from './governance.mjs';
import { normalizeSurfaceOverrides } from './surface-overrides.mjs';

const AUTHORITY_PROBES = [
  'DESIGN.md',
  'design.md',
  'docs/design-materials/**',
  'docs/design-system/**',
  'docs/design/**',
  '**/design.config.json',
  '**/design-tokens.{json,jsonc,ts,js,mjs}',
  '**/tokens.{json,jsonc,ts,js,mjs,css,scss}',
  '**/theme.{json,jsonc,ts,tsx,js,jsx,mjs,css,scss,swift,kt,dart}',
  '**/Assets.xcassets/Contents.json',
  '**/res/values/styles.xml',
  '**/res/values/themes.xml',
];

const PLATFORM_PROBES = [
  'package.json',
  'pubspec.yaml',
  'Package.swift',
  '**/*.xcodeproj/project.pbxproj',
  '**/build.gradle',
  '**/build.gradle.kts',
  '**/settings.gradle',
  '**/settings.gradle.kts',
  '**/*.{tsx,jsx,vue,svelte,astro,html,swift,kt,dart}',
];
const DISCOVERY_METADATA_EXTENSIONS = [
  '.json', '.jsonc', '.yaml', '.yml', '.xml', '.css', '.scss', '.sass', '.less',
  '.gradle', '.kts', '.pbxproj',
];

export async function discoverUiProject(repoPath, options = {}) {
  const configuredRoots = uniqueStrings([
    ...DEFAULT_UI_SOURCE_ROOTS,
    ...toArray(options.sourceRoots),
  ]).map((item) => normalizeRelPath(item).replace(/\/+$/, ''));
  const sourceGlobs = uniqueStrings(toArray(options.sourceGlobs));
  const explicitRoots = uniqueStrings(toArray(options.sourceRoots))
    .map((item) => normalizeRelPath(item).replace(/\/+$/, ''));
  const sourceExtensions = uniqueStrings(toArray(options.sourceExtensions)
    .map((item) => item.startsWith('.') ? item : `.${item}`))
    .map((item) => item.toLowerCase());
  const excludePatterns = uniqueStrings([
    ...DEFAULT_UI_EXCLUDE_PATTERNS,
    ...toArray(options.excludePatterns),
  ]);
  const includePatterns = uniqueStrings([
    ...PLATFORM_PROBES,
    ...AUTHORITY_PROBES,
    ...sourceGlobs,
    ...configuredRoots.filter(Boolean).map((root) => `${root}/**/*`),
  ]);
  const manifest = await readJsonIfExists(path.join(repoPath, 'package.json'));
  const dependencies = {
    ...(manifest?.dependencies || {}),
    ...(manifest?.devDependencies || {}),
  };
  const probes = await collectFiles(repoPath, {
    includePatterns,
    excludePatterns,
    extensions: sourceExtensions.length
      ? uniqueStrings([...sourceExtensions, ...DISCOVERY_METADATA_EXTENSIONS])
      : [],
    maxFiles: positiveInteger(options.maxFiles, 20000, 'ui.maxFiles'),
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
    frameworks.some((item) => ['next', 'react', 'nuxt', 'vue', 'svelte', 'astro'].includes(item))
    || files.some((file) => /\.(?:tsx|jsx|vue|svelte|astro|html)$/i.test(file))
  ) add(platforms, 'web');
  if (dependencies.electron || dependencies['@tauri-apps/api']) add(platforms, 'desktop');
  if (files.some((file) => file.endsWith('.xcodeproj/project.pbxproj') || file === 'Package.swift' || file.endsWith('.swift'))) {
    add(platforms, 'apple');
    add(frameworks, 'swift');
  }
  if (files.some((file) => /(^|\/)(build|settings)\.gradle(?:\.kts)?$/.test(file) || file.endsWith('.kt'))) {
    add(platforms, 'android');
    add(frameworks, 'kotlin');
  }
  if (files.includes('pubspec.yaml') || files.some((file) => file.endsWith('.dart'))) {
    add(platforms, 'flutter');
    add(frameworks, 'flutter');
  }

  const sourceRoots = [];
  for (const candidate of configuredRoots) {
    if (await pathExists(path.join(repoPath, candidate))) sourceRoots.push(candidate);
  }
  const authorityCandidates = files
    .filter(isAuthorityCandidate)
    .map((candidate) => ({
      path: candidate,
      kind: authorityKind(candidate),
      priority: authorityPriority(candidate),
    }))
    .sort((left, right) => left.priority - right.priority || left.path.localeCompare(right.path));
  return {
    schemaVersion: 1,
    platforms: platforms.sort(),
    frameworks: frameworks.sort(),
    sourceRoots,
    authorityCandidates,
    authorityStatus: authorityCandidates.length ? 'project_native_found' : 'project_native_not_found',
    observedFileCount: files.length,
    customScopeObserved: files.some((file) => (
      explicitRoots.some((root) => file === root || file.startsWith(`${root}/`))
      || sourceGlobs.some((pattern) => globToRegExp(pattern).test(file))
      || sourceExtensions.some((extension) => (
        !DEFAULT_UI_SOURCE_EXTENSIONS.includes(extension)
        && file.toLowerCase().endsWith(extension)
      ))
    )),
    issues: probes.issues,
  };
}

function isAuthorityCandidate(relPath) {
  return (
    /(^|\/)DESIGN\.md$/i.test(relPath)
    || /(^|\/)docs\/(?:design-materials|design-system|design)\//i.test(relPath)
    || /(?:^|\/)(?:design\.config|design-tokens|tokens|theme)\.(?:jsonc?|[cm]?[jt]sx?|css|scss|swift|kt|dart)$/i.test(relPath)
    || /Assets\.xcassets\/Contents\.json$/i.test(relPath)
    || /res\/values\/(?:styles|themes)\.xml$/i.test(relPath)
  );
}

function authorityKind(relPath) {
  if (/\.md$/i.test(relPath)) return 'design_document';
  if (/token/i.test(relPath)) return 'design_tokens';
  if (/theme|styles/i.test(relPath)) return 'theme';
  if (/Assets\.xcassets/i.test(relPath)) return 'asset_catalog';
  return 'design_configuration';
}

function authorityPriority(relPath) {
  if (/^docs\/design-materials\//i.test(relPath)) return 0;
  if (/^DESIGN\.md$/i.test(relPath)) return 1;
  if (/^docs\/design-system\//i.test(relPath)) return 2;
  if (/token/i.test(relPath)) return 3;
  return 4;
}

export async function loadUiConfig(repoPath, options = {}) {
  const configPath = options.config
    ? await resolveSafeRepoPath(repoPath, String(options.config), 'ui config path')
    : path.join(repoPath, 'devrules', 'config.json');
  const projectConfig = await readJsonIfExists(configPath);
  const input = projectConfig?.ui || {};
  const sourceRoots = uniqueStrings([
    ...toArray(input.sourceRoots),
    ...toArray(projectConfig?.detection?.sourceRoots?.include),
    ...toArray(projectConfig?._lastDetected?.sourceRoots),
  ]).map((item) => assertUiRelativePath(item, 'ui.sourceRoots'));
  const sourceGlobs = uniqueStrings([
    ...toArray(input.sourceGlobs),
    ...toArray(options.source),
  ]).map((item) => assertUiRelativePath(item, 'ui.sourceGlobs'));
  const excludePatterns = uniqueStrings([
    ...DEFAULT_UI_EXCLUDE_PATTERNS,
    ...toArray(input.excludeGlobs),
    ...toArray(options.exclude),
    ...toArray(projectConfig?.detection?.sourceRoots?.exclude).map((item) => `${normalizeRelPath(item)}/**`),
  ]).map((item) => assertUiRelativePath(item, 'ui.excludeGlobs'));
  const sourceExtensions = uniqueStrings([
    ...DEFAULT_UI_SOURCE_EXTENSIONS,
    ...toArray(input.sourceExtensions).map((item) => item.startsWith('.') ? item : `.${item}`),
    ...toArray(options.sourceExtensions || options.sourceExtension).map((item) => item.startsWith('.') ? item : `.${item}`),
  ]).map((item) => item.toLowerCase());
  const maxFiles = positiveInteger(input.maxFiles, 20000, 'ui.maxFiles');
  const maxFileBytes = positiveInteger(input.maxFileBytes, 1024 * 1024, 'ui.maxFileBytes');
  const discovery = await discoverUiProject(repoPath, {
    sourceRoots,
    sourceGlobs,
    sourceExtensions,
    excludePatterns,
    maxFiles,
  });
  const governancePolicy = await selectUiGovernancePolicy(repoPath, projectConfig || {}, discovery);
  const reportDir = assertUiRelativePath(options.out || input.reportDir || DEFAULT_UI_REPORT_DIR, 'ui.reportDir');
  const outputPath = (value, fallback, label) => assertUiReportPath(value || path.posix.join(reportDir, fallback), reportDir, label);
  const requiredEvidence = uniqueStrings([
    ...(toArray(input.requiredEvidence).length ? toArray(input.requiredEvidence) : DEFAULT_APPROVAL_DIMENSIONS),
    ...toArray(options.evidenceDimension),
  ]);
  for (const dimension of requiredEvidence) {
    if (!UI_EVIDENCE_DIMENSIONS.includes(dimension)) {
      throw new Error(`ui.requiredEvidence contains unsupported dimension: ${dimension}`);
    }
  }
  const configuredAuthorityPaths = uniqueStrings([
    ...toArray(input.authority?.paths),
    ...toArray(input.authorityPaths),
    ...toArray(options.authority),
  ]).map((item) => assertUiRelativePath(item, 'ui.authority.paths'));
  const authority = normalizeAuthorityBinding(input.authority, configuredAuthorityPaths);
  return {
    schemaVersion: 1,
    enabled: input.enabled === true || governancePolicy.mandatory,
    mode: String(governancePolicy.mandatory ? 'personal_portfolio_mandatory' : input.mode || 'project_native'),
    configPath,
    configExists: Boolean(projectConfig),
    uiConfigured: Boolean(projectConfig?.ui),
    governancePolicy: {
      policy: governancePolicy.policy,
      mandatory: governancePolicy.mandatory,
      unresolved: governancePolicy.unresolved,
      controlPlane: governancePolicy.controlPlane,
      ownerMatch: governancePolicy.ownerMatch,
      repository: governancePolicy.repository,
      uiObserved: governancePolicy.uiObserved,
      portfolioStatus: governancePolicy.portfolioStatus,
      portfolioProjectId: governancePolicy.portfolioProjectId,
      portfolioMatchBasis: governancePolicy.portfolioMatchBasis,
      unresolvedReason: governancePolicy.unresolvedReason,
      exemption: governancePolicy.exemption,
    },
    projectConfig: projectConfig || { schemaVersion: 1 },
    sourceRoots,
    sourceGlobs,
    excludePatterns,
    sourceExtensions,
    authority,
    authorityPaths: authority.paths,
    platforms: uniqueStrings(toArray(input.platforms)),
    frameworks: uniqueStrings(toArray(input.frameworks)),
    reportDir,
    surfaceGraph: outputPath(input.surfaceGraph, 'product-surface-graph.json', 'ui.surfaceGraph'),
    analysisReport: outputPath(input.analysisReport, 'analysis-report.json', 'ui.analysisReport'),
    planReport: outputPath(input.planReport, 'execution-plan.json', 'ui.planReport'),
    validationReport: outputPath(input.validationReport, 'validation-report.json', 'ui.validationReport'),
    runtimeEvidenceReport: outputPath(input.runtimeEvidenceReport, 'runtime-evidence.json', 'ui.runtimeEvidenceReport'),
    approvalReport: outputPath(input.approvalReport, 'approval.json', 'ui.approvalReport'),
    auditReport: outputPath(input.auditReport, 'audit-report.json', 'ui.auditReport'),
    taskContractReport: outputPath(input.taskContractReport, 'task-contract.json', 'ui.taskContractReport'),
    activationReport: outputPath(input.activationReport, 'activation.json', 'ui.activationReport'),
    maxFiles,
    maxFileBytes,
    blockingRules: uniqueStrings([...toArray(input.blockingRules), ...toArray(options.blockingRule)]),
    requiredEvidence,
    surfaceOverrides: normalizeSurfaceOverrides(input.surfaceOverrides),
  };
}

export async function buildUiInitPlan(repoPath, options = {}) {
  const existing = await loadUiConfig(repoPath, options);
  const discovery = await discoverUiProject(repoPath, existing);
  const issues = [...discovery.issues];
  if (!discovery.platforms.length) {
    issues.push({
      code: 'unknown_product_platform',
      level: 'review',
      message: 'No supported product UI platform was detected; confirm source roots before relying on the surface graph.',
    });
  }
  if (!discovery.sourceRoots.length && !existing.sourceRoots.length && !existing.sourceGlobs.length) {
    issues.push({
      code: 'missing_source_scope',
      level: 'review',
      message: 'No UI source root was detected; configure ui.sourceRoots or ui.sourceGlobs.',
    });
  }
  if (!discovery.authorityCandidates.length && !existing.authorityPaths.length) {
    issues.push({
      code: 'missing_project_native_authority',
      level: 'guidance',
      message: 'No project-native design authority was found. Record the current visual authority before broad UI work.',
    });
  }
  const authority = existing.authority.status === 'active'
    ? existing.authority
    : defaultAuthorityBinding(discovery);
  const ui = {
    ...(existing.projectConfig.ui || {}),
    enabled: true,
    mode: existing.mode,
    governancePolicyVersion: existing.projectConfig.uiGovernance?.policyVersion || '',
    sourceRoots: existing.sourceRoots.length ? existing.sourceRoots : discovery.sourceRoots,
    sourceGlobs: existing.sourceGlobs,
    excludeGlobs: uniqueStrings(toArray(existing.projectConfig.ui?.excludeGlobs)),
    sourceExtensions: existing.sourceExtensions,
    authority,
    authorityPaths: authority.paths,
    platforms: discovery.platforms,
    frameworks: discovery.frameworks,
    reportDir: existing.reportDir,
    surfaceGraph: existing.surfaceGraph,
    analysisReport: existing.analysisReport,
    planReport: existing.planReport,
    validationReport: existing.validationReport,
    runtimeEvidenceReport: existing.runtimeEvidenceReport,
    approvalReport: existing.approvalReport,
    auditReport: existing.auditReport,
    taskContractReport: existing.taskContractReport,
    activationReport: existing.activationReport,
    blockingRules: existing.blockingRules,
    requiredEvidence: existing.requiredEvidence,
    maxFiles: existing.maxFiles,
    maxFileBytes: existing.maxFileBytes,
    surfaceOverrides: existing.surfaceOverrides,
  };
  const nextConfig = { ...existing.projectConfig, ui };
  return {
    schemaVersion: 1,
    repo: repoPath,
    discovery,
    configPath: normalizeRelPath(path.relative(repoPath, existing.configPath)),
    current: existing.projectConfig.ui || null,
    proposed: ui,
    nextConfig,
    issues,
    readyToApply: !issues.some((issue) => issue.level === 'blocker'),
  };
}

function normalizeAuthorityBinding(input, paths) {
  const value = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const inferredMode = paths.length ? 'project_native' : 'unbound';
  const mode = String(value.mode || inferredMode);
  if (!['project_native', 'devrules_floor_only', 'unbound'].includes(mode)) {
    throw new Error('ui.authority.mode must be project_native, devrules_floor_only, or unbound');
  }
  const status = String(value.status || (paths.length ? 'active' : mode === 'devrules_floor_only' ? 'active' : 'missing'));
  if (!['active', 'missing', 'deprecated'].includes(status)) {
    throw new Error('ui.authority.status must be active, missing, or deprecated');
  }
  if (mode === 'project_native' && status === 'active' && !paths.length) {
    throw new Error('active project_native ui.authority requires at least one path');
  }
  if (mode === 'devrules_floor_only' && paths.length) {
    throw new Error('devrules_floor_only ui.authority cannot declare project authority paths');
  }
  const relPaths = (field) => uniqueStrings(toArray(value[field]))
    .map((item) => assertUiRelativePath(item, `ui.authority.${field}`));
  const precedence = uniqueStrings(toArray(value.precedence).map(String));
  return {
    mode,
    status,
    paths,
    scope: String(value.scope || 'all-ui-surfaces'),
    approvedAssets: relPaths('approvedAssets'),
    tokenPaths: relPaths('tokenPaths'),
    componentPaths: relPaths('componentPaths'),
    archivePaths: relPaths('archivePaths'),
    precedence: precedence.length ? precedence : [
      'active-task-hard-constraints',
      'active-project-product-and-design-authority',
      'project-components-tokens-assets-and-surface-specifications',
      'devrules-universal-ui-quality-floor',
      'framework-defaults-and-executor-preference',
    ],
  };
}

function defaultAuthorityBinding(discovery) {
  const paths = discovery.authorityCandidates.map((item) => item.path);
  return normalizeAuthorityBinding(paths.length ? {
    mode: 'project_native',
    status: 'active',
    paths,
    tokenPaths: discovery.authorityCandidates
      .filter(({ kind }) => kind === 'design_tokens' || kind === 'theme')
      .map(({ path: candidate }) => candidate),
  } : {
    mode: 'devrules_floor_only',
    status: 'active',
    paths: [],
  }, paths);
}

export async function applyUiInitPlan(repoPath, plan) {
  if (!plan.readyToApply) throw new Error('ui init is not ready to apply; resolve reported blockers first');
  const configPath = await resolveSafeRepoPath(repoPath, plan.configPath, 'ui config path');
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await writeUiJson(repoPath, plan.configPath, plan.nextConfig, 'ui config path');
  return configPath;
}
