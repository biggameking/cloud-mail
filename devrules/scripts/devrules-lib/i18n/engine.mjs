import path from 'node:path';
import {
  I18N_TOOL_VERSION,
  normalizeRelPath,
  readJsonIfExists,
  resolveRepoPath,
  shortHash,
  stableHash,
  stableJson,
  writeJson,
} from './support.mjs';
import { discoverI18nProject } from './config.mjs';
import {
  diffInventories,
  groupBy,
  summarizeDiff,
  translationJob,
} from './planning.mjs';
import {
  implementationForReference,
  implementationForUnit,
} from './implementation-plan.mjs';
import {
  buildInventoryModules,
  resourceCapacitySummary,
} from './inventory-modules.mjs';
import { scanResources } from './resources.mjs';
import { scanSource } from './source-scan.mjs';
import { buildProductSurfaceTree, surfaceTreeDigest } from './surface-tree.mjs';
import { mergeDuplicateUnits, publicUnitSummary } from './text.mjs';
import { validateSnapshot } from './validation.mjs';

export async function createI18nSnapshot(repoPath, config) {
  const [resources, source, discovery] = await Promise.all([
    scanResources(repoPath, config),
    scanSource(repoPath, config),
    discoverI18nProject(repoPath),
  ]);
  if (config.platforms.length) discovery.platforms = config.platforms;
  if (config.frameworks.length) discovery.frameworks = config.frameworks;
  const requiredLocales = [...new Set([config.sourceLocale, ...config.requiredLocales].filter(Boolean))].sort();
  const units = mergeDuplicateUnits([...resources.units, ...source.units]).sort(compareUnits);
  const modules = buildInventoryModules(units, resources);
  const resourceCapacity = resourceCapacitySummary(resources, config.maxKeysPerResourceFile);
  const digestPayload = {
    sourceLocale: config.sourceLocale,
    requiredLocales,
    units: units.map(digestUnit),
    records: resources.records.map(digestRecord).sort(compareJson),
    keyReferences: source.keyReferences,
    scanIssues: [...resources.issues, ...source.issues],
    modules,
    resourceCapacity,
  };
  const inventory = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    toolVersion: I18N_TOOL_VERSION,
    repoName: path.basename(repoPath),
    sourceLocale: config.sourceLocale,
    requiredLocales,
    inventoryDigest: `sha256:${stableHash(stableJson(digestPayload))}`,
    configDigest: `sha256:${stableHash(stableJson(configDigestInput(config)))}`,
    config: {
      sourceGlobs: source.sourcePatterns,
      resourceFiles: config.resourcePatterns,
      excludeGlobs: config.excludePatterns,
      localizationCalls: config.localizationCalls,
    },
    summary: {
      units: units.length,
      resourceUnits: units.filter((unit) => unit.origin === 'resource').length,
      sourceScanUnits: units.filter((unit) => unit.origin === 'source_scan').length,
      riskyUnits: units.filter((unit) => unit.risk !== 'normal').length,
      resourceFiles: resources.summary.files,
      sourceFiles: source.files.length,
      keyReferences: source.keyReferences.length,
      scanIssues: resources.issues.length + source.issues.length,
      modules: modules.length,
      resourceFilesOverCapacity: resourceCapacity.filesOverCapacity,
    },
    units,
    modules,
    resourceCapacity,
    keyReferences: source.keyReferences,
  };
  const surfaceTree = buildProductSurfaceTree({ repoPath, source, resources, inventory, config, discovery });
  surfaceTree.inventoryDigest = inventory.inventoryDigest;
  surfaceTree.surfaceDigest = surfaceTreeDigest(surfaceTree);
  return { resources, source, discovery, inventory, surfaceTree };
}

