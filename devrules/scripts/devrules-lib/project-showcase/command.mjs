// devrules showcase facts|init|build|check --repo <dir> [--apply] [--json]

import path from 'node:path';

import {
  applyProjectShowcase,
  buildProjectShowcase,
  deriveShowcaseFacts,
  initProjectShowcase,
  inspectProjectShowcase,
  showcasePaths,
  showcaseScaffold,
} from './core.mjs';

const ACTIONS = new Set(['facts', 'init', 'build', 'check']);

export function projectShowcaseUsage() {
  return `Usage:
  devrules showcase facts --repo <dir> [--json]
  devrules showcase init  --repo <dir> [--dry-run|--apply] [--json]
  devrules showcase build --repo <dir> [--dry-run|--apply] [--json]
  devrules showcase check --repo <dir> [--version <x.y.z>] [--json]

facts   read-only: version source, release history, inventory and the showcase paths.
init    scaffold <dir>/docs/showcase/content.json and README (never overwrites).
build   validate the authored narrative against repository facts and render index.html.
check   read-only freshness verdict; exit 1 when a versioned repository's page is stale.
Workflow: workflows/project-showcase.md`;
}

function parseArgs(argv) {
  const values = [...argv];
  const action = values.shift() || '';
  const options = { repo: process.cwd(), apply: false, json: false, version: '' };
  while (values.length) {
    const token = values.shift();
    if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--repo') options.repo = values.shift() || '';
    else if (token === '--version') options.version = String(values.shift() || '').replace(/^v/, '');
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`unknown showcase option: ${token}`);
  }
  options.repo = path.resolve(options.repo);
  return { action, options };
}

function summary(result) {
  const { html, previous, facts, ...rest } = result;
  return { ...rest, mode: rest.mode || facts?.release?.mode, version: rest.version || facts?.release?.version, adapter: rest.adapter || facts?.adapter };
}

function withRun(result, action, options) {
  const writes = action === 'init' || action === 'build';
  return { target: options.repo, action, run: writes ? (options.apply ? 'applied' : 'dry-run') : 'read-only', ...result };
}

export async function runProjectShowcaseCli(argv, io = {}) {
  const stdout = io.stdout || ((text) => process.stdout.write(text));
  const { action, options } = parseArgs(argv);
  if (options.help || !ACTIONS.has(action)) {
    if (!options.help && action) throw new Error(`unknown showcase action: ${action}`);
    stdout(`${projectShowcaseUsage()}\n`);
    return { exitCode: 0, status: 'help' };
  }
  let result;
  let exitCode = 0;
  const lines = [];
  if (action === 'facts') {
    const paths = showcasePaths(options.repo);
    const scaffold = showcaseScaffold(options.repo);
    let facts = null;
    try {
      facts = deriveShowcaseFacts(options.repo, scaffold, paths);
    } catch (error) {
      facts = { error: error.message };
    }
    result = { status: 'pass', paths, release: facts.release, adapter: facts.adapter, inventory: facts.inventory || null, hint: scaffold._inventoryHint };
    lines.push(`Showcase facts: ${facts.release?.name || ''} ${facts.release?.mode === 'versioned' ? `v${facts.release.version} (${facts.release.versionSource})` : 'unversioned'} · adapter ${facts.adapter}`);
    lines.push(`Showcase directory: ${paths.dir}`);
  } else if (action === 'init') {
    result = initProjectShowcase(options.repo, { apply: options.apply });
    lines.push(`Showcase init (${options.apply ? 'apply' : 'dry-run'}): ${result.planned.length ? result.planned.join(', ') : 'nothing to create'} · mode ${result.mode}`);
  } else if (action === 'build') {
    result = options.apply ? await applyProjectShowcase(options.repo) : await buildProjectShowcase(options.repo);
    const verb = !options.apply ? 'dry-run' : result.written ? 'written' : 'unchanged';
    lines.push(`Showcase build: ${result.status} (${verb}) ${result.paths?.output || ''}`);
    if (result.facts) lines.push(`${result.facts.release.mode === 'versioned' ? `v${result.facts.release.version}` : 'unversioned'} · adapter ${result.facts.adapter} · digest ${result.digest} · generated ${result.generatedAt}`);
    if (result.status !== 'pass') exitCode = 1;
  } else {
    result = await inspectProjectShowcase(options.repo, { expectedVersion: options.version || undefined });
    lines.push(`Showcase check: ${result.status}${result.mode ? ` (${result.mode}${result.version ? ` v${result.version}` : ''})` : ''}`);
    if (result.status === 'stale' && (result.mode === 'versioned' || options.version)) exitCode = 1;
  }
  for (const issue of result.issues || []) lines.push(`- ${issue}`);
  stdout(options.json ? `${JSON.stringify(summary(withRun(result, action, options)), null, 2)}\n` : `${lines.join('\n')}\n`);
  return { exitCode, status: result.status };
}
