import crypto from 'node:crypto';
import path from 'node:path';

import { resolveHostCapabilities } from '../../hooks/host-capability-registry.mjs';
import { auditPi } from './global-pi.mjs';
import {
  adoptionProjectRef,
  canonicalAdoptionRepo,
  readExternalCapabilityAuthority,
} from './external-capability-adoption-store.mjs';
import {
  devrulesRoot,
  globalSettingsSnapshot,
  packageEntries,
  packageSource,
  projectSettingsSnapshot,
} from './pi-plugin-source-contract.mjs';
import {
  STUDIED_PI_CAPABILITY_IDS,
  STUDIED_PI_PACKAGE_SOURCES,
} from './pi-studied-capabilities.mjs';

export const PI_CAPABILITY_COMPARISON_SCHEMA_VERSION = 1;
export const PI_CAPABILITY_COMPARISON_RECORD_TYPE = 'devrules-pi-capability-comparison';

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

export function piCapabilityComparisonDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}

function surface(kind, id) { return { kind, id }; }

export const STUDIED_PI_PACKAGES = deepFreeze({
  'pi-web-access': {
    ...STUDIED_PI_PACKAGE_SOURCES['pi-web-access'],
    cutoverOrder: 40,
    owner: 'devrules/web-acquisition',
    capabilities: STUDIED_PI_CAPABILITY_IDS['pi-web-access'],
    legacySurfaces: [
      surface('tool', 'web_search'), surface('tool', 'fetch_content'),
      surface('tool', 'source_check'), surface('tool', 'get_search_content'),
    ],
    devrulesSurfaces: [
      surface('tool', 'devrules_web_search'), surface('tool', 'devrules_fetch_content'),
      surface('tool', 'devrules_source_check'), surface('tool', 'devrules_get_search_content'),
    ],
    compatibilityAliases: [
      surface('tool', 'web_search'), surface('tool', 'fetch_content'),
      surface('tool', 'source_check'), surface('tool', 'get_search_content'),
    ],
    ambientLegacySurfaces: [],
    declaredExclusions: [
      'upstream-provider-matrix', 'curator-ui', 'private-upstream-protocols',
      'implicit-browser-cookie-or-hosted-fetch',
    ],
  },
  '@narumitw/pi-btw': {
    ...STUDIED_PI_PACKAGE_SOURCES['@narumitw/pi-btw'],
    cutoverOrder: 20,
    owner: 'devrules/side-inquiry',
    capabilities: STUDIED_PI_CAPABILITY_IDS['@narumitw/pi-btw'],
    legacySurfaces: [surface('command', 'btw')],
    devrulesSurfaces: [surface('command', 'devrules-side')],
    compatibilityAliases: [surface('command', 'btw')],
    ambientLegacySurfaces: [],
    declaredExclusions: ['pixel-equivalent-full-screen-ui', 'durable-side-thread-by-default'],
  },
  '@plannotator/pi-extension': {
    ...STUDIED_PI_PACKAGE_SOURCES['@plannotator/pi-extension'],
    cutoverOrder: 30,
    owner: 'devrules/review-exchange',
    capabilities: STUDIED_PI_CAPABILITY_IDS['@plannotator/pi-extension'],
    legacySurfaces: [
      surface('command', 'plannotator-plan-mode'), surface('command', 'plannotator-review'),
      surface('command', 'plannotator-annotate'), surface('command', 'plannotator-last'),
      surface('tool', 'plannotator_submit_plan'), surface('event', 'plannotator:request'),
    ],
    devrulesSurfaces: [surface('command', 'devrules-review'), surface('cli', 'devrules review')],
    compatibilityAliases: [],
    ambientLegacySurfaces: [surface('flag', '--plan')],
    declaredExclusions: [
      'browser-annotation-ui-as-core', 'universal-human-approval',
      'prompt-only-bash-safety', 'archive-browser',
    ],
  },
  '@narumitw/pi-goal': {
    ...STUDIED_PI_PACKAGE_SOURCES['@narumitw/pi-goal'],
    cutoverOrder: 10,
    owner: 'devrules/goal-kernel',
    capabilities: STUDIED_PI_CAPABILITY_IDS['@narumitw/pi-goal'],
    legacySurfaces: [
      surface('command', 'goal'), surface('tool', 'goal_complete'),
      surface('tool', 'goal_blocked'), surface('tool', 'goal_wait'),
    ],
    devrulesSurfaces: [
      surface('command', 'devrules-goal'), surface('tool', 'get_goal'),
      surface('tool', 'create_goal'), surface('tool', 'record_goal_checkpoint'),
      surface('tool', 'update_goal'), surface('tool', 'wait_goal'),
      surface('tool', 'wake_goal'), surface('tool', 'manage_goal_run'),
    ],
    compatibilityAliases: [surface('command', 'goal')],
    ambientLegacySurfaces: [],
    declaredExclusions: ['summary-only-completion', 'second-goal-state-machine'],
  },
  '@quintinshaw/pi-dynamic-workflows': {
    ...STUDIED_PI_PACKAGE_SOURCES['@quintinshaw/pi-dynamic-workflows'],
    cutoverOrder: 50,
    owner: 'devrules/governed-orchestration',
    capabilities: STUDIED_PI_CAPABILITY_IDS['@quintinshaw/pi-dynamic-workflows'],
    legacySurfaces: [
      surface('tool', 'workflow'), surface('tool', 'workflow_control'),
      surface('command', 'workflows'), surface('command', 'workflows-trigger'),
      surface('command', 'workflows-progress'), surface('command', 'workflows-models'),
      surface('command', 'ultracode'), surface('command', 'effort'),
    ],
    devrulesSurfaces: [surface('tool', 'devrules_orchestration')],
    compatibilityAliases: [],
    ambientLegacySurfaces: [surface('trigger', 'workflow'), surface('trigger', 'workflows')],
    declaredExclusions: [
      'arbitrary-javascript-vm', 'fixed-16-or-1000-limits', 'saved-code-workflows',
      'global-deep-research-review-and-quality-helpers', 'pixel-equivalent-run-navigator',
    ],
  },
});

