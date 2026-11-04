#!/usr/bin/env node
// Claude Code runtime routing hook. Installed copies live beside
// fractal-routing-runtime.mjs under ~/.claude/hooks/ and are registered for
// SessionStart, UserPromptSubmit, PostToolUse, and Stop.
//
// Ordinary-workflow liveness remains narrowly scoped: only an authorized
// executable outcome activates it, every direct user message
// preempts the prior generation, and Stop continuation uses bounded one-shot
// tickets with causal no-progress fusing. No background runner is installed.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  formatLeafCardAdvisory,
  formatRoutingAdvisory,
  formatRoutingReceipt,
  formatRouteInstruction,
  routeFractalContext,
} from './fractal-routing-runtime.mjs';
import { deviceLocalStatusContext, resolveDeviceSpeech, reclaimReleasedTaskArtifacts } from './device-maintenance-bootstrap-core.mjs';
import { experienceRecallContext, experienceStop } from './experience-loop-core.mjs';
import { concurrentWriterNotice, otherActiveWriters, recordProjectInteraction } from './project-activity-core.mjs';
import { projectPortfolioPromptContext } from './project-portfolio-core.mjs';
import {
  ADVISORY_TURN_CONTEXT,
  beginWorkflowLivenessTurn,
  classifyWorkflowLivenessSignal,
  decideAdvisoryWorkflowStop,
  isAdvisoryContinuation,
  resolveWorkflowResume,
} from './workflow-liveness-core.mjs';
import { formatDirectiveLedger, loadDirectiveLedgerFile, recordDirective, settleDirectives, updateDirectiveLedgerFile } from './user-directive-ledger.mjs';

const MAX_PROMPT_ROUTES = 5;
const MAX_FILE_ROUTES = 3;
// Host-generated events (background task results, system reminders) arrive
// through UserPromptSubmit but carry no user authority: they must neither route
// nor replace the user's current workflow.
const HOST_NOTIFICATION_PROMPT = /^\s*(?:\[SYSTEM NOTIFICATION\b|<task-notification>|<system-reminder>)/;

// Host identity is not hardcoded because this runtime hook is projected onto
// every host that speaks the same command-hook protocol. `DEVRULES_HOST_SURFACE`
// wins (the WorkBuddy bridge sets it), then `DEVRULES_HOST`, then the entry
// filename, and only then the historical default so existing installs are
// byte-for-byte unchanged.
function resolveHostId() {
  const explicit = String(process.env.DEVRULES_HOST_SURFACE || process.env.DEVRULES_HOST || '').trim();
  if (explicit) return explicit;
  const entry = path.basename(process.argv[1] || '');
  const match = /^(?:devrules-)?([a-z-]+?)-(?:global-)?(?:routing|safeguard)-hook\.mjs$/.exec(entry);
  return match && match[1] !== 'claude' ? match[1] : 'claude-code';
}

const HOST_ID = resolveHostId();

function pathExists(target) {
  try {
    fs.accessSync(target);
    return true;
  } catch {
    return false;
  }
}

function readJsonSync(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function runtimeConfigPath() {
  if (process.env.DEVRULES_RUNTIME_CONFIG) {
    return path.resolve(process.env.DEVRULES_RUNTIME_CONFIG);
  }
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, 'devrules', 'runtime.json');
  }
  const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(configHome, 'devrules', 'runtime.json');
}

function resolveTemplateRoot() {
  if (process.env.DEVRULES_TEMPLATE_ROOT) {
    return path.resolve(process.env.DEVRULES_TEMPLATE_ROOT);
  }
  const configured = readJsonSync(runtimeConfigPath())?.templateRoot;
  return typeof configured === 'string' && configured.trim()
    ? path.resolve(configured)
    : null;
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
  if (!repoRoot) return null;
  const instance = path.join(repoRoot, 'devrules');
  if (pathExists(path.join(instance, 'always-readme.md'))) return instance;
  if (pathExists(path.join(repoRoot, 'always-readme.md'))
    && pathExists(path.join(repoRoot, 'hooks', 'hooks.json'))) {
    return repoRoot;
  }
  return null;
}

