import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildExternalSidecarRealization,
  buildExternalSidecarRecord,
  emptyExternalSidecarDeviceOverlay,
  loadExternalSidecarCatalog,
  loadExternalSidecarDeviceOverlay,
  normalizeExternalSidecarDistribution,
  resolveExternalSidecarIntent,
  sealExternalSidecarCatalog,
  sealExternalSidecarDeviceOverlay,
  validateExternalSidecarCatalog,
  validateExternalSidecarDeviceOverlay,
} from './external-capability-sidecar-contract.mjs';

const ACTIONS = new Set(['plan', 'realize', 'inventory', 'audit', 'help']);

function optionValue(tokens, index, option) {
  const value = tokens[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${option} requires a value`);
  return value;
}

export function parseExternalSidecarArgs(argv) {
  const tokens = [...argv];
  const action = tokens[0] && !tokens[0].startsWith('--') ? tokens.shift() : 'help';
  const options = {
    action,
    repo: path.resolve(process.cwd()),
    id: '',
    displayName: '',
    source: '',
    distribution: 'universal',
    capabilities: [],
    deviceId: 'current-device',
    dataRoot: '',
    installationState: 'not-installed',
    checkout: '',
    availability: 'unknown',
    health: 'unknown',
    checkedAt: '',
    enabled: false,
    preserveExisting: false,
    apply: false,
    json: false,
  };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if ([
      '--repo', '--id', '--display-name', '--source', '--distribution', '--device-id',
      '--data-root', '--installation-state', '--checkout', '--availability', '--health', '--checked-at',
    ].includes(token)) {
      const key = {
        '--repo': 'repo', '--id': 'id', '--display-name': 'displayName', '--source': 'source',
        '--distribution': 'distribution', '--device-id': 'deviceId', '--data-root': 'dataRoot',
        '--installation-state': 'installationState', '--checkout': 'checkout',
        '--availability': 'availability', '--health': 'health', '--checked-at': 'checkedAt',
      }[token];
      options[key] = optionValue(tokens, index, token);
      index += 1;
    } else if (token === '--capability') {
      options.capabilities.push(optionValue(tokens, index, token));
      index += 1;
    } else if (token === '--enable') options.enabled = true;
    else if (token === '--disable') options.enabled = false;
    else if (token === '--preserve-existing') options.preserveExisting = true;
    else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else throw new Error(`unknown external sidecar option: ${token}`);
  }
  if (!ACTIONS.has(options.action)) throw new Error(`unknown external sidecar action: ${options.action}`);
  options.repo = path.resolve(options.repo);
  options.distribution = normalizeExternalSidecarDistribution(options.distribution).mode;
  return options;
}

export function externalSidecarHelp() {
  return `devrules capability sidecar

Usage:
  devrules capability sidecar plan --id <id> --source <exact-source> [--display-name <name>] [--distribution universal|device-local] [--capability <id>...] [--device-id <id>] [--data-root <path>] [--preserve-existing] [--apply] [--json]
  devrules capability sidecar realize --id <id> [--distribution universal|device-local] [--installation-state not-installed|installed] [--checkout <canonical-dir>] [--availability unknown|available|unavailable] [--health unknown|healthy|degraded|failed] [--enable|--disable] [--checked-at <iso>] [--device-id <id>] [--data-root <path>] [--apply] [--json]
  devrules capability sidecar inventory [--repo <path>] [--device-id <id>] [--data-root <path>] [--json]
  devrules capability sidecar audit [--repo <path>] [--device-id <id>] [--data-root <path>] [--json]

Default distribution is universal. An unqualified “sidecar / 外挂” creates a
Git-synchronized all-device intent. Device-local intent requires explicit wording.
Installation, checkout path, availability, health and local enablement are always
private device realization; neither layer grants execution or routing authority.
Research intake uses --preserve-existing: never reset an existing source, revision,
intent state or creation time. A newer researched revision requires adoption review.
`;
}

function catalogPath(repo) {
  return path.join(repo, 'integrations', 'external-capability-sidecars', 'catalog.json');
}

function deviceRoot(options, dependencies = {}) {
  return path.resolve(
    options.dataRoot
      || dependencies.dataRoot
      || process.env.DEVRULES_DATA_ROOT
      || path.join(dependencies.homeDir || os.homedir(), '.devrules', 'state'),
  );
}

function overlayPath(options, dependencies = {}) {
  return path.join(deviceRoot(options, dependencies), 'external-capability-sidecars', `${options.deviceId}.json`);
}

async function canonicalRepo(repo) {
  const resolved = path.resolve(repo);
  const stat = await fs.lstat(resolved);
  if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(resolved) !== resolved) {
    throw new Error('repository must be a canonical directory');
  }
  return resolved;
}

async function readCatalog(repo) {
  return loadExternalSidecarCatalog(catalogPath(repo));
}

async function readOverlay(options, catalog, dependencies = {}) {
  const target = overlayPath(options, dependencies);
  return await loadExternalSidecarDeviceOverlay(target, catalog, { allowMissing: true, allowCatalogRefresh: true })
    || emptyExternalSidecarDeviceOverlay(options.deviceId, catalog.digest, dependencies.now?.() || new Date().toISOString());
}

async function atomicWrite(filePath, value, { privateFile = false } = {}) {
  const target = path.resolve(filePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.tmp-${process.pid}-${Date.now()}`;
  const mode = privateFile ? 0o600 : 0o644;
  await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode, flag: 'wx' });
  await fs.rename(temp, target);
  if (process.platform !== 'win32') await fs.chmod(target, mode);
}

