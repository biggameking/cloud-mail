#!/usr/bin/env node
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkedPath, readBounded, sha256, exactKeys } from './paths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const INPUT_LIMIT = 64 * 1024;
const CONTEXT_LIMIT = 6000;

async function optionalFile(file) {
  try { await readBounded(file); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

async function marker(file) {
  try {
    const info = await fs.lstat(file);
    if (info.isSymbolicLink()) throw new Error('symlink-path-rejected');
    if (!info.isFile() && !info.isDirectory()) throw new Error('unexpected-path-type');
    return true;
  } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

async function authorityFor(repo, root) {
  let current = repo;
  // Stop at the first checkout boundary, including a linked worktree's .git
  // file. Never run Git or follow the file's private gitdir merely to route.
  for (let depth = 0; depth < 64; depth += 1) {
    const local = path.join(current, 'devrules');
    const localEntry = await optionalFile(path.join(local, 'always-readme.md'));
    const localRouting = await optionalFile(path.join(local, 'routing', 'root.json'));
    if (localEntry !== localRouting) throw new Error('partial-project-authority');
    if (localEntry) return { root: local, queryRepo: current, referenceRoot: current, projectRoot: current };
    if (current === root || await marker(path.join(current, '.git'))) {
      return { root, queryRepo: root, referenceRoot: root, projectRoot: current };
    }
    const parent = path.dirname(current);
    if (parent === current) return { root, queryRepo: root, referenceRoot: root, projectRoot: repo };
    current = parent;
  }
  throw new Error('project-discovery-over-budget');
}

function referencePath(base, value) {
  if (typeof value !== 'string' || !value || /[\x00-\x1f]/u.test(value)
    || path.isAbsolute(value) || value.includes('\\') || value.split('/').includes('..')) {
    throw new Error('unsafe-owner-reference');
  }
  return path.join(base, value);
}

async function defaultOwners(root) {
  // Always execute the installed/trusted DevRules source, never JavaScript from
  // a task repository. Project route manifests are data consumed by this owner.
  const load = (relative) => import(pathToFileURL(path.join(root, relative)).href);
  const routing = await load('scripts/devrules-lib/routing-command.mjs');
  const activation = await load('hooks/workflow-activation-core.mjs');
  const hosts = await load('hooks/workflow-host-adapters.mjs');
  return { ...routing, ...activation, ...hosts };
}

export async function executeBridge(request, options = {}) {
  exactKeys(request, ['schemaVersion', 'operation', 'repo', 'prompt']);
  if (request.schemaVersion !== 1 || !['status', 'route'].includes(request.operation)
    || typeof request.prompt !== 'string' || Buffer.byteLength(request.prompt) > 48 * 1024
    || (request.operation === 'status' && request.prompt !== '')) throw new Error('invalid-bridge-request');
  const repo = await checkedPath(request.repo);
  const root = await checkedPath(options.templateRoot || ROOT);
  const authority = await authorityFor(repo, root);
  const entry = path.join(authority.root, 'always-readme.md');
  const entryBytes = await readBounded(entry);
  if (!entryBytes.toString('utf8').trim()) throw new Error('operating-contract-empty');
  const entryDigest = sha256(entryBytes);
  const base = {
    schemaVersion: 1, host: 'hermes', operation: request.operation, repo, projectRoot: authority.projectRoot,
    authority: { root: authority.root, entry, entryDigest },
    cli: [process.execPath, path.join(root, 'scripts/devrules.mjs')],
    enforcement: 'instruction-and-routing', runtimeVerified: false,
    readinessScope: request.operation === 'route' ? 'route-resolution' : 'entry-readability',
    limitations: ['no-completion-gate', 'no-tool-policy-gate', 'no-sandbox', 'no-new-execution-authority'],
  };
  const intro = [
    'DevRules Hermes host context (routing advice, not execution authorization).',
    `Project: ${JSON.stringify(authority.projectRoot)}; observed working directory: ${JSON.stringify(repo)}`,
    `Read the complete operating contract first: ${JSON.stringify(entry)}`,
    `Operating-contract SHA-256: ${entryDigest}. Re-read when this digest changes.`,
    'Then read the project AGENTS.md and only the selected owner files. Preserve project truth and live Skill authority.',
    `Canonical CLI argv prefix: ${JSON.stringify(base.cli)}`,
    'For required Skills use exact-id skills dispatch resolve --skill <id> --json; a fuzzy query does not satisfy a required Skill. Use skills route only for additional discovery.',
    'Use the existing workflow/Goal/Watcher/evidence owners. This adapter neither verifies completion nor grants tools, credentials, publication, model changes or autonomous execution.',
  ];
  if (intro.join('\n').length > CONTEXT_LIMIT) throw new Error('context-over-budget');
  if (request.operation === 'status') return { ...base, status: 'ready', context: intro.join('\n') };
  const owners = options.owners || await defaultOwners(root);
  const args = owners.parseRoutingArgs([]);
  Object.assign(args, { repo: authority.queryRepo, prompt: request.prompt });
  const execution = owners.executeRoutingQuery(args);
  if (path.resolve(execution.root) !== authority.root) throw new Error('routing-authority-mismatch');
  const routed = owners.compactRoutingResult(execution.result);
  const plan = owners.buildWorkflowActivationPlan(execution.result.routes || [], {
    hostProfile: owners.workflowHostProfile('hermes'), routingReceipt: execution.result.receipt || null,
  });
  const selected = [...new Set([
    ...(routed.routes || []).map((route) => route.target), ...(routed.requiredReads || []),
    ...(plan.obligations || []).filter((item) => item.kind === 'read').map((item) => item.target),
  ])].map((relative) => referencePath(authority.referenceRoot, relative));
  const obligations = (plan.obligations || []).filter((item) => item.kind !== 'read');
  const gaps = { legacy: plan.host?.missingCapabilities || [],
    canonical: plan.host?.missingCanonicalCapabilities || [],
    degraded: plan.host?.degradedCanonicalCapabilities || [] };
  const context = [...intro,
    `Routing: ${routed.status}; activation: ${plan.status}; receipt: ${routed.receiptId}.`,
    ...selected.map((file) => `Read owner: ${JSON.stringify(file)}`),
    `Exact non-read obligations: ${JSON.stringify(obligations)}`,
    `Host capability gaps: ${JSON.stringify(gaps)}. Resolve through the existing workflow verification path; never claim equivalent enforcement.`,
    ...(routed.unresolved?.length ? [`Unresolved routes: ${JSON.stringify(routed.unresolved)}. Resolve before relying on this route.`] : []),
  ].join('\n');
  const response = { ...base,
    status: execution.exitCode || routed.unresolved?.length || !['active', 'ready'].includes(plan.status) ? 'degraded' : 'ready',
    routing: { status: routed.status, receiptId: routed.receiptId, activation: plan.status, planId: plan.planId },
    context,
  };
  if (context.length > CONTEXT_LIMIT) {
    // Do not truncate away a required owner. The native CLI can return the full
    // current closure; the user prompt is neither echoed nor written to disk.
    response.status = 'degraded';
    response.context = [...intro,
      'The complete route exceeds this host context budget; no owner list was partially injected.',
      'Run the canonical CLI workflow evaluate --repo <authority query root> --prompt <current task> --host hermes --json; consume all reads, exact Skills, actions, artifacts, evidence and decisions from that complete plan.',
      `Routing authority query root: ${JSON.stringify(authority.queryRepo)}`,
    ].join('\n');
    response.routing.reason = 'context-over-budget';
  }
  return response;
}

export async function main(input = process.stdin, output = process.stdout) {
  try {
    const chunks = [];
    let length = 0;
    for await (const chunk of input) {
      const bytes = Buffer.from(chunk);
      length += bytes.length;
      if (length > INPUT_LIMIT) throw new Error('input-over-budget');
      chunks.push(bytes);
    }
    const response = await executeBridge(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    output.write(`${JSON.stringify(response)}\n`);
    return 0;
  } catch (error) {
    const known = new Set(['partial-project-authority', 'project-discovery-over-budget',
      'parent-traversal-rejected', 'symlink-path-rejected', 'operating-contract-empty',
      'context-over-budget', 'routing-authority-mismatch', 'unsafe-owner-reference']);
    const reason = known.has(error.message) ? error.message : 'project-or-source-unavailable';
    output.write(`${JSON.stringify({ schemaVersion: 1, host: 'hermes', status: 'unavailable', reason,
      context: 'DevRules adapter unavailable: validate the exact project, installation and canonical routing source. Do not claim DevRules checks passed. No raw task or source output was logged.',
    })}\n`);
    return 1;
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