function resolveRulesContext(cwd) {
  const repoRoot = findGitRoot(cwd);
  const projectRules = devrulesDir(repoRoot);
  if (projectRules) {
    return {
      repoRoot,
      rulesDir: projectRules,
      prefix: projectRules === repoRoot ? '.' : 'devrules',
    };
  }
  const templateRoot = resolveTemplateRoot();
  if (!templateRoot || !pathExists(path.join(templateRoot, 'always-readme.md'))) {
    return null;
  }
  return { repoRoot: null, rulesDir: templateRoot, prefix: templateRoot };
}

function editedPaths(input, cwd, repoRoot, rulesDir) {
  if (!repoRoot) return [];
  const toolInput = input.tool_input && typeof input.tool_input === 'object'
    ? input.tool_input
    : {};
  const candidates = [];
  for (const key of ['file_path', 'path']) {
    if (typeof toolInput[key] === 'string' && toolInput[key]) candidates.push(toolInput[key]);
  }
  const normalized = new Set();
  for (const candidate of candidates) {
    const absolute = path.isAbsolute(candidate) ? candidate : path.resolve(cwd, candidate);
    const insideRules = absolute === rulesDir || absolute.startsWith(`${rulesDir}${path.sep}`);
    const repositoryRelative = path.relative(repoRoot, absolute)
      .split(path.sep)
      .join('/');
    // A write outside the repository (a temp script, host state) is not a
    // repository change and must not pick up repository file routes.
    const outside = repositoryRelative === '..' || repositoryRelative.startsWith('../') || path.isAbsolute(repositoryRelative);
    if (!outside) normalized.add(repositoryRelative);
    if (insideRules && rulesDir !== repoRoot) {
      normalized.add(path.relative(rulesDir, absolute).split(path.sep).join('/'));
    }
  }
  return [...normalized];
}

function visibleAssistantText(input) {
  return [
    input.last_assistant_message,
    input.assistant_message,
    input.message,
    input.result,
    input.output,
    input.tool_result,
  ]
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
    planId: metadataId(routing.receipt?.receiptId || routing.receipt?.id, 'claude-code-route-plan'),
    routeIds,
    criterionIds,
  };
}

function workflowOptions(context, input) {
  const sessionKey = String(input.session_id || input.sessionId || '').trim();
  if (!context.repoRoot || !sessionKey) return null;
  return {
    repo: context.repoRoot,
    sessionKey,
    host: HOST_ID,
  };
}

// File routes are surfaced once per session: repeating the same instruction
// after every edit adds context without adding guidance. Only route ids and a
// digest of the session id are stored.
function surfacedRoutesFile(sessionId) {
  const digest = crypto.createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 24);
  const base = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  return path.join(base, 'devrules', 'claude-code-surfaced-routes', `${digest}.json`);
}

function freshFileRoutes(sessionId, routes) {
  if (!sessionId) return routes;
  const file = surfacedRoutesFile(sessionId);
  const surfaced = new Set(readJsonSync(file) || []);
  const fresh = routes.filter((route) => !surfaced.has(route.id));
  if (fresh.length) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, JSON.stringify([...surfaced, ...fresh.map((route) => route.id)]), { mode: 0o600 });
    } catch { /* dedupe is best-effort */ }
  }
  return fresh;
}

function emitContext(event, additionalContext) {
  process.stdout.write(`${JSON.stringify({
    hookSpecificOutput: {
      hookEventName: event,
      additionalContext,
    },
  })}\n`);
}

// The experience loop is measurement-first bookkeeping; its failure never
// changes the hook result.
function experienceSafely(operation) {
  try {
    return operation();
  } catch {
    return null;
  }
}

