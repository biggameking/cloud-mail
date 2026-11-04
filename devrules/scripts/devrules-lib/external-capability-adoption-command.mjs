import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { hostCapabilityRegistry } from '../../hooks/host-capability-registry.mjs';
import {
  EXTERNAL_CAPABILITY_KINDS,
  validateExternalCapabilityRegistry,
} from './external-capability-adoption-contract.mjs';
import { buildExternalCapabilityAdoptionRecord } from './external-capability-adoption-record.mjs';
import {
  applyExternalCapabilityMutation,
  adoptionProjectRef,
  canonicalAdoptionRepo,
  migrateLegacyPiManifest,
  planExternalCapabilityMutation,
  readExternalCapabilityAuthority,
} from './external-capability-adoption-store.mjs';
import {
  normalizeExternalCapabilityAggregateReview,
  normalizeExternalCapabilityReviewedCase,
  readExternalCapabilityBehaviorAggregate,
  recordExternalCapabilityBehaviorEvent,
  reviewedAggregateSnapshot,
} from './external-capability-observations.mjs';
import { comparePiCapabilitiesForRepo } from './pi-capability-cutover.mjs';
import { executePiCapabilityCutover } from './pi-capability-cutover-transaction.mjs';
import { externalCapabilityAdoptionHelp } from './external-capability-adoption-help.mjs';
import { matchExternalAdoptionToModules } from './modules/adoption.mjs';
import { compileModuleCatalog } from './modules/catalog.mjs';

export { externalCapabilityAdoptionHelp } from './external-capability-adoption-help.mjs';

