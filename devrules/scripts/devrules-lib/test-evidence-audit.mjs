import path from 'node:path';

import {
  CORE_EVIDENCE_FIELDS,
  TEST_EVIDENCE_SCHEMA_VERSION,
  TestEvidenceManifestError,
  meaningful,
  normalizeProjectRelativePath,
  normalizeRelative,
} from './test-evidence-core.mjs';
import { classifyProjectTestAssetPath } from './test-evidence-classification.mjs';
import { captureProjectTestInventory } from './test-evidence-inventory.mjs';
import {
  classificationFor,
  loadTestEvidenceManifest,
  manifestRecordDiagnostics,
  oracleIndependence,
  publicEvidenceRecord,
  selectEvidenceRecord,
} from './test-evidence-manifest.mjs';

export {
  TEST_EVIDENCE_SCHEMA_VERSION,
  TestEvidenceManifestError,
  captureProjectTestInventory,
  classifyProjectTestAssetPath,
  loadTestEvidenceManifest,
  normalizeProjectRelativePath,
};

export class ProjectTestCompatibilityError extends Error {
  constructor(comparison) {
    const paths = [...comparison.added, ...comparison.removed, ...comparison.modified]
      .map((entry) => entry.path)
      .slice(0, 8)
      .join(', ');
    super(`project test assets changed during template apply${paths ? `: ${paths}` : ''}`);
    this.name = 'ProjectTestCompatibilityError';
    this.code = 'project-test-asset-drift';
    this.comparison = comparison;
  }
}

function issue(severity, code, message, details = {}) {
  return { severity, code, message, ...details };
}

export async function auditProjectTestEvidence(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  const inventory = options.inventory || await captureProjectTestInventory(repo, options);
  const manifest = await loadTestEvidenceManifest(repo, options);
  const changedPaths = new Set((options.changedPaths || []).map(normalizeRelative).filter(Boolean));
  const diagnostics = manifestRecordDiagnostics(manifest.tests);
  const issues = [...diagnostics.issues];
  const tests = [];
  const usedRecords = new Set();

  for (const asset of inventory.assets.filter((entry) => entry.category === 'test')) {
    const selected = selectEvidenceRecord(asset.path, diagnostics.prepared);
    if (selected.ambiguous.length > 0) {
      issues.push(issue('error', 'ambiguous-evidence-match', `multiple equally specific evidence records match ${asset.path}`, { path: asset.path }));
    }
    const prepared = selected.match;
    const record = prepared?.record || null;
    if (prepared) usedRecords.add(prepared.recordIndex);
    const classification = classificationFor(record);
    const risk = prepared?.risk || 'medium';
    const changed = changedPaths.has(asset.path);
    const missingFields = CORE_EVIDENCE_FIELDS.filter((field) => !meaningful(record?.[field]));
    const independentOracle = oracleIndependence(record);

    if (!record) {
      issues.push(issue(
        changed ? 'error' : 'warn',
        changed ? 'changed-test-missing-evidence' : 'legacy-test-unreviewed',
        `${changed ? 'changed' : 'existing'} test has no evidence contract: ${asset.path}`,
        { path: asset.path },
      ));
    } else if (missingFields.length > 0) {
      issues.push(issue(
        changed ? 'error' : 'warn',
        'partial-test-evidence',
        `test evidence is missing ${missingFields.join(', ')}: ${asset.path}`,
        { path: asset.path, missingFields },
      ));
    }
    if (record && !independentOracle) {
      issues.push(issue(
        changed ? 'error' : 'warn',
        'oracle-independence-unproven',
        `test oracle independence is not recorded: ${asset.path}`,
        { path: asset.path },
      ));
    }
    if (record && ['high', 'critical'].includes(risk) && !meaningful(record.challenge)) {
      issues.push(issue('error', 'high-risk-test-unchallenged', `high-risk test requires a challenge or fault injection: ${asset.path}`, { path: asset.path }));
    } else if (record && changed && risk === 'medium' && !meaningful(record.challenge)) {
      issues.push(issue('warn', 'changed-test-unchallenged', `changed medium-risk test has no recorded challenge: ${asset.path}`, { path: asset.path }));
    }
    if (asset.disabledMarkers.length > 0) {
      issues.push(issue(
        changed ? 'error' : 'warn',
        changed ? 'changed-test-disabled' : 'disabled-test-detected',
        `test contains disabled/focused markers (${asset.disabledMarkers.join(', ')}): ${asset.path}`,
        { path: asset.path, markers: asset.disabledMarkers },
      ));
    }
    tests.push({
      path: asset.path,
      risk,
      changed,
      classification,
      evidence: publicEvidenceRecord(record),
      missingFields,
      oracleIndependent: independentOracle,
      disabledMarkers: asset.disabledMarkers,
    });
  }

  for (const prepared of diagnostics.prepared) {
    if (!usedRecords.has(prepared.recordIndex)) {
      issues.push(issue('warn', 'stale-test-evidence', `test evidence matches no discovered test: ${prepared.pattern}`, {
        path: prepared.pattern,
        recordIndex: prepared.recordIndex,
      }));
    }
  }

  const severityRank = { error: 2, warn: 1, info: 0 };
  issues.sort((left, right) => (severityRank[right.severity] - severityRank[left.severity])
    || String(left.path || '').localeCompare(String(right.path || ''))
    || left.code.localeCompare(right.code));
  tests.sort((left, right) => left.path.localeCompare(right.path));
  const classifications = Object.fromEntries([
    'legacy-unreviewed', 'partially-qualified', 'behavior-qualified', 'challenged',
  ].map((value) => [value, tests.filter((test) => test.classification === value).length]));
  const errorCount = issues.filter((entry) => entry.severity === 'error').length;
  const warningCount = issues.filter((entry) => entry.severity === 'warn').length;

  return {
    schemaVersion: TEST_EVIDENCE_SCHEMA_VERSION,
    recordType: 'devrules-test-evidence-audit',
    generatedAt: options.generatedAt || new Date().toISOString(),
    repo,
    status: errorCount > 0 ? 'blocked' : warningCount > 0 ? 'review' : 'pass',
    inventory,
    manifest: {
      present: manifest.present,
      path: manifest.path,
      schemaVersion: manifest.schemaVersion,
      digest: manifest.digest,
      recordCount: manifest.tests.length,
    },
    tests,
    issues,
    summary: {
      ...inventory.summary,
      classifications,
      changedTestCount: tests.filter((test) => test.changed).length,
      errorCount,
      warningCount,
    },
  };
}