export async function runScan(repoPath, config, options = {}) {
  const snapshot = await createI18nSnapshot(repoPath, config);
  const actions = [];
  if (options.apply) {
    await writeReport(repoPath, config.generatedInventory, snapshot.inventory);
    await writeReport(repoPath, config.surfaceTree, snapshot.surfaceTree);
    actions.push(
      { action: 'write', path: config.generatedInventory },
      { action: 'write', path: config.surfaceTree },
    );
  } else {
    actions.push(
      { action: 'would_write', path: config.generatedInventory },
      { action: 'would_write', path: config.surfaceTree },
    );
  }
  return {
    result: {
      ok: snapshot.resources.issues.length + snapshot.source.issues.length === 0,
      command: 'scan',
      mode: options.apply ? 'apply' : 'dry-run',
      repo: repoPath,
      toolVersion: I18N_TOOL_VERSION,
      inventoryPath: config.generatedInventory,
      surfaceTreePath: config.surfaceTree,
      inventoryDigest: snapshot.inventory.inventoryDigest,
      sourceLocale: snapshot.inventory.sourceLocale,
      requiredLocales: snapshot.inventory.requiredLocales,
      units: {
        total: snapshot.inventory.summary.units,
        fromResources: snapshot.inventory.summary.resourceUnits,
        fromSourceScan: snapshot.inventory.summary.sourceScanUnits,
        risky: snapshot.inventory.summary.riskyUnits,
      },
      files: {
        sourcePatterns: snapshot.source.sourcePatterns,
        resourcePatterns: config.resourcePatterns,
        sourceScanned: snapshot.source.files.length,
        resourceScanned: snapshot.resources.files.length,
        truncated: [...snapshot.source.issues, ...snapshot.resources.issues]
          .filter((issue) => issue.code.includes('too_large') || issue.code.includes('limit')).length,
      },
      resources: snapshot.resources.summary,
      surfaceTree: snapshot.surfaceTree.summary,
      issues: [...snapshot.resources.issues, ...snapshot.source.issues],
      samples: snapshot.inventory.units.slice(0, 8).map(publicUnitSummary),
      actions,
    },
    snapshot,
  };
}

export async function runDiff(repoPath, config, options = {}) {
  const snapshot = await createI18nSnapshot(repoPath, config);
  const approved = await readReport(repoPath, config.approvedInventory);
  const diff = diffInventories(snapshot.inventory, approved);
  const report = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    toolVersion: I18N_TOOL_VERSION,
    inventoryDigest: snapshot.inventory.inventoryDigest,
    approvedDigest: approved?.inventoryDigest || '',
    sourceLocale: snapshot.inventory.sourceLocale,
    requiredLocales: snapshot.inventory.requiredLocales,
    paths: { generatedInventory: config.generatedInventory, approvedInventory: config.approvedInventory },
    ...diff,
  };
  const actions = [{ action: options.apply ? 'write' : 'would_write', path: config.diffReport }];
  if (options.apply) await writeReport(repoPath, config.diffReport, report);
  return {
    result: {
      ok: true,
      command: 'diff',
      mode: options.apply ? 'apply' : 'dry-run',
      repo: repoPath,
      reportPath: config.diffReport,
      summary: summarizeDiff(diff),
      baseline: approved ? 'approved_inventory' : 'missing_approved_inventory',
      inventoryDigest: snapshot.inventory.inventoryDigest,
      samples: {
        added: diff.added.slice(0, 5).map(publicUnitSummary),
        changed: diff.changed.slice(0, 5).map((item) => ({ id: item.id, sourcePath: item.current.sourcePath })),
        removed: diff.removed.slice(0, 5).map(publicUnitSummary),
      },
      actions,
    },
    snapshot,
    diff,
  };
}

