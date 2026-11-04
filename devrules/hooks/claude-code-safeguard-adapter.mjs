import crypto from 'node:crypto';

import { normalizeHostAction } from './action-envelope.mjs';
import {
  evaluateSafeguardAction,
  inspectSafeguardOutput,
  renderSafeguardBlockReason,
} from './safeguard-core.mjs';
import { isSensitivePath, mentionsSensitivePath } from './safeguard-sensitive-paths.mjs';
import { deriveSafeguardStage } from './safeguard-stage.mjs';

const QUARANTINE = '[devrules safeguard: tool output quarantined before Claude model context]';

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}

// This adapter is projected onto every host that speaks the Claude Code
// command-hook protocol. The receipt records which host actually ran it:
// `DEVRULES_HOST_SURFACE` wins, then the entry filename, then the historical
// default so existing installs are unchanged.
export function resolveHostId(entryPath = process.argv[1], env = process.env) {
  const explicit = String(env.DEVRULES_HOST_SURFACE || env.DEVRULES_HOST || '').trim();
  if (explicit) return explicit;
  const entry = String(entryPath || '').split(/[\\/]/).pop();
  const match = /^(?:devrules-)?([a-z-]+?)-(?:global-)?(?:routing|safeguard)-hook\.mjs$/.exec(entry);
  return match && match[1] !== 'claude' ? match[1] : 'claude-code';
}

const HOST_ID = resolveHostId();

function safeAdapterReceipt(reasonCode, stage, event = 'before-tool') {
  const body = {
    schemaVersion: 1,
    recordType: 'devrules-safeguard-receipt',
    policyId: 'devrules-safeguard',
    policyRevision: 1,
    event,
    stage,
    host: HOST_ID,
    risk: 'R4',
    decision: 'block',
    policyIds: ['secret-output.source-to-visible-sink'],
    reasonCodes: [reasonCode],
    taint: 'secret',
    disposition: event === 'before-tool' ? 'prevented' : 'quarantined',
    capability: event === 'before-tool'
      ? 'official-pretool-contract-adapter'
      : 'official-model-context-rewrite-adapter',
  };
  return Object.freeze({ ...body, receiptId: digest(body) });
}

function toolAlias(toolName) {
  if (['Bash', 'PowerShell'].includes(toolName)) return 'bash';
  if (toolName === 'Read' || toolName === 'Grep' || toolName === 'Glob') return 'read';
  if (toolName === 'Write') return 'write';
  if (toolName === 'Edit') return 'edit';
  if (toolName === 'WebFetch' || toolName === 'WebSearch') return 'browser';
  return toolName;
}

function adapterPreflightReason(payload) {
  const tool = String(payload.tool_name || payload.toolName || '');
  const input = payload.tool_input && typeof payload.tool_input === 'object'
    ? payload.tool_input : {};
  if (tool === 'Read' && isSensitivePath(input.file_path || input.path)) {
    return 'secret-bearing-file-read';
  }
  if (tool === 'Glob' && (mentionsSensitivePath(input.pattern) || isSensitivePath(input.path))) {
    return 'secret-bearing-path-discovery';
  }
  if (tool === 'Grep') {
    if (isSensitivePath(input.path) || mentionsSensitivePath(input.glob)) {
      return 'secret-bearing-search-output';
    }
  }
  return '';
}

function actionFor(payload, deps) {
  const toolName = String(payload.tool_name || payload.toolName || '');
  const input = payload.tool_input && typeof payload.tool_input === 'object'
    ? payload.tool_input : {};
  const cwd = typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd();
  const action = deps.normalize(toolAlias(toolName), input, { cwd, repoRoot: deps.repoRoot || '' });
  const stage = deps.deriveStage({
    event: payload.hook_event_name === 'PostToolUse' ? 'after-tool' : 'before-tool',
    action,
    paths: action.paths,
    command: action.command,
  });
  return { action, stage };
}

const SHAPE_KEYS = new Set(['type', 'filePath', 'file_path']);

export function quarantineClaudeToolOutput(value) {
  if (typeof value === 'string') return QUARANTINE;
  if (typeof value === 'number') return 0;
  if (typeof value === 'boolean') return false;
  if (Array.isArray(value)) {
    if (value.every((entry) => entry && typeof entry === 'object' && 'type' in entry)) {
      return [{ type: 'text', text: QUARANTINE }];
    }
    return [];
  }
  if (!value || typeof value !== 'object') return QUARANTINE;
  const next = {};
  for (const [key, child] of Object.entries(value)) {
    // Claude Code applies updatedToolOutput only when it matches the tool's
    // output shape; replacing a discriminator such as Read's type: "text"
    // makes the host discard the replacement and show the original output.
    if (SHAPE_KEYS.has(key) && typeof child === 'string') next[key] = child;
    else if (key === 'stdout') next[key] = QUARANTINE;
    else if (key === 'stderr') next[key] = '';
    else if (key === 'interrupted' || key === 'isImage') next[key] = false;
    else next[key] = quarantineClaudeToolOutput(child);
  }
  return next;
}

