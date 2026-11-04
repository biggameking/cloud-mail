// Host-neutral experience loop: capture a lesson at the end of a repair
// episode and read relevant lessons back when failure diagnosis starts.
//
// Capture measurement: a repair episode is a non-exploratory command that failed
// and later passed unchanged. Stop records the episode without requesting a
// lesson or another turn; useful lessons remain Agent-owned task judgment.
// Read-back: when the failure-root-cause route is selected, at most three
// relevant entries (about 1KB) from the current project's lessons.md and Debug
// index are injected.
//
// The default mode is `off`: ordinary tasks incur no passive transcript scan or
// session writes. Explicit `shadow` measures; `active` also emits recall;
// `off` does nothing. Set DEVRULES_EXPERIENCE_LOOP or `experienceLoop.mode` in
// the device runtime.json. State stores command digests and counts only, never
// command text, prompts or transcript content.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const EXPERIENCE_LOOP_MODES = Object.freeze(['off', 'shadow', 'active']);
export const DEFAULT_EXPERIENCE_LOOP_MODE = 'off';
export const RECALL_ROUTE_ID = 'failure-root-cause';
export const RECALL_MAX_ENTRIES = 3;
export const RECALL_MAX_BYTES = 1024;
const RECALL_MIN_SCORE = 2;
const FIRST_READ_TAIL_BYTES = 4 * 1024 * 1024;
const MAX_TRACKED_KEYS = 400;
const MAX_PENDING_CALLS = 64;
const METRICS_ROTATE_BYTES = 1024 * 1024;