export async function runPlan(repoPath, config, options = {}) {
  const { snapshot, diff } = await runDiff(repoPath, config, { apply: false });
  const targetLocales = snapshot.inventory.requiredLocales.filter((locale) => locale !== snapshot.inventory.sourceLocale);
  const reasons = new Map();
  for (const unit of diff.added) reasons.set(unit.id, 'added');
  for (const item of diff.changed) reasons.set(item.current.id, 'changed');
  for (const unit of snapshot.inventory.units.filter((item) => item.origin === 'source_scan')) {
    if (!reasons.has(unit.id)) reasons.set(unit.id, 'hardcoded_source');
  }
  const recordsByKey = groupBy(snapshot.resources.records, (record) => record.key);
  for (const unit of snapshot.inventory.units.filter((item) => item.origin === 'resource')) {
    const records = recordsByKey.get(unit.id) || [];
    if (targetLocales.some((locale) => !records.some((record) => record.locale === locale && record.value.trim()))) {
      if (!reasons.has(unit.id)) reasons.set(unit.id, 'missing_locale');
    }
  }
  const units = new Map(snapshot.inventory.units.map((unit) => [unit.id, unit]));
  const jobs = [];
  for (const [unitId, reason] of reasons) {
    const unit = units.get(unitId);
    if (!unit) continue;
    for (const targetLocale of targetLocales) {
      jobs.push(translationJob(
        unit,
        targetLocale,
        reason,
        snapshot.inventory.sourceLocale,
        config,
        implementationForUnit(unit, targetLocale, snapshot.inventory.sourceLocale, snapshot.resources),
      ));
    }
  }
  const resourceKeys = new Set(snapshot.resources.records.map((record) => record.key));
  for (const reference of snapshot.source.keyReferences) {
    if (resourceKeys.has(reference.key)) continue;
    for (const targetLocale of targetLocales) {
      const implementation = implementationForReference(
        reference,
        targetLocale,
        snapshot.inventory.sourceLocale,
        snapshot.resources,
      );
      jobs.push({
        jobId: `i18n-${shortHash(`${reference.key}\0${targetLocale}\0missing_resource_key`)}`,
        sourceUnitId: reference.key,
        sourceFingerprint: '',
        sourceLocale: snapshot.inventory.sourceLocale,
        targetLocale,
        reason: 'missing_resource_key',
        namespace: reference.key.split('.').slice(0, -1).join('.') || 'root',
        surfaceId: reference.surfaceId,
        sourcePath: reference.sourcePath,
        text: '',
        risk: 'normal',
        placeholders: [],
        richTextTags: [],
        pluralCategories: [],
        links: [],
        ...implementation,
        requiresSourceImplementation: true,
        requiresHumanReview: false,
      });
    }
  }
  const uniqueJobs = [...new Map(jobs.map((job) => [job.jobId, job])).values()];
  uniqueJobs.sort((left, right) => (
    left.targetLocale.localeCompare(right.targetLocale)
    || left.namespace.localeCompare(right.namespace)
    || left.sourceUnitId.localeCompare(right.sourceUnitId)
  ));
  const plan = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    toolVersion: I18N_TOOL_VERSION,
    inventoryDigest: snapshot.inventory.inventoryDigest,
    sourceLocale: snapshot.inventory.sourceLocale,
    targetLocales,
    baseline: diff.baseline,
    summary: {
      jobs: uniqueJobs.length,
      addedUnits: diff.added.length,
      changedUnits: diff.changed.length,
      reviewRequired: uniqueJobs.filter((job) => job.requiresHumanReview).length,
      implementationRequired: uniqueJobs.filter((job) => job.requiresSourceImplementation).length,
      resourceDecisionRequired: uniqueJobs.filter((job) => job.requiresResourceDecision).length,
    },
    jobs: uniqueJobs,
  };
  const actions = [{ action: options.apply ? 'write' : 'would_write', path: config.jobPlan }];
  if (options.apply) await writeReport(repoPath, config.jobPlan, plan);
  return {
    result: {
      ok: true,
      command: 'plan',
      mode: options.apply ? 'apply' : 'dry-run',
      repo: repoPath,
      jobPlanPath: config.jobPlan,
      inventoryDigest: snapshot.inventory.inventoryDigest,
      sourceLocale: snapshot.inventory.sourceLocale,
      targetLocales,
      jobs: plan.summary,
      samples: uniqueJobs.slice(0, 8),
      actions,
    },
    snapshot,
    plan,
  };
}

