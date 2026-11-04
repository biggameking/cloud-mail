import { redactRetrospectiveText } from '../retrospective-privacy.mjs';

export const CONTEXT_EVIDENCE_SCHEMA_VERSION = 1;
export const CONTEXT_EVIDENCE_MARKER = 'DEVRULES_CONTEXT_EVIDENCE';
export const CONTEXT_EVIDENCE_CLASSES = Object.freeze([
  'test',
  'build',
  'git-status',
  'git-diff',
  'git-log',
  'search',
  'file-read',
  'file-write',
  'file-delete',
  'shell',
  'generic',
]);
export const CONTEXT_EVIDENCE_OUTCOMES = Object.freeze(['pass', 'fail', 'unknown']);
export const CONTEXT_EVIDENCE_DEFAULTS = Object.freeze({
  minSourceChars: 6_000,
  failureMinSourceChars: 3_000,
  minReductionRatio: 0.82,
  maxSummaryChars: 8_000,
  maxDiagnosticCount: 96,
  maxAnchorCount: 128,
  maxRecoverChars: 24_000,
});

const TOOL_CALL_TYPES = new Set(['toolCall', 'tool_use']);
const PASS_TEXT_RE = /\b(?:passed|pass|succeeded|successful|completed successfully|exit(?:ed)?\s+(?:with\s+)?(?:code\s+)?0)\b/i;
const FAILURE_TEXT_RE = /(?:^|\b)(?:errors?|fatal|failed|failures?|exceptions?|traceback|panic|assertionerror|timed?\s*out|permission denied|command not found|no such file)(?:\b|:)/i;
const BENIGN_ZERO_RE = /\b(?:0\s+(?:errors?|fail(?:ed|ures?)?)|no\s+(?:errors?|failures?)|zero\s+matches?|(?:errors?|fail(?:ed|ures?)?)\s*[:=]\s*0)\b/gi;

export function withoutBenignCounts(text) {
  return String(text).replace(BENIGN_ZERO_RE, ' ');
}

export function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function cleanLine(value, maxChars = 1_000) {
  return redactRetrospectiveText(String(value || '').replace(/\0/g, ''), { maxChars }).text.trim();
}

export function unique(values, limit = Number.POSITIVE_INFINITY) {
  const result = [];
  const seen = new Set();
  for (const value of values) {
    const text = String(value || '').trim();
    const key = text.toLocaleLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= limit) break;
  }
  return result;
}

export function contentText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part) => (
    typeof part === 'string'
      ? part
      : part?.type === 'text' && typeof part.text === 'string'
        ? part.text
        : ''
  )).join('');
}

export function normalizeArguments(value) {
  if (!object(value)) return {};
  return value;
}

export function nestedToolCalls(block, messageIndex) {
  if (!object(block) || !TOOL_CALL_TYPES.has(String(block.type || ''))) return [];
  if (block.name === 'multi_tool_use.parallel' && Array.isArray(block.arguments?.tool_uses)) {
    return block.arguments.tool_uses.map((item, index) => ({
      id: String(item?.id || `${block.id || `parallel-${messageIndex}`}-${index}`),
      name: String(item?.recipient_name || '').replace(/^functions\./, ''),
      arguments: normalizeArguments(item?.parameters),
    }));
  }
  return [{
    id: String(block.id || ''),
    name: String(block.name || ''),
    arguments: normalizeArguments(block.arguments),
  }];
}

export function buildContextEvidenceToolCallIndex(messages = []) {
  const calls = new Map();
  for (const [messageIndex, message] of (Array.isArray(messages) ? messages : []).entries()) {
    if (message?.role !== 'assistant' || !Array.isArray(message.content)) continue;
    for (const block of message.content) {
      for (const call of nestedToolCalls(block, messageIndex)) {
        if (call.id) calls.set(call.id, call);
      }
    }
  }
  return calls;
}

export function commandFrom(call) {
  const args = call?.arguments || {};
  return String(args.command || args.cmd || args.script || args.query || '').trim();
}

export function directToolOperation(name) {
  const lower = String(name || '').toLocaleLowerCase();
  if (/(?:^|[._])(?:write_stdin|read_thread_terminal|exec_command)$/.test(lower)) return 'execute';
  if (/(?:delete|remove|unlink|trash)/.test(lower)) return 'delete';
  if (/(?:write|edit|patch|replace|update|create|save)/.test(lower)) return 'write';
  if (/(?:grep|search|find|query|list|glob)/.test(lower)) return 'search';
  if (/(?:read|fetch|open|view|cat)/.test(lower)) return 'read';
  if (/(?:bash|shell|exec|terminal|command|run)/.test(lower)) return 'execute';
  return 'unknown';
}

