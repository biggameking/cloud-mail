import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_DIRECT_ROUTE_BUDGET,
  formatRoutingReceipt,
  formatRouteInstruction,
  routeFractalContext,
} from '../../hooks/fractal-routing-runtime.mjs';
import { resolveDeviceSpeech } from '../../hooks/device-maintenance-bootstrap-core.mjs';
import { activationSummary } from '../../hooks/workflow-activation-core.mjs';
import { composeWorkRulesOfficeRoute } from './workrules/office-routing.mjs';
import { formatLeafCardAdvisory } from '../../hooks/fractal-routing-cards.mjs';
import { PROMPT_SELECTION_MODES } from '../../hooks/fractal-routing-selection.mjs';
import { appendRoutingShadowRecord, ROUTING_SHADOW_LOG_ENV } from './routing-shadow-log.mjs';

export const ROUTING_QUERY_SCHEMA_VERSION = 1;

export function parseRoutingArgs(argv) {
  const args = {
    repo: process.cwd(),
    prompt: '',
    relPaths: [],
    command: '',
    maxRoutes: DEFAULT_DIRECT_ROUTE_BUDGET,
    recoveryMode: 'off',
    rejectedRoutes: [],
    selectedRoutes: [],
    promptSelection: 'lexical',
    facts: {},
    events: [],
    explain: false,
    json: false,
  };
  const values = [...argv];
  while (values.length > 0) {
    const token = values.shift();
    if (token === '--repo') args.repo = values.shift();
    else if (token === '--prompt') args.prompt = values.shift();
    else if (token === '--path') args.relPaths.push(values.shift());
    else if (token === '--command') args.command = values.shift();
    else if (token === '--max-routes') args.maxRoutes = Number(values.shift());
    else if (token === '--recover') args.recoveryMode = 'always';
    else if (token === '--reject') args.rejectedRoutes.push(values.shift());
    else if (token === '--select') args.selectedRoutes.push(values.shift());
    else if (token === '--prompt-selection') args.promptSelection = values.shift();
    else if (token === '--fact') {
      const raw = String(values.shift() || '');
      const separator = raw.indexOf('=');
      if (separator < 1) throw new Error('--fact requires key=value');
      const key = raw.slice(0, separator);
      const value = raw.slice(separator + 1);
      args.facts[key] = value === 'true' ? true
        : value === 'false' ? false
        : value === 'null' ? null
        : /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value)
        : value;
    } else if (token === '--event') args.events.push(values.shift());
    else if (token === '--explain') args.explain = true;
    else if (token === '--json') args.json = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  if (!args.repo) throw new Error('--repo requires a path');
  if (args.relPaths.some((value) => typeof value !== 'string' || !value)) {
    throw new Error('--path requires a relative path');
  }
  if (args.events.some((value) => typeof value !== 'string' || !value)) {
    throw new Error('--event requires an event name');
  }
  if (!Number.isSafeInteger(args.maxRoutes) || args.maxRoutes < 1 || args.maxRoutes > 20) {
    throw new Error('--max-routes must be an integer from 1 to 20');
  }
  if (args.rejectedRoutes.some((id) => !/^[a-z0-9][a-z0-9-]*$/.test(String(id || '')))) {
    throw new Error('--reject requires a stable route id');
  }
  if (args.selectedRoutes.some((id) => !/^[a-z0-9][a-z0-9-]*$/.test(String(id || '')))) {
    throw new Error('--select requires a stable route id or none');
  }
  if (!PROMPT_SELECTION_MODES.includes(args.promptSelection)) {
    throw new Error(`--prompt-selection must be ${PROMPT_SELECTION_MODES.join(' or ')}`);
  }
  args.repo = path.resolve(args.repo);
  return args;
}

