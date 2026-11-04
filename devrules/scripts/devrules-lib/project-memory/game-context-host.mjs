import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertNoKnownSecrets,
  redactRetrospectiveText,
  sha256,
} from '../retrospective-privacy.mjs';
import { GAME_PRODUCTION_MEMORY_LANES } from './contract.mjs';
import { buildGameProductionContextPacket } from './game-context-packet.mjs';
import { discoverProjectMemory } from './projection.mjs';
import { readGameContextRuntimeJson } from './game-context-source.mjs';

export const GAME_CONTEXT_HOST_RECEIPT_ENTRY_TYPE = 'devrules-game-context-injection';
export const GAME_CONTEXT_HOST_RECEIPT_KIND = 'devrules-game-context-host-receipt';
export const GAME_CONTEXT_HOST_SCHEMA_VERSION = 1;

const RUNTIME_ROOT = 'docs/production-runtime';
const PROMPT_IDENTIFIER_FIELDS = Object.freeze([
  'task_id',
  'state_work_item_id',
  'execution_package_id',
  'playable_delta_id',
  'integration_checkpoint',
]);
const GAME_INTENT_RE = /\b(game|gameplay|playtest|asset|art|engine|runtime|performance|production)\b|游戏|玩法|美术|素材|资产|引擎|性能|生产|试玩|测试/i;
const RESUME_SOURCES = new Set(['compact', 'resume']);

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function exactIdentifierMention(text, identifier) {
  const source = String(text || '');
  const token = String(identifier || '');
  if (!source || !token) return false;
  let offset = source.indexOf(token);
  while (offset >= 0) {
    const before = offset === 0 ? '' : source[offset - 1];
    const after = source[offset + token.length] || '';
    const beforeJoins = /[A-Za-z0-9_]/.test(before)
      || (/[.:-]/.test(before) && /[A-Za-z0-9_]/.test(source[offset - 2] || ''));
    const afterJoins = /[A-Za-z0-9_]/.test(after)
      || (/[.:-]/.test(after) && /[A-Za-z0-9_]/.test(source[offset + token.length + 1] || ''));
    if (!beforeJoins && !afterJoins) return true;
    offset = source.indexOf(token, offset + token.length);
  }
  return false;
}

function taskIdentifiers(task) {
  return PROMPT_IDENTIFIER_FIELDS.map((field) => task?.[field]).filter((value) => typeof value === 'string' && value);
}

function promptTasks(prompt, tasks) {
  return tasks.filter((task) => taskIdentifiers(task).some((identifier) => exactIdentifierMention(prompt, identifier)));
}

function promptLane(prompt) {
  const matches = GAME_PRODUCTION_MEMORY_LANES.filter((lane) => exactIdentifierMention(prompt, lane));
  if (matches.length > 1) return { status: 'ambiguous', lanes: matches };
  return { status: 'selected', lane: matches[0] || null };
}

function activeTasks(state, tasks) {
  const byId = new Map(tasks.map((task) => [task?.task_id, task]));
  const activeIds = Array.isArray(state?.active_task_ids) ? state.active_task_ids : [];
  return [...new Set(activeIds)].map((id) => byId.get(id)).filter(Boolean);
}

function classifyError(error) {
  const message = error instanceof Error ? error.message : String(error);
  if (/lane .* incompatible|lane is invalid/.test(message)) return 'lane-incompatible';
  if (/authority|drifted|plan-owned|accepted plan package|artifact maturity/.test(message)) return 'runtime-authority-invalid';
  if (/source is missing|not valid JSON|must be a regular file|byte boundary|escapes the repository/.test(message)) {
    return 'runtime-source-invalid';
  }
  if (/privacy|private data|secret/.test(message)) return 'privacy-boundary-rejected';
  if (/budget/.test(message)) return 'packet-budget-rejected';
  return 'packet-assembly-failed';
}

function diagnosticDigest(error) {
  const bounded = redactRetrospectiveText(error instanceof Error ? error.message : String(error), { maxChars: 400 });
  const text = assertNoKnownSecrets(bounded.text).length > 0 ? 'private-diagnostic-filtered' : bounded.text;
  return `sha256:${sha256(text)}`;
}

function skipped(reason, details = {}) {
  return Object.freeze({
    schemaVersion: GAME_CONTEXT_HOST_SCHEMA_VERSION,
    status: 'skipped',
    reason,
    ...details,
    additionalContext: '',
    receipt: null,
  });
}

async function runtimePresent(root) {
  for (const filename of ['run-state.json', 'work-orders.json']) {
    try {
      const value = await fs.lstat(path.join(root, RUNTIME_ROOT, filename));
      if (!value.isFile() && !value.isSymbolicLink()) return false;
    } catch (error) {
      if (error?.code === 'ENOENT') return false;
      throw error;
    }
  }
  return true;
}

