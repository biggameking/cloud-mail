import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { editedRepositoryPaths, normalizeHostAction } from './action-envelope.mjs';
import { resolveDeviceSpeech } from './device-maintenance-bootstrap-core.mjs';
import {
  DEFAULT_DIRECT_ROUTE_BUDGET,
  formatLeafCardAdvisory,
  formatRoutingAdvisory,
  ROUTING_REPLY_PRIVACY_NOTE,
  routeFractalContext,
} from './fractal-routing-runtime.mjs';
import { formatActivationClosure } from './workflow-activation-core.mjs';
import { buildGateGuard } from './pi-gate-guard.mjs';
import { authorizationReceiptStatus, formatAuthorizationContext } from './authorization-receipt-core.mjs';
import { formatTemplateDeploymentContext, inspectTemplateDeployment } from './template-deployment-integrity.mjs';

export function safeString(value) {
  return typeof value === 'string' ? value : '';
}

export function currentCodexTaskIdentityContext(payload) {
  const sessionId = safeString(payload.session_id ?? payload.sessionId).trim();
  if (!sessionId) return '';
  return [
    '## DevRules current Codex task identity',
    `Host-reported current task id: ${sessionId}. Use it only as the sender identity in a standard cross-task communication or creation envelope; it never identifies a recipient and grants no messaging or creation authority.`,
  ].join('\n');
}

export function readEvent(payload) {
  return safeString(payload.hook_event_name ?? payload.hookEventName ?? payload.event ?? payload.name).trim();
}

export function readPrompt(payload) {
  return safeString(payload.prompt ?? payload.input ?? payload.user_prompt ?? payload.userPrompt ?? payload.text).trim();
}

export function readToolName(payload) {
  return safeString(payload.tool_name ?? payload.toolName ?? payload.tool).trim();
}

export function readToolInput(payload) {
  if (payload.tool_input && typeof payload.tool_input === 'object' && !Array.isArray(payload.tool_input)) {
    return payload.tool_input;
  }
  if (payload.toolInput && typeof payload.toolInput === 'object' && !Array.isArray(payload.toolInput)) {
    return payload.toolInput;
  }
  return {};
}

export function readCwd(payload) {
  const value = safeString(payload.cwd ?? payload.project_path ?? payload.projectPath).trim();
  return path.resolve(value || process.cwd());
}

export function workflowSessionRef(payload) {
  const value = safeString(payload.session_id ?? payload.sessionId ?? payload.turn_id ?? payload.turnId).trim();
  if (!value) return '';
  return `codex-${value.replace(/[^A-Za-z0-9._:@+-]/g, '-').slice(0, 180)}`;
}

export function delegationSessionRef(payload) {
  const value = safeString(payload.session_id ?? payload.sessionId).trim();
  if (!value) return '';
  return `codex-${value.replace(/[^A-Za-z0-9._:@+-]/g, '-').slice(0, 180)}`;
}

function pathExists(target) {
  try {
    fs.accessSync(target);
    return true;
  } catch {
    return false;
  }
}

export function activeTemplateRoot() {
  const configPath = process.env.DEVRULES_RUNTIME_CONFIG
    || (process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'devrules', 'runtime.json')
      : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'devrules', 'runtime.json'));
  try {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return path.resolve(String(config.templateRoot || ''));
  } catch {
    return '';
  }
}

export async function gameProductionContext(root, payload, event, prompt) {
  if (!root || !['SessionStart', 'UserPromptSubmit'].includes(event)) {
    return { status: 'skipped', additionalContext: '', receipt: null };
  }
  const templateRoot = activeTemplateRoot();
  const kernelPath = templateRoot
    ? path.join(templateRoot, 'scripts', 'devrules-lib', 'project-memory', 'game-context-host.mjs')
    : '';
  if (!kernelPath || !pathExists(kernelPath)) {
    return { status: 'skipped', reason: 'trusted-game-context-kernel-unavailable', additionalContext: '', receipt: null };
  }
  try {
    const kernel = await import(pathToFileURL(kernelPath).href);
    return await kernel.buildGameProductionHostContext(root, {
      host: 'codex',
      event,
      source: safeString(payload.source).trim(),
      prompt: event === 'UserPromptSubmit' ? prompt : '',
    });
  } catch {
    const reason = 'trusted-game-context-kernel-failed';
    const receipt = Object.freeze({
      schemaVersion: 1,
      kind: 'devrules-game-context-host-receipt',
      status: 'degraded',
      host: 'codex',
      event,
      reason,
    });
    return {
      status: 'degraded',
      reason,
      additionalContext: [
        '## DevRules game production context unavailable',
        'The trusted game-context kernel could not be loaded. Do not infer task, lane, plan, or memory state from an unverified fallback.',
        `Content-free receipt: ${JSON.stringify(receipt)}`,
      ].join('\n'),
      receipt,
    };
  }
}

