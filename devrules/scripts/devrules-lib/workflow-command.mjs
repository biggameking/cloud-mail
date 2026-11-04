import fs from 'node:fs';
import path from 'node:path';

import {
  buildWorkflowActivationPlan,
  normalizeActivationContract,
  verifyWorkflowActivationPlan,
} from '../../hooks/workflow-activation-core.mjs';
import { collectHookTargets } from '../../hooks/cursor-routing-core.mjs';
import {
  workflowHostProfile,
  workflowHostProfiles,
} from '../../hooks/workflow-host-adapters.mjs';
import {
  executeRoutingQuery,
} from './routing-command.mjs';
import { loadRoutingCatalog } from './routing-catalog.mjs';
import { runWorkflowSessionCommand } from './workflow-session-command.mjs';
import { recordWorkflowReceipt } from '../../hooks/workflow-liveness-core.mjs';

function parseFact(raw) {
  const separator = raw.indexOf('=');
  if (separator < 1) throw new Error('--fact requires key=value');
  const key = raw.slice(0, separator);
  const value = raw.slice(separator + 1);
  return [key, value === 'true' ? true
    : value === 'false' ? false
    : value === 'null' ? null
    : /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value)
    : value];
}

function parseWorkflowArgs(argv) {
  const args = {
    repo: process.cwd(),
    prompt: '',
    relPaths: [],
    command: '',
    facts: {},
    events: [],
    selectedRoutes: [],
    maxRoutes: 5,
    host: 'generic',
    stage: '',
    plan: '',
    evidence: '',
    input: '',
    receipt: '',
    session: '',
    sessionRef: '',
    text: '',
    dataRoot: '',
    apply: false,
    json: false,
    help: false,
  };
  const values = [...argv];
  while (values.length) {
    const token = values.shift();
    if (token === '--repo') args.repo = values.shift();
    else if (token === '--prompt') args.prompt = values.shift();
    else if (token === '--path') args.relPaths.push(values.shift());
    else if (token === '--command') args.command = values.shift();
    else if (token === '--fact') {
      const [key, value] = parseFact(String(values.shift() || ''));
      args.facts[key] = value;
    } else if (token === '--event') args.events.push(values.shift());
    else if (token === '--select') args.selectedRoutes.push(values.shift());
    else if (token === '--max-routes') args.maxRoutes = Number(values.shift());
    else if (token === '--host') args.host = values.shift();
    else if (token === '--stage') args.stage = values.shift();
    else if (token === '--completion-scope') {
      args.completionScope = values.shift();
      if (!['risk-scoped', 'all-obligations'].includes(args.completionScope)) {
        throw new Error('--completion-scope must be risk-scoped or all-obligations');
      }
    } else if (token === '--plan') args.plan = values.shift();
    else if (token === '--evidence') args.evidence = values.shift();
    else if (token === '--input') args.input = values.shift();
    else if (token === '--receipt') args.receipt = values.shift();
    else if (token === '--session') args.session = values.shift();
    else if (token === '--session-ref') args.sessionRef = values.shift();
    else if (token === '--text') args.text = values.shift();
    else if (token === '--data-root') args.dataRoot = values.shift();
    else if (token === '--apply') args.apply = true;
    else if (token === '--dry-run') args.apply = false;
    else if (token === '--json') args.json = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown workflow argument: ${token}`);
  }
  args.repo = path.resolve(String(args.repo || process.cwd()));
  if (!Number.isSafeInteger(args.maxRoutes) || args.maxRoutes < 1 || args.maxRoutes > 20) {
    throw new Error('--max-routes must be an integer from 1 to 20');
  }
  if (args.relPaths.some((value) => typeof value !== 'string' || !value)) {
    throw new Error('--path requires a relative path');
  }
  if (args.events.some((value) => typeof value !== 'string' || !value)) {
    throw new Error('--event requires an event name');
  }
  if (args.selectedRoutes.some((id) => !/^[a-z0-9][a-z0-9-]*$/.test(String(id || '')))) {
    throw new Error('--select requires a stable route id or none');
  }
  return args;
}

function usage() {
  return `devrules workflow

Usage:
  devrules workflow evaluate --repo <dir> [--prompt <task>] [--path <rel>]... [--command <text>] [--fact <key=value>]... [--event <name>]... [--select <route-id>|none]... [--host generic|codex|claude-code|cursor|pi] [--stage activation|before_completion|pre_release] [--json]
  devrules workflow status --plan <plan.json> [--evidence <evidence.json>] [--stage activation|before_completion|pre_release] [--json]
  devrules workflow verify --plan <plan.json> --evidence <evidence.json> [--stage activation|before_completion|pre_release] [--json]
  devrules workflow session init --repo <dir> --session-ref <stable-ref> --plan <plan.json> [--dry-run|--apply] [--json]
  devrules workflow session observe --repo <dir> --session <id> --input <observation.json> [--dry-run|--apply] [--json]
  devrules workflow session bind-authority --repo <dir> --session <id> --receipt <authorization-id> [--dry-run|--apply] [--json]
  devrules workflow session attempt --repo <dir> --session <id> --input <attempt.json> [--dry-run|--apply] [--json]
  devrules workflow session status|gate|complete --repo <dir> --session <id> [--stage before_completion|pre_release] [--completion-scope risk-scoped|all-obligations] [--dry-run|--apply] [--json]
  devrules workflow session context --repo <dir> [--session <id>] [--json]
  devrules workflow receipt --repo <dir> --session <session-ref> --text '<devrules-... />' [--dry-run|--apply] [--json]
  devrules workflow hosts [--json]

The activation plan contains no raw prompt or command. Verification evidence
accepts only stable obligation ids, controlled status/outcome values, and
privacy-safe receipt/artifact/test/repository references or sha256 digests.`;
}

function readJson(filePath, label) {
  if (!filePath) throw new Error(`${label} requires a file path`);
  const resolved = path.resolve(filePath);
  let text;
  try {
    text = fs.readFileSync(resolved, 'utf8');
  } catch (error) {
    throw new Error(`${label} cannot read ${resolved}: ${error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`);
  }
}

function renderPlan(plan) {
  const lines = [
    `Workflow activation plan: ${plan.status}`,
    `Plan: ${plan.planId}`,
    `Host: ${plan.host.id} tier ${plan.host.tier}`,
    `Completion policy: ${plan.enforcement}; host evidence: ${plan.host.evidenceScope || 'registry-only'}; observed end-to-end enforcement: ${plan.host.guarantees.endToEndEnforced}`,
    `Assurance: ${plan.assurance?.profile || 'legacy'}; required=${plan.assurance?.summary?.requiredObligationCount ?? plan.summary?.pending ?? 0}; recommended=${plan.assurance?.summary?.recommendedObligationCount ?? 0}`,
    `Routes: ${plan.routing.selectedRoutes.join(', ') || '-'}`,
  ];
  if (plan.summary.requiredSkills.length) lines.push(`Required skills: ${plan.summary.requiredSkills.join(', ')}`);
  if (plan.routing.promptIntent?.outcomeMode?.writeScope === 'documents_only') {
    lines.push('Write scope: requested document artifacts only; no code, runtime or configuration changes.');
  }
  if (plan.summary.requiredEvidence.length) lines.push(`Completion evidence: ${plan.summary.requiredEvidence.join(', ')}`);
  if (plan.host.missingCapabilities.length) lines.push(`Degraded capabilities: ${plan.host.missingCapabilities.join(', ')}`);
  return lines.join('\n');
}

function renderVerification(receipt) {
  const lines = [`Workflow verification: ${receipt.status}`, `Plan: ${receipt.planId}`];
  for (const item of receipt.missing || []) lines.push(`MISSING ${item.obligationId}: ${item.reason}`);
  for (const item of receipt.requiredFollowupRoutes || []) {
    lines.push(`FOLLOWUP ${item.routeId}: decision ${item.decisionId}=${item.outcome}`);
  }
  for (const issue of receipt.issues || []) lines.push(`INVALID ${issue}`);
  return lines.join('\n');
}

function workflowEvaluationExitCode(plan, interpretation) {
  if (interpretation?.status === 'ambiguous') return 2;
  const completionBoundary = ['before_completion', 'pre_release'].includes(plan?.stage)
    && plan?.host?.guarantees?.completionGateRequested === true
    && plan?.host?.guarantees?.endToEndEnforced !== true;
  return completionBoundary ? 2 : 0;
}

function writeOutput(value, args, io, textRenderer) {
  io.stdout?.(args.json ? `${JSON.stringify(value, null, 2)}\n` : `${textRenderer(value)}\n`);
}

async function applyFactTransitions(execution, args) {
  const routes = [...(execution.result.routes || [])];
  if (!Object.keys(args.facts).length || routes.length === 0) return routes;
  const catalog = await loadRoutingCatalog(execution.root);
  const nodes = new Map(catalog.nodes.map((node) => [node.id, node]));
  const selectedIds = new Set(routes.map(({ id }) => id));
  const prefix = execution.root === args.repo ? '' : 'devrules';
  for (const route of [...routes]) {
    const source = nodes.get(route.id);
    for (const decision of source?.activationContract?.decisions || []) {
      const transition = decision.activateRoute;
      if (!transition || !transition.whenOutcomes?.includes(args.facts[decision.fact])) continue;
      if (selectedIds.has(transition.routeId)) continue;
      const target = nodes.get(transition.routeId);
      if (!target) continue;
      const targets = collectHookTargets(target, {
        prefix,
        context: { text: execution.result.interpretation?.interpretedText || args.prompt, facts: args.facts },
      });
      routes.push({
        id: target.id,
        domain: target.domain,
        target: targets.primaryTarget,
        invocationPolicy: targets.invocationPolicy,
        requiredReads: targets.requiredReads,
        conditionalRoutes: targets.conditionalRoutes,
        suggestedAssets: targets.suggestedAssets,
        authorityGates: targets.authorityGates,
        skipPolicy: targets.skipPolicy,
        protectedAction: targets.protectedAction,
        activationContract: normalizeActivationContract(target.activationContract),
        dependency: false,
        hit: `decision:${route.id}:${decision.id}`,
      });
      selectedIds.add(target.id);
    }
  }
  return routes;
}

function normalizeWorkflowRouteTargets(routes, { sourceRoot = false } = {}) {
  if (!sourceRoot) return routes;
  const normalizeTarget = (target) => String(target || '').replace(/^devrules\//, '');
  return routes.map((route) => ({
    ...route,
    target: normalizeTarget(route.target),
    requiredReads: (route.requiredReads || []).map(normalizeTarget),
    conditionalRoutes: (route.conditionalRoutes || []).map(normalizeTarget),
    suggestedAssets: (route.suggestedAssets || []).map(normalizeTarget),
    authorityGates: (route.authorityGates || []).map(normalizeTarget),
  }));
}

export async function runWorkflowCli(argv, io = {}) {
  const values = [...argv];
  const action = values.shift() || '';
  const sessionAction = action === 'session' ? values.shift() || '' : '';
  if (!action || ['--help', '-h', 'help'].includes(action)) {
    io.stdout?.(`${usage()}\n`);
    return { exitCode: 0, result: null };
  }
  const args = parseWorkflowArgs(values);
  if (args.help) {
    io.stdout?.(`${usage()}\n`);
    return { exitCode: 0, result: null };
  }
  if (action === 'session') {
    const result = await runWorkflowSessionCommand(sessionAction, args);
    writeOutput(result, args, io, (value) => value.context
      || `${value.command || 'workflow session'}: ${value.status || 'report'}${value.session?.sessionId ? ` (${value.session.sessionId})` : ''}`);
    return { exitCode: result.blocked === true ? 2 : 0, result };
  }
  // Private receipt channel for the active continuation contract: the tag is
  // stored for the next Stop decision and never appears in a visible reply.
  if (action === 'receipt') {
    if (!/^[a-f0-9]{24}$/.test(args.session)) throw new Error('--session requires the 24-character session reference from the workflow context');
    const options = { repo: args.repo, sessionRef: args.session, ...(args.dataRoot ? { dataRoot: path.resolve(args.dataRoot) } : {}) };
    const result = args.apply
      ? { schemaVersion: 1, command: 'workflow receipt', ...await recordWorkflowReceipt({ text: args.text }, options) }
      : { schemaVersion: 1, command: 'workflow receipt', status: 'dry-run' };
    writeOutput(result, args, io, (value) => `workflow receipt: ${value.status}${value.kind ? ` (${value.kind})` : ''}`);
    return { exitCode: 0, result };
  }
  if (action === 'hosts') {
    const result = {
      schemaVersion: 1,
      adapterMethods: [
        'onSessionStart', 'onPrompt', 'onBeforeTool', 'onAfterTool',
        'onTurnEnd', 'injectContext', 'appendReceipt',
      ],
      hosts: workflowHostProfiles(),
    };
    writeOutput(result, args, io, (value) => value.hosts
      .map((host) => `${host.id}: tier ${host.tier}; ${host.capabilities.join(', ')}`)
      .join('\n'));
    return { exitCode: 0, result };
  }
  if (action === 'evaluate') {
    const execution = executeRoutingQuery({
      repo: args.repo,
      prompt: String(args.prompt || ''),
      relPaths: args.relPaths,
      command: String(args.command || ''),
      maxRoutes: args.maxRoutes,
      recoveryMode: 'on-anomaly',
      rejectedRoutes: [],
      selectedRoutes: args.selectedRoutes,
      facts: args.facts,
      events: args.events,
    });
    const routes = normalizeWorkflowRouteTargets(
      await applyFactTransitions(execution, args),
      { sourceRoot: execution.root === args.repo },
    );
    const routing = execution.result;
    const result = buildWorkflowActivationPlan(routes, {
      routingReceipt: routing.receipt,
      hostProfile: workflowHostProfile(args.host),
      stage: args.stage || 'activation',
      assuranceFacts: args.facts,
    });
    writeOutput(result, args, io, renderPlan);
    return { exitCode: workflowEvaluationExitCode(result, routing.interpretation), result };
  }
  if (action === 'status' || action === 'verify') {
    const plan = readJson(args.plan, '--plan');
    const evidence = args.evidence
      ? readJson(args.evidence, '--evidence')
      : { schemaVersion: 1, planId: plan.planId, observations: [] };
    const result = verifyWorkflowActivationPlan(plan, evidence, { stage: args.stage || 'before_completion' });
    writeOutput(result, args, io, renderVerification);
    return { exitCode: action === 'verify' && result.status !== 'pass' ? 2 : 0, result };
  }
  throw new Error(`Unknown workflow action: ${action}`);
}
