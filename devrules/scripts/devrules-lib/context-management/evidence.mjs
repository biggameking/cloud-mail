import { assertNoKnownSecrets, redactRetrospectiveText, sha256, stableRef } from '../retrospective-privacy.mjs';
import { messageDigest, messageText } from './contract.mjs';
import { object, cleanLine, contentText, buildContextEvidenceToolCallIndex, classifyContextEvidence, contextEvidenceOutcome, CONTEXT_EVIDENCE_SCHEMA_VERSION, CONTEXT_EVIDENCE_MARKER, CONTEXT_EVIDENCE_CLASSES, CONTEXT_EVIDENCE_OUTCOMES, CONTEXT_EVIDENCE_DEFAULTS } from './evidence-classification.mjs';
import { collectDiagnostics, collectFailedTests, collectAnchors, collectMutations, summarizeEvidence } from './evidence-summary.mjs';
export { CONTEXT_EVIDENCE_SCHEMA_VERSION, CONTEXT_EVIDENCE_MARKER, CONTEXT_EVIDENCE_CLASSES, CONTEXT_EVIDENCE_OUTCOMES, CONTEXT_EVIDENCE_DEFAULTS, buildContextEvidenceToolCallIndex, classifyContextEvidence, contextEvidenceOutcome } from './evidence-classification.mjs';

function redactedEvidenceView(raw) {
  const view = redactRetrospectiveText(raw.replace(/\r/g, ''), {
    maxChars: Number.MAX_SAFE_INTEGER,
    preserveWhitespace: true,
  });
  if (view.truncated || assertNoKnownSecrets(view.text).length) throw new Error('context evidence redaction failed');
  return view;
}

function evidenceSourceDigest(message) {
  return `sha256:${messageDigest(message)}`;
}

function evidenceIdentity(message, call, evidenceClass) {
  const sourceDigest = evidenceSourceDigest(message);
  const toolCallId = String(message.toolCallId || call.id || '');
  return {
    sourceDigest,
    toolCallId,
    evidenceId: stableRef('ctx-evidence', `${toolCallId}\0${sourceDigest}\0${evidenceClass}`, 24),
  };
}

export function validateContextEvidenceEnvelope(envelope) {
  const issues = [];
  if (!object(envelope)) return ['envelope must be an object'];
  if (envelope.schemaVersion !== CONTEXT_EVIDENCE_SCHEMA_VERSION) issues.push('unsupported schemaVersion');
  if (!/^ctx-evidence-[a-f0-9]{24}$/.test(String(envelope.evidenceId || ''))) issues.push('invalid evidenceId');
  if (!CONTEXT_EVIDENCE_CLASSES.includes(envelope.class)) issues.push('invalid class');
  if (!CONTEXT_EVIDENCE_OUTCOMES.includes(envelope.outcome)) issues.push('invalid outcome');
  if (typeof envelope.tool !== 'string' || envelope.tool.length > 200) issues.push('invalid tool');
  if (typeof envelope.summary !== 'string' || !envelope.summary || envelope.summary.length > CONTEXT_EVIDENCE_DEFAULTS.maxSummaryChars) issues.push('invalid summary');
  if (!object(envelope.rawRef) || !/^sha256:[a-f0-9]{64}$/.test(String(envelope.rawRef.sourceDigest || ''))) issues.push('invalid rawRef');
  if (!Array.isArray(envelope.anchors) || envelope.anchors.length > CONTEXT_EVIDENCE_DEFAULTS.maxAnchorCount) issues.push('invalid anchors');
  if (!object(envelope.mutations)) issues.push('invalid mutations');
  if (!Array.isArray(envelope.diagnostics) || envelope.diagnostics.length > CONTEXT_EVIDENCE_DEFAULTS.maxDiagnosticCount) issues.push('invalid diagnostics');
  if (assertNoKnownSecrets(JSON.stringify(envelope)).length) issues.push('contains prohibited private data');
  return [...new Set(issues)];
}

