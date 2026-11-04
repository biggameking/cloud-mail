import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const MAX_PROMPT_LENGTH = 128 * 1024;
const MAX_SOURCE_THREAD_ID_LENGTH = 256;
const MAX_INPUT_LENGTH = 32 * 1024;
const MAX_COMPACT_PAYLOAD_LENGTH = 12 * 1024;
const MAX_SESSION_REF_LENGTH = 180;
const DELEGATION_STATE_SCHEMA_VERSION = 1;

const ENVELOPE_RE = /<codex_delegation\b([^>]*)>([\s\S]*?)<\/codex_delegation>/gi;
const FIELD_RE = (name) => new RegExp(`<${name}>\\s*([\\s\\S]*?)\\s*<\\/${name}>`, 'gi');
const SOURCE_THREAD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;
const AUTHORIZATION_RE = /(?:明确授权|明确允许|用户已授权|explicitly\s+authori[sz]ed|user\s+(?:has\s+been\s+)?authori[sz]ed|authori[sz]ation\s+is\s+explicit)/i;
const CREATE_TASK_RE = /(?:创建|新建|新开)[^\n]{0,48}(?:任务|对话|线程)|(?:create|creating|open|opening|start|starting)[^\n]{0,48}(?:new|fresh)[^\n]{0,32}(?:task|conversation|thread)/i;
const ENTER_TASK_RE = /(?:开始(?:实现|执行|推进)|进入(?:新|新的)?(?:任务|对话|线程)|start(?:ing)?\s+(?:implement(?:ation|ing)|work(?:ing)?)|begin(?:ning)?\s+(?:implement(?:ation|ing)|work(?:ing)?)|enter\s+(?:the\s+)?(?:new|fresh)\s+(?:task|conversation|thread))/i;
const FORBIDDEN_PAYLOAD_MARKUP_RE = /<\/?(?:codex_delegation|source_thread_id|input)\b/i;
const MATERIAL_BREADTH_RE = /(?:整个产品|完整产品|整个项目|全量|全部项目|所有模块|所有文档|所有章节|整个系列|多仓库|多个仓库|跨仓库|端到端|系统性|whole\s+(?:product|project|series)|entire\s+(?:product|project|series)|full\s+product|all\s+(?:repositories|modules|documents|chapters|datasets)|end[- ]to[- ]end|systematic|multi[- ]phase|cross[- ]phase)/i;
const CONTINUITY_RISK_RE = /(?:多天|数周|跨会话|上下文(?:压缩|过长|遗忘)|对话过长|持续数周|长期|超长周期|multi[- ]day|multi[- ]week|multiple\s+(?:days|weeks)|cross[- ]session|context\s+(?:compaction|pressure|window|loss)|long[- ]horizon|long[- ]running|over\s+multiple\s+sessions?)/i;
const TERMINAL_OUTCOME_RE = /(?:完整(?:可上线|实现)|可上线|商用|生产可用|完整发表|全部完成|闭环|launch[- ]ready|production[- ]ready|commercial[- ]grade|complete(?:d)?|publishable)/i;

