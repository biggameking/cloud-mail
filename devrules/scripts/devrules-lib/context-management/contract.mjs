import { assertNoKnownSecrets, redactRetrospectiveText, sha256, stableRef } from '../retrospective-privacy.mjs';

export const CONTEXT_MANAGEMENT_SCHEMA_VERSION = 1;
export const CONTEXT_BLOCK_ENTRY_TYPE = 'devrules-context-block';
export const CONTEXT_BLOCK_TIERS = Object.freeze(['T1', 'T2', 'T3']);
export const CONTEXT_MESSAGE_ROLES = Object.freeze(['user', 'assistant', 'toolResult', 'bashExecution']);

// Pi's AgentMessage union also carries roles that are never compressor sources:
// `system` prompt snapshots, and host-injected context messages (`custom`,
// `branchSummary`, `compactionSummary`, plus any role an augmented host adds).
// Selecting one of those used to throw and defer automatic compression for the
// rest of the session, so the allowlist is applied where items are built.
function isCompressibleRole(role) {
  return CONTEXT_MESSAGE_ROLES.includes(typeof role === 'string' ? role : '');
}
export const CONTEXT_DEFAULTS = Object.freeze({
  maxSummaryChars: 6_000,
  maxSearchResults: 8,
  maxSearchChars: 12_000,
  maxDecompressMessages: 24,
  maxDecompressChars: 24_000,
  nudgeMessageCount: 24,
  nudgeCharacterCount: 48_000,
});

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function jsonSafe(value) {
  try {
    return JSON.stringify(value, (_key, nested) => (
      typeof nested === 'bigint' ? String(nested) : nested
    ));
  } catch {
    return JSON.stringify(String(value));
  }
}

function contentText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part) => {
    if (!object(part)) return '';
    if (part.type === 'text' && typeof part.text === 'string') return part.text;
    if (part.type === 'thinking' && typeof part.thinking === 'string') return part.thinking;
    if (part.type === 'toolCall' && typeof part.name === 'string') return `[tool:${part.name}]`;
    return '';
  }).filter(Boolean).join('\n');
}

export function messageText(message) {
  if (!object(message)) return '';
  const pieces = [];
  const content = contentText(message.content);
  if (content) pieces.push(content);
  if (message.role === 'bashExecution') {
    if (typeof message.command === 'string') pieces.unshift(message.command);
    if (typeof message.output === 'string') pieces.push(message.output);
  }
  if (message.role === 'toolResult' && typeof message.toolName === 'string') {
    pieces.unshift(`[tool-result:${message.toolName}]`);
  }
  return pieces.join('\n').replace(/\0/g, '').trim();
}

function messageShape(message) {
  if (!object(message)) return null;
  return {
    role: typeof message.role === 'string' ? message.role : '',
    content: message.content ?? '',
    toolCallId: typeof message.toolCallId === 'string' ? message.toolCallId : undefined,
    toolName: typeof message.toolName === 'string' ? message.toolName : undefined,
    command: typeof message.command === 'string' ? message.command : undefined,
    output: typeof message.output === 'string' ? message.output : undefined,
    exitCode: Number.isInteger(message.exitCode) ? message.exitCode : undefined,
    cancelled: message.cancelled === true ? true : undefined,
    truncated: message.truncated === true ? true : undefined,
  };
}

export function messageDigest(message) {
  return sha256(jsonSafe(messageShape(message)));
}

export function buildMessageIndex(messages = []) {
  const occurrences = new Map();
  const items = [];
  for (const [index, message] of (Array.isArray(messages) ? messages : []).entries()) {
    const digest = messageDigest(message);
    const occurrence = (occurrences.get(digest) || 0) + 1;
    occurrences.set(digest, occurrence);
    items.push(Object.freeze({
      index,
      digest,
      occurrence,
      ref: `ctx-msg-${digest.slice(0, 24)}-${occurrence}`,
      role: String(message?.role || ''),
      text: messageText(message),
      message,
    }));
  }
  return Object.freeze(items);
}

