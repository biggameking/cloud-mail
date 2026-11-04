import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const IDLE_RESOURCE_AUTO_REPAIR_ENV = 'DEVRULES_IDLE_SCHEDULER_AUTO_REPAIR';

// Copied host hooks resolve executable owners from the selected runtime,
// rather than assuming a sibling scripts/ tree exists in the host directory.
export async function reclaimReleasedTaskArtifacts(options = {}) {
  if (typeof options.taskId !== 'string' || !options.taskId.trim()) return { status: 'skipped' };
  const script = findIdleResourceScript(options);
  if (!script) return { status: 'unavailable' };
  try {
    const owner = await import(pathToFileURL(path.join(path.dirname(script), 'devrules-lib', 'task-artifact-cleanup.mjs')).href);
    return await owner.cleanupReleasedTaskArtifacts(options.taskId);
  } catch {
    return { status: 'deferred' }; // Exact pending records remain with maintenance.
  }
}

function readJsonState(target) {
  try {
    const text = fs.readFileSync(target, 'utf8');
    try {
      return { status: 'valid-json', value: JSON.parse(text) };
    } catch {
      return { status: 'invalid-json', value: null };
    }
  } catch (error) {
    return { status: error?.code === 'ENOENT' ? 'missing' : 'unreadable', value: null };
  }
}

function readJson(target) {
  return readJsonState(target).value;
}

function normalizeDeviceId(value) {
  return String(value || '').trim().toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'unknown-device';
}

function deviceId(env = process.env, hostname = os.hostname) {
  const raw = env.DEVRULES_DEVICE_ID || env.COMPUTERNAME || hostname() || 'unknown-device';
  return normalizeDeviceId(raw);
}

function deviceConfigRoot(options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const api = platform === 'win32' ? path.win32 : path;
  if (options.configRoot) return api.resolve(options.configRoot);
  if (env.DEVRULES_DEVICE_CONFIG_ROOT) return api.resolve(env.DEVRULES_DEVICE_CONFIG_ROOT);
  if (platform === 'win32') {
    return path.win32.resolve(env.LOCALAPPDATA || path.win32.join(options.homeDir || os.homedir(), 'AppData', 'Local'), 'devrules');
  }
  return path.resolve(env.XDG_CONFIG_HOME || path.join(options.homeDir || os.homedir(), '.config'), 'devrules');
}

export function deviceLocalPaths(options = {}) {
  const id = options.deviceId ? normalizeDeviceId(options.deviceId) : deviceId(options.env, options.hostname);
  const api = (options.platform || process.platform) === 'win32' ? path.win32 : path;
  const root = api.resolve(deviceConfigRoot(options), 'devices', id);
  return {
    deviceId: id,
    root,
    baselinePath: api.join(root, 'baseline.json'),
    speechPreferencesPath: api.join(root, 'speech-corrections.json'),
  };
}

function normalizeSpeech(value) {
  return String(value || '').normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('en-US');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/gu, '\\s+');
}

function replacementPattern(heard) {
  const escaped = escapeRegExp(String(heard || '').normalize('NFKC').trim());
  const wordLike = /^[a-zA-Z0-9_ ]+$/.test(heard);
  return {
    hasPrefix: wordLike,
    pattern: wordLike
      ? new RegExp(`(^|[^\\p{L}\\p{N}_])(${escaped})(?=$|[^\\p{L}\\p{N}_])`, 'giu')
      : new RegExp(`(${escaped})`, 'giu'),
  };
}

function validSpeechState(state, expectedDeviceId) {
  if (!(state
    && state.schemaVersion === 1
    && state.kind === 'devrules-speech-corrections'
    && state.deviceId === expectedDeviceId
    && Array.isArray(state.entries))) return false;
  const ids = new Set();
  for (const entry of state.entries) {
    if (!entry?.id || ids.has(entry.id)) return false;
    ids.add(entry.id);
    if (!['confirmed', 'retired'].includes(entry.status)) return false;
    if (!entry.heard || !entry.canonical) return false;
    if (normalizeSpeech(entry.heard) !== entry.heardNormalized) return false;
    if (normalizeSpeech(entry.canonical) !== entry.canonicalNormalized) return false;
    if (entry.context && !/^[a-zA-Z0-9._-]{1,80}$/.test(entry.context)) return false;
  }
  return true;
}

