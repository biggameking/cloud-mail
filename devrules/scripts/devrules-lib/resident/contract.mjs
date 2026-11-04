import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

export const RESIDENT_SCHEMA_VERSION = 1;
export const RESIDENT_STATE_RECORD_TYPE = 'devrules-resident-state';
export const RESIDENT_PRESENCE_RECORD_TYPE = 'devrules-resident-presence';
export const RESIDENT_LOG_RECORD_TYPE = 'devrules-resident-log';
export const PRESENCE_TTL_MS = 90_000;

// "assisted" is intentionally absent until the P2 live bridge can admit
// ordinary unfinished workflows; the policy validator rejects unknown modes.
export const RESIDENT_MODES = Object.freeze(['goal-only', 'off']);
export const REPO_POLICIES = Object.freeze(['goal-only', 'read-only', 'off']);

export const RESIDENT_DEFAULTS = Object.freeze({
  intervalMinutes: 5,
  maxRunMinutes: 5,
  maxActionsPerTick: 1,
  dailyRounds: null,
  perSessionDailyRounds: null,
  cooldownHours: 6,
  maxConsecutiveFailures: 2,
});

// Device policies name the repositories that must stay read-only; the shared
// template never ships project identifiers, and a device-local policy keeps its
// configured list because normalization merges the stored value.
export const DEFAULT_READ_ONLY_REPOS = Object.freeze([]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function boundedInteger(value, { label, min, max, fallback }) {
  if (value === undefined || value === null || value === '') return fallback;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be an integer between ${min} and ${max}`);
  }
  return value;
}

// null is explicitly unlimited, not an implicit conversion to zero.
function optionalLimit(value, options) {
  if (value === null) return null;
  return boundedInteger(value, options);
}

function boundedString(value, { label, maxLength, fallback = '' }) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') throw new Error(`${label} must be a string`);
  const text = value.trim();
  if (text.length > maxLength) throw new Error(`${label} exceeds ${maxLength} characters`);
  return text;
}

export function parseClockMinutes(value, label) {
  const match = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(String(value || ''));
  if (!match) throw new Error(`${label} must be a HH:mm time`);
  return Number(match[1]) * 60 + Number(match[2]);
}

export function defaultResidentPolicy() {
  return {
    schemaVersion: RESIDENT_SCHEMA_VERSION,
    enabled: true,
    mode: 'goal-only',
    piCommand: '',
    runtimeEntry: '',
    adoption: { allowlist: [], allowUnknownPresence: false },
    schedule: {
      intervalMinutes: RESIDENT_DEFAULTS.intervalMinutes,
      maxRunMinutes: RESIDENT_DEFAULTS.maxRunMinutes,
      maxActionsPerTick: RESIDENT_DEFAULTS.maxActionsPerTick,
    },
    budget: {
      dailyRounds: RESIDENT_DEFAULTS.dailyRounds,
      perSessionDailyRounds: RESIDENT_DEFAULTS.perSessionDailyRounds,
    },
    quietHours: { start: '', end: '' },
    portfolio: { enabled: true, intervalHours: 24 },
    checks: { enabled: true, minIdleMinutes: 20, maxPerDay: null, cooldownMinutes: 0, maxIdleHours: 24, timeoutMinutes: 5, homeSessions: false, unknownPresenceMaxAgeDays: 3 },
    missions: { enabled: false, maxPerTick: 1, maxPerDay: null, cooldownMinutes: 0, timeoutMinutes: 5, maxConcurrent: 1, provider: '', model: '', thinking: '', fallbackProvider: '', fallbackModel: '', localProvider: '', localModel: '', idleMaxLoad: 4, priority: [], allowedModels: [] },
    repos: { default: 'goal-only', readOnly: [...DEFAULT_READ_ONLY_REPOS], assisted: [] },
  };
}

export function normalizeResidentPolicy(raw) {
  if (!isPlainObject(raw)) throw new Error('resident policy must be a JSON object');
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== RESIDENT_SCHEMA_VERSION) {
    throw new Error(`resident policy schemaVersion must be ${RESIDENT_SCHEMA_VERSION}`);
  }
  const d = defaultResidentPolicy();
  const mode = boundedString(raw.mode, { label: 'mode', maxLength: 40, fallback: d.mode });
  if (!RESIDENT_MODES.includes(mode)) throw new Error(`mode must be one of ${RESIDENT_MODES.join(', ')}`);
  const adoption = isPlainObject(raw.adoption) ? raw.adoption : {};
  const allowlist = Array.isArray(adoption.allowlist) ? adoption.allowlist : [];
  if (allowlist.length > 200 || allowlist.some((item) => typeof item !== 'string' || !item.trim() || item.length > 300)) {
    throw new Error('adoption.allowlist must hold at most 200 non-empty session ids or paths');
  }
  const schedule = isPlainObject(raw.schedule) ? raw.schedule : {};
  const budget = isPlainObject(raw.budget) ? raw.budget : {};
  const quiet = isPlainObject(raw.quietHours) ? raw.quietHours : {};
  const start = boundedString(quiet.start, { label: 'quietHours.start', maxLength: 5, fallback: '' });
  const end = boundedString(quiet.end, { label: 'quietHours.end', maxLength: 5, fallback: '' });
  if (Boolean(start) !== Boolean(end)) throw new Error('quietHours must set both start and end, or neither');
  if (start) {
    parseClockMinutes(start, 'quietHours.start');
    parseClockMinutes(end, 'quietHours.end');
  }
  const repos = isPlainObject(raw.repos) ? raw.repos : {};
  const defaultRepo = boundedString(repos.default, { label: 'repos.default', maxLength: 40, fallback: d.repos.default });
  if (!REPO_POLICIES.includes(defaultRepo)) throw new Error(`repos.default must be one of ${REPO_POLICIES.join(', ')}`);
  const readOnly = Array.isArray(repos.readOnly)
    ? repos.readOnly.map((item) => String(item).trim()).filter(Boolean)
    : [...d.repos.readOnly];
  if (readOnly.length > 400 || readOnly.some((item) => item.length > 120 || /[\\/]/.test(item))) {
    throw new Error('repos.readOnly entries must be repository names, not paths');
  }
  const assisted = Array.isArray(repos.assisted)
    ? repos.assisted.map((item) => String(item).trim()).filter(Boolean)
    : [...d.repos.assisted];
  if (assisted.length > 400 || assisted.some((item) => item.length > 120 || /[\\/]/.test(item))) {
    throw new Error('repos.assisted entries must be repository names, not paths');
  }
  const checks = isPlainObject(raw.checks) ? raw.checks : {};
  const missions = isPlainObject(raw.missions) ? raw.missions : {};
  return {
    schemaVersion: RESIDENT_SCHEMA_VERSION,
    enabled: raw.enabled !== false,
    mode,
    piCommand: boundedString(raw.piCommand, { label: 'piCommand', maxLength: 500, fallback: '' }),
    runtimeEntry: boundedString(raw.runtimeEntry, { label: 'runtimeEntry', maxLength: 500, fallback: '' }),
    adoption: {
      allowlist: allowlist.map((item) => item.trim()),
      allowUnknownPresence: adoption.allowUnknownPresence === true,
    },
    schedule: {
      intervalMinutes: boundedInteger(schedule.intervalMinutes, { label: 'schedule.intervalMinutes', min: 1, max: 1440, fallback: d.schedule.intervalMinutes }),
      maxRunMinutes: boundedInteger(schedule.maxRunMinutes, { label: 'schedule.maxRunMinutes', min: 1, max: 120, fallback: d.schedule.maxRunMinutes }),
      maxActionsPerTick: boundedInteger(schedule.maxActionsPerTick, { label: 'schedule.maxActionsPerTick', min: 1, max: 8, fallback: d.schedule.maxActionsPerTick }),
    },
    budget: {
      dailyRounds: optionalLimit(budget.dailyRounds, { label: 'budget.dailyRounds', min: 0, max: 1000, fallback: d.budget.dailyRounds }),
      perSessionDailyRounds: optionalLimit(budget.perSessionDailyRounds, { label: 'budget.perSessionDailyRounds', min: 0, max: 100, fallback: d.budget.perSessionDailyRounds }),
    },
    quietHours: { start, end },
    portfolio: {
      enabled: isPlainObject(raw.portfolio) ? raw.portfolio.enabled !== false : true,
      intervalHours: boundedInteger(raw.portfolio?.intervalHours, { label: 'portfolio.intervalHours', min: 1, max: 720, fallback: d.portfolio.intervalHours }),
    },
    checks: {
      enabled: checks.enabled !== false,
      minIdleMinutes: boundedInteger(checks.minIdleMinutes, { label: 'checks.minIdleMinutes', min: 1, max: 1440, fallback: d.checks.minIdleMinutes }),
      maxPerDay: optionalLimit(checks.maxPerDay, { label: 'checks.maxPerDay', min: 0, max: 20, fallback: d.checks.maxPerDay }),
      cooldownMinutes: boundedInteger(checks.cooldownMinutes, { label: 'checks.cooldownMinutes', min: 0, max: 2880, fallback: d.checks.cooldownMinutes }),
      maxIdleHours: boundedInteger(checks.maxIdleHours, { label: 'checks.maxIdleHours', min: 1, max: 168, fallback: d.checks.maxIdleHours }),
      timeoutMinutes: boundedInteger(checks.timeoutMinutes, { label: 'checks.timeoutMinutes', min: 1, max: 60, fallback: d.checks.timeoutMinutes }),
      unknownPresenceMaxAgeDays: boundedInteger(checks.unknownPresenceMaxAgeDays, { label: 'checks.unknownPresenceMaxAgeDays', min: 1, max: 90, fallback: d.checks.unknownPresenceMaxAgeDays }),
      homeSessions: checks.homeSessions === true,
    },
    missions: {
      enabled: missions.enabled === true,
      maxPerTick: boundedInteger(missions.maxPerTick, { label: 'missions.maxPerTick', min: 1, max: 4, fallback: d.missions.maxPerTick }),
      maxPerDay: optionalLimit(missions.maxPerDay, { label: 'missions.maxPerDay', min: 0, max: 20, fallback: d.missions.maxPerDay }),
      cooldownMinutes: boundedInteger(missions.cooldownMinutes, { label: 'missions.cooldownMinutes', min: 0, max: 2880, fallback: d.missions.cooldownMinutes }),
      timeoutMinutes: boundedInteger(missions.timeoutMinutes, { label: 'missions.timeoutMinutes', min: 1, max: 60, fallback: d.missions.timeoutMinutes }),
      maxConcurrent: boundedInteger(missions.maxConcurrent, { label: 'missions.maxConcurrent', min: 1, max: 4, fallback: d.missions.maxConcurrent }),
      provider: boundedString(missions.provider, { label: 'missions.provider', maxLength: 80, fallback: '' }),
      model: boundedString(missions.model, { label: 'missions.model', maxLength: 120, fallback: '' }),
      thinking: boundedString(missions.thinking, { label: 'missions.thinking', maxLength: 20, fallback: '' }),
      fallbackProvider: boundedString(missions.fallbackProvider, { label: 'missions.fallbackProvider', maxLength: 80, fallback: '' }),
      fallbackModel: boundedString(missions.fallbackModel, { label: 'missions.fallbackModel', maxLength: 120, fallback: '' }),
      localProvider: boundedString(missions.localProvider, { label: 'missions.localProvider', maxLength: 80, fallback: '' }),
      localModel: boundedString(missions.localModel, { label: 'missions.localModel', maxLength: 120, fallback: '' }),
      idleMaxLoad: boundedInteger(missions.idleMaxLoad, { label: 'missions.idleMaxLoad', min: 0, max: 512, fallback: d.missions.idleMaxLoad }),
      priority: Array.isArray(missions.priority)
        ? missions.priority.map((item) => String(item).trim()).filter(Boolean).slice(0, 50)
        : [],
      allowedModels: Array.isArray(missions.allowedModels)
        ? missions.allowedModels.map((item) => String(item).trim()).filter(Boolean).slice(0, 50)
        : [],
    },
    repos: { default: defaultRepo, readOnly, assisted, autoAssistOwned: repos.autoAssistOwned === true },
  };
}

export function residentPaths({ homeDir, dataRoot, configRoot } = {}) {
  const home = homeDir || os.homedir();
  const configBase = configRoot || process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  const dataBase = dataRoot || process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  const config = path.join(configBase, 'devrules', 'resident');
  const data = path.join(dataBase, 'devrules', 'resident');
  return {
    configRoot: config,
    dataRoot: data,
    policyPath: path.join(config, 'policy.json'),
    agentsPath: path.join(config, 'agents.json'),
    wrapperPath: path.join(config, 'resident-agent.sh'),
    statePath: path.join(data, 'state.json'),
    portfolioPath: path.join(data, 'portfolio.json'),
    briefPath: path.join(data, 'brief.md'),
    dailyUsagePath: path.join(data, 'daily-usage.md'),
    understandingPath: path.join(data, 'understanding.json'),
    escalationsPath: path.join(data, 'escalations.json'),
    profilePath: path.join(config, 'profile.md'),
    agentDisabledPath: path.join(config, 'agent-disabled'),
    logPath: path.join(data, 'logs', 'tick.jsonl'),
    schedulerLogPath: path.join(data, 'logs', 'agent.jsonl'),
    presenceDir: path.join(data, 'presence'),
    mailboxDir: path.join(data, 'mailbox'),
    servicePath: path.join(home, '.config', 'systemd', 'user', 'devrules-resident.service'),
    timerPath: path.join(home, '.config', 'systemd', 'user', 'devrules-resident.timer'),
    heartbeatExtensionPath: path.join(home, '.pi', 'agent', 'extensions', 'resident-heartbeat.ts'),
    defaultPiCommand: path.join(home, '.pi', 'agent', 'bin', 'pi'),
  };
}

export function sessionKey(sessionFile) {
  return crypto.createHash('sha256').update(path.resolve(String(sessionFile))).digest('hex').slice(0, 24);
}

export function presenceFilePath(paths, sessionFile) {
  return path.join(paths.presenceDir, `${sessionKey(sessionFile)}.json`);
}

export function dayKey(now = new Date()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function emptyResidentState(now = new Date()) {
  const at = new Date(now).toISOString();
  return {
    schemaVersion: RESIDENT_SCHEMA_VERSION,
    recordType: RESIDENT_STATE_RECORD_TYPE,
    paused: false,
    pausedAt: '',
    pausedReason: '',
    budget: { day: dayKey(now), rounds: 0 },
    portfolio: { scannedAt: '' },
    understanding: { scannedAt: '' },
    usageLimit: { at: '', until: '' },
    decisions: {},
    feedback: {},
    reflection: { at: '', findings: [], actions: [] },
    missions: {},
    brief: { writtenAt: '' },
    sessions: {},
    lastTick: { at: '', actions: 0 },
    updatedAt: at,
  };
}

function normalizeSessionState(raw, prior) {
  const source = isPlainObject(raw) ? raw : {};
  return {
    day: typeof source.day === 'string' ? source.day : prior?.day || '',
    rounds: Number.isSafeInteger(source.rounds) && source.rounds >= 0 ? source.rounds : prior?.rounds || 0,
    failures: Number.isSafeInteger(source.failures) && source.failures >= 0 ? source.failures : prior?.failures || 0,
    cooldownUntil: typeof source.cooldownUntil === 'string' ? source.cooldownUntil : prior?.cooldownUntil || '',
    checksDay: typeof source.checksDay === 'string' ? source.checksDay : prior?.checksDay || '',
    checks: Number.isSafeInteger(source.checks) && source.checks >= 0 ? source.checks : prior?.checks || 0,
    lastCheckAt: typeof source.lastCheckAt === 'string' ? source.lastCheckAt : prior?.lastCheckAt || '',
    lastCheckTicket: typeof source.lastCheckTicket === 'string' ? source.lastCheckTicket : prior?.lastCheckTicket || '',
    review: isPlainObject(source.review) && ['complete', 'continue', 'blocked', 'unknown', 'no-progress'].includes(source.review.status)
      && typeof source.review.userEntryId === 'string' && typeof source.review.assistantEntryId === 'string'
      && /^[a-f0-9]{64}$/.test(source.review.progressHash || '')
      ? { userEntryId: source.review.userEntryId, assistantEntryId: source.review.assistantEntryId, status: source.review.status, progressHash: source.review.progressHash } : null,
  };
}

export function normalizeResidentState(raw, now = new Date()) {
  if (!isPlainObject(raw) || raw.recordType !== RESIDENT_STATE_RECORD_TYPE) return null;
  const fresh = emptyResidentState(now);
  const sessions = {};
  for (const [key, value] of Object.entries(isPlainObject(raw.sessions) ? raw.sessions : {})) {
    if (/^[a-f0-9]{24}$/.test(key)) sessions[key] = normalizeSessionState(value);
  }
  return {
    schemaVersion: RESIDENT_SCHEMA_VERSION,
    recordType: RESIDENT_STATE_RECORD_TYPE,
    paused: raw.paused === true,
    pausedAt: typeof raw.pausedAt === 'string' ? raw.pausedAt : '',
    pausedReason: typeof raw.pausedReason === 'string' ? raw.pausedReason : '',
    budget: {
      day: typeof raw.budget?.day === 'string' ? raw.budget.day : fresh.budget.day,
      rounds: Number.isSafeInteger(raw.budget?.rounds) && raw.budget.rounds >= 0 ? raw.budget.rounds : 0,
    },
    portfolio: {
      scannedAt: typeof raw.portfolio?.scannedAt === 'string' ? raw.portfolio.scannedAt : '',
    },
    understanding: {
      scannedAt: typeof raw.understanding?.scannedAt === 'string' ? raw.understanding.scannedAt : '',
    },
    usageLimit: {
      at: typeof raw.usageLimit?.at === 'string' ? raw.usageLimit.at : '',
      until: typeof raw.usageLimit?.until === 'string' ? raw.usageLimit.until : '',
    },
    decisions: (() => {
      const value = isPlainObject(raw.decisions) ? raw.decisions : {};
      const normalized = {};
      for (const [repo, entry] of Object.entries(value)) {
        if (!repo || !isPlainObject(entry) || typeof entry.note !== 'string' || !entry.note.trim()) continue;
        normalized[repo] = { note: entry.note.slice(0, 2000), at: typeof entry.at === 'string' ? entry.at : '' };
      }
      return normalized;
    })(),
    feedback: (() => {
      const value = isPlainObject(raw.feedback) ? raw.feedback : {};
      const normalized = {};
      for (const [repo, entry] of Object.entries(value)) {
        if (!repo || !isPlainObject(entry) || typeof entry.key !== 'string' || !entry.key) continue;
        normalized[repo] = { key: entry.key.slice(0, 64), at: typeof entry.at === 'string' ? entry.at : '' };
      }
      return normalized;
    })(),
    reflection: {
      at: typeof raw.reflection?.at === 'string' ? raw.reflection.at : '',
      findings: Array.isArray(raw.reflection?.findings) ? raw.reflection.findings.slice(0, 20).map((item) => String(item).slice(0, 300)) : [],
      actions: Array.isArray(raw.reflection?.actions) ? raw.reflection.actions.slice(0, 20).map((item) => String(item).slice(0, 80)) : [],
    },
    missions: (() => {
      const value = isPlainObject(raw.missions) ? raw.missions : {};
      const normalized = {};
      for (const [repo, entry] of Object.entries(value)) {
        if (!repo || !isPlainObject(entry)) continue;
        normalized[repo] = {
          day: typeof entry.day === 'string' ? entry.day : '',
          runs: Number.isSafeInteger(entry.runs) && entry.runs >= 0 ? entry.runs : 0,
          lastRunAt: typeof entry.lastRunAt === 'string' ? entry.lastRunAt : '',
          lastStatus: typeof entry.lastStatus === 'string' ? entry.lastStatus : '',
          lastSummary: typeof entry.lastSummary === 'string' ? entry.lastSummary.slice(0, 1000) : '',
          signalHash: typeof entry.signalHash === 'string' ? entry.signalHash.slice(0, 64) : '',
          lastOutcome: typeof entry.lastOutcome === 'string' ? entry.lastOutcome.slice(0, 40) : '',
          holdUntil: typeof entry.holdUntil === 'string' ? entry.holdUntil : '',
        };
      }
      return normalized;
    })(),
    brief: {
      writtenAt: typeof raw.brief?.writtenAt === 'string' ? raw.brief.writtenAt : '',
    },
    sessions,
    lastTick: {
      at: typeof raw.lastTick?.at === 'string' ? raw.lastTick.at : '',
      actions: Number.isSafeInteger(raw.lastTick?.actions) && raw.lastTick.actions >= 0 ? raw.lastTick.actions : 0,
    },
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : fresh.updatedAt,
  };
}

export function rollResidentDay(state, now = new Date()) {
  const today = dayKey(now);
  if (state.budget.day !== today) {
    state.budget = { day: today, rounds: 0 };
  }
  for (const session of Object.values(state.sessions)) {
    if (session.day !== today) {
      session.day = today;
      session.rounds = 0;
    }
  }
  return state;
}

export function validPresenceRecord(raw) {
  return Boolean(raw)
    && raw.schemaVersion === RESIDENT_SCHEMA_VERSION
    && raw.recordType === RESIDENT_PRESENCE_RECORD_TYPE
    && (raw.state === undefined || ['open', 'closed'].includes(raw.state))
    && typeof raw.sessionId === 'string'
    && raw.sessionId.length > 0
    && Number.isSafeInteger(raw.pid)
    && raw.pid > 0
    && Number.isFinite(Date.parse(raw.heartbeatAt || ''))
    && Number.isFinite(Date.parse(raw.startedAt || ''));
}

export function pidAlive(pid, probe) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    if (probe) return probe(pid) === true;
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

export function classifyPresence(record, now = new Date(), ttlMs = PRESENCE_TTL_MS) {
  if (!record) return 'none';
  if (record.state === 'closed') return 'closed';
  // A live process owns the session even when its heartbeat is old: a
  // suspended or stopped Pi must never be treated as ownerless, or a second
  // process could write the same session file. Only a dead owner is stale.
  return pidAlive(record.pid) ? 'live' : 'stale';
}