export function branchMessageItems(entries = []) {
  // Goal continuation turns are driven by hidden custom messages, not user
  // messages. Turn detection and bounded compression must see them as
  // user-turn boundaries: without them a goal session presents one unbounded
  // turn, automatic compression can never select a range, and the session can
  // only be reclaimed by native host compaction. The synthetic items are
  // compressor-side boundaries; they never match a real projected message, so
  // activating a block containing one hides only the real messages around it.
  const messages = [];
  for (const entry of (Array.isArray(entries) ? entries : [])) {
    if (entry?.type === 'message' && object(entry.message)) {
      // Match Pi's model-input projection: prompt snapshots and host-injected
      // context messages are not compressible items, and keeping them would let
      // a snapshot between completed turns block reclaim forever.
      if (isCompressibleRole(entry.message.role)) messages.push(entry.message);
      continue;
    }
    if (
      entry?.type === 'custom_message'
      && entry?.customType === 'devrules-goal'
      && typeof entry?.content === 'string'
      && entry.content.trim()
    ) {
      messages.push({
        role: 'user',
        content: [{ type: 'text', text: entry.content }],
        timestamp: typeof entry.timestamp === 'string' ? entry.timestamp : undefined,
      });
    }
  }
  return buildMessageIndex(messages);
}

export function findDigestRange(items, digests) {
  const list = Array.isArray(items) ? items : [];
  const wanted = Array.isArray(digests) ? digests : [];
  if (!wanted.length) return null;
  for (let start = 0; start <= list.length - wanted.length; start += 1) {
    let match = true;
    for (let offset = 0; offset < wanted.length; offset += 1) {
      if (list[start + offset]?.digest !== wanted[offset]) {
        match = false;
        break;
      }
    }
    if (match) return { start, end: start + wanted.length - 1, items: list.slice(start, start + wanted.length) };
  }
  return null;
}

export function findRefRange(items, refs) {
  const list = Array.isArray(items) ? items : [];
  const wanted = Array.isArray(refs) ? refs : [];
  if (!wanted.length) return null;
  for (let start = 0; start <= list.length - wanted.length; start += 1) {
    let match = true;
    for (let offset = 0; offset < wanted.length; offset += 1) {
      if (list[start + offset]?.ref !== wanted[offset]) {
        match = false;
        break;
      }
    }
    if (match) return { start, end: start + wanted.length - 1, items: list.slice(start, start + wanted.length) };
  }
  return null;
}

export function findContextRange(items, refs, digests) {
  const refMatch = findRefRange(items, refs);
  if (!refMatch || !Array.isArray(digests) || digests.length !== refs.length) return null;
  if (refMatch.items.some((item, index) => item.digest !== digests[index])) return null;
  return refMatch;
}

export function sanitizeSummary(summary, maxChars = CONTEXT_DEFAULTS.maxSummaryChars) {
  const redacted = redactRetrospectiveText(summary, { maxChars });
  if (!redacted.text) throw new Error('context summary must not be empty');
  const issues = assertNoKnownSecrets(redacted.text);
  if (issues.length) throw new Error(`context summary contains prohibited private data: ${issues.join(', ')}`);
  return redacted.text;
}

function messageRefParts(value) {
  const match = /^ctx-msg-([a-f0-9]{24})-(\d+)$/.exec(String(value || ''));
  return match ? { digestPrefix: match[1], occurrence: Number(match[2]) } : null;
}

function validRef(value) {
  const parts = messageRefParts(value);
  return Boolean(parts) && parts.occurrence >= 1;
}

