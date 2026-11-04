import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_PROJECT_ACTIVITY_WINDOW_DAYS = 30;
// Several Agent sessions can share one checkout. Each records its own last
// activity so another session can tell that someone else is editing here.
export const CONCURRENT_WRITER_WINDOW_MINUTES = 30;
const SESSION_RETENTION_MS = 6 * 60 * 60 * 1000;
const MAX_TRACKED_SESSIONS = 20;

function sessionKey(surface, sessionId) {
  const id = String(sessionId || '').trim();
  if (!id) return '';
  return crypto.createHash('sha256').update(`${String(surface || 'unknown')}\u0000${id}`).digest('hex').slice(0, 16);
}

function retainedSessions(current, observedMs) {
  const sessions = current && !current.invalid && current.sessions && typeof current.sessions === 'object'
    ? current.sessions
    : {};
  return Object.fromEntries(Object.entries(sessions)
    .filter(([, entry]) => entry && typeof entry === 'object'
      && Date.parse(entry.lastSeenAt || '') > observedMs - SESSION_RETENTION_MS)
    .sort((left, right) => Date.parse(right[1].lastSeenAt) - Date.parse(left[1].lastSeenAt))
    .slice(0, MAX_TRACKED_SESSIONS));
}
const SUBSTANTIVE_INTERACTION_KINDS = new Set(['tool', 'edit', 'build', 'test', 'development']);

export function projectActivityObservationEnabled(options = {}) {
  if (options.activityObservationEnabled === true || options.enabled === true) return true;
  if (options.activityObservationEnabled === false || options.enabled === false) return false;
  const env = environment(options);
  const configured = String(env.DEVRULES_PROJECT_ACTIVITY_OBSERVATION || '').trim().toLowerCase();
  if (['1', 'true', 'on', 'enabled'].includes(configured)) return true;
  // A caller-provided private activity directory is an explicit programmatic opt-in.
  return Object.prototype.hasOwnProperty.call(env, 'DEVRULES_PROJECT_ACTIVITY_DIR')
    && String(env.DEVRULES_PROJECT_ACTIVITY_DIR || '').trim() !== '';
}

function environment(options) {
  return options.env || process.env;
}

function now(options) {
  return options.now instanceof Date
    ? options.now
    : typeof options.now === 'function'
      ? options.now()
      : new Date();
}

function canonicalRepoPath(repoPath) {
  try {
    return fs.realpathSync.native(repoPath);
  } catch {
    return path.resolve(repoPath);
  }
}

function pathKey(repoPath, platform = process.platform) {
  const normalized = canonicalRepoPath(repoPath).replace(/\\/g, '/').replace(/\/$/, '');
  return ['darwin', 'win32'].includes(platform) ? normalized.toLowerCase() : normalized;
}

export function projectActivityDirectory(options = {}) {
  const configured = environment(options).DEVRULES_PROJECT_ACTIVITY_DIR;
  if (configured) return path.resolve(configured);
  if ((options.platform || process.platform) === 'win32' && environment(options).LOCALAPPDATA) {
    return path.join(environment(options).LOCALAPPDATA, 'devrules', 'project-activity');
  }
  const configHome = environment(options).XDG_CONFIG_HOME
    || path.join(options.homeDir || os.homedir(), '.config');
  return path.join(configHome, 'devrules', 'project-activity');
}

export function projectActivityPath(repoPath, options = {}) {
  const key = pathKey(repoPath, options.platform || process.platform);
  const digest = crypto.createHash('sha256').update(key).digest('hex');
  return path.join(projectActivityDirectory(options), `${digest}.json`);
}

function readMarker(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    return error?.code === 'ENOENT' ? null : { invalid: true };
  }
}

function safeWindowDays(options) {
  const candidate = Number(options.activityWindowDays
    ?? environment(options).DEVRULES_PROJECT_ACTIVITY_WINDOW_DAYS
    ?? DEFAULT_PROJECT_ACTIVITY_WINDOW_DAYS);
  return Number.isFinite(candidate) && candidate > 0
    ? candidate
    : DEFAULT_PROJECT_ACTIVITY_WINDOW_DAYS;
}

