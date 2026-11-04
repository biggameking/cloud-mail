import {
  readJsonIfExists,
  resolveRepoPath,
  stableHash,
  stableJson,
  writeJson,
} from './support.mjs';
import { runValidate } from './engine.mjs';

const RTL_LANGUAGES = new Set(['ar', 'fa', 'he', 'ur']);

export async function runI18nAudit(repoPath, config, options = {}) {
  const stage = String(options.stage || 'runtime');
  if (!['static', 'runtime'].includes(stage)) throw new Error('i18n audit --stage must be static or runtime');
  const validated = await runValidate(repoPath, config, { apply: false });
  const errors = [...validated.validation.errors];
  const warnings = [...validated.validation.warnings];
  const approved = await readReport(repoPath, config.approvedInventory);
  if (!approved) {
    errors.push({
      code: 'missing_approved_inventory',
      message: 'No approved localization inventory exists. Run scan --apply, review, validate, then approve --apply.',
    });
  } else if (approved.inventoryDigest !== validated.snapshot.inventory.inventoryDigest) {
    errors.push({
      code: 'approved_inventory_drift',
      approvedDigest: approved.inventoryDigest || '',
      currentDigest: validated.snapshot.inventory.inventoryDigest,
      message: 'Current source/resources differ from the approved localization baseline.',
    });
  }
  for (const unresolved of validated.snapshot.surfaceTree.unresolved) {
    errors.push({ ...unresolved, code: `surface_${unresolved.code}` });
  }
  for (const surface of validated.snapshot.surfaceTree.surfaces) {
    if (surface.id !== 'product.root' && surface.status !== 'complete') {
      errors.push({
        code: 'incomplete_product_surface',
        surfaceId: surface.id,
        route: surface.route,
        issueCount: surface.issues.length,
        message: `Product surface ${surface.label} is not localization-complete.`,
      });
    }
  }

  let runtimeEvidence = null;
  if (stage === 'runtime') {
    runtimeEvidence = await readReport(repoPath, config.runtimeEvidenceReport);
    errors.push(...validateRuntimeEvidence(runtimeEvidence, validated.snapshot));
  }
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    stage,
    status: errors.length ? 'fail' : 'pass',
    inventoryDigest: validated.snapshot.inventory.inventoryDigest,
    approvedDigest: approved?.inventoryDigest || '',
    runtimeEvidenceDigest: runtimeEvidence?.evidenceDigest || '',
    summary: {
      errors: errors.length,
      warnings: warnings.length,
      surfaces: validated.snapshot.surfaceTree.summary.surfaces,
      completeSurfaces: validated.snapshot.surfaceTree.summary.complete,
      runtimeObservations: runtimeEvidence?.observations?.length || 0,
    },
    errors: sortFindings(errors),
    warnings: sortFindings(warnings),
  };
  const actions = [{ action: options.apply ? 'write' : 'would_write', path: config.auditReport }];
  if (options.apply) await writeReport(repoPath, config.auditReport, report);
  return {
    ok: errors.length === 0,
    command: 'audit',
    stage,
    mode: options.apply ? 'apply' : 'dry-run',
    repo: repoPath,
    auditReportPath: config.auditReport,
    ...report,
    actions,
    exitCode: errors.length ? 2 : 0,
  };
}

