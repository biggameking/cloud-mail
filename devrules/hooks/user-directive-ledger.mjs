// Host-neutral ledger of direct user messages for long-running work.
//
// Every direct user message gets one entry keyed by its host turn. The entry is
// `open` until a final reply ends that turn, then `answered`. A question is
// fully handled by its answer and becomes `closed` at once; an instruction,
// correction or annotation stays `answered`: it is never answered again, and
// any unfinished work it asked for continues under the current plan. Codex and
// Pi render HTML comments and Stop feedback visibly, so the ledger asks the
// Agent for no receipt or marker. It stores no message text; hosts render an
// excerpt from their own transcript when they inject the view.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const DIRECTIVE_LEDGER_SCHEMA_VERSION = 1;
const MAX_ENTRIES = 64;
const VIEW_LIMIT = 8;
const ANNOTATION = /# Response annotations:|<response-annotations>/u;
const QUESTION = /[?？]\s*$|(?:吗|呢|么)[。！!\s]*$|^(?:为什么|为啥|怎么|如何|什么|是否|能不能|可不可以|有没有)|\b(?:why|how|what|which|whether|can you explain)\b[^.!]*$/iu;

export function directiveRef(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex').slice(0, 24);
}

export function emptyDirectiveLedger() {
  return { schemaVersion: DIRECTIVE_LEDGER_SCHEMA_VERSION, recordType: 'devrules-user-directive-ledger', entries: [] };
}

export function classifyDirective(text) {
  const value = String(text || '').trim();
  if (ANNOTATION.test(value)) return 'annotation';
  const tail = value.split(/\n/u).filter(Boolean).pop() || '';
  return QUESTION.test(tail) && value.length <= 400 ? 'question' : 'instruction';
}

function normalized(ledger) {
  const value = ledger && Array.isArray(ledger.entries) ? ledger : emptyDirectiveLedger();
  return { ...emptyDirectiveLedger(), entries: value.entries.filter((entry) => entry && /^d-[a-f0-9]{10}$/u.test(entry.id)) };
}

function iso(at) {
  const parsed = new Date(at ?? Date.now());
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : new Date().toISOString();
}

// Records a direct user message once per host turn. Callers must not pass host
// scaffolding, hook feedback or automatic continuation prompts.
export function recordDirective(ledger, { turnId, text, at, kind } = {}) {
  const current = normalized(ledger);
  const turnRef = directiveRef(turnId);
  if (!turnId || current.entries.some((entry) => entry.turnRef === turnRef)) return current;
  const entry = {
    id: `d-${directiveRef(`${turnRef}:${directiveRef(text)}`).slice(0, 10)}`,
    turnRef,
    kind: kind || classifyDirective(text),
    receivedAt: iso(at),
    status: 'open',
    answeredAt: '',
    closedAt: '',
  };
  return { ...current, entries: [...current.entries, entry].slice(-MAX_ENTRIES) };
}

// Hosts that persist changed entries in their own session log replay them here;
// the latest copy of an entry id wins.
export function mergeDirectiveEntries(ledger, entries) {
  const current = normalized(ledger);
  const byId = new Map(current.entries.map((entry) => [entry.id, entry]));
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry && /^d-[a-f0-9]{10}$/u.test(entry.id)) byId.set(entry.id, entry);
  }
  return { ...current, entries: [...byId.values()].slice(-MAX_ENTRIES) };
}

export function changedDirectiveEntries(before, after) {
  const previous = new Map(normalized(before).entries.map((entry) => [entry.id, JSON.stringify(entry)]));
  return normalized(after).entries.filter((entry) => previous.get(entry.id) !== JSON.stringify(entry));
}

function visibleReply(text) {
  return String(text || '').replace(/<!--[\s\S]*?-->/gu, '').trim();
}

