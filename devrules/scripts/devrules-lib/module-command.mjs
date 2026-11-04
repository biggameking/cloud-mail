import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { auditCapabilityModules, compileCapabilityModuleArtifacts } from './modules/audit.mjs';
import { compileModuleCatalog, moduleCatalogInventory } from './modules/catalog.mjs';
import { buildHostProjection, publicHostProjection } from './modules/projection.mjs';
import { resolveCapabilityModules } from './modules/resolver.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ACTIONS = new Set(['catalog', 'resolve', 'projection', 'audit', 'compile', 'help']);

export function parseModuleArgs(argv) {
  const values = [...argv];
  const action = values[0] && !values[0].startsWith('--') ? values.shift() : 'help';
  const options = {
    action,
    root: process.env.DEVRULES_TEMPLATE_ROOT || DEFAULT_ROOT,
    host: 'generic',
    mode: 'activation',
    modeSet: false,
    modules: [],
    capabilities: [],
    routes: [],
    minimumLevel: '',
    allowedEffects: ['none', 'local-read'],
    allowedEgress: ['none'],
    allowCredentialReferences: false,
    allowBackground: false,
    requestBackground: false,
    channel: '',
    apply: false,
    json: false,
  };
  while (values.length) {
    const token = values.shift();
    if (token === '--root') options.root = values.shift() || '';
    else if (token === '--host') options.host = values.shift() || '';
    else if (token === '--mode') {
      options.mode = values.shift() || '';
      options.modeSet = true;
    }
    else if (token === '--module') options.modules.push(values.shift() || '');
    else if (token === '--capability') options.capabilities.push(values.shift() || '');
    else if (token === '--route') options.routes.push(values.shift() || '');
    else if (token === '--minimum-level') options.minimumLevel = String(values.shift() || '').toUpperCase();
    else if (token === '--channel') options.channel = values.shift() || '';
    else if (token === '--allow-effect') options.allowedEffects.push(values.shift() || '');
    else if (token === '--allow-egress') options.allowedEgress.push(values.shift() || '');
    else if (token === '--allow-credential-references') options.allowCredentialReferences = true;
    else if (token === '--allow-background') options.allowBackground = true;
    else if (token === '--request-background') options.requestBackground = true;
    else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else throw new Error(`unknown module option: ${token}`);
  }
  if (!ACTIONS.has(options.action)) throw new Error(`unknown module action: ${options.action}`);
  if (options.action === 'projection' && !options.modeSet) options.mode = 'distribution';
  if (!options.root || !options.host) throw new Error('--root and --host require values');
  if (!['activation', 'distribution'].includes(options.mode)) throw new Error('--mode must be activation|distribution');
  for (const [flag, entries] of [
    ['--module', options.modules], ['--capability', options.capabilities], ['--route', options.routes],
    ['--allow-effect', options.allowedEffects], ['--allow-egress', options.allowedEgress],
  ]) {
    if (entries.some((entry) => !entry)) throw new Error(`${flag} requires a value`);
  }
  if (options.minimumLevel && !['E0', 'E1', 'E2', 'E3'].includes(options.minimumLevel)) {
    throw new Error('--minimum-level must be E0|E1|E2|E3');
  }
  if (options.apply && options.action !== 'compile') throw new Error('--apply is only supported by module compile');
  return options;
}

export function moduleHelpText() {
  return `devrules module

Usage:
  devrules module catalog [--root <template>] [--json]
  devrules module resolve --host <host> [--module <id>]... [--capability <id@version>]... [--route <id>]... [--minimum-level E0|E1|E2|E3] [policy ceiling] [--json]
  devrules module projection --host <host> [--channel <channel>] [--mode activation|distribution] [--module <id>]... [--capability <id@version>]... [--json]
  devrules module audit [--root <template>] [--json]
  devrules module compile [--root <template>] [--apply] [--json]

Policy ceiling:
  --allow-effect <effect> --allow-egress <mode>
  --allow-credential-references --request-background --allow-background

The module engine is a static control plane. projection never installs, and compile
only updates repository-owned compatibility artifacts. There is no module install,
credential write, provider mutation, or arbitrary manifest execution command.
`;
}

function render(result) {
  if (result.command === 'module resolve') {
    return `Module resolution: ${result.status}; ${result.summary.selected} selected, ${result.summary.capabilitySlice} capability slice`;
  }
  if (result.command === 'module projection') {
    return `Module projection: ${result.status}; ${result.summary.files} files, ${result.summary.nativeMappedModules} native-mapped modules`;
  }
  if (result.command === 'module audit') {
    return `Module audit: ${result.status}; ${result.summary.passed}/${result.checks.length} checks`;
  }
  if (result.command === 'module compile') return `Module compile: ${result.status}; ${result.actions.length} action(s)`;
  return `Module catalog: ${result.moduleCount} modules, ${result.capabilityCount} capabilities, ${result.digest}`;
}

export async function runModuleCli(argv, io = {}, dependencies = {}) {
  const out = (value) => io.stdout?.(value);
  const err = (value) => io.stderr?.(value);
  try {
    const options = parseModuleArgs(argv);
    if (options.action === 'help') {
      out(moduleHelpText());
      return { exitCode: 0 };
    }
    const root = dependencies.root || options.root;
    let result;
    if (options.action === 'audit') result = await auditCapabilityModules(root);
    else if (options.action === 'compile') result = await compileCapabilityModuleArtifacts(root, { apply: options.apply });
    else {
      const catalog = await compileModuleCatalog(root);
      if (options.action === 'catalog') result = { command: 'module catalog', ...moduleCatalogInventory(catalog) };
      else if (options.action === 'resolve') {
        result = resolveCapabilityModules(catalog, {
          host: options.host,
          mode: options.mode,
          requestedModules: options.modules,
          requestedCapabilities: options.capabilities,
          routes: options.routes,
          minimumEvidenceLevel: options.minimumLevel || undefined,
          requestBackground: options.requestBackground,
          policy: {
            allowedEffects: [...new Set(options.allowedEffects)],
            allowedDataEgress: [...new Set(options.allowedEgress)],
            allowCredentialReferences: options.allowCredentialReferences,
            allowBackground: options.allowBackground,
          },
        });
      } else {
        result = publicHostProjection(buildHostProjection(catalog, {
          host: options.host,
          channel: options.channel || undefined,
          mode: options.mode,
          requestedModules: options.modules,
          requestedCapabilities: options.capabilities,
          routes: options.routes,
          minimumEvidenceLevel: options.minimumLevel || undefined,
          requestBackground: options.requestBackground,
          policy: {
            allowedEffects: [...new Set(options.allowedEffects)],
            allowedDataEgress: [...new Set(options.allowedEgress)],
            allowCredentialReferences: options.allowCredentialReferences,
            allowBackground: options.allowBackground,
          },
        }));
      }
    }
    out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
    return { exitCode: ['fail', 'blocked'].includes(result.status) ? 1 : 0, result };
  } catch (error) {
    err(`module error: ${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
}
