import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

import { adoptionRecordId } from './external-capability-adoption-contract.mjs';
import {
  buildExternalCapabilityAdoptionRecord,
  normalizeExternalCapabilitySource,
} from './external-capability-adoption-record.mjs';
import {
  applyExternalCapabilityMutation,
  adoptionProjectRef,
  migrateLegacyPiManifest,
  planExternalCapabilityMutation,
  readExternalCapabilityAuthority,
} from './external-capability-adoption-store.mjs';
import { auditPlugins } from './pi-plugin-audit.mjs';
import { piPluginHelpText as helpText, renderPiPluginResult as render } from './pi-plugin-output.mjs';
import {
  ADOPTION_REGISTRY_RELATIVE_PATH,
  LEGACY_MANIFEST_RELATIVE_PATH,
  canonicalRepo,
  globalSettingsSnapshot,
  inspectSource,
  nextPackagesForOperation,
  packageEntries,
  packageSource,
  parseSource,
  pathExists,
  projectSettingsSnapshot,
  settingsEntryIdentity,
  sourceForOutput,
} from './pi-plugin-source-contract.mjs';

const execFileAsync = promisify(execFile);

function commandInvocation(command, args) {
  if (process.platform !== 'win32' || !['.cmd', '.bat'].includes(path.extname(String(command)).toLowerCase())) {
    return { command, args, windowsVerbatimArguments: false };
  }
  const commandLine = [command, ...args]
    .map((value) => `"${String(value).replaceAll('"', '""')}"`)
    .join(' ');
  return {
    command: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', `"${commandLine}"`],
    windowsVerbatimArguments: true,
  };
}
const ACTIONS = Object.freeze(['search', 'list', 'plan', 'install', 'remove', 'update', 'audit', 'help']);
const OPERATIONS = Object.freeze(['install', 'remove', 'update']);