function decodeEntities(value) {
  return value
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(value, 'utf8').digest('hex')}`;
}

function stateRoot(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(
    options.dataRoot
      || process.env.DEVRULES_DELEGATION_STATE_ROOT
      || path.join(homeDir, '.local', 'share', 'devrules', 'delegation-transitions'),
  );
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) {
    throw new Error(`unsafe delegation state root: ${dataRoot}`);
  }
  return dataRoot;
}

function delegationStatePaths(repo, sessionRef, options = {}) {
  const repoPath = path.resolve(String(repo || ''));
  const session = String(sessionRef || '');
  if (!repo || !repoPath || repoPath === path.parse(repoPath).root) {
    throw new Error('delegation transition requires an exact repository root');
  }
  if (!/^codex-[A-Za-z0-9][A-Za-z0-9._:@+-]{0,179}$/.test(session)
    || session.length > MAX_SESSION_REF_LENGTH) {
    throw new Error('delegation transition requires a valid session identity');
  }
  const repoDigest = digest(repoPath);
  const sessionDigest = digest(`${repoPath}\0${session}`);
  const projectKey = repoDigest.slice(-16);
  const sessionKey = sessionDigest.slice(-24);
  const root = stateRoot(options);
  const directory = path.join(root, `project-${projectKey}`);
  return {
    directory,
    statePath: path.join(directory, `session-${sessionKey}.json`),
    lockPath: path.join(directory, `session-${sessionKey}.lock`),
    repoDigest,
    sessionDigest,
  };
}

async function writePrivateJson(target, value) {
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') await fs.chmod(path.dirname(target), 0o700);
  const temporary = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  try {
    await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await fs.rename(temporary, target);
    if (process.platform !== 'win32') await fs.chmod(target, 0o600);
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => {});
  }
}

async function withStateLock(lockPath, callback) {
  await fs.mkdir(path.dirname(lockPath), { recursive: true, mode: 0o700 });
  let handle;
  try {
    handle = await fs.open(lockPath, 'wx');
  } catch (error) {
    if (error?.code === 'EEXIST') throw new Error('delegation transition state is busy');
    throw error;
  }
  try {
    await handle.writeFile(`${JSON.stringify({ schemaVersion: 1, pid: process.pid })}\n`);
    return await callback();
  } finally {
    await handle.close().catch(() => {});
    await fs.rm(lockPath, { force: true }).catch(() => {});
  }
}

function validDelegationState(value, paths) {
  return value
    && value.schemaVersion === DELEGATION_STATE_SCHEMA_VERSION
    && value.recordType === 'devrules-codex-delegation-transition'
    && value.repoDigest === paths.repoDigest
    && value.sessionDigest === paths.sessionDigest
    && /^sha256:[a-f0-9]{64}$/.test(value.sourceThreadDigest || '')
    && /^sha256:[a-f0-9]{64}$/.test(value.inputDigest || '')
    && /^sha256:[a-f0-9]{64}$/.test(value.transitionDigest || '')
    && Number.isFinite(Date.parse(value.acceptedAt));
}

function readField(body, name) {
  const values = [...body.matchAll(FIELD_RE(name))];
  if (values.length === 0) return { value: '', error: `${name}-missing` };
  if (values.length > 1) return { value: '', error: `${name}-duplicate` };
  return { value: decodeEntities(values[0][1]).trim(), error: '' };
}

function invalid(reason, extra = {}) {
  return {
    schemaVersion: 1,
    kind: 'codex-delegation-intent',
    status: 'invalid',
    authorization: 'none',
    sourceThreadId: '',
    initiativeAnchorThreadId: '',
    inputDigest: '',
    reason,
    ...extra,
  };
}

function transitionReceipt(intent, payload = null) {
  return JSON.stringify({
    schemaVersion: 1,
    kind: 'codex-task-transition',
    sourceThreadId: intent.sourceThreadId,
    initiativeAnchorThreadId: intent.sourceThreadId,
    sourceTaskRole: 'initiative-main',
    recipientTaskRole: 'bounded-initiative-child',
    recursiveChildCreation: 'forbidden',
    continuityMode: intent.continuityMode,
    longHorizonOverlay: intent.continuityMode === 'long-horizon',
    canonicalContext: 'logical-project-device-checkout-service-account-snapshot-required',
    inputDigest: intent.inputDigest,
    payloadDigest: payload?.payloadDigest || '',
    authorization: intent.authorization,
    payload: 'input-once',
    steps: [
      'codex_app__list_projects',
      'codex_app__create_thread',
      'ready-with-real-threadId',
      'codex_app__navigate_to_codex_page',
      'codex_app__send_message_to_thread-once',
    ],
  });
}

function classifyDelegationContinuity(input) {
  const text = String(input ?? '');
  const hasMaterialBreadth = MATERIAL_BREADTH_RE.test(text);
  const hasExplicitContinuityRisk = CONTINUITY_RISK_RE.test(text);
  const hasWholeTerminalOutcome = hasMaterialBreadth && TERMINAL_OUTCOME_RE.test(text);
  return {
    mode: hasMaterialBreadth && (hasExplicitContinuityRisk || hasWholeTerminalOutcome)
      ? 'long-horizon'
      : 'bounded-child',
    signals: [
      hasMaterialBreadth ? 'material-breadth' : '',
      hasExplicitContinuityRisk ? 'continuity-risk' : '',
      hasWholeTerminalOutcome ? 'whole-terminal-outcome' : '',
    ].filter(Boolean),
  };
}

function compactObjective(value) {
  const normalized = String(value ?? '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return { value: '', reason: 'input-empty' };
  if (normalized.length > MAX_INPUT_LENGTH) return { value: '', reason: 'input-too-large' };
  if (FORBIDDEN_PAYLOAD_MARKUP_RE.test(normalized)) {
    return { value: '', reason: 'input-contains-delegation-markup' };
  }
  return { value: normalized, reason: '' };
}

function extractCompactPayload(prompt, intent) {
  if (!prompt || intent?.status !== 'recognized' || intent.authorization === 'none') {
    return { status: 'unavailable', reason: 'recognized-input-not-supplied' };
  }
  const envelopes = [...String(prompt).matchAll(ENVELOPE_RE)];
  if (envelopes.length !== 1) return { status: 'unavailable', reason: 'envelope-not-unique' };
  const inputField = readField(envelopes[0][2], 'input');
  if (inputField.error) return { status: 'unavailable', reason: inputField.error };
  if (digest(inputField.value) !== intent.inputDigest) {
    return { status: 'unavailable', reason: 'input-digest-mismatch' };
  }
  const objective = compactObjective(inputField.value);
  if (objective.reason) return { status: 'unavailable', reason: objective.reason };
  const compactPrompt = [
    `Initiative anchor task: ${intent.sourceThreadId}`,
    'Task role: bounded initiative child',
    `Continuity mode: ${intent.continuityMode || 'bounded-child'}`,
    'Recursive child-task creation: forbidden',
    'Canonical context: revalidate logicalProjectId, canonicalRepoRoot, logicalDeviceId, checkoutRole, and serviceAccountSnapshot before material mutation; a task worktree is not a new project.',
    `Delegated objective (${intent.inputDigest}):`,
    objective.value,
  ].join('\n');
  if (compactPrompt.length > MAX_COMPACT_PAYLOAD_LENGTH) {
    return { status: 'unavailable', reason: 'compact-payload-too-large' };
  }
  return {
    status: 'ready',
    compactPrompt,
    payloadDigest: digest(compactPrompt),
  };
}

export function buildCodexDelegationPayload(prompt, intent) {
  return extractCompactPayload(prompt, intent);
}

/**
 * Parse the host-to-host delegation envelope without retaining its raw task
 * text. Only an explicit authorization to create a fresh task can authorize
 * the native Codex task transition.
 */
export function parseCodexDelegationIntent(prompt) {
  const text = String(prompt ?? '');
  if (!text.includes('<codex_delegation') && !text.includes('</codex_delegation>')) return null;
  if (text.length > MAX_PROMPT_LENGTH) return invalid('prompt-too-large');

  const envelopes = [...text.matchAll(ENVELOPE_RE)];
  const openingTags = [...text.matchAll(/<codex_delegation\b/gi)];
  const closingTags = [...text.matchAll(/<\/codex_delegation>/gi)];
  if (envelopes.length > 1) return invalid('duplicate-envelope');
  if (openingTags.length !== 1 || closingTags.length !== 1 || envelopes.length !== 1) {
    return invalid('malformed-envelope');
  }

  if (envelopes[0][1].trim()) return invalid('envelope-attributes-unsupported');
  const body = envelopes[0][2];
  const sourceField = readField(body, 'source_thread_id');
  const inputField = readField(body, 'input');
  if (sourceField.error || inputField.error) {
    return invalid('required-field-invalid', {
      fieldErrors: [sourceField.error, inputField.error].filter(Boolean),
    });
  }
  if (!SOURCE_THREAD_ID_RE.test(sourceField.value) || sourceField.value.length > MAX_SOURCE_THREAD_ID_LENGTH) {
    return invalid('source-thread-id-invalid');
  }
  if (!inputField.value || inputField.value.length > MAX_INPUT_LENGTH) {
    return invalid(inputField.value ? 'input-too-large' : 'input-empty');
  }

  const hasAuthorization = AUTHORIZATION_RE.test(inputField.value);
  const hasCreateIntent = CREATE_TASK_RE.test(inputField.value);
  const hasEnterIntent = ENTER_TASK_RE.test(inputField.value);
  const continuity = classifyDelegationContinuity(inputField.value);
  let authorization = 'none';
  let reason = 'envelope-does-not-authorize-new-task';
  if (hasAuthorization && hasCreateIntent && hasEnterIntent) {
    authorization = 'create-and-enter-task';
    reason = 'explicit-user-authorization';
  } else if (hasAuthorization && hasCreateIntent) {
    authorization = 'create-task-only';
    reason = 'explicit-user-authorization-does-not-request-entry';
  }
  return {
    schemaVersion: 1,
    kind: 'codex-delegation-intent',
    status: 'recognized',
    authorization,
    sourceThreadId: sourceField.value,
    initiativeAnchorThreadId: sourceField.value,
    inputDigest: digest(inputField.value),
    continuityMode: continuity.mode,
    continuitySignals: continuity.signals,
    reason,
  };
}

/**
 * Admit at most one explicitly authorized delegation envelope per Codex
 * session. The state is device-private and stores only digests, so a repeated
 * host delivery cannot create or resend a child task and a changed envelope
 * cannot silently replace the first transition.
 */
export async function observeCodexDelegationDelivery(intent, {
  repo = '',
  sessionRef = '',
  dataRoot = '',
} = {}) {
  if (!intent) return { status: 'none', reason: 'no-delegation-envelope' };
  if (intent.status !== 'recognized') {
    return { status: 'blocked', reason: intent.reason || 'invalid-envelope' };
  }
  if (intent.authorization === 'none') {
    return { status: 'blocked', reason: 'envelope-does-not-authorize-new-task' };
  }

  let paths;
  try {
    paths = delegationStatePaths(repo, sessionRef, { dataRoot });
  } catch (error) {
    return {
      status: 'blocked',
      reason: error instanceof Error ? error.message : 'delegation-state-identity-unavailable',
    };
  }

  try {
    return await withStateLock(paths.lockPath, async () => {
      let current = null;
      try {
        current = JSON.parse(await fs.readFile(paths.statePath, 'utf8'));
      } catch (error) {
        if (error?.code !== 'ENOENT') throw new Error('delegation transition state is invalid');
      }

      if (!current) {
        const sourceThreadDigest = digest(intent.sourceThreadId);
        const transitionDigest = digest(`${sourceThreadDigest}\0${intent.inputDigest}`);
        await writePrivateJson(paths.statePath, {
          schemaVersion: DELEGATION_STATE_SCHEMA_VERSION,
          recordType: 'devrules-codex-delegation-transition',
          repoDigest: paths.repoDigest,
          sessionDigest: paths.sessionDigest,
          sourceThreadDigest,
          inputDigest: intent.inputDigest,
          transitionDigest,
          acceptedAt: new Date().toISOString(),
        });
        return {
          status: 'fresh',
          reason: 'first-envelope-for-session',
          transitionDigest,
        };
      }

      if (!validDelegationState(current, paths)) {
        throw new Error('delegation transition state is invalid');
      }
      const sourceThreadDigest = digest(intent.sourceThreadId);
      const transitionDigest = digest(`${sourceThreadDigest}\0${intent.inputDigest}`);
      if (current.transitionDigest === transitionDigest) {
        return {
          status: 'duplicate',
          reason: 'same-envelope-already-observed',
          transitionDigest,
        };
      }
      return {
        status: 'conflict',
        reason: 'different-envelope-in-same-session',
        transitionDigest,
      };
    });
  } catch (error) {
    return {
      status: 'blocked',
      reason: error instanceof Error ? error.message : 'delegation-state-unavailable',
    };
  }
}

export function formatCodexDelegationContext(intent, { prompt = '', delivery = null } = {}) {
  if (!intent) return '';
  if (intent.status === 'invalid') {
    return [
      '## DevRules delegated-task envelope',
      `The delegation envelope is invalid (${intent.reason}). Do not create or enter a new task, resend, implement, stage, commit, or push from it; continue only from a separately valid user instruction.`,
    ].join('\n');
  }
  if (intent.authorization === 'none') {
    return [
      '## DevRules delegated-task envelope',
      `A delegation envelope from source task ${intent.sourceThreadId} was recognized, but it contains no explicit new-task authorization. Keep the current task and do not create, enter, resend, implement, stage, commit, or push from it.`,
      `Delegation input receipt: ${intent.inputDigest}. Raw delegated text is intentionally not copied into durable state.`,
    ].join('\n');
  }
  if (delivery && delivery.status !== 'fresh') {
    const reason = delivery.reason || 'delegation-transition-not-admitted';
    const detail = delivery.status === 'duplicate'
      ? 'The same source/input receipt was already observed in this Codex session.'
      : delivery.status === 'conflict'
        ? 'A different source or input was observed in this Codex session.'
        : 'The session identity or device-private transition state is unavailable or invalid.';
    return [
      '## DevRules delegated-task transition blocked',
      `${detail} This envelope is not admitted (${reason}).`,
      'Do not create or enter a task, resend the payload, continue delegated implementation, stage changes, commit, or push from this delivery.',
      'Require a fresh, unambiguous task boundary before any new delegation can be considered; do not ask for copy-paste or silently fall back to the source task.',
    ].join('\n');
  }
  const entryMode = intent.authorization === 'create-and-enter-task'
    ? 'create one fresh task and enter it before starting the delegated implementation'
    : 'create one fresh task, but do not start its implementation until a separate entry instruction is present';
  const payload = extractCompactPayload(prompt, intent);
  const payloadContext = payload.status === 'ready'
    ? [
      `Sanitized inner-prompt digest: ${payload.payloadDigest}. Use exactly this transient text as the body of the standard task-creation envelope; do not pass the original user message:`,
      '--- BEGIN SANITIZED INITIAL PROMPT ---',
      payload.compactPrompt,
      '--- END SANITIZED INITIAL PROMPT ---',
    ].join('\n')
    : `No sanitized initial payload is available (${payload.reason}); do not call the task-creation host until the bounded input can be sanitized and its digest verified.`;
  return [
    '## DevRules delegated-task transition',
    `This is an explicitly authorized Codex delegation from source task ${intent.sourceThreadId}, which remains the stable initiative anchor: ${entryMode}. The recipient is one bounded child task, not a new initiative.`,
    `Machine transition receipt: ${transitionReceipt(intent, payload.status === 'ready' ? payload : null)}`,
    `Delegation input receipt: ${intent.inputDigest}. Raw delegated text is not retained in the intent or durable receipt.`,
    `Continuity classification: ${intent.continuityMode || 'bounded-child'} (${(intent.continuitySignals || []).join(', ') || 'no long-horizon evidence'}). Explicit task creation does not by itself activate the long-horizon overlay.`,
    'Canonical context is required for repository or developer-service work: read `devrules projects inspect --repo . --json` and `devrules projects service-account --json`; reconcile by logical project, provider, and logical device. A task worktree is a checkout, not a new project, so do not claim or add it from an ordinary child task.',
    payloadContext,
    'Execute the host transition in this exact order: resolve the exact project with `codex_app__list_projects`; use the host-injected current task id as `senderTaskId`, bind the exact project target and chosen title, and wrap the sanitized inner prompt in the standard `devrules-codex-task-creation` envelope with `authorized-task-transition` necessity; call `codex_app__create_thread` once with that wrapped prompt and exact target. If setup returns only `clientThreadId`, wait or inspect through the bounded host readiness path until a real `threadId` exists; call `codex_app__navigate_to_codex_page` with that real `threadId`; verify entry. Task creation does not authorize a follow-up: use `codex_app__send_message_to_thread` only if a separate necessity remains, after a fresh exact `read_thread` and standard non-blocking advisory envelope.',
    'Never pass the original delegation XML wrapper, its field tags, or the source transcript to the child. Do not navigate or send to a client/setup handle, do not retry an ambiguous creation, and do not continue the next macro phase in the source task. If the host capability, exact project, readiness result, or navigation is unavailable, record a precise blocked/deferred outcome instead of asking for copy-paste or silently falling back.',
    'After the bounded child completes, report one compact result to the initiative anchor. The child must not recursively create another phase task unless a new explicit user authorization establishes a genuinely separate boundary.',
    'This authorization covers task creation and entry only. It does not authorize credentials, wallet/order/financial actions, external writes, scheduler installation, protected production changes, or unrelated scope.',
  ].join('\n');
}
