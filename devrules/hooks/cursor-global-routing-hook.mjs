#!/usr/bin/env node
// Cursor user-level hook that makes devrules routing self-triggering.
//
// Installed copy lives at ~/.cursor/hooks/devrules-cursor-hook.mjs and is
// registered in ~/.cursor/hooks.json for sessionStart, postToolUse,
// postToolUseFailure (Shell), beforeSubmitPrompt, afterAgentResponse, and stop. The template file under devrules/hooks/ is
// the source asset; reinstall by copying it over the installed copy.
//
// Behavior by event:
// - sessionStart: when the workspace has a devrules instance, inject a short
//   orientation context (routing entry, project profile, code-change gate,
//   template-version drift warning).
// - postToolUse: match edited file paths and shell commands against the
//   repository's devrules hook matcher fields (pathPatterns/commandPatterns)
//   and inject the matching hook targets once per conversation.
// - postToolUse/postToolUseFailure: also record Shell outcomes and lesson
//   writes for the experience loop; a failed command that routes to
//   failure-root-cause may add a bounded recall of project lessons.
// - beforeSubmitPrompt: preserve portfolio guidance and activate quiet advisory
//   liveness for authorized executable outcomes (no receipt protocol).
// - afterAgentResponse: record only whether the final answer reports open work.
// - stop: release silently, or send one plain follow-up when the answer said
//   the requested result is unfinished; the no-progress fuse still bounds it.
//   Optional experience measurement never asks for a lesson or another turn.
//
// Session start is read-only. postToolUse writes only small, best-effort
// per-conversation dedupe state after a concrete route is injected.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { deviceLocalStatusContext, ensureIdleResourceScheduler, reclaimReleasedTaskArtifacts } from './device-maintenance-bootstrap-core.mjs';
import { recordProjectInteraction } from './project-activity-core.mjs';
import { projectPortfolioPromptContext } from './project-portfolio-core.mjs';
import {
  formatRoutingAdvisory,
  formatRoutingReceipt,
  formatRouteInstruction,
  routeFractalContext,
} from './fractal-routing-runtime.mjs';
import {
  ADVISORY_TURN_CONTEXT,
  assistantReportsUnfinishedOutcome,
  beginWorkflowLivenessTurn,
  classifyWorkflowLivenessSignal,
  decideAdvisoryWorkflowStop,
  isAdvisoryContinuation,
  resolveWorkflowResume,
} from './workflow-liveness-core.mjs';
import { cursorAgentGlobalOrientationContext } from './cursor-agent-global-orientation.mjs';
import {
  commandEvent,
  experienceObserveReply,
  experienceRecallContext,
  experienceStop,
  recordExperienceToolEvents,
  shellExitCode,
  writeEvent,
} from './experience-loop-core.mjs';

const STATE_DIR = path.join(os.homedir(), '.cursor', 'log', 'devrules-hook-state');
const MAX_INJECTED_HOOKS = 4;
const MAX_PROMPT_ROUTES = 5;

function pathExists(target) {
  try {
    fs.accessSync(target);
    return true;
  } catch {
    return false;
  }
}