function safePreToolReason(evaluation, reasonCode) {
  if (evaluation) return renderSafeguardBlockReason(evaluation);
  return [
    'devrules Safeguard blocked a secret-bearing read/search before execution.',
    `reason=${reasonCode}.`,
    'Use `devrules safeguard path-status` or `devrules safeguard safe-search`; never switch tools or output modes to bypass the gate.',
  ].join(' ');
}

export function evaluateClaudePreToolUse(payload, options = {}) {
  const deps = {
    normalize: options.normalizeAction || normalizeHostAction,
    deriveStage: options.deriveStage || deriveSafeguardStage,
    evaluate: options.evaluateAction || evaluateSafeguardAction,
    repoRoot: options.repoRoot || '',
  };
  const { action, stage } = actionFor(payload, deps);
  const adapterReason = adapterPreflightReason(payload);
  const evaluation = adapterReason ? null : deps.evaluate(action, {
    host: HOST_ID,
    stage: stage.stage,
    event: 'before-tool',
  });
  if (!adapterReason && evaluation?.decision !== 'block') return null;
  const receipt = adapterReason
    ? safeAdapterReceipt(adapterReason, stage.stage)
    : evaluation.receipt;
  return Object.freeze({
    hookSpecificOutput: Object.freeze({
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: safePreToolReason(evaluation, adapterReason),
      additionalContext: `Safeguard receipt: ${receipt.receiptId}.`,
    }),
  });
}

export function evaluateClaudePostToolUse(payload, options = {}) {
  const malformed = !payload || typeof payload !== 'object' || Array.isArray(payload)
    || payload.hook_event_name !== 'PostToolUse'
    || typeof (payload.tool_name || payload.toolName) !== 'string'
    || !payload.tool_input || typeof payload.tool_input !== 'object' || Array.isArray(payload.tool_input)
    || !Object.hasOwn(payload, 'tool_response');
  if (malformed) {
    const receipt = safeAdapterReceipt('malformed-host-event', 'implementation', 'after-tool');
    return Object.freeze({
      hookSpecificOutput: Object.freeze({
        hookEventName: 'PostToolUse',
        updatedToolOutput: QUARANTINE,
        additionalContext: `DevRules Safeguard rejected a malformed PostToolUse event before Claude model context. Content-free receipt: ${receipt.receiptId}.`,
      }),
    });
  }
  const deps = {
    normalize: options.normalizeAction || normalizeHostAction,
    deriveStage: options.deriveStage || deriveSafeguardStage,
    evaluate: options.evaluateAction || evaluateSafeguardAction,
    inspect: options.inspectOutput || inspectSafeguardOutput,
    repoRoot: options.repoRoot || '',
  };
  const { action, stage } = actionFor(payload, deps);
  const actionEvaluation = deps.evaluate(action, {
    host: HOST_ID,
    stage: stage.stage,
    event: 'before-tool',
  });
  const inspected = deps.inspect(payload.tool_response, {
    host: HOST_ID,
    stage: stage.stage,
    actionEvaluation,
  });
  if (inspected?.status !== 'quarantined') return null;
  const receipt = inspected.receipt || safeAdapterReceipt('secret-pattern-in-output', stage.stage, 'after-tool');
  return Object.freeze({
    hookSpecificOutput: Object.freeze({
      hookEventName: 'PostToolUse',
      updatedToolOutput: quarantineClaudeToolOutput(payload.tool_response),
      // The host applies the replacement only when it matches the tool's
      // output schema, so the receipt states a request, not a guarantee.
      additionalContext: `DevRules Safeguard found secret-shaped content and requested replacement of this tool output. Content-free receipt: ${receipt.receiptId}. If the original output is still visible, treat it as exposed and do not repeat it; host telemetry may already hold the original.`,
    }),
  });
}

export function mergeClaudeHookContext(result, additionalContext) {
  if (!result && !additionalContext) return null;
  const hookSpecificOutput = {
    ...(result?.hookSpecificOutput || {}),
    hookEventName: result?.hookSpecificOutput?.hookEventName || 'PostToolUse',
  };
  const contexts = [hookSpecificOutput.additionalContext, additionalContext].filter(Boolean);
  if (contexts.length) hookSpecificOutput.additionalContext = contexts.join('\n');
  return { hookSpecificOutput };
}