export function routingUsage(command = 'devrules routing query') {
  return `${command}

Usage:
  ${command} --repo <dir> [--prompt <text>] [--path <relative-path>]... [--command <text>] [--fact <key=value>]... [--event <event>]... [--max-routes <n>] [--recover] [--reject <route-id>]... [--select <route-id>|none]... [--prompt-selection lexical|hint] [--explain] [--json]

Reads the hierarchical routing catalog without mutating the repository. The
stable devrules command emits a compact schema-versioned JSON contract. The
legacy routing-query.mjs entry retains its full receipt for compatibility.
--fact and --event support a second routing pass after task facts, planned
paths, effects, or lifecycle events become known.
--recover reads the generated cold metadata index and suggests alternatives
without selecting or loading their rule bodies. --reject removes a candidate
from this query and activates lateral recovery.
--select records the Agent's leaf choice from a leaf card: the chosen leaves
replace prompt-regex selection (paths, commands, events and explicit protected
invocations still select), keep their dependencies and obligations, and the
receipt compares the choice with the lexical selection. --select none records
that no leaf applies. --prompt-selection hint returns prompt-regex matches as
hints and asks for an Agent choice instead of selecting them. The command
writes nothing unless the device sets ${ROUTING_SHADOW_LOG_ENV} to a JSONL
path; then each --select choice appends a prompt-free comparison record.

WorkRules office intent is composed from the authored
content-localization/workrules-office-task node without adding a thirteenth root
domain. Use --fact workrules.enabled=false or
--fact project.modules.workrules=false to exclude the facade for a project.`;
}

export function resolveRoutingRoot(repo) {
  const nested = path.join(repo, 'devrules');
  if (fs.existsSync(path.join(nested, 'routing', 'root.json'))) return nested;
  if (fs.existsSync(path.join(repo, 'routing', 'root.json'))
    || fs.existsSync(path.join(repo, 'hooks', 'hooks.json'))) return repo;
  throw new Error(`No devrules routing authority found under ${repo}`);
}

export function executeRoutingQuery(args) {
  const root = resolveRoutingRoot(args.repo);
  const prefix = root === args.repo ? '' : 'devrules';
  const interpretation = resolveDeviceSpeech(args.prompt, { context: 'routing' });
  if (interpretation.status === 'ambiguous') {
    return { result: { routes: [], receipt: null, interpretation }, root, exitCode: 1 };
  }
  let result = routeFractalContext(root, {
    prompt: interpretation.interpretedText,
    relPaths: args.relPaths,
    command: args.command,
    prefix,
    maxRoutes: args.maxRoutes,
    recoveryMode: args.recoveryMode,
    rejectedRoutes: args.rejectedRoutes,
    selectedRoutes: args.selectedRoutes || [],
    promptSelection: args.promptSelection || 'lexical',
    facts: args.facts,
    events: args.events,
  });
  result = composeWorkRulesOfficeRoute({
    root,
    result,
    prompt: interpretation.interpretedText,
    prefix,
    facts: args.facts,
    maxRoutes: args.maxRoutes,
  });
  result.interpretation = interpretation;
  result.inputProvenance = {
    source: args.prompt ? 'cli-prompt' : 'none',
    rawPromptDigest: `sha256:${crypto.createHash('sha256').update(args.prompt).digest('hex')}`,
    interpretedPromptDigest: `sha256:${crypto.createHash('sha256').update(interpretation.interpretedText || '').digest('hex')}`,
    interpretationStatus: interpretation.status,
  };
  const shadow = appendRoutingShadowRecord(result, { root, env: args.shadowEnv || process.env });
  if (shadow.status === 'appended') result.shadowLog = shadow;
  return { result, root, exitCode: 0 };
}

function compactAgentSelection(selection) {
  if (!selection) return null;
  return {
    mode: selection.mode,
    status: selection.status,
    selected: selection.selected.map(({ id }) => id),
    hints: selection.hints.map(({ id }) => id),
    hardSelected: selection.hardSelected,
    unknown: selection.unknown,
    explicitNone: selection.explicitNone,
    ...(selection.agreement ? {
      lexicalSelected: selection.lexicalSelected,
      agreement: selection.agreement,
      added: selection.added,
      removed: selection.removed,
    } : {}),
  };
}

function unique(values) {
  return [...new Set((values || []).filter(Boolean))];
}