export async function runValidate(repoPath, config, options = {}) {
  const snapshot = await createI18nSnapshot(repoPath, config);
  const validation = validateSnapshot(snapshot, config);
  const report = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    toolVersion: I18N_TOOL_VERSION,
    inventoryDigest: snapshot.inventory.inventoryDigest,
    sourceLocale: snapshot.inventory.sourceLocale,
    requiredLocales: snapshot.inventory.requiredLocales,
    inventory: snapshot.inventory.summary,
    resources: snapshot.resources.summary,
    surfaces: snapshot.surfaceTree.summary,
    ...validation,
  };
  const actions = [{ action: options.apply ? 'write' : 'would_write', path: config.validationReport }];
  if (options.apply) await writeReport(repoPath, config.validationReport, report);
  return {
    result: {
      ok: validation.errors.length === 0,
      command: 'validate',
      mode: options.apply ? 'apply' : 'dry-run',
      repo: repoPath,
      validationReportPath: config.validationReport,
      inventoryDigest: snapshot.inventory.inventoryDigest,
      sourceLocale: snapshot.inventory.sourceLocale,
      requiredLocales: snapshot.inventory.requiredLocales,
      errors: validation.errors,
      warnings: validation.warnings,
      summary: validation.summary,
      actions,
      exitCode: validation.errors.length ? 2 : 0,
    },
    snapshot,
    validation,
  };
}

export async function runApprove(repoPath, config, options = {}) {
  const generated = await readReport(repoPath, config.generatedInventory);
  if (!generated) throw new Error(`Generated inventory not found: ${config.generatedInventory}. Run i18n scan --apply first.`);
  const validated = await runValidate(repoPath, config, { apply: false });
  const errors = [...validated.validation.errors];
  if (generated.inventoryDigest !== validated.snapshot.inventory.inventoryDigest) {
    errors.unshift({
      code: 'stale_generated_inventory',
      generatedDigest: generated.inventoryDigest || '',
      currentDigest: validated.snapshot.inventory.inventoryDigest,
      message: 'Generated inventory is stale. Run i18n scan --apply against the current source before approval.',
    });
  }
  if (errors.length) {
    return {
      result: {
        ok: false,
        command: 'approve',
        mode: options.apply ? 'apply' : 'dry-run',
        repo: repoPath,
        errors,
        warnings: validated.validation.warnings,
        actions: [{ action: 'blocked_by_validate_or_freshness', path: config.approvedInventory }],
        exitCode: 2,
      },
      snapshot: validated.snapshot,
    };
  }
  const approved = {
    ...validated.snapshot.inventory,
    approvedAt: new Date().toISOString(),
    approvalSource: config.generatedInventory,
  };
  const actions = [{ action: options.apply ? 'write' : 'would_write', path: config.approvedInventory }];
  if (options.apply) await writeReport(repoPath, config.approvedInventory, approved);
  return {
    result: {
      ok: true,
      command: 'approve',
      mode: options.apply ? 'apply' : 'dry-run',
      repo: repoPath,
      inventoryDigest: approved.inventoryDigest,
      source: config.generatedInventory,
      approvedInventoryPath: config.approvedInventory,
      units: approved.units.length,
      actions,
    },
    snapshot: validated.snapshot,
  };
}

function configDigestInput(config) {
  const keys = [
    'sourceLocale', 'requiredLocales', 'sourceRoots', 'sourceGlobs', 'resourcePatterns',
    'excludePatterns', 'sourceExtensions', 'localizationCalls', 'maxKeysPerResourceFile', 'strict',
    'platforms', 'frameworks', 'surfaceOverrides',
  ];
  return Object.fromEntries(keys.map((key) => [key, config[key]]));
}

function digestUnit(unit) {
  return { id: unit.id, fingerprint: unit.fingerprint, sourcePath: unit.sourcePath, surfaceId: unit.surfaceId };
}

function digestRecord(record) {
  return {
    family: record.family,
    key: record.key,
    locale: record.locale,
    value: record.value,
    sourcePath: record.sourcePath,
  };
}

function compareUnits(left, right) {
  return left.namespace.localeCompare(right.namespace) || left.id.localeCompare(right.id);
}

function compareJson(left, right) {
  return stableJson(left).localeCompare(stableJson(right));
}

async function writeReport(repoPath, relativePath, value) {
  await writeJson(resolveRepoPath(repoPath, relativePath, 'i18n report path'), value);
}

async function readReport(repoPath, relativePath) {
  return readJsonIfExists(resolveRepoPath(repoPath, relativePath, 'i18n report path'));
}

export function relativeConfigPath(repoPath, config) {
  return normalizeRelPath(path.relative(repoPath, config.configPath));
}
