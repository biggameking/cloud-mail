import fs from 'node:fs/promises';
import path from 'node:path';
import { inventoryProject } from './project-adaptation-inventory.mjs';
import { planAdaptation } from './project-adaptation-plan.mjs';
import { applyAdaptation, rollbackAdaptation } from './project-adaptation-transaction.mjs';

import {
  checkProjectExecutionCache,
  computeProjectExecutionFingerprint,
  convergeProjectDirectoryContract,
  detectProjectDirectoryProfile,
  evaluateDirectoryContractPromotion,
  guardProjectDirectoryPath,
  loadProjectDirectoryCatalog,
  planDirectoryRuntimeGc,
  recordDirectoryContractObservation,
  recordProjectExecutionCache,
  resolveProjectDirectoryContract,
  scanProjectDirectoryViolations,
} from './project-directory-contract.mjs';

function parseArgs(argv) {
  const positionals = [];
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (!item.startsWith('--')) {
      positionals.push(item);
      continue;
    }
    const raw = item.slice(2);
    const separator = raw.indexOf('=');
    const name = separator >= 0 ? raw.slice(0, separator) : raw;
    const inline = separator >= 0 ? raw.slice(separator + 1) : null;
    const next = argv[index + 1];
    const value = inline ?? (next && !next.startsWith('--') ? (index += 1, next) : true);
    if (options[name] === undefined) options[name] = value;
    else options[name] = Array.isArray(options[name]) ? [...options[name], value] : [options[name], value];
  }
  return { positionals, options };
}

function values(value) {
  if (value === undefined || value === true) return [];
  return Array.isArray(value) ? value.map(String) : [String(value)];
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(path.resolve(String(filePath)), 'utf8'));
}

function requireRepo(options) {
  if (!options.repo) throw new Error('directory command requires --repo <dir>');
  return path.resolve(String(options.repo));
}

function render(result, options, io) {
  const text = options.json === true || options.json === 'true'
    ? `${JSON.stringify(result, null, 2)}\n`
    : `${result.summary || JSON.stringify(result, null, 2)}\n`;
  io.stdout(text);
}

function help() {
  return [
    'devrules directory inventory --repo <dir> [--profile <id>] [--json]',
    'devrules directory adapt-plan --repo <dir> --input <spec.json> [--json]',
    'devrules directory adapt-apply --repo <dir> --input <plan.json> --reviewed-plan <digest> --apply [--json]',
    'devrules directory adapt-rollback --repo <dir> --id <digest> --reviewed-plan <digest> --apply [--json]',
    'devrules directory detect --repo <dir> [--profile <id>] [--json]',
    'devrules directory resolve|plan|apply|check --repo <dir> [--profile <id>] [--json]',
    'devrules directory guard --repo <dir> --path <relative> --intent <intent> [--json]',
    'devrules directory fingerprint --repo <dir> [--input <path>]... [--selection <id>] [--toolchain <id>] [--command <text>] [--json]',
    'devrules directory cache-check --repo <dir> --key <id> --fingerprint <sha256:...> [--output <path>]... [--json]',
    'devrules directory cache-record --repo <dir> --key <id> --fingerprint <sha256:...> [--output <path>]... --success [--dry-run|--apply] [--json]',
    'devrules directory observe --repo <dir> --input <observation.json> [--dry-run|--apply] [--json]',
    'devrules directory promotion-check --input <observations.json> [--minimum-repos <n>] [--minimum-stacks <n>] [--json]',
    'devrules directory gc-plan --repo <dir> [--max-age-days <n>] [--json]',
  ].join('\n');
}

