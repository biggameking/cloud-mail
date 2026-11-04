import path from 'node:path';

export const CODEX_HOOK_FILE = 'devrules-global-code-health-hook.mjs';
export const CURSOR_HOOK_FILE = 'devrules-cursor-hook.mjs';

export const CODEX_EVENTS = {
  SessionStart: {
    matcher: 'startup|resume|compact',
    additionalContextLimit: 20_000,
  },
  UserPromptSubmit: {
    additionalContextLimit: 20_000,
  },
  PreToolUse: {
    matcher: 'Read|read_file|view|Write|Edit|apply_patch|Bash|Shell|exec_command|send_message_to_thread|create_thread',
    timeout: 10,
  },
  SubagentStart: {
    timeout: 10,
    additionalContextLimit: 2_000,
  },
  PostToolUse: {
    matcher: 'Write|Edit|apply_patch|read_thread|list_projects',
    timeout: 10,
  },
  Stop: { timeout: 30 },
  Interrupt: { timeout: 3 },
};

// Hooks run in the background: no custom status text is projected into the host UI.
export const CURSOR_EVENTS = {
  sessionStart: { timeout: 30 },
  postToolUse: { matcher: 'Write|StrReplace|EditNotebook|Shell', timeout: 10 },
  postToolUseFailure: { matcher: 'Shell', timeout: 10 },
  beforeSubmitPrompt: { timeout: 10 },
  afterAgentResponse: { timeout: 10 },
  stop: { timeout: 10 },
};

function hookCommand(hookPath) {
  return `node "${hookPath}"`;
}

const CODEX_MANAGED_FILES = [CODEX_HOOK_FILE, 'devrules-native-hook.mjs'];

function isManagedCommand(command, files) {
  if (typeof command !== 'string') return false;
  // Own only a simple node invocation, never shell text that mentions the filename.
  const match = command.match(/^\s*node\s+(?:"([^"`$\r\n]+)"|'([^'\r\n]+)'|([^\s"'`$;&|<>()]+))\s*$/);
  if (!match) return false;
  const script = match[1] ?? match[2] ?? match[3];
  return files.includes(script.replaceAll('\\', '/').split('/').at(-1));
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function hookConfigIssue(config, surface) {
  if (!isRecord(config)) return `${surface} hooks configuration must be an object`;
  if (!Object.hasOwn(config, 'hooks')) return null;
  if (!isRecord(config.hooks)) return `${surface} hooks configuration hooks must be an object`;
  const events = surface === 'codex' ? CODEX_EVENTS : CURSOR_EVENTS;
  for (const event of Object.keys(events)) {
    if (!Object.hasOwn(config.hooks, event)) continue;
    const entries = config.hooks[event];
    if (!Array.isArray(entries)) return `${surface} hooks.${event} must be an array`;
    for (const entry of entries) {
      if (!isRecord(entry)) return `${surface} hooks.${event} entries must be objects`;
      if (surface === 'codex' && Object.hasOwn(entry, 'hooks')) {
        if (!Array.isArray(entry.hooks) || !entry.hooks.every(isRecord)) {
          return `codex hooks.${event} group hooks must be an array of objects`;
        }
      }
    }
  }
  return null;
}

function commandObjects(eventEntries) {
  const results = [];
  for (const entry of Array.isArray(eventEntries) ? eventEntries : []) {
    for (const hook of Array.isArray(entry?.hooks) ? entry.hooks : []) {
      if (hook?.type === 'command' && typeof hook.command === 'string') results.push(hook);
    }
  }
  return results;
}

function ensureCodexHookEvent(config, event, hookPath, meta) {
  config.hooks ??= {};
  const expected = hookCommand(hookPath);
  const preserved = [];
  for (const group of Array.isArray(config.hooks[event]) ? config.hooks[event] : []) {
    const hooks = (Array.isArray(group?.hooks) ? group.hooks : []).filter((hook) => !(
      hook?.type === 'command'
      && typeof hook.command === 'string'
      && isManagedCommand(hook.command, CODEX_MANAGED_FILES)
    ));
    if (hooks.length > 0 || !Array.isArray(group?.hooks) || group.hooks.length === 0) {
      preserved.push({ ...group, ...(Array.isArray(group?.hooks) ? { hooks } : {}) });
    }
  }
  const entry = { hooks: [{ type: 'command', command: expected }] };
  if (meta.timeout) entry.hooks[0].timeout = meta.timeout;
  if (meta.additionalContextLimit) entry.hooks[0].additionalContextLimit = meta.additionalContextLimit;
  if (meta.matcher) entry.matcher = meta.matcher;
  config.hooks[event] = [...preserved, entry];
}