function interactionKind(value) {
  const normalized = String(value || 'unknown').trim().toLowerCase();
  return normalized || 'unknown';
}

function interactionKinds(marker) {
  return marker?.interactionKinds && typeof marker.interactionKinds === 'object'
    ? marker.interactionKinds
    : {};
}

export function readProjectActivity(repoPath, options = {}) {
  const canonical = canonicalRepoPath(repoPath);
  const filePath = projectActivityPath(canonical, options);
  const windowDays = safeWindowDays(options);
  if (!projectActivityObservationEnabled(options)) {
    return { active: false, status: 'disabled', repoPath: canonical, filePath, windowDays };
  }
  const marker = readMarker(filePath);
  if (!marker) return { active: false, status: 'missing', repoPath: canonical, filePath, windowDays };
  const expectedKey = pathKey(canonical, options.platform || process.platform);
  const markerKey = typeof marker.repoPath === 'string'
    ? pathKey(marker.repoPath, options.platform || process.platform)
    : '';
  const lastInteractionMs = Date.parse(marker.lastInteractionAt || '');
  if (marker.invalid || marker.schemaVersion !== 1 || markerKey !== expectedKey
    || !Number.isFinite(lastInteractionMs)) {
    return { active: false, status: 'invalid', repoPath: canonical, filePath, windowDays };
  }
  const ageDays = Math.max(0, (now(options).getTime() - lastInteractionMs) / 86_400_000);
  const lastSubstantiveInteractionMs = Date.parse(marker.lastSubstantiveInteractionAt || '');
  const substantiveAgeDays = Number.isFinite(lastSubstantiveInteractionMs)
    ? Math.max(0, (now(options).getTime() - lastSubstantiveInteractionMs) / 86_400_000)
    : null;
  return {
    active: ageDays <= windowDays,
    status: ageDays <= windowDays ? 'active' : 'stale',
    repoPath: canonical,
    filePath,
    lastInteractionAt: marker.lastInteractionAt,
    lastSurface: marker.lastSurface || '',
    lastInteractionKind: marker.lastInteractionKind || 'unknown',
    interactionCount: Number.isInteger(marker.interactionCount) && marker.interactionCount >= 0
      ? marker.interactionCount
      : 1,
    interactionKinds: interactionKinds(marker),
    lastSubstantiveInteractionAt: marker.lastSubstantiveInteractionAt || '',
    substantiveAgeDays,
    recentSubstantiveInteraction: substantiveAgeDays != null && substantiveAgeDays <= windowDays,
    surfaces: marker.surfaces || {},
    ageDays,
    windowDays,
  };
}