export function createContextEvidenceEnvelope({ message, call = {}, index = 0, options = {} } = {}) {
  if (!object(message) || message.role !== 'toolResult') throw new Error('context evidence requires a toolResult message');
  const config = { ...CONTEXT_EVIDENCE_DEFAULTS, ...options };
  const text = messageText(message);
  const evidenceClass = classifyContextEvidence(call, text);
  const status = contextEvidenceOutcome(message, evidenceClass, text);
  // Sanitize complete spans before line-oriented summaries or pagination.
  const safeText = redactedEvidenceView(text).text;
  const lines = safeText.split('\n');
  const failedTests = collectFailedTests(lines, config.maxDiagnosticCount);
  const diagnostics = collectDiagnostics(lines, evidenceClass, config.maxDiagnosticCount);
  const summary = summarizeEvidence(safeText, evidenceClass, status, failedTests, diagnostics, config.maxSummaryChars);
  const { sourceDigest, toolCallId, evidenceId } = evidenceIdentity(message, call, evidenceClass);
  const envelope = Object.freeze({
    schemaVersion: CONTEXT_EVIDENCE_SCHEMA_VERSION,
    evidenceId,
    tool: cleanLine(message.toolName || call.name || 'unknown', 200) || 'unknown',
    toolCallId,
    class: evidenceClass,
    outcome: status.outcome,
    exitCode: status.exitCode,
    timedOut: status.timedOut,
    cancelled: status.cancelled,
    zeroMatches: status.zeroMatches === true,
    summary,
    anchors: Object.freeze(collectAnchors({
      text: safeText,
      call,
      failedTests,
      diagnostics,
      maxAnchorCount: config.maxAnchorCount,
    })),
    mutations: Object.freeze(collectMutations(call, evidenceClass, status.outcome)),
    diagnostics: Object.freeze(diagnostics),
    rawRef: Object.freeze({
      kind: 'pi-session-message',
      sourceDigest,
      toolCallId,
      sourceIndex: index,
      characters: text.length,
      complete: true,
    }),
  });
  const issues = validateContextEvidenceEnvelope(envelope);
  if (issues.length) throw new Error(`invalid context evidence envelope: ${issues.join('; ')}`);
  return envelope;
}

export function renderContextEvidenceEnvelope(envelope) {
  const exit = envelope.exitCode === null || envelope.exitCode === undefined ? '' : ` exit=${envelope.exitCode}`;
  const flags = [envelope.timedOut ? 'timeout' : '', envelope.cancelled ? 'cancelled' : '', envelope.zeroMatches ? 'zero-matches' : '']
    .filter(Boolean)
    .join(',');
  const mutationLines = [
    envelope.mutations.read.length ? `read=${envelope.mutations.read.join(', ')}` : '',
    envelope.mutations.written.length ? `written=${envelope.mutations.written.join(', ')}` : '',
    envelope.mutations.deleted.length ? `deleted=${envelope.mutations.deleted.join(', ')}` : '',
  ].filter(Boolean);
  return [
    `[${CONTEXT_EVIDENCE_MARKER} id=${envelope.evidenceId} source=${envelope.rawRef.sourceDigest}]`,
    `Outcome: ${envelope.outcome}${exit}${flags ? ` (${flags})` : ''}`,
    `Class: ${envelope.class} | Tool: ${envelope.tool}`,
    mutationLines.length ? `Mutations: ${mutationLines.join(' | ')}` : '',
    '',
    envelope.summary,
    '',
    `Raw evidence remains in the Pi session. Recover with devrules_context_evidence(evidence_id="${envelope.evidenceId}").`,
  ].filter((line, index, array) => line !== '' || (index > 0 && array[index - 1] !== '')).join('\n').trim();
}

function alreadyProjected(message) {
  return contentText(message?.content).includes(`[${CONTEXT_EVIDENCE_MARKER} `);
}

function projectionDecision(text, rendered, envelope, config) {
  const minimum = envelope.outcome === 'fail' ? config.failureMinSourceChars : config.minSourceChars;
  if (text.length < minimum) return { project: false, reason: 'small-output' };
  if (rendered.length >= text.length * config.minReductionRatio) return { project: false, reason: 'insufficient-reduction' };
  return { project: true, reason: 'admitted' };
}

