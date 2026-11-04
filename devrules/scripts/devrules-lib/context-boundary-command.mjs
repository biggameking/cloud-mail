import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { resolveHostCapabilities } from '../../hooks/host-capability-registry.mjs';
import { activeWorkflowSessionContext } from '../../hooks/workflow-session-core.mjs';
import { compactRoutingResult, executeRoutingQuery } from './routing-command.mjs';
import {
  finalizeContextBoundary,
  projectBoundaryHostSupport,
  selectContextBoundary,
} from './context-boundary-core.mjs';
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

export function parseContextBoundaryArgs(argv) {
  const args = {
    repo: process.cwd(),
    host: 'generic',
    prompt: '',
    relPaths: [],
    command: '',
    facts: {},
    events: [],
    maxRoutes: 5,
    dataRoot: '',
    input: '',
    json: false,
    help: false,
  };
  const values = [...argv];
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
    else if (token === '--data-root') args.dataRoot = values.shift();
    else if (token === '--input') args.input = values.shift();
    else if (token === '--json') args.json = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else if (token === '--apply' || token === '--dry-run') {
      throw new Error('session boundary is read-only and accepts no mutation flag');
    } else throw new Error(`Unknown session boundary argument: ${token}`);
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
  return args;
}

export function contextBoundaryUsage() {
  return `devrules session boundary

Usage:
  devrules session boundary --repo <dir> [--host <host>] [--prompt <task>]
    [--path <rel>]... [--command <text>] [--fact <key=value>]...
    [--event <name>]... [--input <facts.json>] [--data-root <dir>] [--json]

Returns one of the existing context-boundary outcomes without executing it:
continue-current, compact-current, isolate-side-inquiry,
same-phase-recovery-handoff, lifecycle-phase-handoff,
await-external-change, authority-handoff, start-bounded-new-task, or
stop-after-current-phase. Token count is advisory only. The command never
compacts context, starts or closes tasks, retries work, or mutates lifecycle,
Goal, Session, repository, device, or external state.`;
}

async function readInput(filePath) {
  if (!filePath) return {};
  const resolved = path.resolve(filePath);
  const value = JSON.parse(await fs.readFile(resolved, 'utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('--input must contain one JSON object');
  }
  return value;
}

function repoRef(repo) {
  return `sha256:${crypto.createHash('sha256').update(path.resolve(repo)).digest('hex').slice(0, 24)}`;
}

function currentOwner(routing) {
  const route = routing.routes.find(({ dependency }) => dependency !== true) || routing.routes[0];
  return route ? { id: route.id, kind: 'workflow', target: route.target } : null;
}

function renderBoundary(result) {
  const lines = [
    `Context boundary: ${result.outcome} (${result.status})`,
    `Owner: ${result.owner.id} -> ${result.owner.target}`,
    `Reason: ${result.reasonCodes.join(', ') || '-'}`,
    `Action: ${result.requiredAction.value}`,
    `Host support: ${result.hostSupport.status}`,
  ];
  if (result.limitations.length) lines.push(`Limitations: ${result.limitations.join(', ')}`);
  return lines.join('\n');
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

export async function buildContextBoundaryReport(args, dependencies = {}) {
  const readFacts = dependencies.readInput || readInput;
  const getSession = dependencies.activeSession || activeWorkflowSessionContext;
  const routeQuery = dependencies.routeQuery || executeRoutingQuery;
  const resolveCapabilities = dependencies.resolveCapabilities || resolveHostCapabilities;
  const fileFacts = await readFacts(args.input);
  const facts = { ...fileFacts, ...args.facts };
  const rawSession = await getSession({
    repo: args.repo,
    dataRoot: args.dataRoot || undefined,
  });
  const session = projectWorkflowSessionContext(rawSession);
  const routeRequested = Boolean(args.prompt || args.command || args.relPaths.length || args.events.length);
  let routing = noRouting();
  if (routeRequested) {
    const execution = routeQuery({
      repo: args.repo,
      prompt: String(args.prompt || ''),
      relPaths: args.relPaths,
      command: String(args.command || ''),
      maxRoutes: args.maxRoutes,
      recoveryMode: 'on-anomaly',
      rejectedRoutes: [],
      facts,
      events: args.events,
    });
    routing = compactRoutingResult(execution.result);
  }
  const selected = selectContextBoundary({
    ...facts,
    host: args.host,
    routeIds: routing.routes.map(({ id }) => id),
    session,
    currentOwner: currentOwner(routing),
  });
  const capabilityResolution = selected.requiredCapabilityIds.length
    ? resolveCapabilities(args.host, selected.requiredCapabilityIds, { minimumEvidenceLevel: 'E1' })
    : null;
  const hostSupport = projectBoundaryHostSupport(selected, capabilityResolution);
  const result = finalizeContextBoundary(selected, hostSupport, [
    routing.receiptId,
    session.sessionId ? `workflow-session:${session.sessionId}` : '',
    capabilityResolution?.sliceDigest || '',
  ]);
  return {
    ...result,
    repository: { ref: repoRef(args.repo) },
    observedAt: new Date().toISOString(),
    session,
    routing: {
      status: routing.status,
      routeIds: routing.routes.map(({ id }) => id),
      recovery: routing.recovery,
      unresolved: routing.unresolved,
      receiptId: routing.receiptId,
    },
    inputEvidence: {
      factKeys: Object.keys(facts).sort(),
      promptDigest: routing.inputProvenance?.interpretedPromptDigest || '',
      pathCount: args.relPaths.length,
      eventCount: args.events.length,
    },
  };
}

export async function runContextBoundaryCli(argv, io = {}, dependencies = {}) {
  const args = parseContextBoundaryArgs(argv);
  if (args.help) {
    io.stdout?.(`${contextBoundaryUsage()}\n`);
    return { exitCode: 0, result: null };
  }
  const result = await buildContextBoundaryReport(args, dependencies);
  io.stdout?.(`${args.json ? JSON.stringify(result, null, 2) : renderBoundary(result)}\n`);
  return { exitCode: 0, result };
}
