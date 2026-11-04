import fs from 'node:fs/promises';
import path from 'node:path';

import {
  createFederatedExternalCapabilityInvocationPlan,
  resolveFederatedExternalCapabilities,
} from './federated-external-capability-resolver.mjs';

function optionValue(tokens, index, option) {
  const value = tokens[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${option} requires a value`);
  return value;
}

export function parseFederatedExternalCapabilityArgs(argv) {
  const tokens = [...argv];
  const action = tokens[0] && !tokens[0].startsWith('--') ? tokens.shift() : 'help';
  const options = {
    action,
    request: '',
    providers: '',
    projectAdoptions: '',
    bindings: '',
    adapters: '',
    realizations: '',
    inputRefs: [],
    outputWorkspaceRef: '',
    ttlSeconds: 900,
    now: '',
    json: false,
    help: false,
  };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if ([
      '--request',
      '--providers',
      '--project-adoptions',
      '--bindings',
      '--adapters',
      '--realizations',
      '--output-workspace-ref',
      '--now',
    ].includes(token)) {
      const key = {
        '--request': 'request',
        '--providers': 'providers',
        '--project-adoptions': 'projectAdoptions',
        '--bindings': 'bindings',
        '--adapters': 'adapters',
        '--realizations': 'realizations',
        '--output-workspace-ref': 'outputWorkspaceRef',
        '--now': 'now',
      }[token];
      options[key] = optionValue(tokens, index, token);
      index += 1;
    } else if (token === '--input-ref') {
      options.inputRefs.push(optionValue(tokens, index, token));
      index += 1;
    } else if (token === '--ttl-seconds') {
      options.ttlSeconds = Number(optionValue(tokens, index, token));
      index += 1;
    } else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`unknown external capability option: ${token}`);
  }
  if (!['resolve', 'plan', 'help'].includes(options.action)) {
    throw new Error(`unknown external capability action: ${options.action}`);
  }
  return options;
}

export function federatedExternalCapabilityHelp() {
  return `devrules capability external

Usage:
  devrules capability external resolve \
    --request <json> \
    --providers <json> \
    --project-adoptions <json> \
    --bindings <json> \
    --adapters <json> \
    --realizations <json> \
    [--now <UTC>] [--json]

  devrules capability external plan \
    --request <json> \
    --providers <json> \
    --project-adoptions <json> \
    --bindings <json> \
    --adapters <json> \
    --realizations <json> \
    --input-ref <governed-ref>... \
    --output-workspace-ref <workspace:...> \
    [--ttl-seconds <1..86400>] [--now <UTC>] [--json]

Both commands are read-only. resolve returns an explainable MatchPlan. A READY
result requires the exact project adoption registry as well as Provider, domain
binding, Adapter, and device-realization evidence. plan returns a content-addressed
proposal with every authority bit false. Neither command installs, executes,
enables, routes, publishes, accesses credentials, or performs financial work.
`;
}

async function readJson(filename) {
  const resolved = path.resolve(filename);
  const stat = await fs.lstat(resolved);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error(`external capability input must be a regular non-symlink file: ${resolved}`);
  }
  if (stat.size < 2 || stat.size > 4 * 1024 * 1024) {
    throw new Error(`external capability input must be between 2 bytes and 4 MiB: ${resolved}`);
  }
  const text = await fs.readFile(resolved, 'utf8');
  return JSON.parse(text);
}

function render(result) {
  if (result.recordType === 'devrules-external-capability-match-plan') {
    return `Federated external capability: ${result.status} (${result.candidates.length} candidate(s))`;
  }
  return `Federated invocation plan: ${result.id} (authority: none)`;
}

export async function runFederatedExternalCapabilityCli(argv, io = {}, dependencies = {}) {
  const out = (text) => io.stdout?.(text);
  const err = (text) => io.stderr?.(text);
  try {
    const options = parseFederatedExternalCapabilityArgs(argv);
    if (options.help || options.action === 'help') {
      out(federatedExternalCapabilityHelp());
      return { exitCode: 0 };
    }
    const required = [
      ['request', '--request'],
      ['providers', '--providers'],
      ['projectAdoptions', '--project-adoptions'],
      ['bindings', '--bindings'],
      ['adapters', '--adapters'],
      ['realizations', '--realizations'],
    ];
    for (const [key, option] of required) {
      if (!options[key]) throw new Error(`${options.action} requires ${option}`);
    }
    if (options.action === 'plan' && (!options.inputRefs.length || !options.outputWorkspaceRef)) {
      throw new Error('plan requires --input-ref and --output-workspace-ref');
    }
    if (!Number.isSafeInteger(options.ttlSeconds)
      || options.ttlSeconds < 1
      || options.ttlSeconds > 86400) {
      throw new Error('--ttl-seconds must be an integer between 1 and 86400');
    }
    const loader = dependencies.readJson || readJson;
    const [
      request,
      providerCatalog,
      projectAdoptionRegistry,
      bindingCatalog,
      adapterCatalog,
      realizationCatalog,
    ] = await Promise.all([
      loader(options.request),
      loader(options.providers),
      loader(options.projectAdoptions),
      loader(options.bindings),
      loader(options.adapters),
      loader(options.realizations),
    ]);
    const now = options.now || dependencies.now?.() || new Date().toISOString();
    const matchPlan = resolveFederatedExternalCapabilities({
      request,
      providerCatalog,
      projectAdoptionRegistry,
      bindingCatalog,
      adapterCatalog,
      realizationCatalog,
      now,
    });
    const result = options.action === 'resolve' ? matchPlan : (
      createFederatedExternalCapabilityInvocationPlan({
        request,
        matchPlan,
        projectAdoptionRegistry,
        bindingCatalog,
        adapterCatalog,
        inputRefs: options.inputRefs,
        outputWorkspaceRef: options.outputWorkspaceRef,
        now,
        ttlSeconds: options.ttlSeconds,
      })
    );
    out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
    return { exitCode: result.status === 'BLOCKED' ? 1 : 0, result };
  } catch (error) {
    err(`external capability error: ${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
}