function upsert(items, record, key = (value) => value.id) {
  const identity = key(record);
  const next = items.filter((value) => key(value) !== identity);
  next.push(record);
  return next.sort((left, right) => key(left).localeCompare(key(right)));
}

async function plan(options, dependencies = {}) {
  if (!options.id) throw new Error('sidecar plan requires --id <id>');
  if (!options.source) throw new Error('sidecar plan requires --source <exact-source>');
  const repo = await canonicalRepo(options.repo);
  const now = dependencies.now?.() || new Date().toISOString();
  const record = buildExternalSidecarRecord({
    id: options.id,
    displayName: options.displayName || options.id,
    distribution: options.distribution,
    source: options.source,
    capabilities: options.capabilities,
    now,
  });
  const catalog = await readCatalog(repo);
  if (options.preserveExisting) {
    const records = [...catalog.sidecars];
    if (record.distribution.mode === 'device-local') {
      const overlay = await readOverlay({ ...options, repo }, catalog, dependencies);
      records.push(...overlay.deviceLocalSidecars);
    }
    const collision = records.find((item) => item.id === record.id && item.source.identity !== record.source.identity);
    if (collision) throw new Error('sidecar id belongs to a different source');
    const matching = records.filter((item) => item.source.identity === record.source.identity);
    if (matching.length > 1) throw new Error('multiple existing sidecars own this source; reconcile without overwriting');
    if (matching.length) {
      const existing = matching[0];
      const sameRevision = (existing.source.ref || existing.source.version) === (record.source.ref || record.source.version);
      return {
        schemaVersion: 1, command: 'capability sidecar plan',
        status: existing.state === 'disabled' ? 'retained-exclusion' : sameRevision ? 'unchanged' : 'revision-review-required',
        distribution: existing.distribution, record: existing, applied: false,
        installAuthorized: false, executionAuthorized: false, routingAuthorized: false,
        publicationAuthorized: false, externalActions: 0,
      };
    }
  }
  let target;
  let next;
  if (record.distribution.mode === 'universal') {
    target = catalogPath(repo);
    next = sealExternalSidecarCatalog({
      ...catalog,
      updatedAt: now,
      sidecars: upsert(catalog.sidecars, record),
    });
    validateExternalSidecarCatalog(next);
  } else {
    target = overlayPath({ ...options, repo }, dependencies);
    const overlay = await readOverlay({ ...options, repo }, catalog, dependencies);
    next = sealExternalSidecarDeviceOverlay({
      ...overlay,
      updatedAt: now,
      deviceLocalSidecars: upsert(overlay.deviceLocalSidecars, record),
    });
    validateExternalSidecarDeviceOverlay(next, catalog);
  }
  if (options.apply) await atomicWrite(target, next, { privateFile: record.distribution.mode === 'device-local' });
  return {
    schemaVersion: 1,
    command: 'capability sidecar plan',
    status: options.apply ? 'applied' : 'planned',
    distribution: record.distribution,
    storage: record.distribution.mode === 'universal' ? 'git-tracked-shared-catalog' : 'device-local-private-overlay',
    target: record.distribution.mode === 'universal'
      ? path.relative(repo, target).split(path.sep).join('/')
      : 'device-local-private-state',
    record,
    applied: options.apply,
    installAuthorized: false,
    executionAuthorized: false,
    routingAuthorized: false,
    publicationAuthorized: false,
    externalActions: 0,
  };
}

