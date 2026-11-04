import fs from 'node:fs/promises';
import path from 'node:path';

import { resolveHostCapabilities } from '../../hooks/host-capability-registry.mjs';
import {
  EXTERNAL_CAPABILITY_PROVIDER_DEFAULT_CATALOG,
  resolveExternalCapabilityProviderCandidates,
} from './external-capability-provider-candidates.mjs';
import { readExternalCapabilityAdoptionSnapshot } from './external-capability-provider-command.mjs';
import { validateExternalSidecarCatalog } from './external-capability-sidecar-contract.mjs';

const ZERO_AUTHORITY = Object.freeze({
  installAuthorized: false,
  executionAuthorized: false,
  credentialsAuthorized: false,
  networkAuthorized: false,
  globalMutationAuthorized: false,
  productionAuthorized: false,
});

function capabilityParts(value) {
  const match = /^(.*)@(\d+)$/.exec(String(value || ''));
  if (!match || !/^[a-z0-9][a-z0-9._:-]*$/.test(match[1])) {
    throw new Error('federated capability requires <stable-id>@<version>');
  }
  const version = Number(match[2]);
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new Error('federated capability version must be a positive safe integer');
  }
  return { id: match[1], version, identity: `${match[1]}@${version}` };
}

function matchingSidecars(catalog, capability) {
  validateExternalSidecarCatalog(catalog);
  return catalog.sidecars
    .filter((entry) => entry.state !== 'disabled'
      && (entry.capabilities.includes(capability.identity)
        || entry.capabilities.includes(capability.id)))
    .map((entry) => ({
      id: entry.id,
      displayName: entry.displayName,
      state: entry.state,
      distribution: entry.distribution.mode,
      sourceIdentity: entry.source.identity,
      sourceRevision: entry.source.ref || entry.source.version || null,
      sourceDigest: entry.source.contentDigest,
      realizationRequired: true,
      authority: { ...ZERO_AUTHORITY },
    }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

export function resolveFederatedExternalCapability(input) {
  const capability = capabilityParts(input.capability);
  const native = resolveHostCapabilities(input.host, [capability.identity], {
    minimumEvidenceLevel: input.minimumLevel || 'E1',
  });
  const providers = resolveExternalCapabilityProviderCandidates({
    catalog: input.providerCatalog,
    adoptions: input.adoptions || [],
    query: {
      capability: capability.identity,
      host: input.host,
      platform: input.platform,
      useCase: input.useCase || '',
      projectConstraints: input.projectConstraints || [],
      now: input.now,
    },
  });
  const sidecars = matchingSidecars(input.sidecarCatalog, capability);
  const nativeRoute = native.capabilities.find((entry) => (
    ['native', 'devrules-adapter'].includes(entry.mode)
    && ['E1', 'E2', 'E3'].includes(entry.conformance.level)
    && entry.conformance.status === 'pass'
  ));
  const adoption = input.adoptionSnapshot || { status: 'pass', authority: 'injected', digest: null, issues: [] };
  const hasExternalLane = providers.adopted.length || providers.candidates.length || sidecars.length;
  const externalLaneBlocked = providers.status === 'blocked' || adoption.status === 'blocked';
  const status = nativeRoute
    ? 'resolved-native'
    : hasExternalLane
      ? 'external-proof-required'
      : externalLaneBlocked
        ? 'blocked'
        : 'unavailable';
  return Object.freeze({
    schemaVersion: 1,
    command: 'capability federated resolve',
    status,
    readOnly: true,
    request: Object.freeze({
      capability: capability.identity,
      host: String(input.host),
      platform: String(input.platform),
      useCase: input.useCase || null,
      projectConstraints: Object.freeze([...new Set(input.projectConstraints || [])].sort()),
    }),
    selected: nativeRoute ? Object.freeze({ lane: 'host-capability', mode: nativeRoute.mode }) : null,
    lanes: Object.freeze({
      host: native,
      providers: Object.freeze({
        status: providers.status,
        candidates: providers.candidates,
        adopted: providers.adopted,
        rejected: providers.rejected,
        issues: providers.issues,
      }),
      adoption: Object.freeze({
        status: adoption.status,
        authority: adoption.authority || null,
        digest: adoption.digest || null,
        issues: Object.freeze([...(adoption.issues || [])]),
      }),
      sidecars: Object.freeze(sidecars),
    }),
    nextLane: nativeRoute
      ? null
      : providers.adopted.length
        ? 'verify-adoption-and-runtime-realization'
        : providers.candidates.length || sidecars.length
          ? 'run-operational-fit-and-adoption-plan'
          : externalLaneBlocked
            ? 'repair-external-capability-authority'
            : 'use-declared-fallback-or-report-unavailable',
    authority: Object.freeze({ ...ZERO_AUTHORITY }),
    guarantees: Object.freeze({
      reusesExistingOwners: true,
      candidateIsNotRoute: true,
      noInvocation: true,
      noMutation: true,
    }),
  });
}

export async function readFederatedCapabilityCatalogs(repo) {
  const root = path.resolve(String(repo || process.cwd()));
  const providerPath = path.join(root, EXTERNAL_CAPABILITY_PROVIDER_DEFAULT_CATALOG);
  const sidecarPath = path.join(root, 'integrations', 'external-capability-sidecars', 'catalog.json');
  const [providerCatalog, sidecarCatalog] = await Promise.all([
    fs.readFile(providerPath, 'utf8').then(JSON.parse),
    fs.readFile(sidecarPath, 'utf8').then(JSON.parse),
  ]);
  return { providerCatalog, sidecarCatalog };
}

export async function runFederatedExternalCapabilityCli(argv, io = {}, dependencies = {}) {
  const out = (value) => io.stdout?.(value);
  const err = (value) => io.stderr?.(value);
  try {
    const values = [...argv];
    const options = {
      action: values.shift() || 'help',
      repo: process.cwd(),
      host: '',
      capability: '',
      platform: '',
      useCase: '',
      projectConstraints: [],
      minimumLevel: 'E1',
      json: false,
    };
    while (values.length) {
      const token = values.shift();
      if (token === '--repo') options.repo = values.shift() || '';
      else if (token === '--host') options.host = values.shift() || '';
      else if (token === '--capability') options.capability = values.shift() || '';
      else if (token === '--platform') options.platform = values.shift() || '';
      else if (token === '--use-case') options.useCase = values.shift() || '';
      else if (token === '--project-constraint') options.projectConstraints.push(values.shift() || '');
      else if (token === '--minimum-level') options.minimumLevel = values.shift() || '';
      else if (token === '--json') options.json = true;
      else if (token === '--help' || token === '-h') options.action = 'help';
      else throw new Error(`unknown federated capability option: ${token}`);
    }
    if (options.action === 'help') {
      out('Usage: devrules capability federated resolve --repo <devrules-root> --host <host> --capability <id@version> --platform <platform> [--use-case <id>] [--project-constraint <id>]... [--json]\n');
      return { exitCode: 0 };
    }
    if (options.action !== 'resolve') throw new Error('federated capability supports only resolve');
    if (!options.host || !options.capability || !options.platform) {
      throw new Error('resolve requires --host, --capability, and --platform');
    }
    const readCatalogs = dependencies.readCatalogs || readFederatedCapabilityCatalogs;
    const readAdoptionSnapshot = dependencies.readAdoptionSnapshot || readExternalCapabilityAdoptionSnapshot;
    const [catalogs, adoptionSnapshot] = await Promise.all([
      readCatalogs(options.repo),
      Array.isArray(dependencies.adoptions)
        ? Promise.resolve({
            status: 'pass',
            authority: 'injected',
            digest: null,
            adoptions: dependencies.adoptions,
            issues: [],
          })
        : readAdoptionSnapshot(options.repo),
    ]);
    const result = resolveFederatedExternalCapability({
      ...options,
      ...catalogs,
      adoptions: adoptionSnapshot.adoptions || [],
      adoptionSnapshot,
      now: dependencies.now?.() || new Date().toISOString(),
    });
    out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `Federated capability: ${result.status} (${result.nextLane || result.selected?.lane})\n`);
    return { exitCode: result.status === 'blocked' ? 1 : 0, result };
  } catch (error) {
    err(`federated capability error: ${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
}
