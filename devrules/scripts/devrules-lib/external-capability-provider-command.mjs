import path from 'node:path';

import {
  readExternalCapabilityProviderCatalog,
  resolveExternalCapabilityProviderCandidates,
} from './external-capability-provider-candidates.mjs';

function optionValue(tokens, index, option) {
  const value = tokens[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${option} requires a value`);
  return value;
}

export function parseExternalCapabilityProviderCandidateArgs(argv) {
  const tokens = [...argv];
  const options = {
    repo: path.resolve(process.cwd()),
    host: '',
    capability: '',
    platform: '',
    useCase: '',
    projectConstraints: [],
    providerCatalog: '',
    json: false,
    help: false,
  };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (['--repo', '--host', '--capability', '--platform', '--use-case', '--provider-catalog'].includes(token)) {
      const key = {
        '--repo': 'repo',
        '--host': 'host',
        '--capability': 'capability',
        '--platform': 'platform',
        '--use-case': 'useCase',
        '--provider-catalog': 'providerCatalog',
      }[token];
      options[key] = optionValue(tokens, index, token);
      index += 1;
    } else if (token === '--project-constraint') {
      options.projectConstraints.push(optionValue(tokens, index, token));
      index += 1;
    } else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`unknown provider candidate option: ${token}`);
  }
  options.repo = path.resolve(options.repo);
  return options;
}

export function externalCapabilityProviderCandidateHelp() {
  return `devrules capability adoption candidates\n\nUsage:\n  devrules capability adoption candidates --repo <repo> --host <host> --capability <id[@version]> --platform <platform> [--use-case <id>] [--project-constraint <id>]... [--provider-catalog <devrules-root-relative-file>] [--json]\n\nThis command is read-only. A returned item is a descriptive candidate only; it\ndoes not authorize installation, execution, credentials, network access, global\nmutation, production use, or runtime routing. Exact adoption remains a separate\ncapability adoption decision.\n`;
}

export async function readExternalCapabilityAdoptionSnapshot(repo) {
  const {
    migrateLegacyPiManifest,
    readExternalCapabilityAuthority,
  } = await import('./external-capability-adoption-store.mjs');
  const authority = await readExternalCapabilityAuthority(repo);
  if (authority.authority === 'dual-invalid') {
    return {
      status: 'blocked',
      authority: authority.authority,
      digest: null,
      adoptions: [],
      issues: ['generic and legacy adoption authorities coexist'],
    };
  }
  if (authority.generic.error || authority.legacy.error) {
    return {
      status: 'blocked',
      authority: authority.authority,
      digest: null,
      adoptions: [],
      issues: [authority.generic.error || authority.legacy.error],
    };
  }
  if (authority.authority === 'external-capability-adoptions') {
    const { validateExternalCapabilityRegistry } = await import('./external-capability-adoption-contract.mjs');
    const issues = validateExternalCapabilityRegistry(authority.generic.value);
    if (issues.length) {
      return { status: 'blocked', authority: authority.authority, digest: null, adoptions: [], issues };
    }
    return {
      status: 'pass',
      authority: authority.authority,
      digest: authority.generic.value.digest,
      adoptions: authority.generic.value.adoptions,
      issues: [],
    };
  }
  const migration = await migrateLegacyPiManifest(authority);
  if (migration.status === 'blocked') {
    return {
      status: 'blocked',
      authority: authority.authority,
      digest: null,
      adoptions: [],
      issues: migration.blockers.map(({ message }) => message),
    };
  }
  return {
    status: 'pass',
    authority: authority.authority,
    digest: migration.registry?.digest || null,
    adoptions: migration.registry?.adoptions || [],
    issues: [],
  };
}

function render(result) {
  return `External capability provider candidates: ${result.status} (${result.summary?.candidates || 0} candidate(s), ${result.summary?.adopted || 0} already adopted)`;
}

export async function runExternalCapabilityProviderCandidatesCli(argv, io = {}, dependencies = {}) {
  const out = (text) => io.stdout?.(text);
  const err = (text) => io.stderr?.(text);
  try {
    const options = parseExternalCapabilityProviderCandidateArgs(argv);
    if (options.help) {
      out(externalCapabilityProviderCandidateHelp());
      return { exitCode: 0 };
    }
    if (!options.host) throw new Error('candidates requires --host <host>');
    if (!options.capability) throw new Error('candidates requires --capability <id[@version]>');
    if (!options.platform) throw new Error('candidates requires --platform <stable-platform-id>');

    const readCatalog = dependencies.readCatalog || readExternalCapabilityProviderCatalog;
    const readAdoptionSnapshot = dependencies.readAdoptionSnapshot || readExternalCapabilityAdoptionSnapshot;
    const [{ path: catalogPath, catalog }, adoption] = await Promise.all([
      readCatalog(options.repo, options.providerCatalog),
      readAdoptionSnapshot(options.repo),
    ]);
    if (adoption.status === 'blocked') {
      const result = {
        schemaVersion: 1,
        command: 'capability adoption candidates',
        status: 'blocked',
        readOnly: true,
        repo: options.repo,
        catalogPath,
        adoptionAuthority: adoption.authority,
        candidates: [],
        adopted: [],
        rejected: [],
        issues: adoption.issues,
        summary: {
          providers: Array.isArray(catalog?.providers) ? catalog.providers.length : 0,
          candidates: 0,
          adopted: 0,
          rejected: 0,
        },
      };
      out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
      return { exitCode: 1, result };
    }

    const result = resolveExternalCapabilityProviderCandidates({
      catalog,
      adoptions: adoption.adoptions,
      query: {
        capability: options.capability,
        host: options.host,
        platform: options.platform,
        useCase: options.useCase,
        projectConstraints: options.projectConstraints,
        now: dependencies.now?.() || new Date().toISOString(),
      },
    });
    result.repo = options.repo;
    result.catalog.path = catalogPath;
    result.adoptionAuthority = adoption.authority;
    result.adoptionRegistryDigest = adoption.digest;
    out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
    return { exitCode: result.status === 'blocked' ? 1 : 0, result };
  } catch (error) {
    err(`capability adoption candidates error: ${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
}
