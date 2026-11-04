import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { admitWorkflowWait, workflowWaitInstructions, workflowWaitReceiptFromText } from './workflow-wait-admission.mjs';
export { workflowWaitReceiptFromText } from './workflow-wait-admission.mjs';

import {
  ACTIVE_STATUS,
  AUTOMATIC_MARKER,
  WORKFLOW_LIVENESS_SCHEMA_VERSION,
  WORKFLOW_NO_PROGRESS_LIMIT,
  assertState,
  classifyWorkflowLivenessSignal,
  evidenceRefs,
  isStatusOrContinuePrompt,
  instant,
  isAutomaticWorkflowContinuation,
  safeId,
  safeIds,
  safeSessionKey,
  sha,
  validState,
  validHostActionCheckpoint,
  workflowCompletionReceiptFromText,
  workflowProgressReceiptFromText,
} from './workflow-liveness-contract.mjs';

export {
  WORKFLOW_LIVENESS_SCHEMA_VERSION,
  WORKFLOW_NO_PROGRESS_LIMIT,
  classifyWorkflowLivenessSignal,
  isStatusOrContinuePrompt,
  isAutomaticWorkflowContinuation,
  workflowProgressReceiptFromText,
  workflowCompletionReceiptFromText,
} from './workflow-liveness-contract.mjs';

function dataRoot(options = {}) {
  return path.resolve(options.dataRoot || path.join(
    options.homeDir || os.homedir(),
    '.local',
    'share',
    'devrules',
    'workflow-liveness-v2',
  ));
}