function comparableAsset(asset) {
  return {
    path: asset.path,
    category: asset.category,
    kind: asset.kind,
    size: asset.size,
    mode: asset.mode,
    sha256: asset.sha256,
    linkTarget: asset.linkTarget || '',
  };
}

export function compareProjectTestInventories(before, after) {
  const beforeMap = new Map((before?.assets || []).map((asset) => [asset.path, comparableAsset(asset)]));
  const afterMap = new Map((after?.assets || []).map((asset) => [asset.path, comparableAsset(asset)]));
  const added = [];
  const removed = [];
  const modified = [];
  for (const [assetPath, current] of afterMap) {
    const previous = beforeMap.get(assetPath);
    if (!previous) added.push(current);
    else if (JSON.stringify(previous) !== JSON.stringify(current)) modified.push({ path: assetPath, before: previous, after: current });
  }
  for (const [assetPath, previous] of beforeMap) {
    if (!afterMap.has(assetPath)) removed.push(previous);
  }
  const sortByPath = (left, right) => left.path.localeCompare(right.path);
  added.sort(sortByPath);
  removed.sort(sortByPath);
  modified.sort(sortByPath);
  return {
    schemaVersion: TEST_EVIDENCE_SCHEMA_VERSION,
    recordType: 'devrules-project-test-compatibility',
    status: added.length || removed.length || modified.length ? 'drift' : 'compatible',
    beforeDigest: before?.digest || null,
    afterDigest: after?.digest || null,
    added,
    removed,
    modified,
    summary: {
      beforeAssetCount: before?.assets?.length || 0,
      afterAssetCount: after?.assets?.length || 0,
      addedCount: added.length,
      removedCount: removed.length,
      modifiedCount: modified.length,
    },
  };
}

export function assertProjectTestInventoriesCompatible(before, after) {
  const comparison = compareProjectTestInventories(before, after);
  if (comparison.status !== 'compatible') throw new ProjectTestCompatibilityError(comparison);
  return comparison;
}

export function formatTestEvidenceAudit(audit) {
  const lines = [
    `TEST EVIDENCE ${audit.status.toUpperCase()} tests=${audit.summary.testCount} assets=${audit.summary.assetCount} errors=${audit.summary.errorCount} warnings=${audit.summary.warningCount}`,
    `CLASSIFICATIONS legacy-unreviewed=${audit.summary.classifications['legacy-unreviewed']} partially-qualified=${audit.summary.classifications['partially-qualified']} behavior-qualified=${audit.summary.classifications['behavior-qualified']} challenged=${audit.summary.classifications.challenged}`,
  ];
  for (const entry of audit.issues) {
    lines.push(`${entry.severity.toUpperCase()} ${entry.code}${entry.path ? ` ${entry.path}` : ''}: ${entry.message}`);
  }
  return lines.join('\n');
}
