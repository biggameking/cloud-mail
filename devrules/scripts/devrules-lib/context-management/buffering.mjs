import { sha256, stableRef } from '../retrospective-privacy.mjs';
import { validateProjectMemoryBundle } from '../project-memory/index.mjs';
import { normalizeCacheUsage } from './cache-policy.mjs';
import {
  buildMessageIndex,
  createContextBlock,
  findContextRange,
  resolveCompressionRange,
} from './contract.mjs';
import { projectMemoryCompactionSourceCharacters } from './memory-bridge.mjs';

export const CONTEXT_OBSERVATION_BUFFER_ENTRY_TYPE = 'devrules-context-observation-buffer';
export const CONTEXT_OBSERVATION_BUFFER_ACTIVATION_TYPE = 'devrules-context-observation-buffer-activation';
export const CONTEXT_BUFFER_DEFAULTS = Object.freeze({
  bufferOnIdle: true,
  bufferTurnCount: 4,
  bufferCharacterCount: 8_000,
  maxBufferedObservations: 4,
  maxSourceMessages: 24,
  maxSourceCharacters: 40_000,
  // Same escape as the compression planner: one oversized complete turn must not
  // starve idle observation forever. The summarizer prompt stays clipped by its own
  // source budget, so admitting it does not send an unbounded request.
  emergencySourceCharacters: 160_000,
});

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function validateObservationBuffer(buffer) {
  const issues = [];
  if (!object(buffer)) return ['buffer must be an object'];
  if (buffer.schemaVersion !== 1) issues.push('unsupported schemaVersion');
  if (!/^ctx-buffer-[a-f0-9]{24}$/.test(String(buffer.bufferId || ''))) issues.push('invalid bufferId');
  if (typeof buffer.sessionId !== 'string' || buffer.sessionId.length > 200) issues.push('invalid sessionId');
  if (!Array.isArray(buffer.sourceRefs) || buffer.sourceRefs.length === 0) issues.push('invalid sourceRefs');
  if (buffer.sourceRefs?.some((ref) => !/^ctx-msg-[a-f0-9]{24}-\d+$/.test(String(ref || '')))) issues.push('invalid sourceRefs');
  if (!Array.isArray(buffer.sourceDigests) || buffer.sourceDigests.length !== buffer.sourceRefs?.length) issues.push('invalid sourceDigests');
  if (buffer.sourceDigests?.some((digest) => !/^[a-f0-9]{64}$/.test(String(digest || '')))) issues.push('invalid sourceDigests');
  if (!/^sha256:[a-f0-9]{64}$/.test(String(buffer.sourceDigest || ''))) issues.push('invalid sourceDigest');
  if (Array.isArray(buffer.sourceDigests)
    && buffer.sourceDigest !== `sha256:${sha256(buffer.sourceDigests.join('\n'))}`) issues.push('sourceDigest does not match sourceDigests');
  if (validateProjectMemoryBundle(buffer.bundle).length) issues.push('invalid project memory bundle');
  if (buffer.bundle?.source?.sourceDigest !== buffer.sourceDigest) issues.push('buffer source does not match memory bundle');
  if (typeof buffer.modelKey !== 'string' || buffer.modelKey.length > 200) issues.push('invalid modelKey');
  if (!object(buffer.usage)) issues.push('invalid usage');
  if (typeof buffer.createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(buffer.createdAt)) issues.push('invalid createdAt');
  if (buffer.state !== 'buffered') issues.push('invalid state');
  return [...new Set(issues)];
}

export function createObservationBuffer({
  sessionId = '',
  sourceItems = [],
  bundle,
  modelKey = '',
  usage = {},
  createdAt = new Date().toISOString(),
} = {}) {
  const items = Array.isArray(sourceItems) ? sourceItems : [];
  if (!items.length) throw new Error('observation buffer requires source items');
  const sourceRefs = items.map(({ ref }) => ref);
  const sourceDigests = items.map(({ digest }) => digest);
  const sourceDigest = `sha256:${sha256(sourceDigests.join('\n'))}`;
  const buffer = Object.freeze({
    schemaVersion: 1,
    bufferId: stableRef('ctx-buffer', `${sessionId}\0${sourceDigest}\0${bundle?.bundleId || ''}`, 24),
    sessionId: String(sessionId || ''),
    sourceRefs: Object.freeze(sourceRefs),
    sourceDigests: Object.freeze(sourceDigests),
    sourceDigest,
    bundle,
    modelKey: String(modelKey || '').slice(0, 200),
    usage: normalizeCacheUsage(usage),
    createdAt,
    state: 'buffered',
  });
  const issues = validateObservationBuffer(buffer);
  if (issues.length) throw new Error(`invalid observation buffer: ${issues.join('; ')}`);
  return buffer;
}

export function replayObservationBuffers(entries = []) {
  const active = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry?.type !== 'custom') continue;
    if (entry.customType === CONTEXT_OBSERVATION_BUFFER_ENTRY_TYPE) {
      if (validateObservationBuffer(entry.data).length === 0) active.set(entry.data.bufferId, entry.data);
    } else if (entry.customType === CONTEXT_OBSERVATION_BUFFER_ACTIVATION_TYPE) {
      active.delete(String(entry.data?.bufferId || ''));
    }
  }
  return [...active.values()];
}

