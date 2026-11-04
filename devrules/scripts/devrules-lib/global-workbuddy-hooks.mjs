// WorkBuddy (Tencent) host hook projection.
//
// WorkBuddy command hooks consume the same stdin/stdout JSON contract as Claude
// Code, so this module mirrors global-claude-code-hooks.mjs with two host facts
// corrected:
//
//   1. a command handler is a single shell string; there is no `args` array,
//      so the runtime hook path lives inside the command and must be quoted;
//   2. the user-level settings file is <workbuddyHome>/settings.json, where
//      workbuddyHome defaults to ~/.workbuddy (WORKBUDDY_CONFIG_DIR overrides).
//
// It defines no policy. Routing and safety semantics stay owned by the shared
// runtime hooks that planGlobalRoutingRuntimeAssets() projects beside these
// entries.

const ROUTING_HOOK_FILE = 'devrules-workbuddy-routing-hook.mjs';
const SAFEGUARD_HOOK_FILE = 'devrules-workbuddy-safeguard-hook.mjs';

// WorkBuddy matches tool names in both CLI style (Bash/Read/Write/Edit/Grep/
// Glob) and IDE style (execute_command/read_file/...). Both are accepted so the
// same matcher holds whichever runtime the surface uses.
const SAFEGUARD_TOOL_MATCHER = '^(?:Bash|PowerShell|Read|Grep|Glob|WebFetch|WebSearch|Write|Edit|execute_command|read_file|search_content|list_dir|write_to_file|replace_in_file|web_fetch|web_search|mcp__.*)$';
const EDIT_TOOL_MATCHER = 'Write|Edit|write_to_file|replace_in_file';

export const WORKBUDDY_ROUTING_EVENTS = Object.freeze({
  SessionStart: Object.freeze({ matcher: 'startup', timeout: 30 }),
  UserPromptSubmit: Object.freeze({ timeout: 15 }),
  PostToolUse: Object.freeze({ matcher: EDIT_TOOL_MATCHER, timeout: 15 }),
  Stop: Object.freeze({ timeout: 15 }),
});

export const WORKBUDDY_SAFEGUARD_EVENTS = Object.freeze({
  PreToolUse: Object.freeze({ matcher: SAFEGUARD_TOOL_MATCHER, timeout: 15 }),
  PostToolUse: Object.freeze({ matcher: SAFEGUARD_TOOL_MATCHER, timeout: 15 }),
});

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function canonicalCommand(hookPath) {
  return `node "${hookPath}"`;
}

function isManagedHandler(handler, hookPath, hookFile) {
  if (!object(handler)) return false;
  const command = String(handler.command || '');
  return command.includes(hookFile) || command.includes(hookPath);
}

export function workbuddyManagedBindings(entries, hookPath, hookFile) {
  const bindings = [];
  for (const group of Array.isArray(entries) ? entries : []) {
    if (isManagedHandler(group, hookPath, hookFile)) {
      bindings.push({ group, handler: group });
      continue;
    }
    for (const handler of Array.isArray(group?.hooks) ? group.hooks : []) {
      if (isManagedHandler(handler, hookPath, hookFile)) bindings.push({ group, handler });
    }
  }
  return bindings;
}

function hookGroup(meta, hookPath) {
  const group = {
    hooks: [{
      type: 'command',
      command: canonicalCommand(hookPath),
      timeout: meta.timeout,
    }],
  };
  if (meta.matcher) group.matcher = meta.matcher;
  return group;
}

function ensureHookEvent(settings, event, meta, hookPath, hookFile) {
  const existing = settings.hooks[event];
  if (existing !== undefined && !Array.isArray(existing)) {
    throw new Error(`WorkBuddy hooks.${event} must be an array`);
  }
  const preserved = [];
  let insertAt = null;
  for (const group of existing || []) {
    if (isManagedHandler(group, hookPath, hookFile)) {
      if (insertAt == null) insertAt = preserved.length;
      continue;
    }
    if (!Array.isArray(group?.hooks)) {
      preserved.push(group);
      continue;
    }
    const hooks = group.hooks.filter((handler) => !isManagedHandler(handler, hookPath, hookFile));
    if (hooks.length !== group.hooks.length && insertAt == null) insertAt = preserved.length;
    if (hooks.length > 0) preserved.push({ ...group, hooks });
  }
  preserved.splice(insertAt == null ? preserved.length : insertAt, 0, hookGroup(meta, hookPath));
  settings.hooks[event] = preserved;
}

export function projectWorkbuddyHookSettings(existing, paths) {
  if (!object(existing)) throw new Error('WorkBuddy settings must be a JSON object');
  const settings = structuredClone(existing);
  if (settings.hooks !== undefined && !object(settings.hooks)) {
    throw new Error('WorkBuddy hooks must be an object');
  }
  settings.hooks ??= {};
  for (const [event, meta] of Object.entries(WORKBUDDY_ROUTING_EVENTS)) {
    ensureHookEvent(settings, event, meta, paths.routingHook, ROUTING_HOOK_FILE);
  }
  for (const [event, meta] of Object.entries(WORKBUDDY_SAFEGUARD_EVENTS)) {
    ensureHookEvent(settings, event, meta, paths.safeguardHook, SAFEGUARD_HOOK_FILE);
  }
  return settings;
}

export function exactWorkbuddyHook(settings, event, meta, hookPath, hookFile) {
  const managed = workbuddyManagedBindings(settings?.hooks?.[event], hookPath, hookFile);
  if (managed.length !== 1) return false;
  const handler = managed[0].handler;
  return handler.type === 'command'
    && handler.args === undefined
    && handler.command === canonicalCommand(hookPath)
    && handler.timeout === meta.timeout
    && managed[0].group.matcher === meta.matcher;
}

export const WORKBUDDY_HOOK_FILES = Object.freeze({
  routing: ROUTING_HOOK_FILE,
  safeguard: SAFEGUARD_HOOK_FILE,
});