function selectedSpeechGroups(state, context) {
  const groups = new Map();
  for (const entry of state.entries) {
    if (entry.status !== 'confirmed' || (entry.context && entry.context !== context)) continue;
    const key = normalizeSpeech(entry.heard);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  return [...groups.values()].map((entries) => {
    const contextual = context ? entries.filter((entry) => entry.context === context) : [];
    return contextual.length ? contextual : entries.filter((entry) => !entry.context);
  }).filter((entries) => entries.length)
    .sort((a, b) => [...b[0].heard].length - [...a[0].heard].length);
}

function replacementSpans(originalText, groups) {
  const selected = [];
  for (const entries of groups) {
    const { pattern, hasPrefix } = replacementPattern(entries[0].heard);
    for (const match of originalText.matchAll(pattern)) {
      const prefix = hasPrefix ? String(match[1] || '') : '';
      const heardText = String(hasPrefix ? match[2] : match[1]);
      const start = Number(match.index) + prefix.length;
      const end = start + heardText.length;
      if (!selected.some((span) => start < span.end && end > span.start)) {
        selected.push({ start, end, entries });
      }
    }
  }
  return selected.sort((a, b) => a.start - b.start || a.end - b.end);
}

export function resolveDeviceSpeech(text, options = {}) {
  const originalText = String(text || '');
  const paths = deviceLocalPaths(options);
  const stored = readJsonState(paths.speechPreferencesPath);
  if (stored.status === 'missing') return { status: 'unavailable', originalText, interpretedText: originalText, changed: false, matches: [], ambiguities: [] };
  if (stored.status !== 'valid-json') return { status: 'invalid', originalText, interpretedText: originalText, changed: false, matches: [], ambiguities: [] };
  const state = stored.value;
  if (!validSpeechState(state, paths.deviceId)) return { status: 'invalid', originalText, interpretedText: originalText, changed: false, matches: [], ambiguities: [] };
  const context = String(options.context || '').trim().toLocaleLowerCase('en-US');
  const spans = replacementSpans(originalText, selectedSpeechGroups(state, context));
  const ambiguities = [];
  const resolutions = [];
  for (const span of spans) {
    const { entries } = span;
    const canonicals = new Map(entries.map((entry) => [normalizeSpeech(entry.canonical), entry.canonical]));
    if (canonicals.size !== 1) {
      ambiguities.push({ heard: entries[0].heard, candidates: [...new Set(entries.map((entry) => entry.canonical))].sort(), entryIds: entries.map((entry) => entry.id).sort() });
      continue;
    }
    resolutions.push({ ...span, canonical: [...canonicals.values()][0] });
  }
  if (ambiguities.length) {
    return {
      status: 'ambiguous',
      originalText,
      interpretedText: originalText,
      changed: false,
      matches: [],
      ambiguities: [...new Map(ambiguities.map((item) => [item.entryIds.join('\0'), item])).values()],
    };
  }
  let interpretedText = originalText;
  for (const resolution of [...resolutions].sort((a, b) => b.start - a.start)) {
    interpretedText = `${interpretedText.slice(0, resolution.start)}${resolution.canonical}${interpretedText.slice(resolution.end)}`;
  }
  const groupedMatches = new Map();
  for (const resolution of resolutions) {
    const entryIds = resolution.entries.map((entry) => entry.id).sort();
    const key = entryIds.join('\0');
    const current = groupedMatches.get(key);
    if (current) current.replacements += 1;
    else groupedMatches.set(key, {
      heard: resolution.entries[0].heard,
      canonical: resolution.canonical,
      replacements: 1,
      entryIds,
    });
  }
  const matches = [...groupedMatches.values()];
  return {
    status: matches.length ? 'resolved' : 'unchanged',
    originalText,
    interpretedText,
    changed: interpretedText !== originalText,
    matches,
    ambiguities: [],
  };
}

export function deviceLocalStatusContext(options = {}) {
  const paths = deviceLocalPaths(options);
  const baselineState = readJsonState(paths.baselinePath);
  const speechState = readJsonState(paths.speechPreferencesPath);
  const baseline = baselineState.value;
  const speech = speechState.value;
  const baselineValid = baseline?.schemaVersion === 1
    && baseline?.kind === 'devrules-device-baseline'
    && baseline?.deviceId === paths.deviceId
    && !Number.isNaN(Date.parse(baseline?.observedAt || baseline?.capturedAt || ''));
  const observedAtMs = Date.parse(baseline?.observedAt || baseline?.capturedAt || '');
  const maxAgeMs = Number(options.maxAgeMs || 7 * 24 * 60 * 60 * 1000);
  const baselineStatus = baselineState.status === 'missing' ? 'missing' : !baselineValid ? 'invalid' : Date.now() - observedAtMs <= maxAgeMs ? 'current' : 'stale';
  const speechStatus = speechState.status === 'missing' ? 'missing' : validSpeechState(speech, paths.deviceId) ? 'valid' : 'invalid';
  return `Device-local evidence (read-only): baseline=${baselineStatus}; speech-corrections=${speechStatus}.`;
}

function runtimeConfigPath() {
  if (process.env.DEVRULES_RUNTIME_CONFIG) return path.resolve(process.env.DEVRULES_RUNTIME_CONFIG);
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, 'devrules', 'runtime.json');
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'devrules', 'runtime.json');
}

