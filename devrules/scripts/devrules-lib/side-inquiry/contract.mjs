import crypto from 'node:crypto';

export const SIDE_INQUIRY_SCHEMA_VERSION = 1;
export const SIDE_INQUIRY_RETENTION_POLICIES = Object.freeze(['ephemeral-session']);
export const SIDE_INQUIRY_INPUT_KINDS = Object.freeze(['question', 'follow-up', 'steering']);
export const SIDE_INQUIRY_TRANSFER_KINDS = Object.freeze(['latest', 'suffix', 'line-range', 'text-range', 'entire']);
export const SIDE_INQUIRY_TRANSFER_OPERATIONS = Object.freeze(['append', 'replace']);
export const SIDE_INQUIRY_CONTEXT_LABEL = 'discussion context, not completed work';

const THINKING_LEVELS = Object.freeze(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

export function sideInquiryDigest(value) {
  const input = typeof value === 'string' ? value : JSON.stringify(canonical(value));
  return `sha256:${crypto.createHash('sha256').update(input).digest('hex')}`;
}

export function deepFreezeSideInquiry(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreezeSideInquiry(child);
  return Object.freeze(value);
}

function replacement(label) {
  return `[REDACTED:${label}]`;
}

export function redactSideInquirySecrets(value) {
  let text = String(value ?? '');
  const patterns = [
    [/(-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----)[\s\S]*?(-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----)/gi, replacement('PRIVATE_KEY')],
    [/(\bAuthorization\s*:\s*Bearer\s+)[^\s,;]+/gi, `$1${replacement('BEARER_TOKEN')}`],
    [/(\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|password|passwd|client[_-]?secret|private[_-]?key)\b\s*[=:]\s*["']?)([^\s,"'};]+)/gi, `$1${replacement('SECRET')}`],
    [/\b(?:sk|pk)-(?:live|test|proj)?-?[A-Za-z0-9_-]{12,}\b/g, replacement('API_KEY')],
    [/\b(?:ghp|gho|ghu|ghs|github_pat|glpat|xox[baprs])-[_A-Za-z0-9]{10,}\b/g, replacement('TOKEN')],
    [/\bAKIA[0-9A-Z]{16}\b/g, replacement('ACCESS_KEY')],
    [/(https?:\/\/[^\s/:]+:)[^\s@/]+@/gi, `$1${replacement('PASSWORD')}@`],
    [/([?&](?:api[_-]?key|access[_-]?token|token|secret|password)=)[^&#\s]+/gi, `$1${replacement('SECRET')}`],
  ];
  for (const [pattern, next] of patterns) text = text.replace(pattern, next);
  return text;
}

function textFromContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.flatMap((part) => (
    part?.type === 'text' && typeof part.text === 'string' ? [part.text] : []
  )).join('\n');
}

function normalizedEntry(entry, index) {
  const type = String(entry?.type || 'unknown');
  if (type === 'message') {
    const role = String(entry?.message?.role || 'unknown');
    const content = redactSideInquirySecrets(textFromContent(entry?.message?.content));
    return content ? { index, type, role, content } : null;
  }
  if (type === 'custom_message') {
    const content = redactSideInquirySecrets(textFromContent(entry?.content));
    return content ? { index, type, role: 'context', customType: String(entry?.customType || ''), content } : null;
  }
  if (type === 'compaction' || type === 'branch_summary') {
    const content = redactSideInquirySecrets(entry?.summary || '');
    return content ? { index, type, role: 'summary', content } : null;
  }
  return null;
}

export function sideInquiryTranscriptDigest(entries) {
  return sideInquiryDigest(JSON.stringify(Array.isArray(entries) ? entries : []));
}

export function createSideInquirySnapshot(input = {}) {
  const entries = Array.isArray(input.entries) ? input.entries : [];
  const normalizedEntries = entries.flatMap((entry, index) => {
    const normalized = normalizedEntry(entry, index);
    return normalized ? [normalized] : [];
  });
  const source = {
    sessionId: String(input.sessionId || ''),
    branchId: String(input.branchId || input.leafId || ''),
    leafId: String(input.leafId || ''),
    transcriptDigest: sideInquiryTranscriptDigest(entries),
  };
  if (!source.sessionId) throw new Error('side inquiry snapshot requires a sessionId');
  const semantic = {
    schemaVersion: SIDE_INQUIRY_SCHEMA_VERSION,
    source,
    entries: normalizedEntries,
  };
  const digest = sideInquiryDigest(semantic);
  return deepFreezeSideInquiry({
    ...semantic,
    digest,
    ref: `memory://devrules/side-inquiry/snapshot/${digest.slice('sha256:'.length)}`,
  });
}

function modelIdentity(model) {
  if (!model) return '';
  if (typeof model === 'string') return model;
  const provider = String(model.provider || '').trim();
  const id = String(model.id || model.modelId || '').trim();
  return provider && id ? `${provider}/${id}` : id;
}

function normalizeAvailableModel(model) {
  const nested = model?.model || model;
  return {
    id: modelIdentity(nested),
    model: nested,
    thinkingLevel: model?.thinkingLevel,
  };
}

function supportedThinkingLevels(model) {
  if (!model?.reasoning) return ['off'];
  return THINKING_LEVELS.filter((level) => {
    const mapped = model.thinkingLevelMap?.[level];
    if (mapped === null) return false;
    if (level === 'xhigh' || level === 'max') return mapped !== undefined;
    return true;
  });
}

export function resolveSideInquiryModel(options = {}) {
  const requestedModel = String(options.requestedModel || '').trim();
  const requestedEffort = String(options.requestedEffort || '').trim().toLowerCase();
  const fallback = String(options.fallback || 'cancel').trim().toLowerCase();
  if (!['cancel', 'current'].includes(fallback)) throw new Error('side inquiry model fallback must be cancel or current');
  if (requestedEffort && !THINKING_LEVELS.includes(requestedEffort)) {
    throw new Error(`unsupported side inquiry effort: ${requestedEffort}`);
  }
  const available = (options.availableModels || []).map(normalizeAvailableModel).filter(({ id }) => id);
  const current = normalizeAvailableModel(options.currentModel);
  let selected = requestedModel ? available.find(({ id }) => id === requestedModel) : current;
  let fallbackUsed = false;
  let fallbackReason = null;
  if (!selected?.id) {
    if (fallback !== 'current' || !current.id) {
      const error = new Error(requestedModel
        ? `requested side inquiry model is unavailable: ${requestedModel}`
        : 'no side inquiry model is available');
      error.code = 'SIDE_MODEL_UNAVAILABLE';
      throw error;
    }
    selected = current;
    fallbackUsed = true;
    fallbackReason = requestedModel ? 'requested-model-unavailable' : 'available-model-list-empty';
  }
  const currentEffort = String(options.currentEffort || current.thinkingLevel || 'medium').toLowerCase();
  let effort = requestedEffort || currentEffort;
  if (!supportedThinkingLevels(selected.model).includes(effort)) {
    if (fallback !== 'current') {
      const error = new Error(`requested side inquiry effort is unavailable for ${selected.id}: ${effort}`);
      error.code = 'SIDE_EFFORT_UNAVAILABLE';
      throw error;
    }
    fallbackUsed = true;
    fallbackReason = 'requested-effort-unavailable';
    if (current.id) selected = current;
    effort = supportedThinkingLevels(selected.model).includes(currentEffort) ? currentEffort : 'off';
  }
  // The host-owned model descriptor is an opaque runtime handle. Freeze only
  // the portable selection receipt; mutating/freeze-walking a host registry
  // object would couple this Kernel to one Agent implementation.
  return Object.freeze({
    requested: Object.freeze({ model: requestedModel || null, effort: requestedEffort || null, fallback }),
    resolved: Object.freeze({ model: selected.id, effort }),
    fallbackUsed,
    fallbackReason,
    model: selected.model,
  });
}

export function assertSideInquiryLineage(thread, input = {}) {
  if (!thread || !['open', 'running', 'idle'].includes(thread.status)) {
    const error = new Error(`side inquiry is not transferable: ${thread?.status || 'missing'}`);
    error.code = 'SIDE_THREAD_NOT_OPEN';
    throw error;
  }
  const observed = {
    sessionId: String(input.sessionId || ''),
    branchId: String(input.branchId || input.leafId || ''),
    leafId: String(input.leafId || ''),
    transcriptDigest: String(input.transcriptDigest || ''),
  };
  for (const key of ['sessionId', 'branchId', 'leafId', 'transcriptDigest']) {
    if (observed[key] !== thread.source[key]) {
      const error = new Error(`side inquiry context is stale: ${key} changed`);
      error.code = 'SIDE_CONTEXT_STALE';
      throw error;
    }
  }
  return true;
}

export function cloneFrozenSideInquiry(value) {
  return deepFreezeSideInquiry(structuredClone(value));
}