export const STUDIED_PI_PACKAGE_NAMES = Object.freeze(Object.keys(STUDIED_PI_PACKAGES)
  .sort((left, right) => STUDIED_PI_PACKAGES[left].cutoverOrder - STUDIED_PI_PACKAGES[right].cutoverOrder));

export function studiedPiCapabilities(packageName) {
  return STUDIED_PI_PACKAGES[packageName]?.capabilities || [];
}

function parseNpmSource(value) {
  const source = String(value || '').replace(/^npm:/, '');
  const separator = source.startsWith('@')
    ? (source.lastIndexOf('@') > source.indexOf('/') ? source.lastIndexOf('@') : -1)
    : source.lastIndexOf('@');
  const name = separator > 0 ? source.slice(0, separator) : source;
  const version = separator > 0 ? source.slice(separator + 1) : null;
  if (!/^(?:@[a-z0-9._~-]+\/)?[a-z0-9._~-]+$/i.test(name)) return null;
  return {
    name,
    version,
    source: String(value),
    pinned: /^(?:v)?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version || ''),
  };
}

function observedPackages(values) {
  return values.map((entry) => parseNpmSource(packageSource(entry))).filter(Boolean);
}

function surfaceKey(value) { return `${value.kind}:${value.id}`; }

function matchingAdoption(records, packageName) {
  return records.find((record) => record?.host === 'pi' && record?.kind === 'package'
    && record?.source?.identity === `npm:${packageName}`) || null;
}

function exactReviewedSource(observed, definition) {
  return observed?.source === definition.source;
}

function capabilityRows(definition) {
  const resolved = resolveHostCapabilities('pi', definition.capabilities, { minimumEvidenceLevel: 'E3' });
  return {
    status: resolved.status,
    registryRevision: resolved.registryRevision,
    registryDigest: resolved.registryDigest,
    rows: resolved.capabilities.map((entry) => ({
      identity: entry.capability.identity,
      mode: entry.mode,
      adapter: entry.adapter,
      status: entry.conformance.status,
      evidenceLevel: entry.conformance.level,
      evidence: entry.conformance.evidence,
      limitations: entry.limitations,
    })),
    unknown: resolved.unknown,
  };
}

function semanticReceipt(receipt) {
  const value = structuredClone(receipt);
  delete value.digest;
  return value;
}

export function sealPiCapabilityComparison(receipt) {
  const value = semanticReceipt(receipt);
  value.schemaVersion = PI_CAPABILITY_COMPARISON_SCHEMA_VERSION;
  value.recordType = PI_CAPABILITY_COMPARISON_RECORD_TYPE;
  value.digest = piCapabilityComparisonDigest(value);
  return deepFreeze(value);
}