async function canonicalCheckout(checkout) {
  if (!checkout) return null;
  const resolved = path.resolve(checkout);
  const stat = await fs.lstat(resolved);
  if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(resolved) !== resolved) {
    throw new Error('installed sidecar checkout must be a canonical non-symlink directory');
  }
  return resolved;
}

async function realize(options, dependencies = {}) {
  if (!options.id) throw new Error('sidecar realize requires --id <id>');
  const repo = await canonicalRepo(options.repo);
  const catalog = await readCatalog(repo);
  const overlay = await readOverlay({ ...options, repo }, catalog, dependencies);
  const sidecar = resolveExternalSidecarIntent(catalog, overlay, options.id, options.distribution);
  const checkoutPath = options.installationState === 'installed'
    ? await canonicalCheckout(options.checkout)
    : null;
  const realization = buildExternalSidecarRealization({
    sidecar,
    installationState: options.installationState,
    checkoutPath,
    availability: options.availability,
    health: options.health,
    enabled: options.enabled,
    checkedAt: options.checkedAt || null,
  });
  const now = dependencies.now?.() || new Date().toISOString();
  const next = sealExternalSidecarDeviceOverlay({
    ...overlay,
    sharedCatalogDigest: catalog.digest,
    updatedAt: now,
    realizations: upsert(overlay.realizations, realization, (value) => `${value.distribution.mode}:${value.id}`),
  });
  validateExternalSidecarDeviceOverlay(next, catalog);
  const target = overlayPath({ ...options, repo }, dependencies);
  if (options.apply) await atomicWrite(target, next, { privateFile: true });
  return {
    schemaVersion: 1,
    command: 'capability sidecar realize',
    status: options.apply ? 'applied' : 'planned',
    storage: 'device-local-private-overlay',
    realization,
    applied: options.apply,
    installAuthorized: false,
    executionAuthorized: false,
    routingAuthorized: false,
    publicationAuthorized: false,
    externalActions: 0,
  };
}

async function inventory(options, dependencies = {}) {
  const repo = await canonicalRepo(options.repo);
  const catalog = await readCatalog(repo);
  const overlay = await readOverlay({ ...options, repo }, catalog, dependencies);
  return {
    schemaVersion: 1,
    command: 'capability sidecar inventory',
    status: 'pass',
    defaultDistribution: catalog.defaultDistribution,
    shared: catalog.sidecars,
    currentDevice: {
      deviceId: overlay.deviceId,
      realizations: overlay.realizations,
      deviceLocalSidecars: overlay.deviceLocalSidecars,
    },
    interpretation: {
      unqualifiedSidecar: 'universal',
      deviceLocalRequiresExplicitQualifier: true,
      universalIntentImpliesInstallation: false,
      deviceEnablementImpliesExecutionAuthority: false,
    },
    externalActions: 0,
  };
}

async function audit(options, dependencies = {}) {
  const result = await inventory(options, dependencies);
  return {
    ...result,
    command: 'capability sidecar audit',
    summary: {
      universalIntents: result.shared.length,
      deviceLocalIntents: result.currentDevice.deviceLocalSidecars.length,
      realizations: result.currentDevice.realizations.length,
      issues: 0,
    },
  };
}

function render(result) {
  if (result.command === 'capability sidecar inventory' || result.command === 'capability sidecar audit') {
    return `External sidecars: ${result.shared.length} universal, ${result.currentDevice.deviceLocalSidecars.length} device-local, ${result.currentDevice.realizations.length} realization(s)`;
  }
  return `${result.command}: ${result.status}`;
}

export async function runExternalSidecarCli(argv, io = {}, dependencies = {}) {
  const out = (text) => io.stdout?.(text);
  const err = (text) => io.stderr?.(text);
  try {
    const options = parseExternalSidecarArgs(argv);
    if (options.action === 'help') {
      out(externalSidecarHelp());
      return { exitCode: 0 };
    }
    const handlers = { plan, realize, inventory, audit };
    const result = await handlers[options.action](options, dependencies);
    out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
    return { exitCode: 0, result };
  } catch (error) {
    err(`external sidecar error: ${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
}