export async function recordRuntimeEvidence(repoPath, config, options = {}) {
  if (!options.input) throw new Error('i18n evidence requires --input <json>');
  const inputPath = resolveRepoPath(repoPath, String(options.input), 'i18n runtime evidence input');
  const input = await readJsonIfExists(inputPath);
  if (!input) throw new Error(`Runtime evidence input not found: ${inputPath}`);
  const validated = await runValidate(repoPath, config, { apply: false });
  const observations = normalizeObservations(input.observations);
  const evidence = {
    schemaVersion: 1,
    recordedAt: new Date().toISOString(),
    inventoryDigest: validated.snapshot.inventory.inventoryDigest,
    surfaceDigest: validated.snapshot.surfaceTree.surfaceDigest,
    observations,
  };
  evidence.evidenceDigest = `sha256:${stableHash(stableJson({
    inventoryDigest: evidence.inventoryDigest,
    surfaceDigest: evidence.surfaceDigest,
    observations: evidence.observations,
  }))}`;
  const errors = validateRuntimeEvidence(evidence, validated.snapshot);
  const actions = [{ action: options.apply ? 'write' : 'would_write', path: config.runtimeEvidenceReport }];
  if (options.apply && errors.length === 0) await writeReport(repoPath, config.runtimeEvidenceReport, evidence);
  if (errors.length) actions[0] = { action: 'blocked_by_evidence_validation', path: config.runtimeEvidenceReport };
  return {
    ok: errors.length === 0,
    command: 'evidence',
    mode: options.apply ? 'apply' : 'dry-run',
    repo: repoPath,
    runtimeEvidenceReportPath: config.runtimeEvidenceReport,
    inventoryDigest: evidence.inventoryDigest,
    evidenceDigest: evidence.evidenceDigest,
    observations: observations.length,
    errors,
    actions,
    exitCode: errors.length ? 2 : 0,
  };
}

function normalizeObservations(input) {
  if (!Array.isArray(input)) throw new Error('Runtime evidence input must contain observations[]');
  return input.map((item, index) => {
    const observation = {
      platform: String(item?.platform || ''),
      locale: String(item?.locale || ''),
      checks: [...new Set((item?.checks || []).map(String))].sort(),
      surfaceIds: [...new Set((item?.surfaceIds || []).map(String))].sort(),
      command: String(item?.command || ''),
      evidence: String(item?.evidence || ''),
      result: String(item?.result || ''),
    };
    if (!observation.platform || !observation.locale || !observation.checks.length || !observation.surfaceIds.length) {
      throw new Error(`Runtime observation ${index} requires platform, locale, checks[], and surfaceIds[]`);
    }
    if (observation.result !== 'pass') throw new Error(`Runtime observation ${index} result must be pass`);
    if (!observation.command && !observation.evidence) {
      throw new Error(`Runtime observation ${index} requires a repeatable command or bounded evidence reference`);
    }
    return observation;
  }).sort((left, right) => (
    left.platform.localeCompare(right.platform)
    || left.locale.localeCompare(right.locale)
    || stableJson(left.checks).localeCompare(stableJson(right.checks))
  ));
}