function emitEmpty() {
  process.stdout.write('{}\n');
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  const raw = (await readStdin()).trim();
  const input = raw ? JSON.parse(raw) : {};
  const event = String(input.hook_event_name || '').trim();
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
  const activityRoot = findGitRoot(cwd);
  const hostSessionId = String(input.session_id || input.sessionId || '');
  const promptEvent = ['SessionStart', 'UserPromptSubmit'].includes(event);
  const portfolioContext = activityRoot && promptEvent
    ? [
      projectPortfolioPromptContext(activityRoot, event === 'UserPromptSubmit' ? String(input.prompt || '') : '', {
        surface: HOST_ID,
        sessionId: hostSessionId,
        includeRegistrationAdvisory: event === 'SessionStart',
      }),
      concurrentWriterNotice(otherActiveWriters(activityRoot, HOST_ID, hostSessionId)),
    ].filter(Boolean).join(' ')
    : '';
  if (activityRoot && ['UserPromptSubmit', 'PostToolUse'].includes(event)) {
    recordProjectInteraction(activityRoot, HOST_ID, {
      interactionKind: event === 'PostToolUse' ? 'tool' : 'prompt',
      sessionId: hostSessionId,
    });
  }
  const context = resolveRulesContext(cwd);
  if (!context) {
    if (portfolioContext) emitContext(event, portfolioContext);
    else emitEmpty();
    return;
  }

  const sessionKey = String(input.session_id || input.sessionId || '');
  const ledgerRoot = context.repoRoot || activityRoot;
  // The ledger is advisory bookkeeping; a failure never changes the hook result.
  const ledger = async (operation) => { try { return await operation(); } catch { return null; } };
  if (event === 'SessionStart') {
    const compactView = String(input.source || '') === 'compact' && ledgerRoot && sessionKey
      ? await ledger(async () => formatDirectiveLedger(await loadDirectiveLedgerFile(ledgerRoot, sessionKey))) || '' : '';
    const entry = context.prefix === '.'
      ? './always-readme.md'
      : path.join(context.prefix, 'always-readme.md');
    emitContext(event, [
      `devrules is active. Read ${entry} as the shared engineering context root.`,
      'Use the generated AGENTS.md routing card to select the matching hook id and primary target.',
      'For executable changes, read the code-change workflow and use the closest sufficient proof; code-health audit is conditional on a repository gate or evidenced health pressure.',
      'Check cross-device skills with `devrules skills consistency --json`; route project tasks with `devrules skills route --repo <repo> --query "<task>" --json`.',
      portfolioContext,
      deviceLocalStatusContext(),
      compactView ? `Context was compacted. ${compactView}` : '',
    ].filter(Boolean).join(' '));
    return;
  }

  if (event === 'UserPromptSubmit') {
    const prompt = String(input.prompt || '');
    if (HOST_NOTIFICATION_PROMPT.test(prompt) || isAdvisoryContinuation(prompt)) {
      emitEmpty();
      return;
    }
    if (ledgerRoot && sessionKey && prompt.trim()) {
      await ledger(() => updateDirectiveLedgerFile(ledgerRoot, sessionKey,
        (current) => recordDirective(current, { turnId: `${sessionKey}:${Date.now()}:${prompt.length}`, text: prompt })));
    }
    const interpretation = resolveDeviceSpeech(prompt, { context: 'routing' });
    const liveness = workflowOptions(context, input);
    if (interpretation.status === 'ambiguous') {
      if (liveness) {
        await beginWorkflowLivenessTurn({
          prompt,
          signal: { eligible: false, automatic: false, reason: 'ambiguous-device-speech' },
        }, liveness);
      }
      emitContext(event, `Device speech interpretation is ambiguous; ask the user to choose before routing. Candidates: ${JSON.stringify(interpretation.ambiguities)}`);
      return;
    }
    const routing = routeFractalContext(context.rulesDir, {
      prompt: interpretation.interpretedText,
      prefix: context.prefix,
      maxRoutes: MAX_PROMPT_ROUTES,
      recoveryMode: 'on-anomaly',
    });
    const recallContext = experienceSafely(() => experienceRecallContext({
      host: HOST_ID,
      sessionKey,
      repoRoot: context.repoRoot,
      rulesDir: context.rulesDir,
      routes: routing.routes,
      query: interpretation.interpretedText,
    })) || '';
    const resume = await resolveWorkflowResume(interpretation.interpretedText, liveness, { repoRoot: context.repoRoot });
    const resumeContext = resume.context;
    let livenessContext = '';
    if (liveness) {
      const descriptor = workflowDescriptor(routing);
      const turn = await beginWorkflowLivenessTurn({
        prompt: interpretation.interpretedText,
        signal: classifyWorkflowLivenessSignal(interpretation.interpretedText),
        planId: descriptor.planId,
        routeIds: descriptor.routeIds,
        criterionIds: descriptor.criterionIds,
        stopPolicy: 'outcome-advisory',
        ...resume.turn,
      }, liveness);
      livenessContext = turn.state?.status === 'active' ? ADVISORY_TURN_CONTEXT : '';
    }
    const advisory = formatRoutingAdvisory(routing.receipt);
    const leafCards = formatLeafCardAdvisory(routing.leafCards);
    const hasSignal = routing.routes.length > 0
      || routing.receipt.recovery.suggestedRoutes.length > 0
      || Boolean(leafCards)
      || ['executable', 'read_only'].includes(routing.receipt.promptIntent?.outcomeMode?.mode);
    if (!hasSignal && !livenessContext && !portfolioContext && !resumeContext) {
      emitEmpty();
      return;
    }
    const lines = routing.routes.map((route) => `- ${formatRouteInstruction(route)}`);
    emitContext(event, [
      interpretation.changed ? `Speech interpretation: ${JSON.stringify(interpretation.matches)}` : '',
      hasSignal && lines.length > 0 ? `devrules prompt routes matched:\n${lines.join('\n')}` : '',
      hasSignal ? formatRoutingReceipt(routing.receipt) : '',
      hasSignal ? advisory : '',
      leafCards,
      recallContext,
      resumeContext,
      livenessContext,
      portfolioContext,
    ].filter(Boolean).join('\n'));
    return;
  }

  if (event === 'PostToolUse') {
    const paths = editedPaths(input, cwd, context.repoRoot, context.rulesDir);
    const routing = routeFractalContext(context.rulesDir, {
      relPaths: paths,
      prefix: context.prefix,
      maxRoutes: MAX_FILE_ROUTES,
      recoveryMode: 'on-anomaly',
    });
    // An edit that matched no file route carries no new instruction; an
    // unresolved advisory after every write is noise, not guidance.
    const fresh = freshFileRoutes(String(input.session_id || input.sessionId || ''), routing.routes);
    if (fresh.length === 0) {
      emitEmpty();
      return;
    }
    const lines = fresh.map((route) => `- ${formatRouteInstruction(route)}; via=${route.hit}`);
    emitContext(event, [
      `devrules file routes matched:\n${lines.join('\n')}`,
      formatRoutingReceipt(routing.receipt),
    ].join('\n'));
    return;
  }

  if (event === 'Stop') {
    if (sessionKey) {
      await reclaimReleasedTaskArtifacts({ taskId: sessionKey, rulesDir: context.rulesDir });
    }
    if (ledgerRoot && sessionKey) {
      await ledger(() => updateDirectiveLedgerFile(ledgerRoot, sessionKey,
        (current) => settleDirectives(current, { reply: visibleAssistantText(input) })));
    }
    const liveness = workflowOptions(context, input);
    // Claude Code Stop feedback continues the same conversation without a new
    // UserPromptSubmit event; the advisory decision consumes its ticket itself
    // and returns only a plain-language nudge.
    const decision = liveness
      ? await decideAdvisoryWorkflowStop({ assistantText: visibleAssistantText(input) }, liveness)
      : null;
    if (decision?.state === 'CONTINUE' && decision.followupMessage) {
      emitContext(event, decision.followupMessage);
      return;
    }
    experienceSafely(() => experienceStop({
      host: HOST_ID,
      sessionKey,
      repoRoot: context.repoRoot,
      rulesDir: context.rulesDir,
      transcriptPath: typeof input.transcript_path === 'string' ? input.transcript_path : '',
      assistantText: typeof input.last_assistant_message === 'string' ? input.last_assistant_message : '',
      stopHookActive: input.stop_hook_active === true,
    }));
    emitEmpty();
    return;
  }

  emitEmpty();
}

main().catch(() => emitEmpty());