const ACTIONS = new Set(['plan', 'inventory', 'audit', 'compare', 'cutover', 'observe', 'review', 'migrate', 'help']);
const DEFAULT_TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function optionValue(tokens, index, option) {
  const value = tokens[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${option} requires a value`);
  return value;
}

export function parseExternalCapabilityAdoptionArgs(argv) {
  const tokens = [...argv];
  const action = tokens[0] && !tokens[0].startsWith('--') ? tokens.shift() : 'help';
  const options = {
    action,
    repo: path.resolve(process.cwd()),
    host: '',
    kind: '',
    source: '',
    capabilities: [],
    packageNames: [],
    expectedComparisonDigest: '',
    expectedUseCases: [],
    reason: '',
    decisionActor: 'project-requester',
    id: '',
    input: '',
    dataRoot: '',
    apply: false,
    json: false,
  };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (['--repo', '--host', '--kind', '--source', '--reason', '--decision-actor', '--id', '--input', '--data-root', '--expected-comparison-digest'].includes(token)) {
      const key = {
        '--repo': 'repo', '--host': 'host', '--kind': 'kind', '--source': 'source', '--reason': 'reason',
        '--decision-actor': 'decisionActor', '--id': 'id', '--input': 'input', '--data-root': 'dataRoot',
        '--expected-comparison-digest': 'expectedComparisonDigest',
      }[token];
      options[key] = optionValue(tokens, index, token);
      index += 1;
    } else if (token === '--capability') {
      options.capabilities.push(optionValue(tokens, index, token));
      index += 1;
    } else if (token === '--package') {
      options.packageNames.push(optionValue(tokens, index, token));
      index += 1;
    } else if (token === '--expected-use-case') {
      options.expectedUseCases.push(optionValue(tokens, index, token));
      index += 1;
    } else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else throw new Error(`unknown capability adoption option: ${token}`);
  }
  if (!ACTIONS.has(options.action)) throw new Error(`unknown capability adoption action: ${options.action}`);
  options.repo = path.resolve(options.repo);
  if (options.kind && !EXTERNAL_CAPABILITY_KINDS.includes(options.kind)) {
    throw new Error(`--kind must be ${EXTERNAL_CAPABILITY_KINDS.join('|')}`);
  }
  return options;
}

async function inputJson(filePath) {
  const target = path.resolve(String(filePath || ''));
  if (!filePath) throw new Error('observe requires --input <json>');
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('observation input must be a regular non-symlink file');
  if (stat.size > 64 * 1024) throw new Error('observation input exceeds 64 KiB');
  return JSON.parse(await fs.readFile(target, 'utf8'));
}

function unknownInspection() {
  return {
    provenance: { status: 'unknown', publisher: null, repository: null },
    version: null,
    integrity: null,
    manifestDigest: null,
    license: null,
    resources: {},
  };
}

async function inspectPlanSource(options, repo, dependencies) {
  if (options.host !== 'pi' || (options.kind && options.kind !== 'package')) {
    return { inspection: unknownInspection(), piParsed: null };
  }
  const { inspectSource, parseSource } = await import('./pi-plugin-source-contract.mjs');
  const piParsed = parseSource(options.source, repo);
  piParsed.repo = repo;
  return { piParsed, inspection: await inspectSource(piParsed, dependencies) };
}

async function adoptionPlan(options, dependencies) {
  if (!options.host) throw new Error('plan requires --host <host>');
  if (!options.source) throw new Error('plan requires --source <source>');
  const repo = await canonicalAdoptionRepo(options.repo);
  const projectRef = await adoptionProjectRef(repo);
  const kind = options.kind || (options.host === 'pi' ? 'package' : 'agent-plugin');
  const inspected = await inspectPlanSource({ ...options, kind }, repo, dependencies);
  const built = buildExternalCapabilityAdoptionRecord({
    repo,
    projectRef,
    host: options.host,
    kind,
    source: options.source,
    capabilities: options.capabilities,
    expectedUseCases: options.expectedUseCases,
    reason: options.reason,
    decisionActor: options.decisionActor,
    installer: options.host === 'pi' && kind === 'package' ? 'devrules:pi-plugin' : `adapter:${options.host}`,
    lifecycleState: 'proposed',
    structuralStatus: 'planned',
    now: dependencies.now?.() || new Date().toISOString(),
    ...inspected,
  });
  const mutation = built.status === 'blocked'
    ? null
    : await planExternalCapabilityMutation(repo, {
        operation: 'upsert',
        record: built.record,
        now: built.record.lifecycle.updatedAt,
      });
  const blockers = [...built.blockers, ...(mutation?.blockers || [])];
  return {
    schemaVersion: 1,
    command: 'capability adoption plan',
    status: blockers.length ? 'blocked' : 'planned',
    repo,
    host: options.host,
    kind,
    source: built.record.source,
    record: built.record,
    registryDelta: mutation && {
      authorityPath: mutation.authorityPath,
      authorityBefore: mutation.authorityBefore,
      authorityAfter: mutation.authorityAfter,
      migration: mutation.migration,
      beforeDigest: mutation.beforeDigest,
      afterDigest: mutation.afterDigest,
      recordDelta: mutation.recordDelta,
    },
    review: { warnings: built.warnings, blockers },
  };
}

async function inventory(options) {
  const authority = await readExternalCapabilityAuthority(options.repo);
  const migration = await migrateLegacyPiManifest(authority);
  const registry = authority.authority === 'external-capability-adoptions'
    ? authority.generic.value
    : authority.authority === 'pi-plugin-manifest-compat'
      ? migration.registry || null
      : null;
  const issues = authority.authority === 'external-capability-adoptions'
    ? validateExternalCapabilityRegistry(registry)
    : migration.blockers?.map(({ message }) => message) || [];
  return {
    schemaVersion: 1,
    command: 'capability adoption inventory',
    status: authority.authority === 'dual-invalid' || issues.length ? 'blocked' : 'pass',
    repo: authority.paths.repo,
    authority: authority.authority,
    authorityPath: authority.authority === 'external-capability-adoptions'
      ? authority.generic.path
      : authority.authority === 'pi-plugin-manifest-compat'
        ? authority.legacy.path
        : null,
    migrationRequired: authority.authority === 'pi-plugin-manifest-compat',
    registryDigest: registry?.digest || null,
    records: registry?.adoptions || [],
    issues,
  };
}

function capabilityFindings(registry) {
  const definitions = hostCapabilityRegistry().capabilities;
  const findings = [];
  for (const record of registry?.adoptions || []) {
    for (const capability of record.capabilities) {
      const definition = definitions[capability.id];
      if (!definition || definition.version !== capability.version) {
        findings.push({
          code: 'unknown-capability-mapping',
          severity: 'error',
          adoptionId: record.id,
          capability: `${capability.id}@${capability.version}`,
        });
      }
    }
    if (!record.source.pinned && record.source.type !== 'local') {
      findings.push({ code: 'unpinned-source', severity: 'warning', adoptionId: record.id, source: record.source.canonical });
    }
  }
  return findings;
}

async function adoptionAudit(options, dependencies) {
  const authority = await readExternalCapabilityAuthority(options.repo);
  const findings = [];
  let registry = null;
  if (authority.authority === 'dual-invalid') findings.push({ code: 'dual-adoption-authority', severity: 'error' });
  if (authority.generic.error) findings.push({ code: 'adoption-registry-invalid-json', severity: 'error', detail: authority.generic.error });
  if (authority.legacy.error) findings.push({ code: 'legacy-manifest-invalid-json', severity: 'error', detail: authority.legacy.error });
  if (authority.authority === 'external-capability-adoptions' && !authority.generic.error) {
    registry = authority.generic.value;
    findings.push(...validateExternalCapabilityRegistry(registry).map((detail) => ({
      code: 'adoption-registry-invalid', severity: 'error', detail,
    })));
    findings.push(...capabilityFindings(registry));
    const observedProjectRef = await adoptionProjectRef(authority.paths.repo);
    if (registry.projectRef !== observedProjectRef) {
      findings.push({
        code: 'project-identity-mismatch',
        severity: 'error',
        expectedProjectRef: observedProjectRef,
        observedProjectRef: registry.projectRef,
      });
    }
  } else if (authority.authority === 'pi-plugin-manifest-compat') {
    const migration = await migrateLegacyPiManifest(authority);
    if (migration.status === 'blocked') {
      findings.push(...migration.blockers.map((item) => ({ ...item, severity: 'error' })));
    } else {
      registry = migration.registry;
      findings.push({ code: 'legacy-migration-required', severity: 'warning' });
    }
  }
  let pi = null;
  const hasPiSettings = await fs.access(path.join(authority.paths.repo, '.pi', 'settings.json')).then(() => true).catch(() => false);
  const hasPiRecords = registry?.adoptions?.some(({ host, kind }) => host === 'pi' && kind === 'package');
  if (hasPiSettings || hasPiRecords || authority.authority === 'pi-plugin-manifest-compat') {
    const { auditPlugins } = await import('./pi-plugin-audit.mjs');
    pi = await auditPlugins({ repo: authority.paths.repo }, dependencies);
    findings.push(...pi.findings.map((item) => ({ ...item, surface: 'pi-package' })));
  }
  const errors = findings.filter(({ severity }) => severity === 'error').length;
  const warnings = findings.filter(({ severity }) => severity === 'warning').length;
  return {
    schemaVersion: 1,
    command: 'capability adoption audit',
    status: errors ? 'fail' : warnings ? 'degraded' : 'pass',
    repo: authority.paths.repo,
    authority: authority.authority,
    registryDigest: registry?.digest || null,
    findings,
    structural: { pi },
    summary: { records: registry?.adoptions?.length || 0, errors, warnings },
  };
}

async function currentRecord(options) {
  if (!/^adoption-[a-f0-9]{16}$/.test(options.id)) throw new Error('command requires --id <adoption-id>');
  const authority = await readExternalCapabilityAuthority(options.repo);
  if (authority.authority !== 'external-capability-adoptions') {
    throw new Error('reviewed observations require the generic registry; run capability adoption migrate first');
  }
  const issues = validateExternalCapabilityRegistry(authority.generic.value);
  if (issues.length) throw new Error(`adoption registry is invalid: ${issues[0]}`);
  const record = authority.generic.value.adoptions.find(({ id }) => id === options.id);
  if (!record) throw new Error(`adoption record not found: ${options.id}`);
  return { authority, record };
}

function localObservationOptions(options, dependencies) {
  return {
    apply: options.apply,
    dataRoot: options.dataRoot || dependencies.dataRoot,
    homeDir: dependencies.homeDir,
  };
}

async function mutationResult(plan, options) {
  if (!options.apply) return { status: plan.status, applied: false, registryDelta: plan };
  return applyExternalCapabilityMutation(plan);
}

async function observe(options, dependencies) {
  const input = await inputJson(options.input);
  const { record } = await currentRecord(options);
  const localOptions = localObservationOptions(options, dependencies);
  if (input.kind === 'behavioral-event') {
    if (input.resourceId !== 'unknown' && !record.resources.some(({ id }) => id === input.resourceId)) {
      throw new Error('resourceId is not declared by this adoption; use unknown instead of guessing attribution');
    }
    const result = await recordExternalCapabilityBehaviorEvent(record.projectRef, record.id, input, localOptions);
    return { schemaVersion: 1, command: 'capability adoption observe', storage: 'device-local-aggregate', ...result };
  }
  const now = dependencies.now?.() || new Date().toISOString();
  const next = structuredClone(record);
  if (input.kind === 'reviewed-case') {
    const reviewed = normalizeExternalCapabilityReviewedCase(input);
    const stored = {
      caseId: reviewed.caseId,
      observedAt: reviewed.observedAt,
      outcome: reviewed.outcome,
      summary: reviewed.summary,
      evidenceRef: reviewed.evidenceRef,
      acceptedAt: reviewed.acceptedAt,
      acceptedBy: reviewed.acceptedBy,
    };
    const index = next.observation.reviewedCases.findIndex(({ caseId }) => caseId === reviewed.caseId);
    if (index >= 0) next.observation.reviewedCases[index] = stored;
    else next.observation.reviewedCases.push(stored);
    next.observation.failures = [...new Set([...next.observation.failures, ...reviewed.failures])].sort();
    next.observation.limitations = [...new Set([...next.observation.limitations, ...reviewed.limitations])].sort();
    next.observation.lastObservedAt = reviewed.observedAt;
  } else if (input.kind === 'reviewed-aggregate') {
    normalizeExternalCapabilityAggregateReview(input);
    const local = await readExternalCapabilityBehaviorAggregate(record.projectRef, record.id, localOptions);
    if (process.platform !== 'win32' && local.privateStateMode !== null && local.privateStateMode !== 0o600) {
      throw new Error('local behavior aggregate is not owner-only (0600)');
    }
    next.observation.aggregate = reviewedAggregateSnapshot(local.aggregate, input);
    next.observation.lastObservedAt = next.observation.aggregate.windowEnd;
  } else {
    throw new Error('observation kind must be behavioral-event, reviewed-case, or reviewed-aggregate');
  }
  if (next.lifecycle.state === 'installed') next.lifecycle.state = 'observing';
  next.lifecycle.updatedAt = now;
  const plan = await planExternalCapabilityMutation(options.repo, { operation: 'upsert', record: next, now });
  const applied = await mutationResult(plan, options);
  return {
    schemaVersion: 1,
    command: 'capability adoption observe',
    status: applied.status,
    applied: applied.applied,
    storage: 'project-reviewed-registry',
    adoptionId: record.id,
    registryDelta: applied,
  };
}

function candidateId(record) {
  const evidence = {
    adoptionId: record.id,
    cases: record.observation.reviewedCases.map(({ caseId, evidenceRef, outcome }) => ({ caseId, evidenceRef, outcome })),
    aggregate: record.observation.aggregate,
    disposition: record.evolution.disposition,
  };
  return `candidate-${crypto.createHash('sha256').update(JSON.stringify(evidence)).digest('hex').slice(0, 20)}`;
}

async function review(options, dependencies) {
  const { record } = await currentRecord(options);
  const moduleCatalog = dependencies.moduleCatalog
    || await compileModuleCatalog(dependencies.templateRoot || process.env.DEVRULES_TEMPLATE_ROOT || DEFAULT_TEMPLATE_ROOT);
  const moduleBridge = matchExternalAdoptionToModules(moduleCatalog, record);
  const local = await readExternalCapabilityBehaviorAggregate(
    record.projectRef,
    record.id,
    localObservationOptions({ ...options, apply: false }, dependencies),
  );
  const evidenceCount = record.observation.reviewedCases.length + (record.observation.aggregate ? 1 : 0);
  return {
    schemaVersion: 1,
    command: 'capability adoption review',
    status: evidenceCount ? 'candidate' : 'insufficient-reviewed-evidence',
    adoptionId: record.id,
    lifecycle: record.lifecycle,
    capabilities: record.capabilities,
    structuralStatus: record.observation.structuralStatus,
    moduleBridge,
    reviewedEvidence: {
      cases: record.observation.reviewedCases,
      acceptedAggregate: record.observation.aggregate,
      localAggregate: local.aggregate,
      localAggregateIsAuthority: false,
    },
    evolutionCandidate: {
      candidateId: candidateId(record),
      status: 'candidate-only',
      disposition: record.evolution.disposition,
      existingOwner: record.evolution.existingOwner,
      promotionAuthorized: false,
      nextLane: 'devrules evolution collect + workflows/devrules-evolution-review.md',
    },
  };
}

async function migrate(options, dependencies) {
  const now = dependencies.now?.() || new Date().toISOString();
  let migrationMappings = [];
  if (options.input) {
    const value = await inputJson(options.input);
    const allowed = new Set(['schemaVersion', 'mappings']);
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).some((key) => !allowed.has(key))
      || value.schemaVersion !== 1 || !Array.isArray(value.mappings)) {
      throw new Error('migration input must contain only schemaVersion 1 and a mappings array');
    }
    migrationMappings = value.mappings;
  }
  const plan = await planExternalCapabilityMutation(options.repo, {
    operation: 'migrate',
    now,
    migrationMappings,
  });
  const result = options.apply ? await applyExternalCapabilityMutation(plan) : null;
  return {
    schemaVersion: 1,
    command: 'capability adoption migrate',
    status: result?.status || plan.status,
    applied: result?.applied || false,
    plan,
    readback: result,
  };
}

function render(result) {
  if (result.command === 'capability adoption inventory') {
    return `External capability adoptions: ${result.status} (${result.records.length} record(s), authority=${result.authority})`;
  }
  if (result.command === 'capability adoption audit') {
    return `External capability adoption audit: ${result.status} (${result.summary.errors} error(s), ${result.summary.warnings} warning(s))`;
  }
  return `${result.command}: ${result.status}`;
}

export async function runExternalCapabilityAdoptionCli(argv, io = {}, dependencies = {}) {
  const out = (text) => io.stdout?.(text);
  const err = (text) => io.stderr?.(text);
  try {
    const options = parseExternalCapabilityAdoptionArgs(argv);
    if (options.action === 'help') {
      out(externalCapabilityAdoptionHelp());
      return { exitCode: 0 };
    }
    const handlers = {
      plan: adoptionPlan,
      inventory,
      audit: adoptionAudit,
      compare: comparePiCapabilitiesForRepo,
      cutover: async (input, injected) => {
        if (input.packageNames.length !== 1) throw new Error('cutover requires exactly one --package');
        return executePiCapabilityCutover({
          ...input,
          packageName: input.packageNames[0],
        }, { ...injected, dataRoot: input.dataRoot || injected.dataRoot });
      },
      observe,
      review,
      migrate,
    };
    const result = await handlers[options.action](options, dependencies);
    out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
    return { exitCode: ['blocked', 'fail'].includes(result.status) ? 1 : 0, result };
  } catch (error) {
    err(`capability adoption error: ${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
}
