#!/usr/bin/env node
// Only Node built-ins are imported statically. The adapter, the compiled gate
// guard, and the gate registry load at runtime, so a missing or broken
// dependency still leaves a bounded diagnosis/repair lane instead of denying
// every action or crashing before a protected action can be checked.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let recoveryGuard;
try { recoveryGuard = await import('./pi-gate-guard.mjs'); } catch { /* unavailable kernel: protected actions stay held */ }

function pathExists(target) {
  try {
    fs.accessSync(target);
    return true;
  } catch {
    return false;
  }
}

function findGitRoot(start) {
  let current = path.resolve(start || process.cwd());
  while (true) {
    if (pathExists(path.join(current, '.git'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return '';
    current = parent;
  }
}

// Same source-root test the Codex pre-tool gate uses (devrulesDir(root) === root).
function isDevrulesSourceRoot(root) {
  return Boolean(root)
    && !pathExists(path.join(root, 'devrules', 'always-readme.md'))
    && pathExists(path.join(root, 'always-readme.md'))
    && pathExists(path.join(root, 'hooks', 'hooks.json'));
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function emit(value) {
  process.stdout.write(`${JSON.stringify(value || {})}\n`);
}

function preToolFailure(payload, repoRoot = '') {
  let hit;
  try {
    if (recoveryGuard) {
      hit = recoveryGuard.evaluateRecoveryTool(String(payload?.tool_name || payload?.toolName || ''), payload?.tool_input || {}, {
        repoRoot, cwd: payload?.cwd || process.cwd(), host: 'claude-code',
      });
      if (hit?.mode !== 'enforce') return {};
    }
  } catch { /* kernel itself unavailable: do not claim an inspected action */ }
  // This entry deliberately has no static local dependencies. Even a partial
  // installation can observe basic runtime/Git metadata without exposing file
  // content or accepting an arbitrary command. Full repair uses the trusted
  // installer once its source has been resolved.
  const tool = String(payload?.tool_name || payload?.toolName || '').toLowerCase();
  const command = String(payload?.tool_input?.command || payload?.tool_input?.cmd || '').trim();
  if (['bash', 'powershell', 'exec_command', 'shell'].includes(tool)
    && /^(?:pwd|git status(?: --short)?|(?:node|python|python3|devrules) --version)$/.test(command)) return {};
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: hit?.reason || 'DevRules Safeguard failed closed for this unclassified action. Continue independent diagnosis and repair the installed adapter, then retry this action.',
    },
  };
}

function postToolFailure(payload, runtime) {
  const quarantine = runtime?.adapter?.quarantineClaudeToolOutput;
  if (!quarantine) {
    return {
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext: 'DevRules Safeguard could not load, so this tool result was not inspected for secret output. Treat it as uninspected and repair the installed Safeguard adapter.',
      },
    };
  }
  return {
    hookSpecificOutput: {
      hookEventName: 'PostToolUse',
      updatedToolOutput: quarantine(payload?.tool_response),
      additionalContext: 'DevRules Safeguard output inspection degraded, so replacement of the tool result was requested before Claude model context. The host may already have recorded original output in telemetry.',
    },
  };
}

export async function loadClaudeCodeSafeguardRuntime(baseUrl = import.meta.url) {
  const [adapter, gate, envelope] = await Promise.all([
    import(new URL('./claude-code-safeguard-adapter.mjs', baseUrl).href),
    import(new URL('./pi-gate-guard.mjs', baseUrl).href),
    import(new URL('./action-envelope.mjs', baseUrl).href),
  ]);
  let registry = null;
  try { registry = JSON.parse(fs.readFileSync(new URL('./gate-registry.json', baseUrl), 'utf8')); } catch { /* independent kernel and recovery lane remain available */ }
  return {
    adapter,
    buildGateGuard: gate.buildGateGuard,
    normalizeHostAction: envelope.normalizeHostAction,
    registry,
    hostId: adapter.resolveHostId(),
  };
}

// Compiled `enforce` gates (hooks/gate-registry.json) are the same rules the
// Codex and Pi adapters evaluate. The adapter already denies kernel `block`
// decisions and secret-bearing reads; this adds the compiled catastrophic and
// hosted-automation gates so Claude Code and WorkBuddy enforce them too.
export function evaluateCompiledGate(payload, repoRoot, runtime) {
  const guard = runtime.buildGateGuard(runtime.registry, {
    isSourceRoot: isDevrulesSourceRoot(repoRoot),
    repoRoot,
  });
  const toolName = String(payload?.tool_name || payload?.toolName || '');
  const input = payload?.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};
  const cwd = typeof payload?.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd();
  // PowerShell is a command tool, as in the adapter's alias table.
  const action = runtime.normalizeHostAction(toolName === 'PowerShell' ? 'bash' : toolName, input, { cwd, repoRoot });
  const hit = guard.evaluateAction(action, { cwd, host: runtime.hostId });
  if (hit?.mode !== 'enforce') return null;
  const receipt = hit.safeguardReceipt?.receiptId;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: hit.reason,
      ...(receipt ? { additionalContext: `Safeguard receipt: ${receipt}.` } : {}),
    },
  };
}

export function runClaudeCodeSafeguardHook(payload, options = {}) {
  const event = String(payload?.hook_event_name || '');
  const repoRoot = findGitRoot(payload?.cwd);
  const runtime = options.runtime || null;
  try {
    if (event === 'PreToolUse') {
      const evaluatePre = options.evaluatePre || runtime?.adapter?.evaluateClaudePreToolUse;
      if (!evaluatePre) throw new Error('DevRules Safeguard adapter is unavailable');
      const adapterResult = evaluatePre(payload, { repoRoot });
      if (adapterResult) return adapterResult;
      const evaluateGate = options.evaluateGate
        || (runtime ? (hookPayload, root) => evaluateCompiledGate(hookPayload, root, runtime) : null);
      return (evaluateGate && evaluateGate(payload, repoRoot)) || {};
    }
    if (event === 'PostToolUse') {
      const evaluatePost = options.evaluatePost || runtime?.adapter?.evaluateClaudePostToolUse;
      if (!evaluatePost) throw new Error('DevRules Safeguard adapter is unavailable');
      return evaluatePost(payload, { repoRoot }) || {};
    }
    return {};
  } catch {
    if (event === 'PreToolUse') return preToolFailure(payload, repoRoot);
    if (event === 'PostToolUse') return postToolFailure(payload, runtime);
    return {};
  }
}

async function main() {
  const raw = (await readStdin()).trim();
  let payload;
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    emit(/\"hook_event_name\"\s*:\s*\"PreToolUse\"/.test(raw) ? preToolFailure() : {});
    return;
  }
  let runtime = null;
  try {
    runtime = await loadClaudeCodeSafeguardRuntime();
  } catch {
    // runClaudeCodeSafeguardHook fails closed for PreToolUse without a runtime.
  }
  emit(runClaudeCodeSafeguardHook(payload, { runtime }));
}

const CURRENT_FILE = fileURLToPath(import.meta.url);
function canonicalFilePath(target) {
  const resolved = path.resolve(target);
  try {
    return path.normalize(fs.realpathSync(resolved));
  } catch {
    return resolved;
  }
}

if (process.argv[1] && canonicalFilePath(process.argv[1]) === canonicalFilePath(CURRENT_FILE)) {
  main().catch(() => emit({}));
}