export function validatePiCapabilityComparison(receipt) {
  const issues = [];
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) return ['comparison receipt must be one object'];
  if (receipt.schemaVersion !== PI_CAPABILITY_COMPARISON_SCHEMA_VERSION
    || receipt.recordType !== PI_CAPABILITY_COMPARISON_RECORD_TYPE) issues.push('comparison receipt identity is invalid');
  if (!/^project-[0-9a-f]{16}$/.test(receipt.projectRef || '')) issues.push('comparison projectRef is invalid');
  if (!Number.isFinite(Date.parse(String(receipt.observedAt || '')))) issues.push('comparison observedAt is invalid');
  if (!Array.isArray(receipt.packages) || !receipt.packages.length) issues.push('comparison packages are missing');
  for (const row of receipt.packages || []) {
    const definition = STUDIED_PI_PACKAGES[row.packageName];
    if (!definition) issues.push(`comparison contains unknown package ${row.packageName}`);
    if (!['ready', 'blocked', 'not-installed'].includes(row.cutover?.status)) issues.push(`${row.packageName} cutover status is invalid`);
    if (!Array.isArray(row.capabilities) || row.capabilities.length !== definition?.capabilities.length) {
      issues.push(`${row.packageName} capability comparison is incomplete`);
    }
    if (row.surfaceOwnership?.conflicts?.length) issues.push(`${row.packageName} has duplicate active surface owners`);
    if (row.cutover?.eligible !== (row.cutover?.status === 'ready')) issues.push(`${row.packageName} cutover eligibility contradicts status`);
  }
  if (receipt.digest !== piCapabilityComparisonDigest(semanticReceipt(receipt))) issues.push('comparison digest is invalid');
  return issues;
}

export function buildPiCapabilityComparisonReceipt(input) {
  const selected = input.packageNames?.length ? input.packageNames : STUDIED_PI_PACKAGE_NAMES;
  const unknown = selected.filter((name) => !STUDIED_PI_PACKAGES[name]);
  if (unknown.length) throw new Error(`unknown studied Pi package: ${unknown.join(', ')}`);
  const projectObserved = observedPackages(input.projectPackages || []);
  const globalObserved = observedPackages(input.globalPackages || []);
  const adoptionRecords = input.adoptionRecords || [];
  const packages = selected.map((packageName) => {
    const definition = STUDIED_PI_PACKAGES[packageName];
    const projectPackage = projectObserved.find(({ name }) => name === packageName) || null;
    const globalPackage = globalObserved.find(({ name }) => name === packageName) || null;
    const adoption = matchingAdoption(adoptionRecords, packageName);
    const resolved = capabilityRows(definition);
    const legacyKeys = new Set(definition.legacySurfaces.map(surfaceKey));
    const conflicts = definition.devrulesSurfaces.filter((item) => legacyKeys.has(surfaceKey(item)));
    const blockers = [];
    if (projectPackage) {
      if (!exactReviewedSource(projectPackage, definition)) blockers.push('legacy-source-differs-from-reviewed-pinned-source');
      if (!projectPackage.pinned) blockers.push('legacy-source-unpinned');
      if (globalPackage) blockers.push('same-legacy-package-observed-at-user-global-scope');
      if (!input.managedAdapter?.current) blockers.push('managed-devrules-pi-adapter-not-current');
      if (resolved.status !== 'pass' || resolved.rows.some(({ status, evidenceLevel }) => status !== 'pass' || evidenceLevel !== 'E3')) {
        blockers.push('devrules-capability-below-e3');
      }
      if (conflicts.length) blockers.push('duplicate-active-surface-owner');
      if (!adoption) blockers.push('project-adoption-record-missing');
      else if (!['installed', 'observing', 'retained'].includes(adoption.lifecycle?.state)) blockers.push('project-adoption-state-not-cutover-ready');
    }
    const cutoverStatus = !projectPackage ? 'not-installed' : blockers.length ? 'blocked' : 'ready';
    return {
      packageName,
      reviewedSource: definition.source,
      sourceRevision: definition.sourceRevision,
      cutoverOrder: definition.cutoverOrder,
      observed: {
        project: projectPackage ? { source: projectPackage.source, version: projectPackage.version, pinned: projectPackage.pinned } : null,
        global: globalPackage ? { source: globalPackage.source, version: globalPackage.version, pinned: globalPackage.pinned } : null,
      },
      adoption: adoption ? {
        id: adoption.id,
        state: adoption.lifecycle?.state,
        source: adoption.source?.canonical,
      } : null,
      owner: definition.owner,
      capabilities: resolved.rows,
      capabilityStatus: resolved.status,
      surfaceOwnership: {
        legacy: definition.legacySurfaces,
        devrules: definition.devrulesSurfaces,
        compatibilityAliases: definition.compatibilityAliases.map((item) => ({
          ...item,
          state: 'disabled-during-shadow',
          enableCondition: 'post-removal-exact-unclaimed-ownership-readback',
        })),
        ambientLegacy: definition.ambientLegacySurfaces,
        conflicts,
        shadowMode: projectPackage ? 'explicit-namespaced-devrules-surface' : 'devrules-only',
      },
      declaredExclusions: definition.declaredExclusions,
      cutover: {
        status: cutoverStatus,
        eligible: cutoverStatus === 'ready',
        blockers,
        rollbackSource: projectPackage?.source || definition.source,
        operation: projectPackage ? 'remove-one-project-package' : 'none',
        globalMutationProhibited: true,
      },
    };
  });
  const source = {
    schemaVersion: PI_CAPABILITY_COMPARISON_SCHEMA_VERSION,
    recordType: PI_CAPABILITY_COMPARISON_RECORD_TYPE,
    observedAt: new Date(input.observedAt || Date.now()).toISOString(),
    projectRef: input.projectRef,
    host: 'pi',
    managedAdapter: {
      current: input.managedAdapter?.current === true,
      checksDigest: input.managedAdapter?.checksDigest || null,
      limitations: input.managedAdapter?.limitations || [],
    },
    packages,
    summary: {
      ready: packages.filter(({ cutover }) => cutover.status === 'ready').length,
      blocked: packages.filter(({ cutover }) => cutover.status === 'blocked').length,
      notInstalled: packages.filter(({ cutover }) => cutover.status === 'not-installed').length,
      duplicateOwners: packages.reduce((count, row) => count + row.surfaceOwnership.conflicts.length, 0),
    },
  };
  const sealed = sealPiCapabilityComparison(source);
  const issues = validatePiCapabilityComparison(sealed);
  if (issues.length) throw new Error(`invalid Pi capability comparison: ${issues.join('; ')}`);
  return sealed;
}

