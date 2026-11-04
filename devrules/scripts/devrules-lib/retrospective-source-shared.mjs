import fs from 'node:fs/promises';
import { redactRetrospectiveText, stableRef } from './retrospective-privacy.mjs';
import { retrospectiveProjectIdentity } from './retrospective-project-context.mjs';

export async function readJsonSafe(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function stringsFromContent(value, output = []) {
  if (typeof value === 'string') {
    output.push(value);
    return output;
  }
  if (!value || typeof value !== 'object') return output;
  if (Array.isArray(value)) {
    for (const item of value) stringsFromContent(item, output);
    return output;
  }
  for (const key of ['text', 'input_text', 'output_text', 'message', 'output', 'error']) {
    if (typeof value[key] === 'string') output.push(value[key]);
  }
  if (Array.isArray(value.content)) stringsFromContent(value.content, output);
  return output;
}

export function sanitizedEvent(sessionId, role, text, timestamp, index, options) {
  const redacted = redactRetrospectiveText(text, options);
  if (!redacted.text) return null;
  return {
    evidenceRef: stableRef('evidence', `${sessionId}:${timestamp}:${index}:${role}:${redacted.text}`),
    role,
    timestamp: timestamp || '',
    text: redacted.text,
    redactionCount: redacted.redactionCount,
    truncated: redacted.truncated,
  };
}

export function retainEvent(events, event, options) {
  if (!event) return;
  if (typeof options.onEvent === 'function') options.onEvent(event);
  else events.push(event);
}

export const TERMINAL_RECORD_TYPES = new Set([
  'task_complete',
  'task_completed',
  'session_end',
  'session_ended',
  'session_complete',
  'session_completed',
]);

function completionTimestamp(value) {
  if (value === null || value === undefined || value === '') return '';
  const numeric = Number(value);
  const date = Number.isFinite(numeric) && numeric > 0
    ? new Date(numeric)
    : new Date(String(value));
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

export function sessionCompletion(unit, { terminalAt = '', terminalReason = '', lastAt = '' } = {}) {
  const hint = unit.lifecycleHint || {};
  if (hint.state === 'terminal' && hint.reason === 'archived-store') {
    return { state: 'terminal', reason: 'archived-store', finality: 'archive-confirmed', observedAt: lastAt || '' };
  }
  if (terminalAt || terminalReason) {
    return {
      state: 'terminal',
      reason: terminalReason || 'explicit-terminal-marker',
      finality: unit.sourceId === 'codex' ? 'provisional' : 'explicit-terminal',
      observedAt: completionTimestamp(terminalAt) || lastAt || '',
    };
  }
  if (hint.state === 'terminal') {
    return { state: 'terminal', reason: String(hint.reason || 'provisional-terminal'), finality: 'provisional', observedAt: lastAt || '' };
  }
  if (hint.state === 'ongoing') {
    return { state: 'ongoing', reason: String(hint.reason || 'active-store-no-terminal-marker'), finality: 'observing', observedAt: lastAt || '' };
  }
  return { state: 'unknown', reason: 'no-terminal-signal', finality: 'observing', observedAt: lastAt || '' };
}

const PROJECT_IDENTITY_KEYS = Object.freeze([
  'projectRef',
  'pathProjectRef',
  'projectLabel',
  'projectIdentityKind',
  'portfolioProjectId',
  'conversationDeviceId',
  'registryMatch',
]);

export async function parsedProjectIdentity(projectPath, options) {
  if (projectPath) return retrospectiveProjectIdentity(projectPath, options);
  if (options.previousSession) {
    return Object.fromEntries(PROJECT_IDENTITY_KEYS.map((key) => [key, options.previousSession[key]]));
  }
  return retrospectiveProjectIdentity('', options);
}

export function normalizedRole(value) {
  const role = String(value || '').toLowerCase();
  if (['user', 'human'].includes(role)) return 'user';
  if (['assistant', 'model', 'ai'].includes(role)) return 'assistant';
  if (['tool', 'function', 'toolresult', 'tool-result', 'tool_output', 'tool-output'].includes(role)) return 'tool-output';
  return '';
}

export function normalizedTimestamp(value) {
  return completionTimestamp(value);
}