const EXPERIENCE_PATH = /(?:^|[/\\])(?:memory[/\\]lessons\.md|debug[/\\]cases[/\\][^/\\\s'"`]+\.json)(?![\w.])/;
const SHELL_WRITE = /(?:>>?|\btee\b|\bsed\s+-i\b|\bapply_patch\b|\*\*\* (?:Update|Add) File:)/;
const DEBUG_CAPTURE = /\bdevrules\s+debug\s+(?:capture|update|resolve)\b/;
// Commands whose non-zero exit reports an observation (no match, file absent,
// tree differs) rather than a failure that the session later repaired.
const EXPLORATION_COMMAND = /^(?:grep|egrep|fgrep|rg|ag|ls|find|fd|cat|bat|head|tail|less|more|wc|echo|printf|pwd|which|type|command|test|\[|\[\[|stat|file|diff|cmp|sed|awk|sort|uniq|cut|tr|jq|ps|pgrep|lsof|curl|wget|open|sleep|true|false|mkdir|rmdir|rm|cp|mv|ln|touch|chmod|kill|pkill|cd|export|source|\.|env|date|whoami|hostname|uname|tree|du|df|git\s+(?:status|diff|log|show|rev-parse|merge-base|branch|fetch|ls-files|ls-remote|grep|blame|remote|config|stash\s+list|worktree\s+list|describe|cat-file|for-each-ref|symbolic-ref))(?:\s|$)/;
const OUTPUT_FILTER_TAIL = /(?:\s*\|\s*(?:head|tail|grep|egrep|rg|sed|awk|cut|sort|uniq|wc|cat|less|tee|jq|column|tr)\b[^|]*)+$/;

function sha(value, length = 16) {
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, length);
}

function runtimeConfigPath(env) {
  if (env.DEVRULES_RUNTIME_CONFIG) return path.resolve(env.DEVRULES_RUNTIME_CONFIG);
  if (process.platform === 'win32' && env.LOCALAPPDATA) return path.join(env.LOCALAPPDATA, 'devrules', 'runtime.json');
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'devrules', 'runtime.json');
}

export function experienceLoopMode(env = process.env) {
  const explicit = String(env.DEVRULES_EXPERIENCE_LOOP || '').trim().toLowerCase();
  if (EXPERIENCE_LOOP_MODES.includes(explicit)) return explicit;
  try {
    const config = JSON.parse(fs.readFileSync(runtimeConfigPath(env), 'utf8'));
    const configured = String(config?.experienceLoop?.mode ?? config?.experienceLoop ?? '').trim().toLowerCase();
    if (EXPERIENCE_LOOP_MODES.includes(configured)) return configured;
  } catch { /* absent or unreadable config keeps the measured default */ }
  return DEFAULT_EXPERIENCE_LOOP_MODE;
}

export function experienceStateRoot(env = process.env) {
  const base = env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  return path.join(base, 'devrules', 'experience-loop');
}

export function experienceMetricsFile(env = process.env) {
  return path.join(experienceStateRoot(env), 'metrics.jsonl');
}

function sessionFile(host, sessionKey, env) {
  return path.join(experienceStateRoot(env), 'sessions', `${sha(`${host}\0${sessionKey}`, 24)}.json`);
}

function sessionRef(host, sessionKey) {
  return `session-${sha(`metric\0${host}\0${sessionKey}`, 12)}`;
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function writePrivate(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const temporary = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, content, { mode: 0o600 });
  fs.renameSync(temporary, filePath);
}

function emptySession(host, repoRef) {
  return {
    schemaVersion: 1,
    host,
    repoRef,
    failed: [],
    repaired: [],
    experienceWrites: 0,
    transcript: { ref: '', offset: 0, pending: {} },
    episodeLogged: false,
    recall: { refs: [], cited: false },
  };
}

export function loadExperienceSession(host, sessionKey, repoRoot, env = process.env) {
  const repoRef = repoRoot ? `repo-${sha(path.resolve(repoRoot))}` : 'repo-unknown';
  const stored = readJson(sessionFile(host, sessionKey, env));
  const state = stored?.schemaVersion === 1 && stored.repoRef === repoRef ? stored : emptySession(host, repoRef);
  // Retired questions cannot remain pending or count a later reply as unanswered.
  delete state.prompt;
  return state;
}

export function saveExperienceSession(host, sessionKey, state, env = process.env) {
  writePrivate(sessionFile(host, sessionKey, env), JSON.stringify(state));
}

// Metrics carry counts, a repository digest and the mode only.
export function recordExperienceMetric(kind, fields = {}, env = process.env) {
  try {
    const file = experienceMetricsFile(env);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    try {
      if (fs.statSync(file).size > METRICS_ROTATE_BYTES) fs.renameSync(file, `${file}.1`);
    } catch { /* first write */ }
    fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), kind, ...fields })}\n`, { mode: 0o600 });
  } catch { /* metrics never change hook behavior */ }
}

export function normalizeCommand(command) {
  return String(command || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:cd\s+[^;&|]+?\s*&&\s*)+/, '')
    .replace(/\s*;?\s*echo\s+["']?[^"';|]*\$\?["']?\s*$/, '')
    .replace(OUTPUT_FILTER_TAIL, '')
    .replace(/\s*2>&1\s*$/, '')
    .trim();
}

// Returns the event for a completed shell command. Exploratory commands keep
// only their write signal; their exit status never forms a repair episode.
export function commandEvent(command, ok) {
  const text = String(command || '');
  const experienceWrite = ok && (DEBUG_CAPTURE.test(text) || (EXPERIENCE_PATH.test(text) && SHELL_WRITE.test(text)));
  const normalized = normalizeCommand(text).replace(/^(?:[A-Z_][A-Z0-9_]*=\S*\s+)+/, '');
  const key = normalized && !EXPLORATION_COMMAND.test(normalized) ? sha(normalized) : '';
  return { type: 'command', key, ok: ok === true, experienceWrite };
}

export function writeEvent(filePath, ok = true) {
  return { type: 'write', ok: ok === true, experienceWrite: ok === true && EXPERIENCE_PATH.test(String(filePath || '')) };
}

export function foldExperienceEvents(state, events) {
  const failed = new Set(state.failed);
  const repaired = new Set(state.repaired);
  for (const event of events) {
    if (event.experienceWrite) state.experienceWrites += 1;
    if (event.type !== 'command' || !event.key) continue;
    if (!event.ok) failed.add(event.key);
    else if (failed.has(event.key)) repaired.add(event.key);
  }
  state.failed = [...failed].slice(-MAX_TRACKED_KEYS);
  state.repaired = [...repaired].slice(-MAX_TRACKED_KEYS);
  return state;
}

function textOf(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((item) => (typeof item === 'string' ? item : item?.text || '')).join('\n');
  return value ? JSON.stringify(value) : '';
}

// Claude Code JSONL: assistant `tool_use` blocks and user `tool_result` blocks;
// a failed Bash command carries `is_error: true`.
function claudeRecord(record, pending, events, assistant) {
  const content = Array.isArray(record?.message?.content) ? record.message.content : [];
  for (const block of content) {
    if (record.type === 'assistant' && block?.type === 'tool_use') {
      const input = block.input || {};
      if (block.name === 'Bash' && typeof input.command === 'string') pending[block.id] = { commands: [input.command] };
      else if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(block.name)) {
        pending[block.id] = { paths: [input.file_path || input.notebook_path || ''] };
      }
    } else if (record.type === 'assistant' && block?.type === 'text' && block.text) {
      assistant.push(block.text);
    } else if (record.type === 'user' && block?.type === 'tool_result' && pending[block.tool_use_id]) {
      const call = pending[block.tool_use_id];
      delete pending[block.tool_use_id];
      const ok = block.is_error !== true;
      for (const command of call.commands || []) events.push(commandEvent(command, ok));
      for (const filePath of call.paths || []) events.push(writeEvent(filePath, ok));
    }
  }
}

function jsString(literal) {
  const quote = literal[0];
  const body = literal.slice(1, -1);
  if (quote === '`' && body.includes('${')) return '';
  if (quote === '"') {
    try { return JSON.parse(literal); } catch { return ''; }
  }
  return body.replace(/\\(.)/g, '$1');
}

function codexCommands(name, input) {
  if (name === 'exec' || name === 'js') {
    return [...String(input).matchAll(/exec_command\(\s*\{\s*cmd\s*:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g)]
      .map((match) => jsString(match[1]));
  }
  if (!/^(?:exec_command|shell|local_shell|container\.exec)$/.test(name)) return [];
  let args = {};
  try { args = JSON.parse(input); } catch { return []; }
  const command = args.cmd ?? args.command;
  if (Array.isArray(command)) return [command.length >= 3 && /^-l?c$/.test(command[1]) ? command.at(-1) : command.join(' ')];
  return typeof command === 'string' ? [command] : [];
}

// Codex rollout JSONL: `function_call`/`custom_tool_call` response items and
// their `*_output`; exit codes appear as `"exit_code":N` or "Exit code: N".
// A call is paired only when it yields exactly one exit code per command.
function codexRecord(record, pending, events, assistant) {
  const item = record?.type === 'response_item' ? record.payload : null;
  if (!item) return;
  if (item.type === 'function_call' || item.type === 'custom_tool_call') {
    const input = item.type === 'function_call' ? String(item.arguments || '') : String(item.input || '');
    const commands = codexCommands(item.name, input);
    const paths = /apply_patch|\*\*\* (?:Update|Add) File:/.test(`${item.name} ${input}`)
      ? [...input.matchAll(/\*\*\* (?:Update|Add) File:\s*(\S+)/g)].map((match) => match[1])
      : [];
    if (commands.length || paths.length) pending[item.call_id] = { commands, paths };
  } else if ((item.type === 'function_call_output' || item.type === 'custom_tool_call_output') && pending[item.call_id]) {
    const call = pending[item.call_id];
    delete pending[item.call_id];
    const output = textOf(item.output);
    const codes = [...output.matchAll(/"exit_code"\s*:\s*(-?\d+)|(?:^|\n)(?:Exit code|Process exited with code):?\s*(-?\d+)/gi)]
      .map((match) => Number(match[1] ?? match[2]));
    if (call.commands.length && codes.length === call.commands.length) {
      call.commands.forEach((command, index) => events.push(commandEvent(command, codes[index] === 0)));
    }
    const patchOk = !/verification failed|^\s*error\b/i.test(output) && !codes.some((code) => code !== 0);
    for (const filePath of call.paths) events.push(writeEvent(filePath, patchOk));
  } else if (item.type === 'message' && item.role === 'assistant') {
    const text = textOf(item.content);
    if (text) assistant.push(text);
  }
}

const TRANSCRIPT_READERS = { 'claude-code': claudeRecord, codex: codexRecord };

export function transcriptEvents(host, text, pending = {}) {
  const reader = TRANSCRIPT_READERS[host] || TRANSCRIPT_READERS['claude-code'];
  const events = [];
  const assistant = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    reader(record, pending, events, assistant);
  }
  const ids = Object.keys(pending);
  for (const id of ids.slice(0, Math.max(0, ids.length - MAX_PENDING_CALLS))) delete pending[id];
  return { events, pending, lastAssistantText: assistant.at(-1) || '' };
}

// Reads only transcript bytes appended since the previous Stop. The first read
// of a long session starts at a bounded tail and skips the partial first line.
export function readTranscriptIncrement(state, transcriptPath, host) {
  const ref = sha(path.resolve(transcriptPath));
  let size;
  try { size = fs.statSync(transcriptPath).size; } catch { return { events: [], lastAssistantText: '' }; }
  const cursor = state.transcript?.ref === ref && state.transcript.offset <= size
    ? state.transcript
    : { ref, offset: Math.max(0, size - FIRST_READ_TAIL_BYTES), pending: {}, skipPartial: size > FIRST_READ_TAIL_BYTES };
  if (size === cursor.offset) {
    state.transcript = { ref, offset: size, pending: cursor.pending || {} };
    return { events: [], lastAssistantText: '' };
  }
  const buffer = Buffer.alloc(size - cursor.offset);
  const handle = fs.openSync(transcriptPath, 'r');
  try { fs.readSync(handle, buffer, 0, buffer.length, cursor.offset); } finally { fs.closeSync(handle); }
  const lastNewline = buffer.lastIndexOf(0x0a);
  if (lastNewline < 0) return { events: [], lastAssistantText: '' };
  // Only complete lines are consumed; a line still being written is read next time.
  const consumed = lastNewline + 1;
  let text = buffer.subarray(0, consumed).toString('utf8');
  if (cursor.skipPartial) text = text.slice(text.indexOf('\n') + 1);
  const result = transcriptEvents(host, text, { ...(cursor.pending || {}) });
  state.transcript = { ref, offset: cursor.offset + consumed, pending: result.pending };
  return result;
}

export function parseLessonEntries(markdown) {
  const text = String(markdown || '');
  const headings = [...text.matchAll(/^##[ \t]+(.+)$/gm)];
  return headings.map((match, index) => {
    const heading = match[1].trim();
    const body = text.slice(match.index + match[0].length, headings[index + 1]?.index ?? text.length);
    const date = /\d{4}-\d{2}-\d{2}/.exec(heading)?.[0] || '';
    const title = heading.replace(/^\[?\d{4}-\d{2}-\d{2}\]?\s*(?:[-–—:]\s*)?/, '').trim() || heading;
    const id = /\bLRN-\d{8}-\d{3}\b/.exec(`${heading}\n${body}`)?.[0] || '';
    return { heading, title, date, id, body };
  });
}

export function readProjectExperience(rulesDir) {
  const lessons = (() => {
    try { return parseLessonEntries(fs.readFileSync(path.join(rulesDir, 'memory', 'lessons.md'), 'utf8')); } catch { return []; }
  })();
  const index = readJson(path.join(rulesDir, 'debug', 'index.json'));
  const cases = Array.isArray(index?.cases) ? index.cases.filter((item) => item && item.id) : [];
  return { lessons, cases };
}

const STOPWORDS = new Set(('the and for with that this from into when then than was were are not but its it\'s has have had '
  + 'does did can cannot should would could will after before still again only also just more most some any all '
  + 'fix fixed fixes error errors fail fails failed failing failure bug bugs issue issues problem problems work works '
  + 'why how what where which who please make run runs running use used using get got file files code').split(' '));

function tokens(text) {
  const lower = String(text || '').toLowerCase();
  const found = new Set(lower.match(/[a-z][a-z0-9_-]{2,}/g) || []);
  for (const run of lower.match(/[\p{Script=Han}]{2,}/gu) || []) {
    for (let index = 0; index + 1 < run.length; index += 1) found.add(run.slice(index, index + 2));
  }
  for (const word of [...found]) if (STOPWORDS.has(word)) found.delete(word);
  return found;
}

function clause(body, label) {
  const match = new RegExp(`^\\s*[-*]\\s*(?:\\*\\*)?(?:${label})(?:\\*\\*)?\\s*:?\\s*(?:\\*\\*)?\\s*(.+)$`, 'im').exec(body);
  return match ? match[1].replace(/\s+/g, ' ').trim() : '';
}

function lessonLine(entry) {
  const cause = clause(entry.body, 'Root cause');
  const fix = clause(entry.body, 'Fix|Better next time|Better first check');
  return `- [lesson${entry.date ? ` ${entry.date}` : ''}] ${entry.title}${cause ? ` — cause: ${cause}` : ''}${fix ? ` — fix: ${fix}` : ''}`;
}

function caseLine(item) {
  const check = item.betterFirstCheck || item.symptom || '';
  return `- [${item.id}] ${item.title || item.signature || ''}${check ? ` — first check: ${check}` : ''}`;
}

function clip(line, bytes) {
  if (Buffer.byteLength(line) <= bytes) return line;
  let text = line;
  while (text && Buffer.byteLength(`${text}…`) > bytes) text = text.slice(0, -1);
  return `${text}…`;
}

const RECALL_HEADER = 'devrules experience recall — past lessons from this project that may bear on this failure. Check each against current evidence before relying on it, and name the entry you use:';

export function recallProjectExperience(rulesDir, query, { maxEntries = RECALL_MAX_ENTRIES, maxBytes = RECALL_MAX_BYTES } = {}) {
  const wanted = tokens(query);
  const { lessons, cases } = readProjectExperience(rulesDir);
  const candidates = [
    ...lessons.map((entry) => ({ kind: 'lesson', ref: entry.id || entry.title, date: entry.date, titleText: entry.title, text: entry.body, line: lessonLine(entry) })),
    ...cases.map((item) => ({ kind: 'debug', ref: item.id, date: String(item.updatedAt || '').slice(0, 10), titleText: `${item.title || ''} ${item.signature || ''}`, text: [item.symptom, item.betterFirstCheck, item.boundary, ...(item.tags || []), ...(item.stack || [])].join(' '), line: caseLine(item) })),
  ].map((candidate) => {
    const title = tokens(candidate.titleText);
    const body = tokens(candidate.text);
    let score = 0;
    for (const token of wanted) score += title.has(token) ? 2 : body.has(token) ? 1 : 0;
    return { ...candidate, score };
  }).filter((candidate) => candidate.score >= RECALL_MIN_SCORE)
    .sort((left, right) => right.score - left.score || right.date.localeCompare(left.date));
  const chosen = candidates.slice(0, maxEntries);
  if (!chosen.length) return { entries: [], text: '', candidateCount: 0, sourceCount: lessons.length + cases.length };
  const lines = [RECALL_HEADER];
  let remaining = maxBytes - Buffer.byteLength(RECALL_HEADER);
  const entries = [];
  for (const [index, candidate] of chosen.entries()) {
    const budget = Math.floor((remaining - (chosen.length - index)) / (chosen.length - index));
    const line = clip(candidate.line, budget);
    lines.push(line);
    remaining -= Buffer.byteLength(line) + 1;
    entries.push({ kind: candidate.kind, ref: candidate.ref });
  }
  return { entries, text: lines.join('\n'), candidateCount: candidates.length, sourceCount: lessons.length + cases.length };
}

function routeIds(routes) {
  return (Array.isArray(routes) ? routes : []).map((route) => (typeof route === 'string' ? route : route?.id));
}

// Called when a prompt or failure event has been routed. Returns context to
// inject (active mode only) and records the measurement in every enabled mode.
export function experienceRecallContext({ host, sessionKey, repoRoot, rulesDir, routes, query, env = process.env }) {
  const mode = experienceLoopMode(env);
  if (mode === 'off' || !repoRoot || !rulesDir || !sessionKey || !routeIds(routes).includes(RECALL_ROUTE_ID)) return '';
  const state = loadExperienceSession(host, sessionKey, repoRoot, env);
  const recall = recallProjectExperience(rulesDir, query);
  const fresh = recall.entries.filter((entry) => !state.recall.refs.includes(entry.ref));
  recordExperienceMetric('recall', {
    host, mode, repoRef: state.repoRef, sessionRef: sessionRef(host, sessionKey), sourceCount: recall.sourceCount, candidateCount: recall.candidateCount,
    entryCount: fresh.length, bytes: fresh.length ? Buffer.byteLength(recall.text) : 0,
  }, env);
  if (!fresh.length) return '';
  state.recall.refs = [...state.recall.refs, ...fresh.map((entry) => entry.ref)].slice(-12);
  state.recall.injected = mode === 'active' || state.recall.injected === true;
  saveExperienceSession(host, sessionKey, state, env);
  return mode === 'active' ? recall.text : '';
}

function normalizeForCitation(text) {
  return String(text || '').toLowerCase().replace(/[`*_]/g, '').replace(/\s+/g, ' ');
}

function citesRecall(refs, assistantText) {
  const reply = normalizeForCitation(assistantText);
  if (!reply) return false;
  return refs.some((ref) => {
    const needle = normalizeForCitation(ref).slice(0, 48).trim();
    return needle.length >= 8 && reply.includes(needle);
  });
}

function observeReply(state, reply, metric, env) {
  if (state.recall.refs.length && !state.recall.cited && citesRecall(state.recall.refs, reply)) {
    state.recall.cited = true;
    recordExperienceMetric('recall-cited', { ...metric, injected: state.recall.injected === true }, env);
  }
}

// For hosts whose Stop payload has no reply text (Cursor afterAgentResponse).
// Only the derived citation flag is kept, never the text.
export function experienceObserveReply({ host, sessionKey, repoRoot, assistantText, env = process.env }) {
  const mode = experienceLoopMode(env);
  if (mode === 'off' || !repoRoot || !sessionKey || !assistantText) return;
  const state = loadExperienceSession(host, sessionKey, repoRoot, env);
  if (!state.recall.refs.length && !state.prompt) return;
  observeReply(state, String(assistantText), { host, mode, repoRef: state.repoRef, sessionRef: sessionRef(host, sessionKey) }, env);
  saveExperienceSession(host, sessionKey, state, env);
}

// Stop checkpoint. `transcriptPath` is read incrementally for hosts whose Stop
// payload names a transcript (Claude Code, Codex); Cursor events were already
// folded per tool by recordExperienceToolEvents.
export function experienceStop({
  host, sessionKey, repoRoot, rulesDir, transcriptPath = '', assistantText = '', stopHookActive = false,
  env = process.env,
}) {
  const mode = experienceLoopMode(env);
  if (mode === 'off' || !repoRoot || !rulesDir || !sessionKey) return { message: '', mode };
  const state = loadExperienceSession(host, sessionKey, repoRoot, env);
  const increment = transcriptPath ? readTranscriptIncrement(state, transcriptPath, host) : { events: [], lastAssistantText: '' };
  const writesBefore = state.experienceWrites;
  foldExperienceEvents(state, increment.events);
  const reply = String(assistantText || increment.lastAssistantText || '');
  const metric = { host, mode, repoRef: state.repoRef, sessionRef: sessionRef(host, sessionKey) };

  observeReply(state, reply, metric, env);
  if (state.repaired.length && !state.episodeLogged) {
    state.episodeLogged = true;
    recordExperienceMetric('repair-episode', { ...metric, repairs: state.repaired.length, experienceWrites: state.experienceWrites }, env);
  }
  if (state.experienceWrites > writesBefore) recordExperienceMetric('experience-write', { ...metric, count: state.experienceWrites - writesBefore }, env);
  saveExperienceSession(host, sessionKey, state, env);
  return { message: '', mode };
}

// Per-tool recording for hosts without a readable transcript at Stop (Cursor).
export function recordExperienceToolEvents({ host, sessionKey, repoRoot, events, env = process.env }) {
  const mode = experienceLoopMode(env);
  if (mode === 'off' || !repoRoot || !sessionKey || !events.length) return;
  const state = loadExperienceSession(host, sessionKey, repoRoot, env);
  const writesBefore = state.experienceWrites;
  foldExperienceEvents(state, events);
  if (state.experienceWrites > writesBefore) {
    recordExperienceMetric('experience-write', { host, mode, repoRef: state.repoRef, sessionRef: sessionRef(host, sessionKey), count: state.experienceWrites - writesBefore }, env);
  }
  saveExperienceSession(host, sessionKey, state, env);
}

// Cursor postToolUse `tool_output` is a JSON string such as {"exitCode":1,...}.
export function shellExitCode(toolOutput) {
  let value = toolOutput;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch {
      const match = /"?exit_?code"?\s*[:=]\s*(-?\d+)/i.exec(value);
      return match ? Number(match[1]) : null;
    }
  }
  const code = value?.exitCode ?? value?.exit_code;
  return Number.isInteger(code) ? code : null;
}
