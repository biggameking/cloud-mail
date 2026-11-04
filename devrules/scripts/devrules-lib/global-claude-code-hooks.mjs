const ROUTING_HOOK_FILE = 'devrules-claude-code-hook.mjs';
const SAFEGUARD_HOOK_FILE = 'devrules-claude-code-safeguard-hook.mjs';
const SAFEGUARD_TOOL_MATCHER = '^(?:Bash|PowerShell|Read|Grep|Glob|WebFetch|WebSearch|Write|Edit|mcp__.*)$';

export const CLAUDE_ROUTING_EVENTS = Object.freeze({
  SessionStart: Object.freeze({ timeout: 30 }),
  UserPromptSubmit: Object.freeze({ timeout: 10 }),
  PostToolUse: Object.freeze({ matcher: 'Write|Edit', timeout: 10 }),
  Stop: Object.freeze({ timeout: 10 }),
});

export const CLAUDE_SAFEGUARD_EVENTS = Object.freeze({
  PreToolUse: Object.freeze({ matcher: SAFEGUARD_TOOL_MATCHER, timeout: 10 }),
  PostToolUse: Object.freeze({ matcher: SAFEGUARD_TOOL_MATCHER, timeout: 10 }),
});

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isManagedHandler(handler, hookPath, hookFile) {
  if (!object(handler)) return false;
  const command = String(handler.command || '');
  const args = Array.isArray(handler.args) ? handler.args.map(String) : [];
  return command.includes(hookFile)
    || args.includes(hookPath)
    || args.some((value) => value.includes(hookFile));
}

export function claudeManagedBindings(entries, hookPath, hookFile) {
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
      command: 'node',
      args: [hookPath],
      timeout: meta.timeout,
    }],
  };
  if (meta.matcher) group.matcher = meta.matcher;
  return group;
}

function ensureHookEvent(settings, event, meta, hookPath, hookFile) {
  const existing = settings.hooks[event];
  if (existing !== undefined && !Array.isArray(existing)) {
    throw new Error(`Claude Code hooks.${event} must be an array`);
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

export function projectClaudeCodeHookSettings(existing, paths) {
  if (!object(existing)) throw new Error('Claude Code settings must be a JSON object');
  const settings = structuredClone(existing);
  if (settings.hooks !== undefined && !object(settings.hooks)) {
    throw new Error('Claude Code hooks must be an object');
  }
  settings.hooks ??= {};
  for (const [event, meta] of Object.entries(CLAUDE_ROUTING_EVENTS)) {
    ensureHookEvent(settings, event, meta, paths.routingHook, ROUTING_HOOK_FILE);
  }
  for (const [event, meta] of Object.entries(CLAUDE_SAFEGUARD_EVENTS)) {
    ensureHookEvent(settings, event, meta, paths.safeguardHook, SAFEGUARD_HOOK_FILE);
  }
  return settings;
}

export function exactClaudeCodeHook(settings, event, meta, hookPath, hookFile) {
  const managed = claudeManagedBindings(settings?.hooks?.[event], hookPath, hookFile);
  return managed.length === 1
    && managed[0].handler.type === 'command'
    && managed[0].handler.command === 'node'
    && JSON.stringify(managed[0].handler.args) === JSON.stringify([hookPath])
    && managed[0].handler.timeout === meta.timeout
    && managed[0].group.matcher === meta.matcher;
}

export const CLAUDE_CODE_HOOK_FILES = Object.freeze({
  routing: ROUTING_HOOK_FILE,
  safeguard: SAFEGUARD_HOOK_FILE,
});
