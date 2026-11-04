import crypto from 'node:crypto';

import { normalizeHostAction } from './action-envelope.mjs';
import {
  evaluateSafeguardAction,
  inspectSafeguardOutput,
  renderSafeguardBlockReason,
} from './safeguard-core.mjs';
import { isSensitivePath } from './safeguard-sensitive-paths.mjs';
import { deriveSafeguardStage } from './safeguard-stage.mjs';

const SENSITIVE_MCP_OPERATION = /(?:(?:get|read|show|list|dump|inspect|fetch|export)[_-]?(?:secret|token|credential|password|cookie|environment|env|keychain|private[_-]?key)|(?:secret|token|credential|password|cookie|environment|env|keychain|private[_-]?key)[_-]?(?:get|read|show|list|dump|inspect|fetch|export))/i;
const SAFE_METADATA_OPERATION = /(?:status|metadata|exists|present|identity|scope|expiry|validate|check|health)/i;
const CREDENTIAL_MCP_NAMESPACE = /(?:^|[_:.-])(?:vault|keychain|1password|onepassword|secrets?manager|credentials?|auth)(?:[_:.-]|$)/i;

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

function directReceipt(reasonCode, stage, capability) {
  const body = {
    schemaVersion: 1,
    recordType: 'devrules-safeguard-receipt',
    policyId: 'devrules-safeguard',
    policyRevision: 1,
    event: 'before-tool',
    stage,
    host: 'cursor',
    risk: 'R4',
    decision: 'block',
    policyIds: ['secret-output.source-to-visible-sink'],
    reasonCodes: [reasonCode],
    taint: 'secret',
    disposition: 'prevented',
    capability,
  };
  return Object.freeze({ ...body, receiptId: digest(body) });
}

function deny(reason, receipt) {
  return Object.freeze({
    permission: 'deny',
    user_message: 'DevRules Safeguard blocked a protected security boundary before execution.',
    agent_message: `${reason} Content-free receipt: ${receipt.receiptId}. Use a DevRules content-free status/probe or the bounded credential workflow; do not bypass the gate with another tool.`,
  });
}

function denyCompiledGate(hit) {
  const receipt = hit.safeguardReceipt?.receiptId;
  return Object.freeze({
    permission: 'deny',
    user_message: 'DevRules Safeguard blocked a protected action before execution.',
    agent_message: receipt ? `${hit.reason} Content-free receipt: ${receipt}.` : hit.reason,
  });
}

function allow() {
  return Object.freeze({ permission: 'allow' });
}

export function isSensitiveCursorReadPath(value) {
  return isSensitivePath(value);
}

function stageFor(input, event, action, deriveStage) {
  return deriveStage({
    event,
    action,
    paths: action?.paths || (input.file_path ? [input.file_path] : []),
    command: action?.command || input.command || '',
  }).stage;
}

export function evaluateCursorBeforeShell(input, options = {}) {
  const normalize = options.normalizeAction || normalizeHostAction;
  const deriveStage = options.deriveStage || deriveSafeguardStage;
  const evaluate = options.evaluateAction || evaluateSafeguardAction;
  const action = normalize('bash', { command: String(input?.command || '') }, {
    cwd: input?.cwd || process.cwd(),
    repoRoot: options.repoRoot || '',
  });
  const stage = stageFor(input || {}, 'before-tool', action, deriveStage);
  const evaluation = evaluate(action, { host: 'cursor', stage, event: 'before-tool' });
  if (evaluation?.decision === 'block') return deny(renderSafeguardBlockReason(evaluation), evaluation.receipt);
  // Compiled `enforce` gates (hooks/gate-registry.json), as on Codex and Pi.
  // Cursor has no pre-edit event, so path gates only cover shell commands here.
  const hit = options.gateGuard?.evaluateAction(action, { cwd: input?.cwd || process.cwd(), host: 'cursor', stage });
  if (hit?.mode === 'enforce') return denyCompiledGate(hit);
  return allow();
}

export function evaluateCursorBeforeRead(input, options = {}) {
  const deriveStage = options.deriveStage || deriveSafeguardStage;
  const filePath = String(input?.file_path || input?.path || '');
  const stage = deriveStage({ event: 'before-tool', paths: filePath ? [filePath] : [] }).stage;
  if (isSensitivePath(filePath)) {
    return deny(
      'A secret-bearing file path cannot be read into Cursor Agent context.',
      directReceipt('secret-bearing-file-read', stage, 'cursor-before-read-failclosed'),
    );
  }
  // Path-only: source, tests, and docs may mention tokens without being secret files.
  // Output scanners stay on after-tool / MCP input, not ordinary file reads.
  return allow();
}

function mcpAction(input, credentialUse) {
  return {
    schemaVersion: 1,
    kind: 'external-operation',
    arguments: {
      keys: Object.keys(input?.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {}).sort(),
      commandPresent: false,
    },
    paths: [],
    pathScope: 'none',
    outsideRepo: true,
    executionCwd: '',
    executionCwdScope: 'unknown',
    effectClass: 'external-write',
    authorityBoundary: credentialUse ? 'credential' : 'external',
    credentialUse,
    recoverability: 'conditional',
    host: { tool: 'mcp' },
    command: '',
    commandClassification: {
      status: 'not-applicable', effectClass: 'external-write', program: '', operation: '', reason: 'mcp-operation',
    },
  };
}

export function evaluateCursorBeforeMcp(input, options = {}) {
  const deriveStage = options.deriveStage || deriveSafeguardStage;
  const inspect = options.inspectOutput || inspectSafeguardOutput;
  const evaluate = options.evaluateAction || evaluateSafeguardAction;
  const toolName = String(input?.tool_name || '');
  const toolInput = input?.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {};
  const inspected = inspect(toolInput, { host: 'cursor', stage: 'implementation' });
  const credentialInput = inspected?.status === 'quarantined';
  const action = mcpAction(input, credentialInput);
  const stage = stageFor(input || {}, 'before-tool', action, deriveStage);
  if (credentialInput) {
    return deny(
      'Credential/private material cannot be sent through an MCP tool input.',
      inspected.receipt || directReceipt('credential-bearing-egress', stage, 'cursor-before-mcp-failclosed'),
    );
  }
  if (SENSITIVE_MCP_OPERATION.test(toolName)
    || (CREDENTIAL_MCP_NAMESPACE.test(toolName) && !SAFE_METADATA_OPERATION.test(toolName))) {
    return deny(
      'An MCP operation that can return credential values is unavailable because Cursor has no pre-context output replacement contract.',
      directReceipt('credential-store-value-read', stage, 'cursor-before-mcp-failclosed'),
    );
  }
  const evaluation = evaluate(action, { host: 'cursor', stage, event: 'before-tool' });
  if (evaluation?.decision === 'block') return deny(renderSafeguardBlockReason(evaluation), evaluation.receipt);
  return allow();
}