export function classifyContextEvidence(call = {}, text = '') {
  const name = String(call.name || '').toLocaleLowerCase();
  const command = commandFrom(call);
  const combined = `${name} ${command}`.toLocaleLowerCase();
  const operation = directToolOperation(name);

  if (/\bgit\s+status\b/.test(combined)) return 'git-status';
  if (/\bgit\s+(?:diff|show)\b/.test(combined)) return 'git-diff';
  if (/\bgit\s+log\b/.test(combined)) return 'git-log';
  if (/\b(?:pytest|jest|vitest|mocha|rspec|cargo\s+test|go\s+test|npm\s+(?:run\s+)?test|pnpm\s+(?:run\s+)?test|yarn\s+(?:run\s+)?test|node\s+--test)\b/.test(combined)
    || /\btests?\s+(?:passed|failed)\b/i.test(text)) return 'test';
  if (/\b(?:tsc|typecheck|eslint|lint|compile|build|cargo\s+check|go\s+vet)\b/.test(combined)) return 'build';
  if (/\b(?:rg|grep|find|fd|locate)\b/.test(combined) || operation === 'search') return 'search';
  if (operation === 'delete') return 'file-delete';
  if (operation === 'write') return 'file-write';
  if (operation === 'read') return 'file-read';
  if (operation === 'execute') return 'shell';
  return 'generic';
}

export function exitCodeFrom(message, text) {
  const candidates = [
    message?.exitCode,
    message?.exit_code,
    message?.details?.exitCode,
    message?.details?.exit_code,
    message?.details?.code,
  ];
  for (const value of candidates) {
    if (Number.isInteger(value)) return Number(value);
  }
  const match = text.match(/^\s*(?:(?:command|process)\s+exited\s+with\s+code|exit(?:ed)?(?:\s+with)?\s+code)\s*[:=]?\s*(-?\d+)\s*$/im);
  return match ? Number(match[1]) : null;
}

export function timeoutFrom(message, text) {
  return message?.details?.timedOut === true
    || message?.details?.timeout === true
    || /\btimed?\s*out\b/i.test(text);
}

export function cancelledFrom(message, text) {
  return message?.cancelled === true
    || message?.details?.cancelled === true
    || message?.details?.aborted === true
    || /\b(?:cancelled|canceled|aborted)\b/i.test(text);
}

function pendingFrom(message, text) {
  return ['running', 'in_progress', 'queued'].includes(message?.status)
    || ['running', 'in_progress', 'queued'].includes(message?.details?.status)
    || Number.isSafeInteger(message?.session_id)
    || Number.isSafeInteger(message?.details?.session_id)
    || /^(?:Process|Script) running with (?:session|cell) ID\b/im.test(text);
}

export function contextEvidenceOutcome(message, evidenceClass, text = contentText(message?.content)) {
  const exitCode = exitCodeFrom(message, text);
  const timedOut = timeoutFrom(message, text);
  const cancelled = cancelledFrom(message, text);
  if (message?.isError === true || timedOut || cancelled) return { outcome: 'fail', exitCode, timedOut, cancelled };
  if (exitCode !== null) {
    if (exitCode === 0) return { outcome: 'pass', exitCode, timedOut, cancelled };
    if (evidenceClass === 'search' && exitCode === 1 && !FAILURE_TEXT_RE.test(withoutBenignCounts(text))) {
      return { outcome: 'pass', exitCode, timedOut, cancelled, zeroMatches: true };
    }
    return { outcome: 'fail', exitCode, timedOut, cancelled };
  }
  const meaningfulFailure = FAILURE_TEXT_RE.test(withoutBenignCounts(text));
  if (meaningfulFailure) return { outcome: 'fail', exitCode, timedOut, cancelled };
  if (pendingFrom(message, text)) return { outcome: 'unknown', exitCode, timedOut, cancelled };
  if (PASS_TEXT_RE.test(text) || evidenceClass === 'file-read' || evidenceClass === 'file-write' || evidenceClass === 'file-delete') {
    return { outcome: 'pass', exitCode, timedOut, cancelled };
  }
  return { outcome: 'unknown', exitCode, timedOut, cancelled };
}