export async function selectGameProductionHostTask(cwd, request = {}) {
  const discovery = await discoverProjectMemory(cwd);
  if (!discovery.active) return skipped('project-memory-not-initialized');
  if (!(await runtimePresent(discovery.root))) return skipped('game-production-runtime-not-present');
  const [stateFile, queueFile] = await Promise.all([
    readGameContextRuntimeJson(discovery.root, 'run-state.json'),
    readGameContextRuntimeJson(discovery.root, 'work-orders.json'),
  ]);
  const tasks = (Array.isArray(queueFile.value?.work_orders) ? queueFile.value.work_orders : []).filter(object);
  if (tasks.length === 0) return skipped('game-production-queue-empty');
  const prompt = String(request.prompt || '');
  const lane = promptLane(prompt);
  if (lane.status === 'ambiguous') {
    return skipped('multiple-explicit-game-lanes', { candidateCount: lane.lanes.length });
  }
  const referenced = promptTasks(prompt, tasks);
  if (referenced.length > 1) return skipped('multiple-explicit-game-tasks', { candidateCount: referenced.length });
  if (referenced.length === 1) {
    return Object.freeze({
      status: 'selected',
      taskId: referenced[0].task_id,
      lane: lane.lane,
      basis: 'explicit-stable-identifier',
      root: discovery.root,
    });
  }
  const active = activeTasks(stateFile.value, tasks);
  const event = String(request.event || '');
  const source = String(request.source || '');
  const activeContextRequested = request.allowActiveTask === true
    || (event === 'SessionStart' && RESUME_SOURCES.has(source))
    || (prompt && (GAME_INTENT_RE.test(prompt) || lane.lane));
  if (!activeContextRequested) return skipped(prompt ? 'no-explicit-game-task' : 'no-game-resume-context');
  if (active.length !== 1) {
    return skipped(active.length > 1 ? 'multiple-active-game-tasks' : 'no-active-game-task', {
      candidateCount: active.length,
    });
  }
  return Object.freeze({
    status: 'selected',
    taskId: active[0].task_id,
    lane: lane.lane,
    basis: request.allowActiveTask === true
      ? 'compression-active-task'
      : event === 'SessionStart'
        ? `session-${source}-active-task`
        : 'game-intent-active-task',
    root: discovery.root,
  });
}

function hostReceipt(packet, request, selection) {
  const sourceRevisionDigest = `sha256:${sha256(JSON.stringify(packet.sourceDigests))}`;
  return Object.freeze({
    schemaVersion: GAME_CONTEXT_HOST_SCHEMA_VERSION,
    kind: GAME_CONTEXT_HOST_RECEIPT_KIND,
    status: 'injected',
    host: String(request.host || 'generic').slice(0, 40),
    event: String(request.event || 'prompt').slice(0, 60),
    selectionBasis: selection.basis,
    taskId: packet.request.taskId,
    lane: packet.request.lane,
    packetId: packet.packetId,
    packetDigest: packet.cacheEnvelope.packetDigest,
    stablePrefixDigest: packet.cacheEnvelope.stablePrefixDigest,
    liveSuffixDigest: packet.cacheEnvelope.liveSuffixDigest,
    sourceRevisionDigest,
    sourceCount: packet.sourceDigests.length,
    totalChars: packet.cacheEnvelope.totalChars,
    maxChars: packet.cacheEnvelope.maxChars,
    injectedEvidence: packet.verifiedEvidence.length,
    injectedMemoryCandidates: packet.memoryCandidates.length,
    excludedEvidence: packet.retrieval.excludedByBudget.evidence,
    excludedMemoryCandidates: packet.retrieval.excludedByBudget.memoryCandidates,
    limitationCount: packet.limitations.length,
  });
}

function contextText(packet, receipt) {
  return [
    packet.text,
    '### Host injection receipt (content-free)',
    JSON.stringify(receipt),
  ].join('\n\n');
}

export async function buildGameProductionHostContext(cwd, request = {}, options = {}) {
  let selection;
  try {
    selection = await selectGameProductionHostTask(cwd, request);
    if (selection.status !== 'selected') return selection;
    const packet = await buildGameProductionContextPacket(selection.root, {
      taskId: selection.taskId,
      ...(selection.lane ? { lane: selection.lane } : {}),
    }, options);
    const receipt = hostReceipt(packet, request, selection);
    const additionalContext = contextText(packet, receipt);
    if (assertNoKnownSecrets(additionalContext).length > 0) {
      throw new Error('game context host output contains prohibited private data');
    }
    return Object.freeze({
      schemaVersion: GAME_CONTEXT_HOST_SCHEMA_VERSION,
      status: 'injected',
      reason: '',
      additionalContext,
      receipt,
      packet,
    });
  } catch (error) {
    if (selection?.status !== 'selected') throw error;
    const reason = classifyError(error);
    const receipt = Object.freeze({
      schemaVersion: GAME_CONTEXT_HOST_SCHEMA_VERSION,
      kind: GAME_CONTEXT_HOST_RECEIPT_KIND,
      status: 'degraded',
      host: String(request.host || 'generic').slice(0, 40),
      event: String(request.event || 'prompt').slice(0, 60),
      selectionBasis: selection.basis,
      taskId: selection.taskId,
      lane: selection.lane,
      reason,
      diagnosticDigest: diagnosticDigest(error),
    });
    return Object.freeze({
      schemaVersion: GAME_CONTEXT_HOST_SCHEMA_VERSION,
      status: 'degraded',
      reason,
      additionalContext: [
        '## DevRules game production context unavailable',
        `A game-production context request was detected for ${selection.taskId}, but packet assembly failed closed (${reason}).`,
        'Validate the plan handoff, runtime projection, evidence manifest, lane, and privacy boundary before acting on memory.',
        `Content-free receipt: ${JSON.stringify(receipt)}`,
      ].join('\n'),
      receipt,
      packet: null,
    });
  }
}
