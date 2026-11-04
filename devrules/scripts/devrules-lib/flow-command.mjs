import path from 'node:path';

import { resolveHostCapabilities } from '../../hooks/host-capability-registry.mjs';
import { activeWorkflowSessionContext } from '../../hooks/workflow-session-core.mjs';
import { compactRoutingResult, executeRoutingQuery } from './routing-command.mjs';
import { runWorkflowCli } from './workflow-command.mjs';
import { runLifecycleOverview } from './lifecycle-overview.mjs';
import {
  finalizeContextBoundary,
  projectBoundaryHostSupport,
  selectContextBoundary,
} from './context-boundary-core.mjs';
import { renderFlowProjection } from './flow-projection-core.mjs';
import { buildAdaptiveFlowProjection } from './adaptive-flow-projection.mjs';
import { projectWorkflowSessionContext } from './session-context-projection.mjs';

function parsedValue(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null') return null;
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  return value;
}

function parseFact(raw) {
  const text = String(raw || '');
  const separator = text.indexOf('=');
  if (separator < 1) throw new Error('--fact requires key=value');
  return [text.slice(0, separator), parsedValue(text.slice(separator + 1))];
}

export function parseFlowArgs(argv) {
  const [mode, ...tokens] = argv;
  if (!mode || ['help', '--help', '-h'].includes(mode)) return { help: true };
  if (!['explain', 'map'].includes(mode)) throw new Error(`Unknown flow mode: ${mode}`);
  const args = {
    mode,
    repo: process.cwd(),
    host: 'generic',
    prompt: '',
    relPaths: [],
    command: '',
    facts: {},
    events: [],
    maxRoutes: 5,
    stage: 'activation',
    scope: 'current',
    initiativeId: '',
    threadState: '',
    handoffState: '',
    dataRoot: '',
    json: false,
    help: false,
  };
  const values = [...tokens];
  while (values.length) {
    const token = values.shift();
    if (token === '--repo') args.repo = values.shift();
    else if (token === '--host') args.host = values.shift();
    else if (token === '--prompt' || token === '--task') args.prompt = values.shift();
    else if (token === '--path') args.relPaths.push(values.shift());
    else if (token === '--command') args.command = values.shift();
    else if (token === '--fact') {
      const [key, value] = parseFact(values.shift());
      args.facts[key] = value;
    } else if (token === '--event') args.events.push(values.shift());
    else if (token === '--max-routes') args.maxRoutes = Number(values.shift());
    else if (token === '--stage') args.stage = values.shift();
    else if (token === '--scope') args.scope = values.shift();
    else if (token === '--initiative') args.initiativeId = values.shift();
    else if (token === '--thread-state') args.threadState = values.shift();
    else if (token === '--handoff-state') args.handoffState = values.shift();
    else if (token === '--data-root') args.dataRoot = values.shift();
    else if (token === '--json') args.json = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else if (token === '--apply' || token === '--dry-run') {
      throw new Error('flow projection is read-only and accepts no mutation flag');
    } else throw new Error(`Unknown flow argument: ${token}`);
  }
  args.repo = path.resolve(String(args.repo || process.cwd()));
  if (!Number.isSafeInteger(args.maxRoutes) || args.maxRoutes < 1 || args.maxRoutes > 20) {
    throw new Error('--max-routes must be an integer from 1 to 20');
  }
  if (!['activation', 'before_completion', 'pre_release'].includes(args.stage)) {
    throw new Error('--stage must be activation, before_completion, or pre_release');
  }
  if (!['current', 'product-development'].includes(args.scope)) {
    throw new Error('--scope must be current or product-development');
  }
  if (args.relPaths.some((value) => typeof value !== 'string' || !value)) {
    throw new Error('--path requires a relative path');
  }
  if (args.events.some((value) => typeof value !== 'string' || !value)) {
    throw new Error('--event requires an event name');
  }
  if (mode === 'explain'
    && !args.prompt
    && !args.command
    && !args.relPaths.length
    && !args.events.length) {
    throw new Error('flow explain requires --prompt, --path, --command, or --event evidence');
  }
  return args;
}

export function flowUsage() {
  return `devrules flow

Usage:
  devrules flow explain --repo <dir> --prompt <task> [--host <host>] [--path <rel>]... [--command <text>] [--fact <key=value>]... [--event <name>]... [--stage <stage>] [--json]
  devrules flow map --repo <dir> [--scope current|product-development] [--host <host>] [--fact <key=value>]... [--json]

The command composes the current Routing receipt, Workflow Activation plan,
Lifecycle Overview, Workflow Session context, and Context Boundary projection.
It is a read-only facade: every Route, Workflow, Capability, Phase, Goal,
Session, evidence, and authority remains owned by its existing source.`;
}

function factValue(value) {
  if (value === null) return 'null';
  return String(value);
}

function workflowArgv(args) {
  const values = [
    'evaluate',
    '--repo', args.repo,
    '--host', args.host,
    '--stage', args.stage,
    '--max-routes', String(args.maxRoutes),
  ];
  if (args.prompt) values.push('--prompt', args.prompt);
  if (args.command) values.push('--command', args.command);
  for (const relPath of args.relPaths) values.push('--path', relPath);
  for (const event of args.events) values.push('--event', event);
  for (const [key, value] of Object.entries(args.facts)) values.push('--fact', `${key}=${factValue(value)}`);
  return values;
}