export function compactRoutingResult(result) {
  const receipt = result.receipt;
  const routes = (result.routes || []).map((route) => ({
    id: route.id,
    domain: route.domain,
    target: route.target,
    dependency: route.dependency === true,
    invocationPolicy: route.invocationPolicy,
    activation: activationSummary(route.activationContract),
    ...(route.compositionRole ? { compositionRole: route.compositionRole } : {}),
    ...(route.officeFamily ? { officeFamily: route.officeFamily } : {}),
    ...(route.primaryOwner ? { primaryOwner: route.primaryOwner } : {}),
  }));
  const requiredReads = unique((result.routes || []).flatMap((route) => route.requiredReads || []));
  const unresolved = unique([
    ...(receipt?.unresolvedDependencies || []).map((entry) => entry.id || entry.target || String(entry)),
    ...(receipt?.excludedCandidates || [])
      .filter((entry) => entry.reason === 'route-budget')
      .map((entry) => entry.id),
  ]);
  const recovery = (receipt?.recovery?.suggestedRoutes || []).map((route) => ({
    id: route.id,
    target: route.target,
  }));
  const agentSelection = compactAgentSelection(receipt?.agentSelection);
  const leafCards = (result.leafCards?.domains || [])
    .map(({ id, path: cardPath, lines }) => ({ id, path: cardPath, injected: lines.length > 0 }));
  const identity = {
    assessment: receipt?.assessment || null,
    promptIntent: receipt?.promptIntent || null,
    agentSelection,
    routes,
    requiredReads,
    unresolved,
    recovery,
    interpretation: result.interpretation?.status || 'unavailable',
    inputProvenance: result.inputProvenance || null,
    workrules: result.workrules || null,
  };
  const receiptId = `sha256:${crypto.createHash('sha256')
    .update(JSON.stringify(identity))
    .digest('hex')
    .slice(0, 16)}`;
  return {
    schemaVersion: ROUTING_QUERY_SCHEMA_VERSION,
    status: result.interpretation?.status === 'ambiguous'
      ? 'ambiguous'
      : receipt?.assessment?.status || 'no-match',
    assessment: receipt?.assessment || null,
    promptIntent: receipt?.promptIntent || null,
    agentSelection,
    leafCards,
    routes,
    requiredReads,
    unresolved,
    recovery,
    receiptId,
    inputProvenance: result.inputProvenance || null,
    workrules: result.workrules || null,
    interpretation: {
      status: result.interpretation?.status || 'unavailable',
      changed: result.interpretation?.changed === true,
      ambiguities: result.interpretation?.ambiguities || [],
    },
  };
}

export function renderRoutingText(result, { explain = false } = {}) {
  if (result.interpretation?.status === 'ambiguous') {
    return `AMBIGUOUS speech interpretation; confirm one of ${JSON.stringify(result.interpretation.ambiguities)}`;
  }
  const lines = [];
  for (const route of result.routes || []) {
    const verb = route.compositionRole === 'composed-artifact'
      ? 'COMPOSE'
      : route.dependency
        ? 'REQUIRE'
        : 'SELECT';
    lines.push(`${verb} ${formatRouteInstruction(route)}`);
  }
  if (result.workrules?.matched) {
    lines.push(
      `WORKRULES family=${result.workrules.family} role=${result.workrules.compositionRole} primary=${result.workrules.primaryOwner} external-effect=${result.workrules.externalEffectRequested}`,
    );
  }
  if (explain) {
    for (const candidate of result.receipt?.candidateRoutes || []) {
      lines.push(`CANDIDATE ${candidate.disposition} ${candidate.id} evidence=${candidate.evidenceStrength} via=${candidate.via.join(',')}`);
    }
  }
  if (result.receipt?.recovery?.activated) {
    for (const candidate of result.receipt.recovery.suggestedRoutes) {
      lines.push(`SUGGEST ${candidate.id} -> ${candidate.target} evidence=${candidate.evidenceStrength} via=${candidate.via.join(',')}`);
    }
  }
  const selection = result.receipt?.agentSelection;
  if (selection?.agreement) {
    lines.push(`AGENT selected=${selection.selected.map(({ id }) => id).join(',') || 'none'} lexical=${selection.lexicalSelected.join(',') || 'none'} agreement=${selection.agreement}`);
  } else if (selection?.hints?.length) {
    lines.push(`HINTS ${selection.hints.map(({ id }) => id).join(',')}`);
  }
  const cards = formatLeafCardAdvisory(result.leafCards);
  if (cards) lines.push(cards);
  if (result.receipt) lines.push(formatRoutingReceipt(result.receipt));
  return lines.join('\n');
}

export function runRoutingCli(argv, options = {}) {
  const args = parseRoutingArgs(argv);
  const command = options.command || 'devrules routing query';
  if (args.help) {
    options.stdout?.(`${routingUsage(command)}\n`);
    return { result: null, exitCode: 0 };
  }
  const execution = executeRoutingQuery(args);
  const payload = options.contract === 'legacy'
    ? execution.result
    : compactRoutingResult(execution.result);
  const rendered = args.json
    ? `${JSON.stringify(payload, null, 2)}\n`
    : `${renderRoutingText(execution.result, args)}\n`;
  options.stdout?.(rendered);
  return { ...execution, payload };
}