function validateRuntimeEvidence(evidence, snapshot) {
  const errors = [];
  if (!evidence) return [{ code: 'missing_runtime_evidence', message: 'Full audit requires a current runtime-evidence report.' }];
  if (evidence.inventoryDigest !== snapshot.inventory.inventoryDigest) {
    errors.push({
      code: 'stale_runtime_evidence',
      evidenceDigest: evidence.inventoryDigest || '',
      currentDigest: snapshot.inventory.inventoryDigest,
      message: 'Runtime evidence is not bound to the current localization inventory.',
    });
  }
  if (evidence.surfaceDigest !== snapshot.surfaceTree.surfaceDigest) {
    errors.push({
      code: 'stale_surface_evidence',
      evidenceSurfaceDigest: evidence.surfaceDigest || '',
      currentSurfaceDigest: snapshot.surfaceTree.surfaceDigest,
      message: 'Runtime evidence is not bound to the current product surface tree.',
    });
  }
  const observations = Array.isArray(evidence.observations) ? evidence.observations : [];
  const platforms = snapshot.discovery.platforms.length ? snapshot.discovery.platforms : ['unknown'];
  const surfaces = snapshot.surfaceTree.surfaces.filter((surface) => surface.id !== 'product.root');
  const validSurfaceIds = new Set(surfaces.map((surface) => surface.id));
  for (const [index, observation] of observations.entries()) {
    const surfaceIds = Array.isArray(observation.surfaceIds) ? observation.surfaceIds : [];
    if (surfaceIds.includes('*')) {
      errors.push({
        code: 'wildcard_runtime_surface',
        observation: index,
        surfaceIds: ['*'],
        message: 'Runtime evidence must name concrete product surfaces; wildcard coverage is not accepted.',
      });
    }
    const unknownSurfaceIds = surfaceIds.filter((surfaceId) => !validSurfaceIds.has(surfaceId));
    if (unknownSurfaceIds.length) {
      errors.push({
        code: 'unknown_runtime_surface',
        observation: index,
        surfaceIds: [...new Set(unknownSurfaceIds)].sort(),
        message: 'Runtime evidence references a surface that is not in the current product-surface tree.',
      });
    }
  }
  const missingContract = surfaces.filter((surface) => typeof surface.runtimeEvidenceRequired !== 'boolean');
  if (missingContract.length) {
    errors.push({
      code: 'missing_runtime_observability_contract',
      surfaceIds: missingContract.map((surface) => surface.id).sort(),
      message: 'Every product surface must declare runtimeEvidenceRequired before runtime coverage can be audited.',
    });
  }
  const leafIds = snapshot.surfaceTree.surfaces
    .filter((surface) => (
      surface.id !== 'product.root'
      && surface.childIds.length === 0
      && surface.runtimeEvidenceRequired === true
    ))
    .map((surface) => surface.id);
  for (const platform of platforms) {
    for (const locale of snapshot.inventory.requiredLocales) {
      const matching = observations.filter((item) => item.platform === platform && item.locale === locale && item.result === 'pass');
      const checks = new Set(matching.flatMap((item) => item.checks || []));
      const covered = new Set(matching.flatMap((item) => item.surfaceIds || []));
      if (!checks.has('localized-render') || !checks.has('formatting')) {
        errors.push({ code: 'missing_runtime_locale_check', platform, locale, requiredChecks: ['localized-render', 'formatting'] });
      }
      const missing = leafIds.filter((surfaceId) => !covered.has(surfaceId));
      if (missing.length) errors.push({ code: 'missing_runtime_surface_coverage', platform, locale, surfaceIds: missing });
    }
    const platformObservations = observations.filter((item) => item.platform === platform && item.result === 'pass');
    const platformChecks = new Set(platformObservations.flatMap((item) => item.checks || []));
    for (const check of platformRequiredChecks(platform)) {
      if (!platformChecks.has(check)) errors.push({ code: 'missing_platform_interaction_check', platform, check });
    }
  }
  if (snapshot.inventory.requiredLocales.some((locale) => RTL_LANGUAGES.has(locale.split('-')[0]))) {
    if (!observations.some((item) => item.result === 'pass' && item.checks?.includes('rtl-layout'))) {
      errors.push({ code: 'missing_rtl_layout_evidence', message: 'An RTL locale is required but no rtl-layout evidence was recorded.' });
    }
  }
  return sortFindings(errors);
}

function platformRequiredChecks(platform) {
  if (platform === 'web') return ['locale-selection', 'route-preservation', 'document-language'];
  if (platform === 'apple') return ['locale-selection', 'state-restoration', 'accessibility-language', 'dynamic-type-layout'];
  if (platform === 'android') return ['locale-selection', 'state-restoration', 'accessibility-language', 'configuration-recreation'];
  if (platform === 'desktop') return ['locale-selection', 'restart-policy', 'accessibility-language'];
  if (platform === 'flutter') return ['locale-selection', 'state-restoration', 'host-resource-coverage', 'layout'];
  if (platform === 'react-native') return ['locale-selection', 'state-restoration', 'host-resource-coverage', 'accessibility-language'];
  if (platform === 'service') return ['locale-selection', 'delivery-locale'];
  return ['locale-selection'];
}

function sortFindings(findings) {
  return findings.sort((left, right) => (
    String(left.code).localeCompare(String(right.code))
    || String(left.platform || '').localeCompare(String(right.platform || ''))
    || String(left.locale || '').localeCompare(String(right.locale || ''))
    || String(left.surfaceId || '').localeCompare(String(right.surfaceId || ''))
  ));
}

async function writeReport(repoPath, relativePath, value) {
  await writeJson(resolveRepoPath(repoPath, relativePath, 'i18n report path'), value);
}

async function readReport(repoPath, relativePath) {
  return readJsonIfExists(resolveRepoPath(repoPath, relativePath, 'i18n report path'));
}