function routingInput(args) {
  return {
    repo: args.repo,
    prompt: String(args.prompt || ''),
    relPaths: args.relPaths,
    command: String(args.command || ''),
    maxRoutes: args.maxRoutes,
    recoveryMode: 'on-anomaly',
    rejectedRoutes: [],
    facts: args.facts,
    events: args.events,
  };
}

function noRouting() {
  return {
    schemaVersion: 1,
    status: 'not-requested',
    assessment: null,
    routes: [],
    requiredReads: [],
    unresolved: [],
    recovery: [],
    receiptId: '',
    inputProvenance: null,
    interpretation: { status: 'not-requested', changed: false, ambiguities: [] },
  };
}

function fallbackLifecycle(repo, error) {
  return {
    schemaVersion: 1,
    command: 'lifecycle overview',
    status: 'fail',
    repo,
    generatedAt: new Date().toISOString(),
    error: error instanceof Error ? error.message : String(error),
    initiativeId: '',
    currentBrief: {
      state: 'indeterminate',
      phase: { status: 'unknown', value: '', source: '', candidates: [] },
      outcome: { status: 'unknown', value: '', source: '' },
      responsible: { status: 'unassigned' },
      work: {},
      waiting: [],
      evidence: [],
      nextActions: [],
      completionBoundary: { status: 'unavailable' },
    },
    flowSignals: [],
    dataQuality: { sources: [], conflicts: [] },
  };
}

function currentOwner(plan, routing) {
  const activation = plan.activations?.find(({ dependency }) => dependency !== true)
    || plan.activations?.[0];
  if (activation) return { id: activation.routeId, kind: 'workflow', target: activation.target };
  const route = routing.routes.find(({ dependency }) => dependency !== true) || routing.routes[0];
  return route ? { id: route.id, kind: 'workflow', target: route.target } : null;
}

export async function buildFlowCommandResult(args, dependencies = {}) {
  const routeQuery = dependencies.routeQuery || executeRoutingQuery;
  const workflowCli = dependencies.workflowCli || runWorkflowCli;
  const lifecycleOverview = dependencies.lifecycleOverview || runLifecycleOverview;
  const activeSession = dependencies.activeSession || activeWorkflowSessionContext;
  const resolveCapabilities = dependencies.resolveCapabilities || resolveHostCapabilities;
  const taskEvidence = Boolean(args.prompt || args.command || args.relPaths.length || args.events.length);
  const [workflow, lifecycleResult, rawSession] = await Promise.all([
    workflowCli(workflowArgv(args), { stdout: () => {}, stderr: () => {} }),
    lifecycleOverview({
      repo: args.repo,
      initiativeId: args.initiativeId,
      threadState: args.threadState,
      handoffState: args.handoffState,
    }).catch((error) => fallbackLifecycle(args.repo, error)),
    activeSession({ repo: args.repo, dataRoot: args.dataRoot || undefined }),
  ]);
  const plan = workflow.result;
  let routing = noRouting();
  if (taskEvidence) {
    const execution = routeQuery(routingInput(args));
    routing = compactRoutingResult(execution.result);
  }
  const session = projectWorkflowSessionContext(rawSession);
  const routeIds = taskEvidence
    ? routing.routes.map(({ id }) => id)
    : [...new Set([...(plan.routing?.selectedRoutes || []), ...(session.routes || [])])];
  const phaseId = lifecycleResult.currentBrief?.phase?.value || '';
  const selectedBoundary = selectContextBoundary({
    ...args.facts,
    host: args.host,
    phaseId,
    routeIds,
    session,
    currentOwner: currentOwner(plan, routing),
  });
  const capabilityResolution = selectedBoundary.requiredCapabilityIds.length
    ? resolveCapabilities(args.host, selectedBoundary.requiredCapabilityIds, { minimumEvidenceLevel: 'E1' })
    : null;
  const boundary = finalizeContextBoundary(
    selectedBoundary,
    projectBoundaryHostSupport(selectedBoundary, capabilityResolution),
    [
      routing.receiptId,
      plan.planId,
      session.sessionId ? `workflow-session:${session.sessionId}` : '',
      capabilityResolution?.sliceDigest || '',
    ],
  );
  return buildAdaptiveFlowProjection({
    mode: args.mode,
    scope: args.scope,
    repoName: path.basename(args.repo),
    routing,
    plan,
    lifecycle: lifecycleResult,
    session,
    boundary,
  });
}

export async function runFlowCli(argv, io = {}, dependencies = {}) {
  const args = parseFlowArgs(argv);
  if (args.help) {
    io.stdout?.(`${flowUsage()}\n`);
    return { exitCode: 0, result: null };
  }
  const result = await buildFlowCommandResult(args, dependencies);
  io.stdout?.(`${args.json ? JSON.stringify(result, null, 2) : renderFlowProjection(result)}\n`);
  return {
    exitCode: ['ambiguous', 'indeterminate'].includes(result.status) ? 2 : 0,
    result,
  };
}