// A final reply for the turn answers its message.
export function settleDirectives(ledger, { turnId, reply, at } = {}) {
  const current = normalized(ledger);
  const turnRef = turnId ? directiveRef(turnId) : '';
  const now = iso(at);
  const answered = visibleReply(reply) !== '';
  return { ...current, entries: current.entries.map((entry) => {
    let next = entry;
    // Hosts without turn identity settle every open message at their Stop.
    if (answered && entry.status === 'open' && (!turnRef || entry.turnRef === turnRef)) {
      next = { ...next, status: entry.kind === 'question' ? 'closed' : 'answered', answeredAt: now,
        closedAt: entry.kind === 'question' ? now : '' };
    }
    return next;
  }) };
}

export function directiveLedgerHasHandled(ledger) {
  return normalized(ledger).entries.some((entry) => entry.status !== 'open');
}

// Renders the recent ledger. `excerpts` maps turnRef -> short excerpt taken
// from the host transcript at render time.
export function formatDirectiveLedger(ledger, { excerpts = new Map(), limit = VIEW_LIMIT } = {}) {
  const entries = normalized(ledger).entries.slice(-limit);
  if (!entries.some((entry) => entry.status !== 'open')) return '';
  const line = (entry) => {
    const excerpt = excerpts.get(entry.turnRef);
    const label = `${entry.id} (${entry.receivedAt.slice(0, 16).replace('T', ' ')} UTC, ${entry.kind}${excerpt ? `: “${excerpt}”` : ''})`;
    if (entry.status === 'closed') return `- ${label}: handled and closed at ${entry.closedAt.slice(0, 16).replace('T', ' ')}. Do not revisit it.`;
    if (entry.status === 'answered') return `- ${label}: already answered at ${entry.answeredAt.slice(0, 16).replace('T', ' ')}. Do not answer, acknowledge, apologize for or annotate it again. If the work it asked for is unfinished, keep doing it under the current plan and report only new results.`;
    return `- ${label}: not answered yet. Answer it in this turn.`;
  };
  return ['User message ledger (a handled message is never handled again):', ...entries.map(line)].join('\n');
}

export function excerptOf(text, length = 48) {
  let value = String(text || '');
  if (ANNOTATION.test(value)) {
    const notes = [...value.matchAll(/"annotation"\s*:\s*"((?:[^"\\]|\\.)*)"/gu)].map((match) => match[1]);
    const request = value.split(/## My request:/u)[1] || '';
    value = [...notes, request].join(' ');
  }
  const clean = value.replace(/\s+/gu, ' ').trim();
  return clean.length > length ? `${clean.slice(0, length)}…` : clean;
}

// Private per-session file store for hosts without their own session entries.
function ledgerFile(repo, sessionKey, homeDir = os.homedir()) {
  const repoRef = `repo-${crypto.createHash('sha256').update(path.resolve(repo)).digest('hex').slice(0, 20)}`;
  return path.join(homeDir, '.local', 'share', 'devrules', 'user-directives-v1', repoRef, `${directiveRef(sessionKey)}.json`);
}

export async function loadDirectiveLedgerFile(repo, sessionKey, { homeDir } = {}) {
  if (!repo || !sessionKey) return emptyDirectiveLedger();
  try {
    const file = ledgerFile(repo, sessionKey, homeDir);
    const info = await fs.lstat(file);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 256 * 1024) return emptyDirectiveLedger();
    return normalized(JSON.parse(await fs.readFile(file, 'utf8')));
  } catch { return emptyDirectiveLedger(); }
}

export async function saveDirectiveLedgerFile(repo, sessionKey, ledger, { homeDir } = {}) {
  if (!repo || !sessionKey) return;
  const file = ledgerFile(repo, sessionKey, homeDir);
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(normalized(ledger))}\n`, { mode: 0o600 });
  await fs.rename(temporary, file);
}

export async function updateDirectiveLedgerFile(repo, sessionKey, update, options) {
  const next = update(await loadDirectiveLedgerFile(repo, sessionKey, options));
  await saveDirectiveLedgerFile(repo, sessionKey, next, options);
  return next;
}