function requireOptionValue(tokens, index, option) {
  const value = tokens[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${option} requires a value`);
  return value;
}

function setSourceOption(options, value, option) {
  if (options.source && options.source !== value) {
    throw new Error(`conflicting source options: ${options.sourceOption} and ${option}`);
  }
  options.source = value;
  options.sourceOption = option;
  if (option !== '--source') options.deprecatedOptions.push(option);
}

function parseArgs(argv) {
  const tokens = [...argv];
  let action = '';
  const options = {
    action: '',
    repo: path.resolve(process.cwd()),
    query: '',
    source: '',
    sourceOption: '',
    operation: '',
    capabilities: [],
    expectedUseCases: [],
    reason: '',
    decisionActor: 'project-requester',
    apply: false,
    json: false,
    deprecatedOptions: [],
  };
  if (tokens.length && !tokens[0].startsWith('--')) action = tokens.shift();
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === '--repo') {
      options.repo = path.resolve(requireOptionValue(tokens, i, token));
      i += 1;
    } else if (token === '--query') {
      options.query = requireOptionValue(tokens, i, token);
      i += 1;
    } else if (token === '--source') {
      setSourceOption(options, requireOptionValue(tokens, i, token), token);
      i += 1;
    } else if (token === '--add') {
      setSourceOption(options, requireOptionValue(tokens, i, token), token);
      options.operation ||= 'install';
      i += 1;
    } else if (token === '--remove') {
      setSourceOption(options, requireOptionValue(tokens, i, token), token);
      options.operation ||= 'remove';
      i += 1;
    } else if (token === '--operation') {
      options.operation = requireOptionValue(tokens, i, token);
      i += 1;
    } else if (token === '--capability') {
      options.capabilities.push(requireOptionValue(tokens, i, token));
      i += 1;
    } else if (token === '--expected-use-case') {
      options.expectedUseCases.push(requireOptionValue(tokens, i, token));
      i += 1;
    } else if (token === '--reason') {
      options.reason = requireOptionValue(tokens, i, token);
      i += 1;
    } else if (token === '--decision-actor') {
      options.decisionActor = requireOptionValue(tokens, i, token);
      i += 1;
    } else if (token === '--apply') options.apply = true;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') action = 'help';
    else throw new Error(`unknown pi-plugin option: ${token}`);
  }
  options.action = action || 'help';
  if (!ACTIONS.includes(options.action)) throw new Error(`unknown pi-plugin action: ${options.action || ''}`);
  if (options.operation && !OPERATIONS.includes(options.operation)) {
    throw new Error(`unknown pi-plugin operation: ${options.operation}`);
  }
  if (options.action === 'install' || options.action === 'remove' || options.action === 'update') {
    if (options.operation && options.operation !== options.action) {
      throw new Error(`${options.action} cannot use --operation ${options.operation}`);
    }
    options.operation = options.action;
  }
  return options;
}

async function planPiAdoption(options, parsed, inspection, operation, dependencies) {
  const now = dependencies.now?.() || new Date().toISOString();
  const requestedCapabilities = options.capabilities || [];
  const requestedUseCases = options.expectedUseCases || [];
  const projectRef = await adoptionProjectRef(options.repo);
  const source = normalizeExternalCapabilitySource(options.source, options.repo, { piParsed: parsed, inspection });
  const id = adoptionRecordId('pi', 'package', source.identity);
  if (operation === 'remove') {
    const mutation = await planExternalCapabilityMutation(options.repo, { operation: 'retire', adoptionId: id, now });
    return { record: null, mutation, blockers: mutation.blockers || [], warnings: [] };
  }
  const authority = await readExternalCapabilityAuthority(options.repo);
  const migrated = await migrateLegacyPiManifest(authority, { now });
  const existing = migrated.registry?.adoptions?.find((record) => record.id === id) || null;
  const capabilities = requestedCapabilities.length
    ? requestedCapabilities
    : existing?.capabilities?.map(({ id: capabilityId, version }) => `${capabilityId}@${version}`) || [];
  const reason = options.reason || existing?.capabilities?.[0]?.rationale || '';
  const expectedUseCases = requestedUseCases.length
    ? requestedUseCases
    : existing?.capabilities?.flatMap(({ expectedUseCases: values }) => values) || [];
  const built = buildExternalCapabilityAdoptionRecord({
    repo: options.repo,
    projectRef,
    host: 'pi',
    kind: 'package',
    source: options.source,
    piParsed: parsed,
    inspection,
    capabilities,
    expectedUseCases,
    reason,
    decisionActor: options.decisionActor || 'project-requester',
    installer: 'devrules:pi-plugin',
    lifecycleState: 'installed',
    structuralStatus: 'current',
    now,
  });
  if (built.status === 'blocked') {
    return { record: built.record, mutation: null, blockers: built.blockers, warnings: built.warnings };
  }
  const mutation = await planExternalCapabilityMutation(options.repo, {
    operation: 'upsert',
    record: built.record,
    now,
  });
  return {
    record: built.record,
    mutation,
    blockers: mutation.blockers || [],
    warnings: built.warnings,
  };
}

async function buildPlan(options, dependencies = {}) {
  options = { ...options, repo: await canonicalRepo(options.repo) };
  const operation = options.operation || '';
  if (!OPERATIONS.includes(operation)) throw new Error('plan requires --operation install|remove|update');
  const project = await projectSettingsSnapshot(options.repo);
  const global = await globalSettingsSnapshot(dependencies);
  if (project.error) throw new Error(`invalid project settings: ${project.error}`);
  if (global.error) throw new Error(`invalid global settings: ${global.error}`);

  if (operation === 'update') {
    const sources = packageEntries(project.value).map(packageSource).filter(Boolean);
    const selected = options.source
      ? sources.filter((source) => {
        try {
          return parseSource(source, options.repo, { fromSettings: true }).identity
            === parseSource(options.source, options.repo).identity;
        } catch {
          return false;
        }
      })
      : sources;
    return {
      schemaVersion: 1,
      command: 'pi-plugin plan',
      operation,
      status: 'blocked',
      scope: 'project',
      repo: options.repo,
      source: options.source || null,
      candidates: selected,
      settings: {
        path: project.path,
        delta: { kind: 'none', before: packageEntries(project.value), after: packageEntries(project.value) },
      },
      hostCommands: [],
      blockers: [{
        code: 'pi-update-crosses-scopes',
        message: 'Pi 0.84.x update resolves both user and project package settings; devrules will not claim this is project-only.',
      }],
      nextStep: 'Review a new pinned version or immutable git commit, then use plan --operation install --source <new-pinned-source>.',
      deprecatedOptions: options.deprecatedOptions,
    };
  }

  if (!options.source) throw new Error(`${operation} plan requires --source <source>`);
  const parsed = parseSource(options.source, options.repo);
  parsed.repo = options.repo;
  const delta = nextPackagesForOperation(packageEntries(project.value), parsed, operation);
  const inspection = await inspectSource(parsed, dependencies);
  const globalIdentities = new Set(
    packageEntries(global.value).map((entry) => settingsEntryIdentity(entry, options.repo)).filter(Boolean),
  );
  const warnings = [];
  const blockers = [];
  if (operation === 'install' && parsed.type !== 'local' && !parsed.pinned) {
    blockers.push({ code: 'unpinned-remote-source', message: 'Remote package installs must pin an exact npm version or git ref.' });
  }
  if (operation === 'install' && parsed.type === 'git' && parsed.ref && !parsed.immutableRef) {
    warnings.push({ code: 'mutable-git-ref', message: 'The git ref is pinned by name but is not an immutable 40-character commit.' });
  }
  if (operation === 'install' && parsed.type === 'local') {
    warnings.push({ code: 'local-source-unsealed', message: 'Local source content is mutable; the plan records only its current package manifest digest.' });
  }
  if (globalIdentities.has(parsed.identity)) {
    warnings.push({ code: 'global-scope-overlap', message: 'The same package identity also exists in user settings; project scope wins at runtime but audit will report the leakage.' });
  }
  if (!inspection.provenance.repository && parsed.type !== 'local') {
    warnings.push({ code: 'provenance-incomplete', message: 'Repository provenance was not resolved; review the source before applying.' });
  }
  if (!inspection.license) warnings.push({ code: 'license-unknown', message: 'No license was resolved from installed or registry package metadata.' });
  const reconcileMissingPackage = operation === 'install' && !inspection.installed;
  if (reconcileMissingPackage && delta.kind === 'none') {
    warnings.push({ code: 'package-reinstall-required', message: 'Settings contain the source but its project package path is missing; apply will reconcile it.' });
  }
  const adoption = await planPiAdoption(options, parsed, inspection, operation, dependencies);
  warnings.push(...adoption.warnings);
  blockers.push(...adoption.blockers);
  const hostSource = parsed.type === 'local' ? parsed.canonical : parsed.input;
  const hostCommand = operation === 'install'
    ? ['pi', 'install', hostSource, '-l', '--approve']
    : ['pi', 'remove', hostSource, '-l', '--approve'];
  const hostMutationRequired = delta.kind !== 'none' || reconcileMissingPackage;
  const adoptionMutationRequired = adoption.mutation?.status === 'planned';
  const status = blockers.length ? 'blocked' : hostMutationRequired || adoptionMutationRequired ? 'planned' : 'noop';
  return {
    schemaVersion: 1,
    command: 'pi-plugin plan',
    operation,
    status,
    scope: 'project',
    repo: options.repo,
    source: sourceForOutput(parsed),
    settings: {
      path: project.path,
      exists: project.exists,
      delta: { kind: delta.kind, before: delta.before, after: delta.after },
      expected: { ...(project.value || {}), packages: delta.after },
    },
    package: inspection,
    adoptionRecord: {
      authorityPath: adoption.mutation?.authorityPath || null,
      status: adoption.mutation?.status || (blockers.length ? 'blocked' : 'noop'),
      record: adoption.record,
      delta: adoption.mutation?.recordDelta || { kind: 'none', adoptionId: null },
      migration: adoption.mutation?.migration || null,
      beforeDigest: adoption.mutation?.beforeDigest || null,
      afterDigest: adoption.mutation?.afterDigest || null,
      expectedRegistry: adoption.mutation?.expectedRegistry || null,
      mutationPlan: adoption.mutation || null,
    },
    review: {
      provenance: inspection.provenance,
      version: inspection.version,
      ref: parsed.ref,
      integrity: inspection.integrity,
      manifestDigest: inspection.manifestDigest,
      license: inspection.license,
      resources: inspection.resources,
      permissions: inspection.permissions,
      warnings,
      blockers,
    },
    hostCommands: !hostMutationRequired || blockers.length ? [] : [hostCommand],
    deprecatedOptions: options.deprecatedOptions,
  };
}

async function runPi(args, options, dependencies = {}) {
  if (typeof dependencies.runPi === 'function') return dependencies.runPi(args, options);
  const invocation = process.platform === 'win32'
    ? commandInvocation('pi.cmd', args)
    : { command: 'pi', args, windowsVerbatimArguments: false };
  try {
    const { stdout, stderr } = await execFileAsync(invocation.command, invocation.args, {
      cwd: options.repo,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 120_000,
      env: { ...process.env, ...(dependencies.env || {}) },
      windowsVerbatimArguments: invocation.windowsVerbatimArguments,
    });
    if (stderr && /error/i.test(stderr)) throw new Error(stderr.trim());
    return String(stdout || '');
  } catch (error) {
    throw new Error(`pi ${args.join(' ')} failed: ${error?.stderr || error?.message || String(error)}`);
  }
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

async function applyPlan(plan, options, dependencies = {}) {
  if (plan.status === 'blocked') {
    throw new Error(plan.review?.blockers?.map((item) => item.message).join(' ') || 'plan is blocked');
  }
  if (plan.status === 'noop') {
    return {
      ...plan,
      command: `pi-plugin ${plan.operation}`,
      status: 'noop',
      applied: false,
      readback: { settingsMatch: true, adoptionMatch: true },
    };
  }
  const hostArgs = plan.hostCommands[0]?.slice(1);
  if (hostArgs) await runPi(hostArgs, { ...options, repo: plan.repo }, dependencies);
  const readback = await projectSettingsSnapshot(plan.repo);
  if (readback.error) throw new Error(`invalid project settings after apply: ${readback.error}`);
  const actualPackages = packageEntries(readback.value);
  const expectedPackages = plan.settings.delta.after;
  const settingsMatch = sameJson(actualPackages, expectedPackages);
  if (!settingsMatch) {
    throw new Error(`pi apply readback mismatch: expected ${JSON.stringify(expectedPackages)}, got ${JSON.stringify(actualPackages)}`);
  }
  const installedPathPresent = await pathExists(plan.package.installedPath);
  const packageStateMatches = plan.operation === 'remove'
    ? (plan.source.type === 'local' ? installedPathPresent : !installedPathPresent)
    : installedPathPresent;
  if (!packageStateMatches) throw new Error('pi package filesystem readback does not match the planned operation');
  const adoptionPlan = plan.adoptionRecord?.mutationPlan;
  const adoptionReadback = adoptionPlan
    ? await applyExternalCapabilityMutation(adoptionPlan)
    : { applied: false, status: 'noop', authority: 'none', record: null };
  return {
    ...plan,
    command: `pi-plugin ${plan.operation}`,
    status: 'applied',
    applied: Boolean(hostArgs) || adoptionReadback.applied,
    readback: {
      settingsPath: readback.path,
      settingsMatch,
      packages: actualPackages,
      packageStateMatches,
      adoptionMatch: ['applied', 'noop'].includes(adoptionReadback.status),
      adoption: adoptionReadback,
    },
  };
}

async function dispatch(options, dependencies = {}) {
  switch (options.action) {
    case 'search': {
      if (!options.query.trim()) throw new Error('search requires --query <keywords>');
      const q = encodeURIComponent(`keywords:pi-package ${options.query}`.trim());
      const fetchImpl = dependencies.fetch || globalThis.fetch;
      if (typeof fetchImpl !== 'function') throw new Error('fetch is unavailable');
      const response = await fetchImpl(`https://registry.npmjs.org/-/v1/search?text=${q}&size=10`, { signal: AbortSignal.timeout(8_000) });
      if (!response.ok) throw new Error(`npm search failed (HTTP ${response.status})`);
      const data = await response.json();
      const matches = (data.objects || []).map((object) => ({
        name: object.package.name,
        version: object.package.version,
        source: `npm:${object.package.name}@${object.package.version}`,
        description: object.package.description || '',
        keywords: object.package.keywords || [],
        links: object.package.links || {},
      }));
      return { schemaVersion: 1, command: 'pi-plugin search', status: 'pass', query: options.query, matches };
    }
    case 'list': {
      const audit = await auditPlugins(options, dependencies);
      return {
        schemaVersion: 1,
        command: 'pi-plugin list',
        status: audit.status,
        repo: audit.repo,
        project: audit.project,
        global: audit.global,
        packages: audit.packages,
        adoption: audit.adoption,
        summary: audit.summary,
      };
    }
    case 'plan':
      return buildPlan(options, dependencies);
    case 'install':
    case 'remove': {
      const plan = await buildPlan(options, dependencies);
      if (!options.apply) return { ...plan, command: `pi-plugin ${options.action}`, dryRun: true };
      return applyPlan(plan, options, dependencies);
    }
    case 'update': {
      const plan = await buildPlan(options, dependencies);
      if (options.apply) throw new Error(plan.blockers.map((item) => item.message).join(' '));
      return { ...plan, command: 'pi-plugin update', dryRun: true };
    }
    case 'audit':
      return auditPlugins(options, dependencies);
    default:
      throw new Error(`unhandled action ${options.action}`);
  }
}

export async function runPiPluginCli(argv, io = {}, dependencies = {}) {
  const out = (text) => io.stdout?.(text);
  const err = (text) => io.stderr?.(text);
  try {
    const options = parseArgs(argv);
    if (options.action === 'help') {
      out(helpText());
      return { exitCode: 0 };
    }
    const result = await dispatch(options, dependencies);
    out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
    return { exitCode: 0, result };
  } catch (error) {
    err(`pi-plugin error: ${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
}

export {
  ADOPTION_REGISTRY_RELATIVE_PATH,
  LEGACY_MANIFEST_RELATIVE_PATH,
  auditPlugins,
  buildPlan,
  dispatch,
  helpText,
  parseArgs,
  parseSource,
};