function summarizedManagedAudit(checks) {
  const values = checks.map(({ name, ok }) => ({ name, ok }));
  return {
    current: values.length > 0 && values.every(({ ok }) => ok),
    checksDigest: piCapabilityComparisonDigest(values),
    limitations: values.filter(({ ok }) => !ok).map(({ name }) => name),
  };
}

export async function comparePiCapabilitiesForRepo(options, dependencies = {}) {
  const repo = await canonicalAdoptionRepo(options.repo);
  const [project, global, authority] = await Promise.all([
    projectSettingsSnapshot(repo),
    globalSettingsSnapshot(dependencies),
    readExternalCapabilityAuthority(repo),
  ]);
  const collectionIssues = [];
  if (project.error) collectionIssues.push('project-settings-invalid');
  if (global.error) collectionIssues.push('global-settings-invalid');
  if (authority.authority === 'dual-invalid') collectionIssues.push('dual-adoption-authority');
  const records = authority.authority === 'external-capability-adoptions'
    ? authority.generic.value?.adoptions || []
    : [];
  let managedAdapter = dependencies.managedAdapter || null;
  if (!managedAdapter) {
    try {
      const checks = await (dependencies.auditPi || auditPi)(devrulesRoot(repo), path.dirname(global.path));
      managedAdapter = summarizedManagedAudit(checks);
    } catch {
      managedAdapter = { current: false, checksDigest: null, limitations: ['managed-pi-audit-unavailable'] };
    }
  }
  if (collectionIssues.length) {
    managedAdapter = {
      ...managedAdapter,
      current: false,
      limitations: [...new Set([...(managedAdapter.limitations || []), ...collectionIssues])],
    };
  }
  const receipt = buildPiCapabilityComparisonReceipt({
    projectRef: await adoptionProjectRef(repo),
    projectPackages: packageEntries(project.value),
    globalPackages: packageEntries(global.value),
    adoptionRecords: records,
    packageNames: options.packageNames,
    observedAt: dependencies.now?.() || new Date().toISOString(),
    managedAdapter,
  });
  return {
    schemaVersion: 1,
    command: 'capability adoption compare',
    status: receipt.summary.blocked ? 'blocked' : 'pass',
    repo,
    authority: authority.authority,
    receipt,
  };
}