export function planObservationBuffer(status, items = [], entries = [], overrides = {}) {
  const options = { ...CONTEXT_BUFFER_DEFAULTS, ...overrides };
  if (options.bufferOnIdle === false) return Object.freeze({ triggered: false, reason: 'disabled' });
  const active = replayObservationBuffers(entries);
  if (active.length >= Number(options.maxBufferedObservations || CONTEXT_BUFFER_DEFAULTS.maxBufferedObservations)) {
    return Object.freeze({ triggered: false, reason: 'buffer-limit' });
  }
  const bufferedRefs = new Set(active.flatMap((buffer) => buffer.sourceRefs));
  const ranges = (Array.isArray(status?.compressibleRanges) ? status.compressibleRanges : [])
    .filter((range) => !bufferedRefs.has(range.startRef) && !bufferedRefs.has(range.endRef));
  const byRef = new Map((Array.isArray(items) ? items : []).map((item, index) => [item.ref, index]));
  const selected = [];
  const selectedItems = [];
  let characters = 0;
  let deferredReason = null;
  let escalatedOversizedTurn = false;
  for (const [index, range] of ranges.entries()) {
    const start = byRef.get(range.startRef);
    const end = byRef.get(range.endRef);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) continue;
    const source = items.slice(start, end + 1);
    const nextItems = [...selectedItems, ...source];
    const nextCharacters = projectMemoryCompactionSourceCharacters(nextItems);
    if (nextItems.length > Number(options.maxSourceMessages || CONTEXT_BUFFER_DEFAULTS.maxSourceMessages)
      || nextCharacters > Number(options.maxSourceCharacters || CONTEXT_BUFFER_DEFAULTS.maxSourceCharacters)) {
      if (index === 0 && !selected.length
        && nextCharacters <= Number(options.emergencySourceCharacters || CONTEXT_BUFFER_DEFAULTS.emergencySourceCharacters)) {
        escalatedOversizedTurn = true;
        selected.push({ ...range, items: source });
        selectedItems.push(...source);
        characters += source.reduce((sum, item) => sum + String(item.text || '').length, 0);
        break;
      }
      deferredReason = selected.length ? null : 'oldest-complete-turn-exceeds-observation-bound';
      break;
    }
    selected.push({ ...range, items: source });
    selectedItems.push(...source);
    characters += source.reduce((sum, item) => sum + String(item.text || '').length, 0);
    if (selected.length >= Number(options.bufferTurnCount || CONTEXT_BUFFER_DEFAULTS.bufferTurnCount)
      || characters >= Number(options.bufferCharacterCount || CONTEXT_BUFFER_DEFAULTS.bufferCharacterCount)) break;
  }
  const triggered = selected.length > 0 && (
    selected.length >= Number(options.bufferTurnCount || CONTEXT_BUFFER_DEFAULTS.bufferTurnCount)
    || characters >= Number(options.bufferCharacterCount || CONTEXT_BUFFER_DEFAULTS.bufferCharacterCount)
  );
  return Object.freeze({
    schemaVersion: 1,
    operation: 'observation-buffer-plan',
    triggered,
    reason: triggered ? 'idle-buffer-threshold' : deferredReason || 'below-buffer-threshold',
    startRef: triggered ? selected[0].startRef : null,
    endRef: triggered ? selected.at(-1).endRef : null,
    turnCount: triggered ? selected.length : 0,
    sourceMessageCount: triggered ? selected.reduce((sum, range) => sum + range.items.length, 0) : 0,
    sourceCharacterCount: triggered ? characters : 0,
    escalatedOversizedTurn: triggered ? escalatedOversizedTurn : false,
  });
}

export function selectObservationBuffer(entries, items, compressionPlan, blocks = []) {
  if (!compressionPlan?.triggered || !compressionPlan.startRef || !compressionPlan.endRef) return null;
  const list = Array.isArray(items) ? items : buildMessageIndex([]);
  const selectedRange = resolveCompressionRange(
    list,
    compressionPlan.startRef,
    compressionPlan.endRef,
    blocks,
    { allowSettledTail: false },
  );
  const selectedRefs = new Set(selectedRange.items.map(({ ref }) => ref));
  for (const buffer of replayObservationBuffers(entries)) {
    if (buffer.sourceRefs.every((ref) => selectedRefs.has(ref))) {
      const match = findContextRange(list, buffer.sourceRefs, buffer.sourceDigests);
      if (match) return Object.freeze({ buffer, range: match });
    }
  }
  return null;
}

export function activateObservationBuffer(selection, { sessionId = '', tier = 'T1' } = {}) {
  if (!selection?.buffer || !selection?.range) throw new Error('observation buffer activation requires a valid selection');
  return createContextBlock({
    sessionId,
    sourceItems: selection.range.items,
    summary: selection.buffer.bundle.summary,
    tier,
  });
}