export function normalizedCodexHooks(existing, hookPath) {
  const issue = hookConfigIssue(existing, 'codex');
  if (issue) throw new Error(issue);
  const config = structuredClone(existing);
  for (const [event, meta] of Object.entries(CODEX_EVENTS)) {
    ensureCodexHookEvent(config, event, hookPath, meta);
  }
  return config;
}

export function hasCodexHook(config, event, hookPath) {
  return commandObjects(config?.hooks?.[event]).some((hook) => hook.command === hookCommand(hookPath));
}

export function hasExactCodexStopHook(config, hookPath) {
  const managed = commandObjects(config?.hooks?.Stop)
    .filter((hook) => isManagedCommand(hook.command, CODEX_MANAGED_FILES));
  return managed.length === 1
    && managed[0].command === hookCommand(hookPath)
    && managed[0].timeout === 30
    && managed[0].statusMessage === undefined;
}

export function hasExactCodexEvent(config, event, hookPath, meta) {
  const groups = (Array.isArray(config?.hooks?.[event]) ? config.hooks[event] : []).filter((group) => (
    commandObjects([group]).some((hook) => isManagedCommand(hook.command, CODEX_MANAGED_FILES))
  ));
  if (groups.length !== 1) return false;
  const hooks = commandObjects(groups);
  if (hooks.length !== 1) return false;
  return hooks[0].command === hookCommand(hookPath)
    && hooks[0].timeout === meta.timeout
    && hooks[0].additionalContextLimit === meta.additionalContextLimit
    && hooks[0].statusMessage === meta.statusMessage
    && groups[0].matcher === meta.matcher;
}

function cursorHookCommand(cursorHome) {
  if (!cursorHome) throw new Error('cursorHome is required for Cursor hook commands');
  return hookCommand(path.resolve(cursorHome, 'hooks', CURSOR_HOOK_FILE));
}

function ensureCursorHookEvent(config, event, meta, cursorHome) {
  config.hooks ??= {};
  const next = {
    command: cursorHookCommand(cursorHome),
    timeout: meta.timeout,
  };
  if (meta.matcher) next.matcher = meta.matcher;

  const entries = Array.isArray(config.hooks[event]) ? config.hooks[event] : [];
  const preserved = [];
  let insertAt = null;
  for (const entry of entries) {
    if (isManagedCommand(entry?.command, [CURSOR_HOOK_FILE])) {
      if (insertAt == null) insertAt = preserved.length;
      continue;
    }
    preserved.push(entry);
  }
  preserved.splice(insertAt == null ? preserved.length : insertAt, 0, next);
  config.hooks[event] = preserved;
}


export function normalizedCursorHooks(existing, cursorHome) {
  const issue = hookConfigIssue(existing, 'cursor');
  if (issue) throw new Error(issue);
  const config = structuredClone(existing);
  config.version = 1;
  for (const [event, meta] of Object.entries(CURSOR_EVENTS)) {
    ensureCursorHookEvent(config, event, meta, cursorHome);
  }
  return config;
}

export function hasExactCursorHook(config, event, meta, cursorHome) {
  const entries = config?.hooks?.[event];
  if (!Array.isArray(entries)) return false;
  const managed = entries.filter((entry) => isManagedCommand(entry?.command, [CURSOR_HOOK_FILE]));
  if (managed.length !== 1) return false;
  const entry = managed[0];
  const allowedKeys = new Set(['command', 'timeout', ...(meta.matcher ? ['matcher'] : [])]);
  return entry.command === cursorHookCommand(cursorHome)
    && entry.timeout === meta.timeout
    && (meta.matcher ? entry.matcher === meta.matcher : !Object.hasOwn(entry, 'matcher'))
    && Object.keys(entry).every((key) => allowedKeys.has(key));
}