function validDigest(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export function validateContextBlock(block) {
  const issues = [];
  if (!object(block)) return ['block must be an object'];
  if (block.schemaVersion !== CONTEXT_MANAGEMENT_SCHEMA_VERSION) issues.push('unsupported schemaVersion');
  if (typeof block.blockId !== 'string' || !/^ctx-block-[a-f0-9]{24}$/.test(block.blockId)) issues.push('invalid blockId');
  if (typeof block.sessionId !== 'string' || block.sessionId.length > 200) issues.push('invalid sessionId');
  if (!CONTEXT_BLOCK_TIERS.includes(block.tier)) issues.push('invalid tier');
  if (typeof block.summary !== 'string' || block.summary.length < 1 || block.summary.length > CONTEXT_DEFAULTS.maxSummaryChars) issues.push('invalid summary');
  if (typeof block.summaryDigest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(block.summaryDigest)) issues.push('invalid summaryDigest');
  if (typeof block.summary === 'string' && typeof block.summaryDigest === 'string'
    && /^sha256:[a-f0-9]{64}$/.test(block.summaryDigest)
    && block.summaryDigest !== `sha256:${sha256(block.summary)}`) issues.push('summaryDigest does not match summary');
  const sourceRefsValid = Array.isArray(block.sourceRefs)
    && block.sourceRefs.length > 0
    && block.sourceRefs.length <= 512
    && block.sourceRefs.every((value) => validRef(value));
  const sourceDigestsValid = Array.isArray(block.sourceDigests)
    && block.sourceDigests.length === block.sourceRefs?.length
    && block.sourceDigests.every((value) => validDigest(value));
  if (!sourceRefsValid) issues.push('invalid sourceRefs');
  if (!sourceDigestsValid) issues.push('invalid sourceDigests');
  if (sourceRefsValid && sourceDigestsValid && block.sourceRefs.some((ref, index) => (
    messageRefParts(ref)?.digestPrefix !== block.sourceDigests[index].slice(0, 24)
  ))) issues.push('sourceRefs do not match sourceDigests');
  if (typeof block.sourceDigest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(block.sourceDigest)) issues.push('invalid sourceDigest');
  if (sourceDigestsValid && typeof block.sourceDigest === 'string'
    && /^sha256:[a-f0-9]{64}$/.test(block.sourceDigest)
    && block.sourceDigest !== `sha256:${sha256(block.sourceDigests.join('\n'))}`) issues.push('sourceDigest does not match sourceDigests');
  if (typeof block.createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(block.createdAt)) issues.push('invalid createdAt');
  if (!['active', 'retired'].includes(block.state)) issues.push('invalid state');
  if (assertNoKnownSecrets(JSON.stringify(block)).length) issues.push('block contains prohibited private data');
  return [...new Set(issues)];
}

export function createContextBlock({
  sessionId = '', sourceItems = [], summary, tier = 'T1', createdAt = new Date().toISOString(),
  maxSummaryChars = CONTEXT_DEFAULTS.maxSummaryChars,
} = {}) {
  const items = Array.isArray(sourceItems) ? sourceItems : [];
  if (!items.length) throw new Error('context block requires at least one source message');
  if (!CONTEXT_BLOCK_TIERS.includes(tier)) throw new Error(`unsupported context block tier: ${tier}`);
  if (items.some((item) => !CONTEXT_MESSAGE_ROLES.includes(item.role))) {
    throw new Error('context block may contain only user, assistant, toolResult, or bashExecution messages');
  }
  const safeSummary = sanitizeSummary(summary, maxSummaryChars);
  const sourceRefs = items.map(({ ref }) => ref);
  const sourceDigests = items.map(({ digest }) => digest);
  const sourceDigest = `sha256:${sha256(sourceDigests.join('\n'))}`;
  const summaryDigest = `sha256:${sha256(safeSummary)}`;
  const blockId = stableRef('ctx-block', `${sessionId}\0${sourceDigest}\0${summaryDigest}\0${tier}`, 24);
  const block = {
    schemaVersion: CONTEXT_MANAGEMENT_SCHEMA_VERSION,
    blockId,
    sessionId: String(sessionId || ''),
    tier,
    summary: safeSummary,
    summaryDigest,
    sourceRefs,
    sourceDigests,
    sourceDigest,
    createdAt,
    state: 'active',
    historical: true,
  };
  const issues = validateContextBlock(block);
  if (issues.length) throw new Error(`invalid context block: ${issues.join('; ')}`);
  return Object.freeze(block);
}

export function replayContextBlocks(entries = []) {
  const blocks = new Map();
  for (const entry of (Array.isArray(entries) ? entries : [])) {
    if (entry?.type !== 'custom' || entry.customType !== CONTEXT_BLOCK_ENTRY_TYPE) continue;
    const data = entry.data;
    if (validateContextBlock(data).length) continue;
    if (data.state === 'retired') blocks.delete(data.blockId);
    else blocks.set(data.blockId, data);
  }
  return [...blocks.values()].sort((left, right) => (
    String(left.createdAt).localeCompare(String(right.createdAt)) || left.blockId.localeCompare(right.blockId)
  ));
}

export function protectedMessageRefs(items = []) {
  const list = Array.isArray(items) ? items : [];
  let latestUser = -1;
  for (let index = 0; index < list.length; index += 1) {
    if (list[index].role === 'user') latestUser = index;
  }
  if (latestUser < 0) return new Set(list.slice(Math.max(0, list.length - 1)).map(({ ref }) => ref));
  return new Set(list.slice(latestUser).map(({ ref }) => ref));
}

function toolCallIds(message) {
  if (!Array.isArray(message?.content)) return [];
  return message.content.filter((part) => part?.type === 'toolCall' && typeof part.id === 'string').map((part) => part.id);
}

export function compressionRangeToolPairIssue(items, start, end) {
  const list = Array.isArray(items) ? items : [];
  const range = list.slice(start, end + 1);
  const callIds = range.flatMap(({ message }) => toolCallIds(message));
  for (const callId of callIds) {
    const resultIndex = list.findIndex(({ message }) => message?.role === 'toolResult' && message.toolCallId === callId);
    if (resultIndex < start || resultIndex > end) return 'context compression would split a tool call from its result';
  }
  for (const item of range) {
    if (item.role === 'toolResult' && typeof item.message.toolCallId === 'string') {
      const callIndex = list.findIndex(({ message }) => message?.role === 'assistant' && toolCallIds(message).includes(item.message.toolCallId));
      if (callIndex < start || callIndex > end) return 'context compression would split a tool result from its call';
    }
  }
  return null;
}

export function branchEndsInCompleteTurn(entries = []) {
  const items = branchMessageItems(entries);
  const latestUser = items.reduce((latest, item, index) => item.role === 'user' ? index : latest, -1);
  const tail = items.at(-1);
  const incompleteTail = ['error', 'aborted', 'length', 'toolUse'].includes(String(tail?.message?.stopReason || ''));
  const terminalRole = tail?.role === 'assistant'
    || (tail?.role === 'bashExecution' && tail?.message?.cancelled !== true);
  return latestUser >= 0
    && latestUser < items.length - 1
    && terminalRole
    && !incompleteTail
    && !compressionRangeToolPairIssue(items, latestUser, items.length - 1);
}

export function resolveCompressionRange(items, startRef, endRef, blocks = [], options = {}) {
  const list = Array.isArray(items) ? items : [];
  const start = list.findIndex(({ ref }) => ref === startRef);
  const end = list.findIndex(({ ref }) => ref === endRef);
  if (start < 0 || end < 0) throw new Error('context compression refs are stale or unavailable; call status first');
  if (start > end) throw new Error('context compression startRef must precede endRef');
  const range = list.slice(start, end + 1);
  if (!range.length) throw new Error('context compression range is empty');
  const unsupported = [...new Set(range.filter(({ role }) => !isCompressibleRole(role)).map(({ role }) => role || '<empty>'))];
  if (unsupported.length) {
    throw new Error(`context compression range contains an unsupported message type: ${unsupported.join(', ')}`);
  }
  const allowSettledTail = options.allowSettledTail === true
    && end === list.length - 1
    && range[0]?.role === 'user'
    && branchEndsInCompleteTurn(list.map(({ message }, index) => ({
      type: 'message', id: `range-${index}`, message,
    })));
  const latestUser = list.reduce((latest, item, index) => item.role === 'user' ? index : latest, -1);
  if (end >= latestUser && !allowSettledTail) throw new Error('context compression may not include the current user turn');
  const rangeRefs = new Set(range.map(({ ref }) => ref));
  if (!allowSettledTail && [...protectedMessageRefs(list)].some((ref) => rangeRefs.has(ref))) {
    throw new Error('context compression range includes protected current-turn context');
  }
  for (const block of blocks) {
    const overlap = block.sourceRefs.some((ref) => rangeRefs.has(ref));
    if (overlap) throw new Error(`context compression overlaps existing block ${block.blockId}`);
  }
  const toolPairIssue = compressionRangeToolPairIssue(list, start, end);
  if (toolPairIssue) throw new Error(toolPairIssue);
  if (range[0].role !== 'user' || (!allowSettledTail && list[end + 1]?.role !== 'user')) {
    throw new Error('context compression must cover one or more complete prior user turns');
  }
  return {
    start,
    end,
    items: range,
    turnCount: range.filter(({ role }) => role === 'user').length,
  };
}

export function summarizeMessageForOutput(item, maxChars = 1_200) {
  const text = redactRetrospectiveText(item?.text || messageText(item?.message), { maxChars }).text;
  return {
    ref: item?.ref || '',
    role: item?.role || item?.message?.role || '',
    text,
    digest: item?.digest || messageDigest(item?.message),
  };
}

export function assertContextBlock(block) {
  const issues = validateContextBlock(block);
  if (issues.length) throw new Error(`invalid context block: ${issues.join('; ')}`);
  return block;
}