export function recordProjectInteraction(repoPath, surface, options = {}) {
  const canonical = canonicalRepoPath(repoPath);
  const filePath = projectActivityPath(canonical, options);
  if (!projectActivityObservationEnabled(options)) {
    return { active: false, status: 'disabled', repoPath: canonical, filePath,
      lastInteractionAt: '', lastSurface: '', lastInteractionKind: interactionKind(options.interactionKind),
      interactionCount: 0, interactionKinds: {}, lastSubstantiveInteractionAt: '', surfaces: {},
      windowDays: safeWindowDays(options) };
  }
  const observedAt = now(options).toISOString();
  const current = readMarker(filePath);
  const kind = interactionKind(options.interactionKind);
  const surfaces = current && !current.invalid && current.schemaVersion === 1
    && current.surfaces && typeof current.surfaces === 'object'
    ? { ...current.surfaces }
    : {};
  surfaces[String(surface || 'unknown')] = observedAt;
  const kinds = current && !current.invalid && current.schemaVersion === 1
    ? { ...interactionKinds(current) }
    : {};
  const currentKind = kinds[kind] && typeof kinds[kind] === 'object' ? kinds[kind] : {};
  kinds[kind] = {
    lastInteractionAt: observedAt,
    count: Number.isInteger(currentKind.count) && currentKind.count >= 0 ? currentKind.count + 1 : 1,
  };
  const interactionCount = current && !current.invalid && current.schemaVersion === 1
    && Number.isInteger(current.interactionCount) && current.interactionCount >= 0
    ? current.interactionCount + 1
    : 1;
  const lastSubstantiveInteractionAt = SUBSTANTIVE_INTERACTION_KINDS.has(kind)
    ? observedAt
    : current && !current.invalid && current.schemaVersion === 1
      ? current.lastSubstantiveInteractionAt || ''
      : '';
  const sessions = retainedSessions(current, Date.parse(observedAt));
  const ownKey = sessionKey(surface, options.sessionId);
  if (ownKey) {
    const previous = sessions[ownKey] && typeof sessions[ownKey] === 'object' ? sessions[ownKey] : {};
    sessions[ownKey] = {
      surface: String(surface || 'unknown'),
      lastSeenAt: observedAt,
      lastWorkAt: SUBSTANTIVE_INTERACTION_KINDS.has(kind) ? observedAt : previous.lastWorkAt || '',
    };
  }
  const marker = {
    schemaVersion: 1,
    repoPath: canonical,
    lastInteractionAt: observedAt,
    lastSurface: String(surface || 'unknown'),
    lastInteractionKind: kind,
    interactionCount,
    interactionKinds: kinds,
    lastSubstantiveInteractionAt,
    surfaces,
    sessions,
  };
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  try { fs.chmodSync(path.dirname(filePath), 0o700); } catch { /* best-effort permission tightening */ }
  const temporary = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(marker, null, 2)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.renameSync(temporary, filePath);
    try { fs.chmodSync(filePath, 0o600); } catch { /* best-effort permission tightening */ }
  } finally {
    try { fs.rmSync(temporary, { force: true }); } catch { /* best-effort temporary cleanup */ }
  }
  return { active: true, status: 'active', repoPath: canonical, filePath, lastInteractionAt: observedAt,
    lastSurface: marker.lastSurface, lastInteractionKind: kind, interactionCount,
    interactionKinds: kinds, lastSubstantiveInteractionAt, surfaces, windowDays: safeWindowDays(options) };
}

// Other sessions that changed files in this exact checkout recently. The
// current session is excluded by its own key; sessions without an id are not
// tracked, so a missing id never produces a warning.
export function otherActiveWriters(repoPath, surface, sessionId, options = {}) {
  if (!projectActivityObservationEnabled(options)) return [];
  const marker = readMarker(projectActivityPath(canonicalRepoPath(repoPath), options));
  if (!marker || marker.invalid || !marker.sessions || typeof marker.sessions !== 'object') return [];
  const ownKey = sessionKey(surface, sessionId);
  const nowMs = now(options).getTime();
  const windowMs = (options.windowMinutes ?? CONCURRENT_WRITER_WINDOW_MINUTES) * 60_000;
  return Object.entries(marker.sessions)
    .filter(([key, entry]) => key !== ownKey && entry && Date.parse(entry.lastWorkAt || '') > nowMs - windowMs)
    .map(([, entry]) => ({
      surface: String(entry.surface || 'unknown'),
      minutesAgo: Math.max(0, Math.round((nowMs - Date.parse(entry.lastWorkAt)) / 60_000)),
    }))
    .sort((left, right) => left.minutesAgo - right.minutesAgo);
}

export function concurrentWriterNotice(writers) {
  if (!Array.isArray(writers) || !writers.length) return '';
  const who = writers.map((entry) => `${entry.surface}（${entry.minutesAgo} 分钟前）`).join('、');
  return `[devrules 并行会话] 另有 ${writers.length} 个 Agent 会话最近在这个文件夹里改动文件：${who}。不要用 git add -A、git commit -a、git stash、git checkout -- 或 git reset 处理不是本任务改的文件，只暂存和提交本任务自己的路径；测试失败时先确认是否来自对方未完成的改动。本任务如需修改代码，请在独立工作文件夹（worktree）的短分支中进行，验证后合回默认分支并删除（rules/git-topology-minimization.md）。`;
}