function readJsonSync(target) {
  try {
    return JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch {
    return null;
  }
}

function findGitRoot(start) {
  let current = path.resolve(start);
  while (true) {
    if (pathExists(path.join(current, '.git'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

function devrulesDir(repoRoot) {
  // Project instances keep the system under devrules/; the shared template
  // repository is itself the system root.
  if (pathExists(path.join(repoRoot, 'devrules', 'always-readme.md'))) return path.join(repoRoot, 'devrules');
  if (pathExists(path.join(repoRoot, 'always-readme.md')) && pathExists(path.join(repoRoot, 'hooks', 'hooks.json'))) return repoRoot;
  return null;
}

function stateFile(conversationId) {
  const safe = String(conversationId || 'unknown').replace(/[^A-Za-z0-9_-]/g, '_');
  return path.join(STATE_DIR, `${safe}.json`);
}

function loadSurfaced(conversationId) {
  return new Set(readJsonSync(stateFile(conversationId)) || []);
}

async function saveSurfaced(conversationId, surfaced) {
  try {
    await fsp.mkdir(STATE_DIR, { recursive: true });
    await fsp.writeFile(stateFile(conversationId), JSON.stringify([...surfaced]), 'utf8');
  } catch { /* dedupe state is best-effort */ }
}

// Cursor's stop payload has no response text, so afterAgentResponse records only
// whether the final answer reported open work; the text itself is never stored.
function outcomeFile(conversationId) {
  return `${stateFile(conversationId)}.outcome`;
}

async function saveOutcome(conversationId, unfinished) {
  try {
    await fsp.mkdir(STATE_DIR, { recursive: true });
    await fsp.writeFile(outcomeFile(conversationId), unfinished ? 'open' : 'closed', 'utf8');
  } catch { /* outcome flag is best-effort; absent means released */ }
}

function candidateStarts(payload) {
  const starts = [];
  const input = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};
  for (const key of ['path', 'file_path', 'filePath', 'target_notebook', 'notebook_path']) {
    if (typeof input[key] === 'string' && input[key]) starts.push(input[key]);
  }
  if (typeof payload.file_path === 'string' && payload.file_path) starts.push(payload.file_path);
  if (typeof payload.cwd === 'string' && payload.cwd) starts.push(payload.cwd);
  if (Array.isArray(payload.workspace_roots)) starts.push(...payload.workspace_roots.filter((value) => typeof value === 'string' && value));
  if (process.env.CURSOR_PROJECT_DIR) starts.push(process.env.CURSOR_PROJECT_DIR);
  return starts;
}

function resolveRepoRoot(payload) {
  // Prefer edited/referenced file paths first so multi-repo parent workspaces
  // (cwd = GithubMe/) still resolve the concrete product repository.
  for (const candidate of candidateStarts(payload)) {
    const absolute = path.isAbsolute(candidate) ? candidate : path.resolve(payload.cwd || process.cwd(), candidate);
    for (const start of [absolute, path.dirname(absolute)]) {
      const gitRoot = findGitRoot(start);
      if (gitRoot && devrulesDir(gitRoot)) return gitRoot;
    }
  }
  return null;
}

function resolveActivityRoot(payload) {
  for (const candidate of candidateStarts(payload)) {
    const absolute = path.isAbsolute(candidate) ? candidate : path.resolve(payload.cwd || process.cwd(), candidate);
    for (const start of [absolute, path.dirname(absolute)]) {
      const gitRoot = findGitRoot(start);
      if (gitRoot) return gitRoot;
    }
  }
  return null;
}

function runtimeConfigPath() {
  if (process.env.DEVRULES_RUNTIME_CONFIG) return path.resolve(process.env.DEVRULES_RUNTIME_CONFIG);
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, 'devrules', 'runtime.json');
  }
  const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(configHome, 'devrules', 'runtime.json');
}

function runtimeConfig() {
  return readJsonSync(runtimeConfigPath());
}

function templateVersion() {
  const runtime = runtimeConfig();
  const templateRoot = runtime?.templateRoot || runtime?.template?.root;
  if (!templateRoot) return null;
  return readJsonSync(path.join(templateRoot, 'template.json'))?.version || null;
}

function idleResourceHint(rulesDir) {
  if (!['darwin', 'win32'].includes(process.platform)) return '';
  const bootstrap = ensureIdleResourceScheduler({ rulesDir });
  const hints = bootstrap.context ? [bootstrap.context] : [];
  if (!bootstrap.healthy || process.platform !== 'darwin') return hints.join(' ');
  const idlePolicy = readJsonSync(path.join(rulesDir, 'config.json'))?.idleResourceMaintenance || {};
  const softTarget = Number.isFinite(idlePolicy.softBootedSimulatorTarget)
    ? idlePolicy.softBootedSimulatorTarget
    : 3;
  // Keep this sync and cheap: count is only an observation, never shutdown authority.
  try {
    const out = execFileSync('xcrun', ['simctl', 'list', 'devices', 'booted'], {
      encoding: 'utf8',
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const booted = (out.match(/\(Booted\)/g) || []).length;
    if (booted > softTarget) {
      hints.push(`Simulator count: ${booted} Booted devices is above the soft target ${softTarget}. Count alone does not authorize shutdown; follow idle-resource-maintenance.md only when sustained pressure or explicit lag is present.`);
    }
  } catch {
    // Toolchain may be absent; do not fail session start.
  }
  return hints.join(' ');
}

function sessionStartContext(repoRoot) {
  const rulesDir = devrulesDir(repoRoot);
  const isInstance = rulesDir !== repoRoot;
  const prefix = isInstance ? 'devrules' : '.';
  const lines = [
    `devrules is active in ${repoRoot}.`,
    `Routing: the always-applied .cursor/rules/devrules.mdc carries the generated routing card; treat matching triggers as mandatory reads. Orchestration root: ${prefix}/always-readme.md.`,
    `Governed skills: run devrules skills consistency --json, then devrules skills route --repo ${repoRoot} --query "<task>" --json when the project declares skill profiles or requirements.`,
  ];
  if (isInstance && pathExists(path.join(rulesDir, 'memory', 'project-profile.md'))) {
    lines.push('Before non-trivial work read devrules/memory/project-profile.md.');
  }
  if (isInstance && pathExists(path.join(rulesDir, 'scripts', 'code-health.mjs'))) {
    lines.push('For executable changes follow devrules/workflows/code-change.md and use the closest sufficient proof; code-health audit is conditional on a repository gate or evidenced health pressure.');
  }
  if (isInstance) {
    const instanceVersion = readJsonSync(path.join(rulesDir, 'manifest.json'))?.devrulesVersion;
    const template = templateVersion();
    if (instanceVersion && template && instanceVersion !== template) {
      lines.push(`Warning: instance devrules ${instanceVersion} lags shared template ${template}; suggest running template sync.`);
    }
  }
  const idleHint = idleResourceHint(rulesDir);
  if (idleHint) lines.push(idleHint);
  lines.push('Before ending a non-trivial task apply the memory feedback gate (devrules/rules/memory-governance.md).');
  return lines.join(' ');
}

function collectToolPaths(payload, repoRoot, rulesDir) {
  const input = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};
  const candidates = [];
  for (const key of ['path', 'file_path', 'filePath', 'target_notebook', 'notebook_path']) {
    if (typeof input[key] === 'string' && input[key]) candidates.push(input[key]);
  }
  if (typeof payload.file_path === 'string' && payload.file_path) candidates.push(payload.file_path);
  const relPaths = new Set();
  for (const candidate of candidates) {
    const absolute = path.isAbsolute(candidate) ? candidate : path.join(repoRoot, candidate);
    const insideRules = absolute === rulesDir || absolute.startsWith(`${rulesDir}${path.sep}`);
    const repositoryRelative = path.relative(repoRoot, absolute).split(path.sep).join('/');
    // A write outside the repository is not a repository change and must not
    // pick up repository file routes.
    const outside = repositoryRelative === '..' || repositoryRelative.startsWith('../') || path.isAbsolute(repositoryRelative);
    if (!outside) relPaths.add(repositoryRelative);
    if (insideRules && rulesDir !== repoRoot) {
      relPaths.add(path.relative(rulesDir, absolute).split(path.sep).join('/'));
    }
  }
  return [...relPaths];
}

function visibleAssistantText(payload) {
  return [payload.assistant_message, payload.message, payload.result, payload.output, payload.tool_result]
    .map((value) => (typeof value === 'string' ? value : value ? JSON.stringify(value) : ''))
    .filter(Boolean)
    .join('\n');
}

function metadataId(value, fallback) {
  const normalized = String(value || '').toLowerCase()
    .replace(/^sha256:/, 'sha256-')
    .replace(/[^a-z0-9._:-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 160);
  return normalized || fallback;
}

function workflowDescriptor(routing) {
  const routeIds = routing.routes.map((route) => metadataId(route.id, 'route'));
  const evidenceIds = routing.routes.flatMap((route) => (
    route.activationContract?.requiredEvidence || route.activation?.requiredEvidence || []
  )).map((item) => metadataId(typeof item === 'string' ? item : item.id, 'evidence')).filter(Boolean);
  const criterionIds = [...new Set([
    'requested-outcome',
    ...routeIds.map((id) => `route:${id}`),
    ...evidenceIds.map((id) => `evidence:${id}`),
    'verification',
  ])];
  return {
    planId: metadataId(routing.receipt?.receiptId || routing.receipt?.id, 'cursor-route-plan'),
    routeIds,
    criterionIds,
  };
}

// Experience-loop bookkeeping is measurement-first and never changes routing.
function experienceSafely(operation) {
  try {
    return operation();
  } catch {
    return null;
  }
}

async function main() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  const payload = raw ? JSON.parse(raw) : {};
  const event = String(payload.hook_event_name || '').trim();
  const conversationId = payload.conversation_id || payload.session_id || 'unknown';
  const activityRoot = resolveActivityRoot(payload);
  if (activityRoot && ['beforeSubmitPrompt', 'postToolUse'].includes(event)) {
    recordProjectInteraction(activityRoot, 'cursor', {
      interactionKind: event === 'postToolUse' ? 'tool' : 'prompt',
      sessionId: conversationId === 'unknown' ? '' : conversationId,
    });
  }
  const repoRoot = resolveRepoRoot(payload);

  if (!repoRoot) {
    if (event === 'sessionStart') {
      const context = [cursorAgentGlobalOrientationContext(), deviceLocalStatusContext()].filter(Boolean).join(' ');
      process.stdout.write(context ? `${JSON.stringify({ additional_context: context })}\n` : '{}\n');
      return;
    }
    process.stdout.write('{}\n');
    return;
  }
  const rulesDir = devrulesDir(repoRoot);
  const prefix = rulesDir === repoRoot ? '.' : 'devrules';

  if (event === 'sessionStart') {
    const portfolioContext = projectPortfolioPromptContext(repoRoot, '', {
      surface: 'cursor',
      sessionId: String(conversationId),
    });
    const context = [portfolioContext, sessionStartContext(repoRoot), deviceLocalStatusContext()].filter(Boolean).join(' ');
    process.stdout.write(`${JSON.stringify({ additional_context: context })}\n`);
    return;
  }

  if (event === 'postToolUse' || event === 'postToolUseFailure') {
    const toolName = String(payload.tool_name || '');
    const relPaths = collectToolPaths(payload, repoRoot, rulesDir);
    const command = toolName === 'Shell' && typeof payload.tool_input?.command === 'string' ? payload.tool_input.command : '';
    if (relPaths.length === 0 && !command) {
      process.stdout.write('{}\n');
      return;
    }
    const exitCode = event === 'postToolUseFailure' ? 1 : command ? shellExitCode(payload.tool_output) : null;
    const lessonPath = command ? '' : relPaths.find((relPath) => writeEvent(relPath).experienceWrite);
    experienceSafely(() => recordExperienceToolEvents({
      host: 'cursor',
      sessionKey: String(conversationId),
      repoRoot,
      events: [
        ...(command && exitCode !== null ? [commandEvent(command, exitCode === 0)] : []),
        ...(lessonPath && event === 'postToolUse' ? [writeEvent(lessonPath)] : []),
      ],
    }));
    // Cursor cannot inject prompt-time context, so a failed command is its
    // failure-root-cause trigger. This separate route only decides recall and
    // never adds a route instruction.
    const recallContext = command && exitCode !== null && exitCode !== 0
      ? experienceSafely(() => experienceRecallContext({
        host: 'cursor',
        sessionKey: String(conversationId),
        repoRoot,
        rulesDir,
        routes: routeFractalContext(rulesDir, { command, events: ['on_failure'], prefix, maxRoutes: MAX_INJECTED_HOOKS }).routes,
        query: command,
      })) || ''
      : '';
    if (event === 'postToolUseFailure') {
      process.stdout.write(recallContext ? `${JSON.stringify({ additional_context: recallContext })}\n` : '{}\n');
      return;
    }
    const routing = routeFractalContext(rulesDir, {
      relPaths,
      command,
      prefix,
      maxRoutes: MAX_INJECTED_HOOKS,
      recoveryMode: 'on-anomaly',
    });
    const surfaced = loadSurfaced(conversationId);
    const fresh = routing.routes.filter((route) => !surfaced.has(route.id));
    const freshSuggestions = routing.receipt.recovery.suggestedRoutes
      .filter((route) => !surfaced.has(route.id));
    const advisory = formatRoutingAdvisory(routing.receipt);
    if (fresh.length === 0 && freshSuggestions.length === 0) {
      process.stdout.write(recallContext ? `${JSON.stringify({ additional_context: recallContext })}\n` : '{}\n');
      return;
    }
    for (const route of fresh) surfaced.add(route.id);
    for (const route of freshSuggestions) surfaced.add(route.id);
    await saveSurfaced(conversationId, surfaced);
    const lines = fresh.map((route) => `- ${formatRouteInstruction(route)}; via=${route.hit}`);
    const suggestions = freshSuggestions
      .map((route) => `- possible ${route.id}: consider ${route.target} (advisory)`);
    const context = [
      lines.length > 0 ? `devrules trigger matched for this change. Before continuing, honor:\n${lines.join('\n')}` : '',
      suggestions.length > 0 ? `Possible lateral routes:\n${suggestions.join('\n')}` : '',
      formatRoutingReceipt(routing.receipt),
      advisory,
      recallContext,
    ].filter(Boolean).join('\n');
    process.stdout.write(`${JSON.stringify({ additional_context: context })}\n`);
    return;
  }

  if (event === 'beforeSubmitPrompt') {
    const prompt = String(payload.prompt || payload.text || '');
    // The hook's own follow-up nudge is not fresh user authority.
    if (isAdvisoryContinuation(prompt)) {
      process.stdout.write(`${JSON.stringify({ continue: true })}\n`);
      return;
    }
    const portfolioContext = projectPortfolioPromptContext(repoRoot, prompt, {
      surface: 'cursor',
      sessionId: String(conversationId),
      includeRegistrationAdvisory: false,
    });
    const livenessOptions = { repo: repoRoot, sessionKey: String(conversationId), host: 'cursor' };
    const resume = await resolveWorkflowResume(prompt, livenessOptions, { repoRoot });
    const signal = classifyWorkflowLivenessSignal(prompt);
    // Ticketed continuation keeps the existing plan; the core validates the
    // ticket and never consumes a descriptor built from its generated prompt.
    const descriptor = signal.automatic ? {} : workflowDescriptor(routeFractalContext(rulesDir, {
      prompt,
      prefix,
      maxRoutes: MAX_PROMPT_ROUTES,
      recoveryMode: 'on-anomaly',
    }));
    const liveness = await beginWorkflowLivenessTurn({
      prompt,
      signal,
      ...descriptor,
      stopPolicy: 'outcome-advisory',
      ...resume.turn,
    }, livenessOptions);
    const livenessContext = liveness.state?.status === 'active' ? ADVISORY_TURN_CONTEXT : '';
    const context = [portfolioContext, resume.context, livenessContext].filter(Boolean).join('\n');
    process.stdout.write(`${JSON.stringify({ continue: true, ...(context ? { additional_context: context } : {}) })}\n`);
    return;
  }

  if (event === 'afterAgentResponse') {
    await saveOutcome(conversationId, assistantReportsUnfinishedOutcome(String(payload.text || '')));
    experienceSafely(() => experienceObserveReply({
      host: 'cursor',
      sessionKey: String(conversationId),
      repoRoot,
      assistantText: String(payload.text || ''),
    }));
    process.stdout.write('{}\n');
    return;
  }

  if (event === 'stop') {
    if (conversationId) {
      await reclaimReleasedTaskArtifacts({ taskId: String(conversationId), rulesDir });
    }
    const recorded = await fsp.readFile(outcomeFile(conversationId), 'utf8').catch(() => '');
    await fsp.rm(outcomeFile(conversationId), { force: true }).catch(() => {});
    const text = visibleAssistantText(payload);
    const decision = await decideAdvisoryWorkflowStop({
      assistantText: text,
      reportsUnfinished: recorded === 'open' || assistantReportsUnfinishedOutcome(text),
    }, {
      repo: repoRoot,
      sessionKey: String(conversationId),
      host: 'cursor',
    });
    if (decision.state === 'CONTINUE') {
      process.stdout.write(`${JSON.stringify({ followup_message: decision.followupMessage })}\n`);
      return;
    }
    experienceSafely(() => experienceStop({
      host: 'cursor',
      sessionKey: String(conversationId),
      repoRoot,
      rulesDir,
      assistantText: text,
      stopHookActive: Number(payload.loop_count || 0) > 0,
    }));
    process.stdout.write('{}\n');
    return;
  }

  process.stdout.write('{}\n');
}

main().catch(() => {
  // Fail open: routing enrichment must never block the agent.
  process.stdout.write('{}\n');
});