export function projectToolEvidenceMessages(messages = [], options = {}) {
  const list = Array.isArray(messages) ? messages : [];
  const config = { ...CONTEXT_EVIDENCE_DEFAULTS, ...options };
  const calls = buildContextEvidenceToolCallIndex(list);
  const projectedMessages = [];
  const evidence = [];
  let replacedMessageCount = 0;
  let originalCharacters = 0;
  let projectedCharacters = 0;
  let reducerFailures = 0;

  for (const [index, message] of list.entries()) {
    if (message?.role !== 'toolResult' || alreadyProjected(message)) {
      projectedMessages.push(message);
      continue;
    }
    const text = messageText(message);
    originalCharacters += text.length;
    const call = calls.get(String(message.toolCallId || '')) || {
      id: String(message.toolCallId || ''),
      name: String(message.toolName || ''),
      arguments: {},
    };
    let envelope;
    try {
      envelope = createContextEvidenceEnvelope({ message, call, index, options: config });
    } catch {
      reducerFailures += 1;
      projectedCharacters += text.length;
      projectedMessages.push(message);
      continue;
    }
    const rendered = renderContextEvidenceEnvelope(envelope);
    const decision = projectionDecision(text, rendered, envelope, config);
    evidence.push(Object.freeze({ envelope, decision }));
    if (!decision.project) {
      projectedCharacters += text.length;
      projectedMessages.push(message);
      continue;
    }
    replacedMessageCount += 1;
    projectedCharacters += rendered.length;
    projectedMessages.push({
      ...message,
      content: [{ type: 'text', text: rendered }],
      details: {
        ...(object(message.details) ? message.details : {}),
        devrulesContextEvidence: {
          schemaVersion: CONTEXT_EVIDENCE_SCHEMA_VERSION,
          evidenceId: envelope.evidenceId,
          sourceDigest: envelope.rawRef.sourceDigest,
          originalCharacters: text.length,
          projectedCharacters: rendered.length,
        },
      },
    });
  }

  return Object.freeze({
    messages: projectedMessages,
    projected: replacedMessageCount > 0,
    replacedMessageCount,
    evidenceCount: evidence.length,
    reducerFailures,
    failOpenCount: reducerFailures,
    originalCharacters,
    projectedCharacters,
    savedCharacters: Math.max(0, originalCharacters - projectedCharacters),
    evidence: Object.freeze(evidence),
  });
}

export function applyContextEvidenceRollout(messages = [], options = {}) {
  const mode = options.mode || 'shadow';
  if (!['off', 'shadow', 'active'].includes(mode)) throw new Error(`unsupported context evidence mode: ${mode}`);
  const original = Array.isArray(messages) ? messages : [];
  if (mode === 'off') {
    return Object.freeze({ mode, messages: original, projected: false, telemetry: null });
  }
  try {
    const projection = projectToolEvidenceMessages(original, options.admission || {});
    const telemetry = Object.freeze({
      mode,
      evidenceCount: projection.evidenceCount,
      replacedMessageCount: projection.replacedMessageCount,
      originalCharacters: projection.originalCharacters,
      projectedCharacters: projection.projectedCharacters,
      savedCharacters: projection.savedCharacters,
      reducerFailures: projection.reducerFailures,
      failOpenCount: projection.failOpenCount,
    });
    return Object.freeze({
      mode,
      messages: mode === 'active' ? projection.messages : original,
      projected: mode === 'active' && projection.projected,
      telemetry,
    });
  } catch (error) {
    return Object.freeze({
      mode,
      messages: original,
      projected: false,
      telemetry: Object.freeze({
        mode,
        reducerFailures: 1,
        failOpenCount: 1,
        errorClass: error?.name || 'Error',
      }),
    });
  }
}

export function contextEvidenceStatus(messages = [], options = {}) {
  const projection = projectToolEvidenceMessages(messages, options);
  return Object.freeze({
    schemaVersion: CONTEXT_EVIDENCE_SCHEMA_VERSION,
    operation: 'context-evidence-status',
    toolResultCount: projection.evidenceCount,
    compressibleToolResultCount: projection.replacedMessageCount,
    originalCharacters: projection.originalCharacters,
    projectedCharacters: projection.projectedCharacters,
    savedCharacters: projection.savedCharacters,
    reducerFailures: projection.reducerFailures,
    failOpenCount: projection.failOpenCount,
    evidence: Object.freeze(projection.evidence.map(({ envelope, decision }) => ({
      evidenceId: envelope.evidenceId,
      tool: envelope.tool,
      class: envelope.class,
      outcome: envelope.outcome,
      sourceCharacters: envelope.rawRef.characters,
      decision: decision.reason,
    }))),
  });
}