function findGitRoot(cwd) {
  let current = cwd;
  while (true) {
    if (pathExists(path.join(current, '.git'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export function resolveEventRoot(payload, cwd) {
  const action = normalizeHostAction(readToolName(payload), readToolInput(payload), { cwd });
  for (const candidate of action.paths || []) {
    const absolute = path.isAbsolute(candidate) ? candidate : path.resolve(cwd, candidate);
    for (const start of [absolute, path.dirname(absolute)]) {
      const root = findGitRoot(start);
      if (root) return root;
    }
  }
  return findGitRoot(cwd);
}

function gateRegistry() {
  try {
    return JSON.parse(fs.readFileSync(new URL('./gate-registry.json', import.meta.url), 'utf8'));
  } catch {
    return null;
  }
}

export function evaluatePreToolGate(payload, cwd, root) {
  const guard = buildGateGuard(gateRegistry(), {
    isSourceRoot: Boolean(root && devrulesDir(root) === root),
    repoRoot: root || '',
  });
  const action = normalizeHostAction(readToolName(payload), readToolInput(payload), {
    cwd,
    repoRoot: root || '',
  });
  return guard.evaluateAction(action, { cwd });
}

export function githubWorkflowFiles(root, limit = 6) {
  const workflowRoot = root ? path.join(root, '.github', 'workflows') : '';
  if (!workflowRoot) return [];
  let rootState;
  try {
    rootState = fs.lstatSync(workflowRoot);
  } catch {
    return [];
  }
  if (rootState.isSymbolicLink() || !rootState.isDirectory()) return ['.github/workflows'];
  const found = [];
  const pending = [workflowRoot];
  while (pending.length && found.length < limit) {
    const current = pending.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(target);
      else if (entry.isFile() || entry.isSymbolicLink()) {
        found.push(path.relative(root, target).split(path.sep).join('/'));
        if (found.length >= limit) break;
      }
    }
  }
  return found;
}

export function devrulesDir(root) {
  if (!root) return '';
  if (pathExists(path.join(root, 'devrules', 'always-readme.md'))) return path.join(root, 'devrules');
  if (pathExists(path.join(root, 'always-readme.md')) && pathExists(path.join(root, 'hooks', 'hooks.json'))) return root;
  return '';
}

function detectProfiles(root) {
  if (!root) return [];
  const profiles = [];
  if (['package.json', 'tsconfig.json', 'jsconfig.json'].some((file) => pathExists(path.join(root, file)))) profiles.push('typescript-javascript');
  if (pathExists(path.join(root, 'Cargo.toml'))) profiles.push('rust');
  if (['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile'].some((file) => pathExists(path.join(root, file)))) profiles.push('python');
  if (pathExists(path.join(root, 'go.mod'))) profiles.push('go');
  if (pathExists(path.join(root, 'Package.swift'))) profiles.push('swift');
  try {
    if (!profiles.includes('swift') && fs.readdirSync(root).some((name) => name.endsWith('.xcodeproj') || name.endsWith('.xcworkspace'))) profiles.push('swift');
  } catch {
    // An unreadable root has no detected language profile.
  }
  return profiles;
}

function stripDelegationEnvelope(prompt) {
  return String(prompt || '')
    .replace(/<codex_delegation\b[\s\S]*?(?:<\/codex_delegation>|$)/gi, '')
    .trim();
}

export function loadPromptRoutes(rulesDir, prompt, delegationIntent = null, delegationDelivery = null) {
  const interpretation = resolveDeviceSpeech(prompt, { context: 'routing' });
  const delegatedRoutingMarker = delegationIntent?.status === 'recognized'
    && delegationIntent.authorization !== 'none'
    && delegationDelivery?.status === 'fresh'
    ? '<codex_delegation>explicitly authorized create a new task</codex_delegation>'
    : '';
  let routedPrompt;
  if (delegationIntent?.status === 'invalid') routedPrompt = stripDelegationEnvelope(prompt);
  else if (delegationIntent?.status === 'recognized' && delegationDelivery?.status === 'fresh') {
    routedPrompt = delegatedRoutingMarker;
  } else if (delegationIntent?.status === 'recognized') routedPrompt = stripDelegationEnvelope(prompt);
  else routedPrompt = interpretation.status === 'ambiguous' ? '' : interpretation.interpretedText;
  const prefix = rulesDir.endsWith(`${path.sep}devrules`) ? 'devrules' : '';
  const routing = routeFractalContext(rulesDir, {
    prompt: routedPrompt,
    prefix,
    maxRoutes: DEFAULT_DIRECT_ROUTE_BUDGET,
    recoveryMode: 'on-anomaly',
  });
  return { ...routing, interpretation };
}

export function editedPaths(payload, cwd, root, rulesDir) {
  return editedRepositoryPaths(readToolName(payload), readToolInput(payload), {
    cwd, repoRoot: root, rulesDir,
  });
}

export function hasRoutingSignal(routing) {
  return Boolean(
    routing?.routes?.length > 0
    || routing?.receipt?.recovery?.suggestedRoutes?.length > 0
    || routing?.leafCards?.domains?.length > 0,
  );
}

export function buildContext(root, prompt = '', preloadedRouting = null) {
  if (!root) {
    return 'Global devrules code-health guidance applies. Identify the concrete repository and local instructions; never create .github/workflows because verification must remain repository-local.';
  }
  const rulesDir = devrulesDir(root);
  const profiles = detectProfiles(root);
  if (!rulesDir) {
    return [
      `Global devrules code-health guidance applies to repository ${root}.`,
      profiles.length > 0 ? `Detected profiles: ${profiles.join(', ')}.` : '',
      'No project-local devrules instance was detected; follow repository-local instructions first.',
      'Critical invariant: do not create .github/workflows; use repository-native local verification.',
    ].filter(Boolean).join(' ');
  }
  const prefix = rulesDir === root ? '' : 'devrules/';
  const routing = preloadedRouting?.routes
    ? preloadedRouting
    : (prompt ? loadPromptRoutes(rulesDir, prompt) : { routes: [], receipt: null });
  const routes = routing.routes;
  const activationClosure = formatActivationClosure(routes, { maxChars: 180 });
  const showRouting = hasRoutingSignal(routing);
  return [
    `Read ${prefix}always-readme.md once; load other context only when needed.`,
    prompt ? 'Finish and verify requested action; no route means normal work. Check unclear dictated names against context or ask; never invent a model.' : '',
    routing.interpretation?.status === 'ambiguous'
      ? `Device speech interpretation is ambiguous; ask the user to choose before routing. Candidates: ${JSON.stringify(routing.interpretation.ambiguities)}.`
      : routing.interpretation?.changed
        ? `Speech interpretation: ${JSON.stringify(routing.interpretation.matches)}.`
        : '',
    routes.length > 0 ? `Matched routes: ${routes.map((route) => {
      const target = rulesDir === root ? route.target.replace(/^devrules\//, '') : route.target;
      return `${route.id} -> ${target}`;
    }).join('; ')}.` : '',
    activationClosure ? `Workflow: ${activationClosure}. Skills before implementation; evidence before completion.` : '',
    showRouting ? `Route receipt: mode=${routing.receipt.mode}; assessment=${routing.receipt.assessment?.status || 'unknown'}.` : '',
    showRouting ? formatRoutingAdvisory(routing.receipt) : '',
    showRouting ? formatLeafCardAdvisory(routing.leafCards) : '',
    showRouting ? ROUTING_REPLY_PRIVACY_NOTE : '',
    profiles.length > 0 ? `Detected profiles: ${profiles.join(', ')}.` : '',
    activationClosure ? '' : 'Use devrules skills route --repo . --query "<task>" --json when governed skills apply.',
  ].filter(Boolean).join(' ');
}

export async function durableContinuityContext(root, { includeDeployment = false } = {}) {
  if (!root) return '';
  try {
    const templateRoot = activeTemplateRoot();
    const [authorization, deployment] = await Promise.all([
      authorizationReceiptStatus({ repo: root }),
      templateRoot ? inspectTemplateDeployment(root, { templateRoot }) : null,
    ]);
    return [includeDeployment ? formatTemplateDeploymentContext(deployment) : '', formatAuthorizationContext(authorization)].filter(Boolean).join(' ');
  } catch (error) {
    return `devrules durable workflow state is degraded: ${error instanceof Error ? error.message : String(error)}`;
  }
}