export function findIdleResourceScript({ rulesDir = '', templateRoot = '' } = {}) {
  const runtime = readJson(runtimeConfigPath());
  const runtimeRoot = runtime?.templateRoot || runtime?.template?.root || '';
  for (const root of [rulesDir, templateRoot, runtimeRoot]) {
    if (!root) continue;
    const candidate = path.join(root, 'scripts', 'idle-resource-maintenance.mjs');
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // Try the next device-local source.
    }
  }
  return '';
}

function fallback(reason) {
  return {
    attempted: false,
    healthy: false,
    changed: false,
    mode: 'status-only',
    repairEnabled: false,
    scheduler: 'project-fallback',
    status: 'fallback',
    context: `Idle-resource device scheduler status unavailable (${reason}); project Agents must run pressure/status/plan directly.`,
  };
}

function autoRepairEnabled(options) {
  // SessionStart callers inherit ambient environment. An environment value is
  // therefore not sufficient authority to mutate scheduler registration from a
  // hook; only a deliberate direct caller may opt into this helper's repair
  // branch. Normal installation/repair uses the explicit CLI command.
  return options.autoRepair === true;
}

export function ensureIdleResourceScheduler(options = {}) {
  const platform = options.platform || process.platform;
  if (!['darwin', 'win32'].includes(platform)) return fallback(`unsupported platform ${platform}`);
  const script = findIdleResourceScript(options);
  if (!script) return fallback('maintenance script not found');
  const run = options.run || execFileSync;
  const repairEnabled = autoRepairEnabled(options);
  const mode = repairEnabled ? 'auto-repair' : 'status-only';
  const args = repairEnabled
    ? [script, 'ensure-agent', '--apply', '--json']
    : [script, 'agent-status', '--json'];
  try {
    const stdout = run(process.execPath, args, {
      encoding: 'utf8',
      timeout: options.timeoutMs || 12000,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: options.env ? { ...process.env, ...options.env } : process.env,
    });
    const result = JSON.parse(String(stdout || ''));
    const healthy = result.healthy === true;
    const changed = repairEnabled && result.changed === true;
    return {
      attempted: true,
      healthy,
      changed,
      mode,
      repairEnabled,
      scheduler: result.scheduler || 'unknown',
      status: result.status || (healthy ? 'pass' : 'fail'),
      context: healthy
        ? (changed ? `Idle-resource device scheduler installed or repaired because auto-repair was explicitly enabled (${result.scheduler || 'device scheduler'}).` : '')
        : repairEnabled
          ? 'Idle-resource scheduler auto-repair was explicitly enabled but could not make it healthy; project Agents must run pressure/status/plan directly.'
          : 'Idle-resource scheduler is not healthy. SessionStart performed a read-only status check; run ensure-agent --apply explicitly to install or repair it.',
    };
  } catch (error) {
    return {
      ...fallback(`${repairEnabled ? 'ensure-agent' : 'agent-status'} failed`),
      attempted: true,
      mode,
      repairEnabled,
      status: 'fail',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