function splitsSurrogatePair(text, offset) {
  const before = text.charCodeAt(offset - 1);
  const after = text.charCodeAt(offset);
  return before >= 0xD800 && before <= 0xDBFF && after >= 0xDC00 && after <= 0xDFFF;
}

export function recoverContextEvidence(messages = [], evidenceId, options = {}) {
  const wanted = String(evidenceId || '');
  if (!/^ctx-evidence-[a-f0-9]{24}$/.test(wanted)) throw new Error('evidenceId is invalid');
  const offset = options.offset === undefined ? 0 : options.offset;
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('recovery offset is invalid');
  const expectedViewDigest = options.expectedViewDigest;
  if (expectedViewDigest !== undefined && (typeof expectedViewDigest !== 'string'
    || !/^sha256:[a-f0-9]{64}$/.test(expectedViewDigest))) throw new Error('recovery view digest is invalid');
  if (offset > 0 && expectedViewDigest === undefined) throw new Error('continuing recovery requires the previous view digest');
  const list = Array.isArray(messages) ? messages : [];
  const calls = buildContextEvidenceToolCallIndex(list);
  let selected;
  for (const [index, message] of list.entries()) {
    if (message?.role !== 'toolResult') continue;
    const call = calls.get(String(message.toolCallId || '')) || {
      id: String(message.toolCallId || ''),
      name: String(message.toolName || ''),
      arguments: {},
    };
    const evidenceClass = classifyContextEvidence(call, messageText(message));
    if (evidenceIdentity(message, call, evidenceClass).evidenceId !== wanted) continue;
    if (selected) throw new Error('context evidence identity is ambiguous on current branch');
    selected = { message, call, index };
  }
  if (!selected) throw new Error(`context evidence not found on current branch: ${wanted}`);
  // Validate only the selected envelope; an unrelated malformed record must not
  // block recovery or make us silently choose a different matching receipt.
  const envelope = createContextEvidenceEnvelope({ ...selected, options });
  const message = selected.message;
  const raw = messageText(message);
  const maxChars = Math.trunc(Math.max(1_000, Math.min(48_000, Number(options.maxChars) || CONTEXT_EVIDENCE_DEFAULTS.maxRecoverChars)));
  // Redact the complete message BEFORE cutting a page. Otherwise a token or
  // multiline PEM split by the page boundary can escape recognition.
  const view = redactedEvidenceView(raw);
  // Include observed evidence state, not just text: a changed exit receipt
  // must invalidate the continuation even when the source body is identical.
  const viewDigest = `sha256:${sha256(JSON.stringify({ version: 1, envelope, text: view.text }))}`;
  if (expectedViewDigest !== undefined && expectedViewDigest !== viewDigest) throw new Error('context recovery view changed; restart from offset 0');
  if (offset > view.text.length || splitsSurrogatePair(view.text, offset)) throw new Error('recovery offset is outside the view or splits a character');
  let end = Math.min(view.text.length, offset + maxChars);
  if (splitsSurrogatePair(view.text, end)) end -= 1;
  const recovered = view.text.slice(offset, end);
  const hasMore = end < view.text.length;
  return Object.freeze({
    schemaVersion: CONTEXT_EVIDENCE_SCHEMA_VERSION,
    operation: 'recover-context-evidence',
    evidence: envelope,
    recoveredText: recovered,
    recoveredCharacters: recovered.length,
    sourceCharacters: raw.length,
    viewCharacters: view.text.length,
    viewDigest,
    offsetUnit: 'utf16-code-unit',
    offset,
    nextOffset: hasMore ? end : null,
    hasMore,
    redacted: view.redactionCount > 0,
    truncated: offset > 0 || hasMore,
  });
}