async function lstat(target) {
  try {
    return await fs.lstat(target);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

async function ensurePrivateDirectory(target) {
  const before = await lstat(target);
  if (before?.isSymbolicLink()) throw new Error('workflow liveness data root may not be a symbolic link');
  if (before && !before.isDirectory()) throw new Error('workflow liveness data root must be a directory');
  await fs.mkdir(target, { recursive: true, mode: 0o700 });
  const after = await lstat(target);
  if (!after?.isDirectory() || after.isSymbolicLink()) {
    throw new Error('workflow liveness data root is not a safe directory');
  }
  if (process.platform !== 'win32') await fs.chmod(target, 0o700);
}

function stateFile(options = {}) {
  const repo = path.resolve(String(options.repo || ''));
  if (!options.repo || repo === path.parse(repo).root) throw new Error('workflow liveness requires a bounded repository root');
  const repoRef = `repo-${sha(repo).slice(0, 20)}`;
  // A CLI outside the host event only knows the opaque session reference.
  const ref = options.sessionRef !== undefined ? String(options.sessionRef) : safeSessionKey(options.sessionKey);
  if (!/^[a-f0-9]{24}$/.test(ref)) throw new Error('workflow liveness session reference is invalid');
  return path.join(dataRoot(options), repoRef, `${ref}.json`);
}

async function readState(file) {
  const state = await lstat(file);
  if (!state) return null;
  if (!state.isFile() || state.isSymbolicLink()) throw new Error('workflow liveness state must be a regular file');
  if (state.size > 1024 * 1024) throw new Error('workflow liveness state exceeds the bounded size limit');
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

async function writeState(file, value) {
  const directory = path.dirname(file);
  await ensurePrivateDirectory(dataRoot({ dataRoot: path.dirname(directory) }));
  await ensurePrivateDirectory(directory);
  const current = await lstat(file);
  if (current?.isSymbolicLink()) throw new Error('workflow liveness state may not be a symbolic link');
  const temp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  await fs.rename(temp, file);
  if (process.platform !== 'win32') await fs.chmod(file, 0o600);
}

// Host adapters serialize an entire event, including ticket consumption, through
// this existing store. A leftover lock fails closed; never steal an active lock.
export async function withWorkflowLivenessLock(options, operation) {
  const file = stateFile(options);
  await ensurePrivateDirectory(dataRoot(options));
  await ensurePrivateDirectory(path.dirname(file));
  let descriptor;
  const deadline = Date.now() + 1500;
  while (!descriptor) {
    try { descriptor = await fs.open(`${file}.lock`, 'wx', 0o600); }
    catch (error) {
      if (error.code !== 'EEXIST' || Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  try { return await operation(); }
  finally { await descriptor.close(); await fs.unlink(`${file}.lock`); }
}

// Private receipt channel. Codex Desktop and Pi render HTML comments and Stop
// feedback to the user, so protocol receipts never travel in a visible reply.
// The Agent records one with `devrules workflow receipt`; the next Stop of the
// same session and generation consumes it. The sidecar is not a `.json` file,
// so wait listings never read it.
const RECEIPT_TAG = /^\s*<(devrules-progress|devrules-workflow-complete|devrules-workflow-wait|devrules-plan-source)\b[^<>]{0,4000}\/>\s*$/u;
const MAX_PENDING_RECEIPTS = 16;
function receiptFile(options) { return `${stateFile(options).slice(0, -'.json'.length)}.receipts`; }

async function readReceipts(file) {
  const info = await lstat(file);
  if (!info) return [];
  if (!info.isFile() || info.isSymbolicLink() || info.size > 128 * 1024) throw new Error('workflow receipt sidecar is unsafe');
  const value = JSON.parse(await fs.readFile(file, 'utf8'));
  return Array.isArray(value) ? value : [];
}

export async function recordWorkflowReceipt(input = {}, options = {}) {
  const text = String(input.text || '');
  const kind = text.match(RECEIPT_TAG)?.[1];
  if (!kind) throw new Error('a workflow receipt must be exactly one devrules-progress, devrules-workflow-complete, devrules-workflow-wait or devrules-plan-source tag');
  const current = await currentWorkflowLiveness(options);
  if (current.state?.status !== ACTIVE_STATUS) throw new Error('no active workflow contract exists for this session');
  const file = receiptFile(options);
  const pending = (await readReceipts(file)).filter((entry) => entry.generation === current.state.userGeneration);
  const next = [...pending, { generation: current.state.userGeneration, kind, text: text.trim(), at: instant(options.now).toISOString() }]
    .slice(-MAX_PENDING_RECEIPTS);
  await writeState(file, next);
  return { status: 'recorded', kind, generation: current.state.userGeneration, pending: next.length };
}

// Consumed once by the Stop decision; receipts of an older generation are dropped.
export async function takeWorkflowReceipts(options = {}) {
  const file = receiptFile(options);
  let entries;
  try { entries = await readReceipts(file); } catch { entries = []; }
  if (!entries.length) return '';
  await fs.unlink(file).catch(() => {});
  const current = await currentWorkflowLiveness(options);
  const generation = current.state?.userGeneration;
  return entries.filter((entry) => entry && entry.generation === generation && RECEIPT_TAG.test(String(entry.text || '')))
    .map((entry) => entry.text).join('\n');
}

// Only opaque host event identities belong here, never prompts or transcripts.
export async function bindWorkflowLivenessHost(input, options) {
  const current = await currentWorkflowLiveness(options);
  if (!current.state) return;
  const next = { ...current.state };
  for (const key of ['hostTurnRef', 'hostStopRef', 'hostUserMessageRef']) {
    if (input[key] === undefined) continue;
    if (input[key] !== '' && !/^sha256:[a-f0-9]{64}$/.test(input[key])) {
      throw new Error('workflow host binding requires an opaque digest');
    }
    next[key] = input[key];
  }
  if (input.hostActionCheckpoint !== undefined) {
    if (!validHostActionCheckpoint(input.hostActionCheckpoint)) throw new Error('invalid host action checkpoint');
    next.hostActionCheckpoint = input.hostActionCheckpoint;
  }
  await writeState(stateFile(options), next);
}

// Codex source pointers are an overlay on the project-owned plan, not a second DAG.
export async function bindWorkflowLivenessPlan(input, options) {
  const current = await currentWorkflowLiveness(options);
  if (!current.state) return;
  const plan = input.plan;
  if (plan && (!['authorityRef', 'planRef', 'progressRef'].every((key) => typeof plan[key] === 'string' && plan[key].length < 300)
    || !['authorityDigest', 'planDigest'].every((key) => /^sha256:[a-f0-9]{64}$/.test(plan[key]))
    || !Array.isArray(plan.creditedItemRefs) || plan.creditedItemRefs.length > 4096
    || plan.creditedItemRefs.some((ref) => !/^sha256:[a-f0-9]{64}$/.test(ref))
    || !Number.isSafeInteger(plan.progressCheckpoint) || plan.progressCheckpoint < 0)) throw new Error('invalid canonical plan binding');
  await writeState(stateFile(options), { ...current.state,
    ...(input.crossPhase === undefined ? {} : { crossPhase: input.crossPhase === true }),
    ...(plan === undefined ? {} : { codexPlan: plan }) });
}

export async function currentWorkflowLiveness(options = {}) {
  const file = stateFile(options);
  const state = await readState(file);
  return state ? { status: assertState(state).status, state } : { status: 'none', state: null };
}

export function workflowResumeContext(repoRoot) {
  return `Continue request. Recorded progress for this repository is available from \`devrules lifecycle overview --repo ${repoRoot} --json\` and the project's Active Snapshot; accepted phases stay accepted, and a recorded wait stays open until its resume condition is met.`;
}

// A bare status/continue request resumes an unfinished contract instead of
// replacing it and points the session at recorded project progress. Every
// host adapter shares this decision so "continue" means the same thing on
// Claude Code, Cursor and Pi.
export async function resolveWorkflowResume(prompt, options, { repoRoot = '' } = {}) {
  if (!isStatusOrContinuePrompt(prompt)) return { requested: false, unfinished: false, turn: {}, context: '' };
  const current = options ? await currentWorkflowLiveness(options).catch(() => null) : null;
  const unfinished = Boolean(current?.state && current.state.status !== 'completed'
    && (current.state.remainingCriterionIds || []).length > 0);
  return {
    requested: true,
    unfinished,
    turn: unfinished ? {
      signal: { eligible: true, automatic: false, reason: 'explicit-resume' },
      retainUnfinished: true,
      resumeUnfinished: true,
      preserveRequestDigest: true,
    } : {},
    context: repoRoot ? workflowResumeContext(repoRoot) : '',
  };
}

async function supersede(previous, status, reasonId, file, now) {
  if (!previous || previous.status !== ACTIVE_STATUS) return previous;
  const next = {
    ...previous,
    status,
    activeTicket: null,
    lastDecision: { state: status, reasonId, at: now },
    updatedAt: now,
  };
  await writeState(file, next);
  return next;
}

const WAIT_STATUSES = new Set(['awaiting-user', 'awaiting-external']);

// Waits admitted in any session for this repository, as content-free
// identifiers, so a new session or the lifecycle overview can see what the
// project is waiting for. Read-only; malformed or unsafe files are skipped.
export async function listWorkflowLivenessWaits(options = {}) {
  const repo = path.resolve(String(options.repo || ''));
  if (!options.repo || repo === path.parse(repo).root) return [];
  const directory = path.join(dataRoot(options), `repo-${sha(repo).slice(0, 20)}`);
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const waits = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    let state;
    try {
      state = assertState(await readState(path.join(directory, entry.name)));
    } catch {
      continue;
    }
    if (!WAIT_STATUSES.has(state.status) || !state.waitEvidence) continue;
    const wait = state.waitEvidence;
    waits.push({
      status: state.status,
      host: state.host,
      sessionRef: state.sessionRef,
      reasonId: wait.reasonId,
      authorityClass: wait.authorityClass,
      resumeId: wait.resumeId,
      ownerId: wait.ownerId,
      criterionId: wait.criterionId,
      since: state.updatedAt,
    });
  }
  return waits.sort((left, right) => String(right.since).localeCompare(String(left.since)));
}

export async function beginWorkflowLivenessTurn(input = {}, options = {}) {
  const file = stateFile(options);
  const previousRaw = await readState(file);
  const previous = previousRaw ? assertState(previousRaw) : null;
  const prompt = String(input.prompt || '');
  const automatic = prompt.match(AUTOMATIC_MARKER);
  const now = instant(options.now).toISOString();

  if (automatic) {
    if (!previous || previous.status !== ACTIVE_STATUS) {
      return { status: 'stale-continuation', state: previous, context: '' };
    }
    const [, sessionRef, generation, ticketId] = automatic;
    const ticket = previous.activeTicket;
    const accepted = sessionRef === previous.sessionRef
      && Number(generation) === previous.userGeneration
      && ticket?.id === ticketId
      && ticket.consumedAt === ''
      && Date.parse(ticket.expiresAt) >= Date.parse(now);
    if (!accepted) return { status: 'stale-continuation', state: previous, context: '' };
    const next = { ...previous, activeTicket: { ...ticket, consumedAt: now }, updatedAt: now };
    await writeState(file, next);
    return { status: 'continued', state: next, context: formatWorkflowLivenessContext(next) };
  }

  if (input.nativeGoalActive === true) {
    const state = await supersede(previous, 'superseded-native-goal', 'native-goal-precedence', file, now);
    return { status: 'delegated-native-goal', state, context: '' };
  }

  const signal = input.signal || classifyWorkflowLivenessSignal(prompt);
  if (signal.eligible !== true) {
    const state = await supersede(previous, 'superseded-user-message', signal.reason || 'direct-user-preemption', file, now);
    return { status: state === previous ? 'not-activated' : 'superseded', state, context: '' };
  }

  // A status question or explicit resume changes the alignment generation,
  // not the unfinished contract or its causal retry budget.
  if (input.retainUnfinished === true && previous
    && (previous.status === ACTIVE_STATUS || (input.resumeUnfinished === true && previous.status !== 'completed'))) {
    // An explicit user resume of a stopped contract opens one fresh bounded
    // no-progress window; the continuation count and evidence history remain.
    const freshWindow = input.resumeUnfinished === true && previous.status !== ACTIVE_STATUS;
    const next = { ...previous, status: ACTIVE_STATUS, userGeneration: previous.userGeneration + 1,
      ...(freshWindow ? { progress: { ...previous.progress, noProgressTurns: 0 } } : {}),
      requestDigest: input.preserveRequestDigest === true ? previous.requestDigest : `sha256:${sha(prompt)}`,
      activeTicket: null, hostActionCheckpoint: null, updatedAt: now,
      ...(input.reopenCriteria === true ? { remainingCriterionIds: [...previous.criterionIds],
        progress: { ...previous.progress, fingerprint: '', lastDecisionFingerprint: '', evidenceRefs: [] } } : {}),
      lastDecision: { state: 'active', reasonId: 'user-realigned-existing-contract', at: now } };
    await writeState(file, next);
    return { status: 'realigned', state: next, context: formatWorkflowLivenessContext(next) };
  }

  const criterionIds = safeIds(input.criterionIds?.length
    ? input.criterionIds
    : ['requested-outcome', 'current-implementation', 'verification'], 'criterion id');
  const routeIds = safeIds(input.routeIds || [], 'route id');
  const generation = (previous?.userGeneration || 0) + 1;
  const next = {
    schemaVersion: WORKFLOW_LIVENESS_SCHEMA_VERSION,
    recordType: 'devrules-workflow-liveness',
    sessionRef: safeSessionKey(options.sessionKey),
    host: safeId(options.host || 'generic', 'host id'),
    userGeneration: generation,
    status: ACTIVE_STATUS,
    stopPolicy: input.stopPolicy || 'strict',
    requestDigest: `sha256:${sha(prompt)}`,
    planId: input.planId ? safeId(input.planId, 'plan id') : 'unbound-plan',
    phaseId: safeId(input.phaseId || 'activation', 'phase id'),
    nextActionId: safeId(input.nextActionId || 'execute-next-bounded-tranche', 'next action id'),
    criterionIds,
    remainingCriterionIds: [...criterionIds],
    routeIds,
    progress: {
      fingerprint: '',
      lastDecisionFingerprint: '',
      noProgressTurns: 0,
      continuationCount: 0,
      evidenceRefs: [],
    },
    activeTicket: null,
    lastDecision: { state: 'active', reasonId: signal.reason || 'explicit-terminal-executable-workflow', at: now },
    createdAt: now,
    updatedAt: now,
  };
  await writeState(file, next);
  return { status: previous ? 'replaced' : 'activated', state: next, context: formatWorkflowLivenessContext(next) };
}

// An ordinary task does not have machine-verifiable acceptance receipts. Stop
// observing it after a final that does not itself declare the outcome open;
// this records no completion claim and cannot schedule future work.
export async function releaseUnverifiedWorkflowStop(options = {}) {
  const current = await currentWorkflowLiveness(options);
  if (!current.state || current.state.status !== ACTIVE_STATUS
    || current.state.stopPolicy !== 'outcome-advisory') return current.state;
  const now = instant(options.now).toISOString();
  const next = { ...current.state, status: 'released-unverified', activeTicket: null,
    lastDecision: { state: 'released-unverified', reasonId: 'ordinary-outcome-not-hook-verified', at: now }, updatedAt: now };
  await writeState(stateFile(options), next);
  return next;
}

export async function observeWorkflowLivenessProgress(receipt, options = {}) {
  if (!receipt) return { status: 'ignored', state: null };
  const current = await currentWorkflowLiveness(options);
  if (!current.state || current.state.status !== ACTIVE_STATUS) return { status: 'none', state: current.state };
  const remaining = safeIds(receipt.remainingCriterionIds, 'remaining criterion id');
  if (remaining.some((item) => !current.state.criterionIds.includes(item))) {
    throw new Error('workflow progress may not invent acceptance criteria');
  }
  const evidence = evidenceRefs(receipt.evidenceRefs);
  const phaseId = safeId(receipt.phaseId, 'phase id');
  const nextActionId = safeId(receipt.nextActionId, 'next action id');
  // Plan wording and reordered receipts are not new acceptance evidence.
  const fingerprint = options.progressFingerprint === undefined
    ? `sha256:${sha({ remaining: [...remaining].sort(), evidence: [...evidence].sort() })}`
    : options.progressFingerprint;
  if (fingerprint !== '' && !/^sha256:[a-f0-9]{64}$/.test(fingerprint)) throw new Error('invalid progress fingerprint');
  const changed = fingerprint !== current.state.progress.fingerprint;
  const now = instant(options.now).toISOString();
  const next = {
    ...current.state,
    phaseId,
    nextActionId,
    remainingCriterionIds: remaining,
    progress: {
      ...current.state.progress,
      fingerprint,
      evidenceRefs: [...new Set([...current.state.progress.evidenceRefs, ...evidence])].slice(-32),
    },
    updatedAt: now,
  };
  await writeState(stateFile(options), next);
  return { status: changed ? 'advanced' : 'unchanged', state: next, fingerprint };
}

function continuationMessage(state, ticket, reasonId) {
  // Multi-task sessions: a bare "continue" lets the model resume a stale task
  // from conversation-history residue. Anchor generation/phase explicitly and
  // authorize the model to yield when the context has moved on. NOTE: private
  // state must not retain raw prompt text (privacy invariant), so anchoring is
  // done via structural ids only.
  return [
    `Continuation anchor: generation=${state.userGeneration} ticket=${ticket.id} plan=${state.planId} phase=${state.phaseId} next=${state.nextActionId}. If the conversation has clearly moved on to a different task since this workflow started, do NOT silently resume it: state in one line that this continuation no longer matches the current task, then answer the user's latest message instead.`,
    'The requested outcome is still open. Continue the current task now, using the next authorized safe action; do not ask the user to type continue or create a scheduler.',
    ...(state.progress.noProgressTurns >= WORKFLOW_NO_PROGRESS_LIMIT ? [
      'Repeated unchanged attempts require diagnosis and a different next action. Repair the task-owned cause, use a supported reversible alternative, or execute another unmet requirement. Do not repeat the same command, plan, or status; counters alone are not a task blocker. Admit an evidenced wait only after independent safe work is exhausted.',
    ] : []),
    ...(['wait-evidence-missing', 'independent-work-remains'].includes(reasonId) ? [
      'The wait was not admitted. Keep the original protected operation paused; do not retry it. Perform bounded read-only diagnosis of the missing boundary evidence, or complete unaffected authorized work, then re-evaluate the wait. If diagnosis proves the obstacle is an authorized task-owned repair without a protected action, repair it and rerun the parent check.',
    ] : []),
    'End the turn only when the whole requested outcome is verified or an evidenced external or protected wait remains after unaffected work. Record a completion or wait receipt with the devrules workflow receipt command from the session context, never in the reply.',
    `<!-- <devrules-continuation session="${state.sessionRef}" generation="${state.userGeneration}" ticket="${ticket.id}" /> -->`,
  ].join('\n');
}

export async function decideWorkflowLivenessStop(input = {}, options = {}) {
  const current = await currentWorkflowLiveness(options);
  const state = current.state;
  if (!state) return { state: 'NO_WORKFLOW', allowStop: true, followupMessage: '' };
  if (input.nativeGoalActive === true) {
    const file = stateFile(options);
    const now = instant(options.now).toISOString();
    const next = await supersede(state, 'superseded-native-goal', 'native-goal-precedence', file, now);
    return { state: 'NATIVE_GOAL_PRECEDENCE', allowStop: true, followupMessage: '', session: next };
  }
  if (state.status !== ACTIVE_STATUS) {
    return { state: state.status.toUpperCase().replaceAll('-', '_'), allowStop: true, followupMessage: '', session: state };
  }

  const text = String(input.assistantText || '');
  const wait = input.waitReceipt || workflowWaitReceiptFromText(text);
  const waitRequested = Boolean(wait) || /<devrules-workflow-wait\b/i.test(text);
  const waitAdmission = admitWorkflowWait(wait, state);
  const nowValue = instant(options.now);
  const now = nowValue.toISOString();
  const file = stateFile(options);
  if (waitAdmission.admitted) {
    const status = wait.kind === 'user' ? 'awaiting-user' : 'awaiting-external';
    const next = {
      ...state,
      status,
      activeTicket: null,
      waitEvidence: wait,
      lastDecision: { state: status, reasonId: safeId(wait.reasonId, 'wait reason id'), at: now },
      updatedAt: now,
    };
    await writeState(file, next);
    return { state: status.toUpperCase().replaceAll('-', '_'), allowStop: true, followupMessage: '', session: next };
  }

  const completion = input.completionReceipt || workflowCompletionReceiptFromText(text);
  const gate = input.workflowGate || null;
  const gatePassed = gate && ['pass', 'pass-instrumented'].includes(gate.status) && gate.blocked !== true;
  if (!waitRequested && (gatePassed || completion) && state.remainingCriterionIds.length === 0) {
    const completedEvidence = completion ? evidenceRefs(completion.evidenceRefs) : [];
    const next = {
      ...state,
      status: 'completed',
      activeTicket: null,
      progress: {
        ...state.progress,
        evidenceRefs: [...new Set([...state.progress.evidenceRefs, ...completedEvidence])].slice(-32),
      },
      lastDecision: { state: 'completed', reasonId: gatePassed ? 'workflow-gate-pass' : 'completion-receipt', at: now },
      updatedAt: now,
    };
    await writeState(file, next);
    return { state: 'COMPLETE', allowStop: true, followupMessage: '', session: next };
  }

  if (state.activeTicket?.consumedAt === ''
    && Date.parse(state.activeTicket.expiresAt) >= nowValue.getTime()) {
    // A pending ticket re-prompts after every settled turn. Advance the
    // no-progress fuse here too, otherwise a dead observation channel
    // (hook failure, stale in-memory code) re-delivers the same ticket
    // forever without ever reaching the fuse below.
    const redeliveryAdvanced = Boolean(state.progress.fingerprint)
      && state.progress.fingerprint !== state.progress.lastDecisionFingerprint;
    const redeliveryNoProgressTurns = redeliveryAdvanced ? 0 : state.progress.noProgressTurns + 1;
    const redelivered = {
      ...state,
      progress: { ...state.progress, noProgressTurns: redeliveryNoProgressTurns },
      updatedAt: now,
    };
    await writeState(file, redelivered);
    return {
      state: 'CONTINUE',
      allowStop: false,
      followupMessage: continuationMessage(
        redelivered,
        state.activeTicket,
        waitRequested ? waitAdmission.reasonId : state.pendingWaitReasonId || state.lastDecision?.reasonId || 'completion-evidence-missing',
      ),
      ticket: state.activeTicket,
      session: redelivered,
    };
  }

  const continuationCount = state.progress.continuationCount + 1;
  const advanced = Boolean(state.progress.fingerprint)
    && state.progress.fingerprint !== state.progress.lastDecisionFingerprint;
  const noProgressTurns = advanced ? 0 : state.progress.noProgressTurns + 1;
  const reasonId = safeId(waitRequested ? waitAdmission.reasonId : state.pendingWaitReasonId || gate?.reasonId || (completion ? 'criteria-remain' : 'completion-evidence-missing'), 'continuation reason id');
  const ticket = {
    id: `ticket-${sha({ sessionRef: state.sessionRef, generation: state.userGeneration, continuationCount, now }).slice(0, 24)}`,
    generation: state.userGeneration,
    sequence: continuationCount,
    createdAt: now,
    expiresAt: new Date(nowValue.getTime() + 30 * 60 * 1000).toISOString(),
    consumedAt: '',
  };
  const next = {
    ...state,
    activeTicket: ticket,
    ...(waitRequested ? { pendingWaitReasonId: waitAdmission.reasonId } : {}),
    progress: {
      ...state.progress,
      lastDecisionFingerprint: state.progress.fingerprint,
      continuationCount,
      noProgressTurns,
    },
    lastDecision: { state: 'continue', reasonId, at: now },
    updatedAt: now,
  };
  await writeState(file, next);
  return {
    state: 'CONTINUE',
    allowStop: false,
    followupMessage: continuationMessage(next, ticket, reasonId),
    ticket,
    session: next,
  };
}

// The one private way to hand a protocol receipt to the Stop decision.
export function workflowReceiptCommand(state, repo, tag = '<devrules-... />') {
  return `devrules workflow receipt --repo ${JSON.stringify(String(repo || '.'))} --session ${state.sessionRef} --text '${tag}' --apply`;
}

export function formatWorkflowLivenessContext(state, { repo } = {}) {
  if (!state || state.status !== ACTIVE_STATUS) return '';
  return [
    `<devrules-workflow-liveness session="${state.sessionRef}" generation="${state.userGeneration}" status="active">`,
    `request-digest=${state.requestDigest}`,
    `plan-id=${state.planId}`,
    `phase-id=${state.phaseId}`,
    `open-criterion-ids=${state.remainingCriterionIds.join(',') || '-'}`,
    `next-action-id=${state.nextActionId}`,
    `continuations=${state.progress.continuationCount}`,
    `no-progress=${state.progress.noProgressTurns}/${WORKFLOW_NO_PROGRESS_LIMIT}`,
    '</devrules-workflow-liveness>',
    `Receipts are private: the user sees every reply, HTML comments and hook feedback. Never write a devrules tag or an HTML comment in a reply. Record each receipt with one shell call: ${workflowReceiptCommand(state, repo)}`,
    workflowWaitInstructions(state, { repo }),
  ].join(' ');
}

// Quiet advisory continuation shared by hosts whose replies are user-visible.
// The Agent never emits protocol receipts in replies; the hook releases a final
// except one that itself leaves requested work open. The model owns semantic
// situation judgment; the prompt requires action, not an acknowledgement.
// Ticket bookkeeping stays inside the store.
export const ADVISORY_TURN_CONTEXT = [
  'The current request asks for an executable result. Keep working while a safe in-scope action remains; compare completion with the original requested outcome. Repair task-owned blockers, verify the repair, and execute the next authorized step.',
  'Replies do not need progress markers or protocol tags; only an actual user decision or external condition is a reason to stop early.',
].join(' ');

const LEGACY_ADVISORY_CONTINUATION_MESSAGE = 'The previous answer says the requested result is not finished. Continue with the next safe in-scope step now, or state the specific user decision or external condition that blocks it.';
const LEGACY_DISPATCH_CONTINUATION_MESSAGE = [
  'Recheck the latest direct user request and the previous answer, then take the next safe in-scope action now. This reminder adds no scope or authority. Do not end with an acknowledgement, a restated plan, or a request to type continue.',
  'Judge why the work stopped and act on that situation:',
  '- Next step or generic permission to continue: if a continue reply would add no decision, evidence, access or authority, execute the step now.',
  '- Several options: compare them against the user\'s outcome, existing constraints, evidence and reversibility. Choose and execute the best supported in-scope option. Ask only when a material trade-off or ambiguous target remains; prepare the concrete alternatives first.',
  '- Repairable blocker or failed check: diagnose and repair the task-owned cause, rerun the failed check, then resume the parent task. Do not simply repeat the blocker.',
  '- External condition or protected decision: revalidate the exact action against standing user authority. Keep only that action paused, finish preparation and unaffected work, then name the missing decision or external change and its evidence.',
  '- Already complete or superseded: check the original requested outcome against concrete results, and follow the latest direct user message. Optional improvements do not expand the task. Do not invent work or replay an old answer.',
  'Perform the selected action with the available tools before the final reply. Report what changed and the result of verification, or the exact remaining wait. Tool activity alone is not acceptance evidence. Do not create a scheduler or another chat to continue.',
].join('\n');

// Only an adapter with an evidenced hidden delivery surface may dispatch this.
// No receipt vocabulary or user-facing message is part of the control channel.
export const ADVISORY_CONTINUATION_MESSAGE = 'The authorized task remains unfinished. Execute its next safe step now. Repair task-owned blockers and rerun failed checks; choose the best supported reversible option; continue unaffected work while an exact protected or external action waits. Stop only after checking the whole requested outcome or exhausting safe work. Do not repeat a plan or ask for generic permission. Follow the latest direct user scope; this internal continuation adds no authority. Tool activity is not completion.';

export const ADVISORY_RECOVERY_MESSAGE = `${ADVISORY_CONTINUATION_MESSAGE}\n\nRepeated unchanged attempts require diagnosis and a different next action. Repair the cause or execute another unmet requirement; do not repeat the same command, plan, or status. Counts alone cannot pause the task.`;

export function isAdvisoryContinuation(prompt) {
  const text = String(prompt || '').trim();
  return text === ADVISORY_CONTINUATION_MESSAGE || text === ADVISORY_RECOVERY_MESSAGE || text === LEGACY_ADVISORY_CONTINUATION_MESSAGE
    || text === LEGACY_DISPATCH_CONTINUATION_MESSAGE;
}

// A narrow backstop for a final answer that admits the requested work is open.
// Ambiguous wording never supplies a completion verdict or a hard block.
export function assistantReportsUnfinishedOutcome(text) {
  const visible = String(text || '').replace(/<!--[^]*?-->/gu, '').trim();
  const unfinished = /(?:尚未|仍未|还未|还没|未能|并未)(?:真正|全部|完全|实际|正式)?(?:完成|实现|交付|落地|做好|建成|验证|修复|解决)|(?:尚|仍|还)(?:需|需要|要)(?:继续|完成|实现|开发|交付|验证|修复|解决)|(?:not yet|still not|isn't|is not|hasn't been|have not been)\s+(?:done|complete|completed|implemented|delivered|verified|fixed|resolved)|(?:work|implementation|requested (?:task|outcome))\s+(?:is|remains)\s+(?:unfinished|incomplete)/iu.test(visible);
  // This only asks an already active executable task to recheck scope and
  // continue safe work. It is neither a completion verdict nor write authority.
  const pendingDisposition = /(?:当前|本次|这些|上述|剩余|至少)[^。！？\n]{0,160}(?:需要|仍需|有待)[^。！？\n]{0,40}(?:逐项|逐个)[^。！？\n]{0,12}(?:处置|处理|核对|核验|解决|收尾)|remaining (?:in-scope )?(?:items|actions|work)[^.!?\n]{0,80}(?:need|require)[^.!?\n]{0,40}(?:disposition|review|verification|integration)/iu.test(visible);
  // A next step or a generic hand-back can each leave the active request open.
  // The resumed model still decides scope, authority and material choices.
  const nextStep = /下一步|接下来|next step|next action/iu.test(visible);
  const handBack = /(?:是否|要不要|需要我|要我|你想|您想)[^。！？\n]{0,60}(?:继续|执行|开始|实施)|(?:如果|如)(?:你|您)[^。！？\n]{0,24}(?:愿意|同意|确认|需要)[^。！？\n]{0,80}(?:继续|执行|开始)|(?:shall|should|would you like|do you want)[^.!?\n]{0,70}(?:continue|proceed|implement|start)|(?:which|choose|select)[^.!?\n]{0,40}(?:option|approach)|(?:请选择|选哪个|选择哪)[^。！？\n]{0,40}(?:方案|路线|选项)?/iu.test(visible);
  const complete = /(?:请求|本次|任务|工作|修复)[^。！？\n]{0,16}(?:已|已经)(?:全部|完全)?完成|(?:requested (?:work|task|outcome)|task|work)\s+(?:is|has been)\s+(?:complete|completed|done)/iu.test(visible);
  const optional = /可选|额外改进|进一步优化|后续可考虑|optional|if (?:you )?(?:want|wish|desired)|future improvement/iu.test(visible);
  return unfinished || pendingDisposition || ((nextStep || handBack) && !complete && !optional);
}

export async function decideAdvisoryWorkflowStop(input = {}, options = {}) {
  const current = await currentWorkflowLiveness(options);
  if (!current.state || current.state.status !== ACTIVE_STATUS) {
    return { state: 'NO_WORKFLOW', allowStop: true, followupMessage: '' };
  }
  if (current.state.stopPolicy !== 'outcome-advisory') return decideWorkflowLivenessStop(input, options);
  if (input.nativeGoalActive === true) return decideWorkflowLivenessStop(input, options);
  const unfinished = typeof input.reportsUnfinished === 'boolean'
    ? input.reportsUnfinished : assistantReportsUnfinishedOutcome(input.assistantText);
  // A visible Stop reason must not be used as a substitute for hidden native
  // continuation. Missing bookkeeping alone never launches a model request.
  if (options.hiddenContinuation !== true || (!unfinished && input.noAction !== true)) {
    await releaseUnverifiedWorkflowStop(options);
    return { state: 'RELEASED_UNVERIFIED', allowStop: true, followupMessage: '' };
  }
  const decision = await decideWorkflowLivenessStop(input, options);
  if (decision.state !== 'CONTINUE') return decision;
  const consumed = await beginWorkflowLivenessTurn({ prompt: decision.followupMessage }, options);
  if (consumed.status !== 'continued') return { state: 'STALE_CONTINUATION', allowStop: true, followupMessage: '' };
  return { ...decision, followupMessage: decision.session?.progress.noProgressTurns >= WORKFLOW_NO_PROGRESS_LIMIT
    ? ADVISORY_RECOVERY_MESSAGE : ADVISORY_CONTINUATION_MESSAGE };
}
