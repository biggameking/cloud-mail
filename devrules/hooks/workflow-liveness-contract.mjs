import crypto from 'node:crypto';

import { classifyOutcomeMode } from './prompt-outcome-mode.mjs';

export const WORKFLOW_LIVENESS_SCHEMA_VERSION = 2;
export const WORKFLOW_NO_PROGRESS_LIMIT = 3;

export const ACTIVE_STATUS = 'active';
const TERMINAL_STATUSES = new Set([
  'awaiting-user',
  'awaiting-external',
  'paused-fuse',
  'completed',
  'released-unverified',
  'superseded-user-message',
  'superseded-native-goal',
]);
const ALL_STATUSES = new Set([ACTIVE_STATUS, ...TERMINAL_STATUSES]);

export const AUTOMATIC_MARKER = /<devrules-continuation\s+session="([a-f0-9]{24})"\s+generation="(\d+)"\s+ticket="(ticket-[a-f0-9]{24})"\s*\/>/i;
const PROGRESS_MARKER = /<devrules-progress\s+phase-id="([a-z0-9][a-z0-9._:-]{0,119})"\s+remaining-ids="([^"]{1,1200})"\s+evidence-refs="([^"]{1,1600})"\s+next-action-id="([a-z0-9][a-z0-9._:-]{0,159})"\s*\/>/i;
const COMPLETE_MARKER = /<devrules-workflow-complete\s+evidence-refs="([^"]{1,1600})"\s*\/>/i;
const SAFE_ID = /^[a-z0-9][a-z0-9._:-]{0,159}$/;
const SAFE_EVIDENCE = /^(?:artifact|host|repo|receipt|sha256|test|workflow):[A-Za-z0-9._:/@#-]{1,220}$/;

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

export function sha(value) {
  const input = typeof value === 'string' ? value : JSON.stringify(canonical(value));
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function instant(value) {
  const parsed = new Date(value ?? Date.now());
  if (!Number.isFinite(parsed.getTime())) throw new Error('workflow liveness requires a valid timestamp');
  return parsed;
}

export function safeSessionKey(value) {
  const text = String(value || '').trim();
  if (!text) throw new Error('workflow liveness requires a session key');
  return sha(text).slice(0, 24);
}

export function safeId(value, label) {
  const text = String(value || '').trim().toLowerCase();
  if (!SAFE_ID.test(text)) throw new Error(`${label} must be a stable metadata id`);
  return text;
}

export function safeIds(values, label, limit = 32) {
  const normalized = [...new Set((values || []).map((value) => safeId(value, label)))];
  if (normalized.length > limit) throw new Error(`${label} exceeds the bounded item limit`);
  return normalized;
}

export function evidenceRefs(values) {
  const normalized = [...new Set((values || []).map((value) => String(value || '').trim()).filter(Boolean))];
  if (!normalized.length || normalized.length > 32 || normalized.some((value) => !SAFE_EVIDENCE.test(value))) {
    throw new Error('workflow progress requires bounded typed evidence references');
  }
  return normalized;
}

function validTicket(value) {
  return value === null || Boolean(value)
    && /^ticket-[a-f0-9]{24}$/.test(value.id || '')
    && Number.isSafeInteger(value.generation)
    && Number.isSafeInteger(value.sequence)
    && Number.isFinite(Date.parse(value.createdAt || ''))
    && Number.isFinite(Date.parse(value.expiresAt || ''))
    && (value.consumedAt === '' || Number.isFinite(Date.parse(value.consumedAt || '')));
}

export function validHostActionCheckpoint(value) {
  return value === undefined || value === null || Boolean(value)
    && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === 'byteOffset,fileRef'
    && /^sha256:[a-f0-9]{64}$/.test(value.fileRef || '')
    && Number.isSafeInteger(value.byteOffset) && value.byteOffset >= 0;
}

export function validState(value) {
  return Boolean(value)
    && value.schemaVersion === WORKFLOW_LIVENESS_SCHEMA_VERSION
    && value.recordType === 'devrules-workflow-liveness'
    && /^[a-f0-9]{24}$/.test(value.sessionRef || '')
    && typeof value.host === 'string'
    && Number.isSafeInteger(value.userGeneration)
    && value.userGeneration >= 1
    && ALL_STATUSES.has(value.status)
    && (value.stopPolicy === undefined || ['strict', 'outcome-advisory'].includes(value.stopPolicy))
    && /^sha256:[a-f0-9]{64}$/.test(value.requestDigest || '')
    && SAFE_ID.test(value.planId || '')
    && SAFE_ID.test(value.phaseId || '')
    && SAFE_ID.test(value.nextActionId || '')
    && Array.isArray(value.criterionIds)
    && value.criterionIds.length >= 1
    && value.criterionIds.length <= 32
    && new Set(value.criterionIds).size === value.criterionIds.length
    && value.criterionIds.every((item) => SAFE_ID.test(item))
    && Array.isArray(value.remainingCriterionIds)
    && value.remainingCriterionIds.length <= value.criterionIds.length
    && new Set(value.remainingCriterionIds).size === value.remainingCriterionIds.length
    && value.remainingCriterionIds.every((item) => value.criterionIds.includes(item))
    && Array.isArray(value.routeIds)
    && value.routeIds.length <= 32
    && new Set(value.routeIds).size === value.routeIds.length
    && value.routeIds.every((item) => SAFE_ID.test(item))
    && value.progress
    && Number.isSafeInteger(value.progress.noProgressTurns)
    && value.progress.noProgressTurns >= 0
    && Number.isSafeInteger(value.progress.continuationCount)
    && value.progress.continuationCount >= 0
    && Array.isArray(value.progress.evidenceRefs)
    && value.progress.evidenceRefs.length <= 32
    && value.progress.evidenceRefs.every((item) => SAFE_EVIDENCE.test(item))
    && validTicket(value.activeTicket)
    && validHostActionCheckpoint(value.hostActionCheckpoint)
    && Number.isFinite(Date.parse(value.createdAt || ''))
    && Number.isFinite(Date.parse(value.updatedAt || ''));
}

export function assertState(value) {
  if (!validState(value)) throw new Error('stored workflow liveness state is invalid');
  return value;
}

function parseList(value) {
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
}

export function classifyWorkflowLivenessSignal(prompt) {
  const text = String(prompt || '');
  if (isAutomaticWorkflowContinuation(text)) return { eligible: false, automatic: true, reason: 'ticketed-continuation' };
  if (/(?:<devrules-goal-continuation\b|\/devrules-goal\b|^\s*\/goal\b)/i.test(text)) {
    return { eligible: false, automatic: false, reason: 'native-or-durable-goal-precedence' };
  }
  if (/^\s*(?:请)?(?:暂停|停止|别继续|不要继续|取消(?:当前)?任务|stop\b|pause\b|cancel\b)/iu.test(text)) {
    return { eligible: false, automatic: false, reason: 'direct-user-stop' };
  }
  // A terminal implementation goal does not authorize crossing a review-first
  // boundary in this turn. A later direct approval is classified afresh.
  const reviewFirst = [
    /先[^。！？\n]{0,48}(?:方案|提案|审阅|审查|审批)[^。！？\n]{0,32}(?:再|批准后|确认后)[^。！？\n]{0,16}(?:改|实现|执行|开发)/i,
    /(?:批准|审批|确认)后再(?:改|实现|执行|开发)/i,
    /(?:更改|修改|编辑)[^。！？\n]{0,20}(?:之前|以前|前)[^。！？\n]{0,48}(?:审阅|审查|批准|确认)/i,
    /\b(?:before (?:making (?:any )?changes|changing (?:any )?files|editing|implementing)|(?:plan|proposal|review) first)[^.!?\n]{0,100}\b(?:review|approv|confirm|implement|edit)/i,
    /\b(?:wait for|only after) (?:my |user )?(?:approval|confirmation)\b/i,
  ];
  const boundaryText = text.replace(/(?:无需|不用|不必)(?:等待|等)?(?:我|用户)?(?:审批|批准|确认)(?:后再改)?/g, '')
    .replace(/\b(?:no need to|do not|don't) wait for (?:my |user )?(?:approval|confirmation)\b/gi, '');
  const reviewRequired = reviewFirst.some((pattern) => pattern.test(boundaryText));
  if (reviewRequired) return { eligible: false, automatic: false, reason: 'review-before-implementation' };
  const outcome = classifyOutcomeMode(text);
  if (outcome.mode === 'read_only') return { eligible: false, automatic: false, reason: 'read-only-request' };
  const executable = /(?:修复|开发|实现|优化|调整|改造|迁移|重构|完善|更新|推进|合并|提交|推送|发版|fix|implement|develop|optimi[sz]e|refactor|migrate|update|merge|commit|push|release|ship)/i.test(text);
  const terminal = /(?:直至|直到|全部完成|完整完成|一个都不能漏|不要停|收尾|统一发版|最终完成|until[^.!?\n]{0,48}\b(?:done|complete|ready)\b|keep (?:going|working)|do not stop|finish (?:everything|the whole)|production[- ]ready)/i.test(text);
  const breadth = /(?:所有|全部|每一个|依次|多阶段|跨会话|长期|长程|整个系统|all (?:prs?|branches|tasks|phases)|multi[- ](?:stage|phase)|cross[- ]session|whole system)/i.test(text);
  const continuation = /(?:继续推进|接着完成|继续完成|continue (?:working|implementation|the work))/i.test(text);
  const explicitTerminal = executable && (terminal || (breadth && continuation));
  const eligible = outcome.mode === 'executable';
  return {
    eligible,
    automatic: false,
    reason: eligible && explicitTerminal ? 'explicit-terminal-executable-workflow'
      : eligible ? 'authorized-executable-workflow' : 'ordinary-bounded-turn',
  };
}

// A bare status question or continue request. Hosts use it to resume an
// unfinished contract instead of replacing it, and to point a new session at
// recorded project progress. It never supplies new authority.
export const STATUS_OR_CONTINUE = /^(?:请)?(?:继续(?:推进|开发|执行|完成)?(?:\s*[a-z][a-z0-9._:-]*)?|进展(?:如何|怎样|怎么样|呢)?|现在(?:进度|进展|状态)(?:如何|怎样|怎么样|呢)?|做到哪(?:里|了)?|continue|keep going|status(?: update)?|how(?:'s| is) (?:it going|progress))[。！？?.!\s]*$/iu;

export function isStatusOrContinuePrompt(prompt) {
  return STATUS_OR_CONTINUE.test(String(prompt || '').trim());
}

export function isAutomaticWorkflowContinuation(prompt) {
  return AUTOMATIC_MARKER.test(String(prompt || ''));
}

export function workflowProgressReceiptFromText(text) {
  const match = String(text || '').match(PROGRESS_MARKER);
  if (!match) return null;
  try {
    return {
      phaseId: safeId(match[1], 'phase id'),
      remainingCriterionIds: match[2] === '-' ? [] : safeIds(parseList(match[2]), 'remaining criterion id'),
      evidenceRefs: evidenceRefs(parseList(match[3])),
      nextActionId: safeId(match[4], 'next action id'),
    };
  } catch {
    return null;
  }
}

export function workflowCompletionReceiptFromText(text) {
  const match = String(text || '').match(COMPLETE_MARKER);
  if (!match) return null;
  try {
    return { evidenceRefs: evidenceRefs(parseList(match[1])) };
  } catch {
    return null;
  }
}