export async function runProjectDirectoryCli(argv, io = {}) {
  const output = {
    stdout: io.stdout || ((text) => process.stdout.write(text)),
    stderr: io.stderr || ((text) => process.stderr.write(text)),
  };
  const { positionals, options } = parseArgs(argv);
  const action = positionals[0] || 'help';
  if (action === 'help' || options.help === true) {
    output.stdout(`${help()}\n`);
    return { exitCode: 0 };
  }

  let result;
  if (action === 'inventory') {
    result = await inventoryProject(requireRepo(options), { profile: options.profile });
  } else if (action === 'adapt-plan') {
    if (!options.input) throw new Error('adapt-plan requires --input <spec.json>');
    result = await planAdaptation(requireRepo(options), await readJson(options.input));
  } else if (action === 'adapt-apply' || action === 'adapt-rollback') {
    if (options.apply !== true) throw new Error('adaptation mutation requires --apply');
    const settings = { reviewedPlan: options['reviewed-plan'] };
    if (action === 'adapt-apply') {
      if (!options.input) throw new Error('adapt-apply requires --input <plan.json>');
      result = await applyAdaptation(requireRepo(options), await readJson(options.input), settings);
    } else result = await rollbackAdaptation(requireRepo(options), options.id, settings);
  } else if (action === 'detect') {
    result = await detectProjectDirectoryProfile(requireRepo(options), { profile: options.profile });
    result.summary = `directory profile: ${result.selected} (${result.confidence})`;
  } else if (action === 'resolve') {
    result = await resolveProjectDirectoryContract(requireRepo(options), { profile: options.profile });
    result.summary = `directory contract: ${result.profile} catalog=${result.catalogVersion}`;
  } else if (action === 'plan' || action === 'apply') {
    const apply = action === 'apply' && options.apply === true;
    if (action === 'apply' && !apply) throw new Error('directory apply requires --apply');
    const actions = [];
    result = await convergeProjectDirectoryContract(requireRepo(options), apply, actions, { profile: options.profile });
    result.actions = actions;
    result.summary = `${apply ? 'applied' : 'planned'} directory contract: ${result.contract?.profile || result.status}; actions=${actions.length}`;
  } else if (action === 'check') {
    const repo = requireRepo(options);
    const contract = await resolveProjectDirectoryContract(repo, { profile: options.profile });
    const violations = await scanProjectDirectoryViolations(repo, { contract });
    result = { schemaVersion: 1, repo, contract, violations, ok: violations.length === 0, summary: `directory check: ${violations.length} observation(s)` };
  } else if (action === 'guard') {
    if (!options.path || !options.intent) throw new Error('directory guard requires --path and --intent');
    result = await guardProjectDirectoryPath(requireRepo(options), String(options.path), String(options.intent), { profile: options.profile });
    result.summary = result.allowed ? `allowed: ${result.target}` : `denied (${result.rule}): ${result.reason || result.target}`;
  } else if (action === 'fingerprint') {
    result = await computeProjectExecutionFingerprint(requireRepo(options), {
      profile: options.profile,
      inputs: values(options.input),
      selection: options.selection,
      toolchain: options.toolchain,
      command: options.command,
      environmentNames: values(options.env),
    });
    result.summary = result.fingerprint;
  } else if (action === 'cache-check') {
    if (!options.key || !options.fingerprint) throw new Error('directory cache-check requires --key and --fingerprint');
    result = await checkProjectExecutionCache(requireRepo(options), String(options.key), String(options.fingerprint), values(options.output));
    result.summary = `execution cache ${result.hit ? 'hit' : 'miss'}: ${result.reason}`;
  } else if (action === 'cache-record') {
    if (!options.key || !options.fingerprint || options.success !== true) throw new Error('directory cache-record requires --key, --fingerprint, and --success');
    const actions = [];
    result = await recordProjectExecutionCache(requireRepo(options), String(options.key), {
      fingerprint: String(options.fingerprint),
      success: true,
      outputs: values(options.output),
      command: options.command,
    }, options.apply === true, actions);
    result.summary = `${options.apply === true ? 'recorded' : 'planned'} execution cache receipt`;
  } else if (action === 'observe') {
    if (!options.input) throw new Error('directory observe requires --input <json>');
    const actions = [];
    result = await recordDirectoryContractObservation(requireRepo(options), await readJson(options.input), options.apply === true, actions);
    result.summary = `${options.apply === true ? 'recorded' : 'planned'} directory observation ${result.id}`;
  } else if (action === 'promotion-check') {
    if (!options.input) throw new Error('directory promotion-check requires --input <json>');
    const data = await readJson(options.input);
    result = evaluateDirectoryContractPromotion(Array.isArray(data) ? data : data.observations, {
      minimumRepos: options['minimum-repos'],
      minimumStacks: options['minimum-stacks'],
    });
    result.summary = `promotion candidates: ${result.candidates.filter((item) => item.eligible).length} eligible / ${result.candidates.length}`;
  } else if (action === 'gc-plan') {
    result = await planDirectoryRuntimeGc(requireRepo(options), { maxAgeDays: options['max-age-days'] });
    result.summary = `runtime GC plan: ${result.candidates.length} candidate(s); no deletion performed`;
  } else if (action === 'catalog') {
    result = await loadProjectDirectoryCatalog();
    result.summary = `directory catalog ${result.catalogVersion}: ${Object.keys(result.profiles).length} profiles`;
  } else {
    throw new Error(`unknown directory command: ${action}`);
  }

  render(result, options, output);
  return { exitCode: result.allowed === false || result.ok === false ? 1 : 0, result };
}
