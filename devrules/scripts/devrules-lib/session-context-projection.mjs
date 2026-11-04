const ATTEMPT_STATES = Object.freeze([
  'ready',
  'running',
  'awaiting-user-presence',
  'awaiting-external-change',
  'queued-resource',
  'blocked',
  'succeeded',
  'failed',
]);

function contextField(context, name) {
  const match = new RegExp(`(?:^|\\s)${name}=([^\\s<]+)`).exec(String(context || ''));
  return match ? match[1] : '';
}

function compactList(value) {
  const text = String(value || '');
  if (!text || text === '-') return [];
  return text
    .replace(/,\+\d+$/, '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function attemptFrom(value) {
  const text = String(value || '');
  for (const state of ATTEMPT_STATES) {
    const suffix = `:${state}`;
    if (text.endsWith(suffix)) {
      const key = text.slice(0, -suffix.length);
      return { key: key === '-' ? '' : key, state };
    }
  }
  return { key: '', state: text || 'unknown' };
}

function gateFrom(value) {
  const text = String(value || '');
  const separator = text.indexOf(':');
  if (separator < 0) return { status: text || 'unknown', reason: '' };
  return {
    status: text.slice(0, separator) || 'unknown',
    reason: text.slice(separator + 1) === '-' ? '' : text.slice(separator + 1),
  };
}

export function projectWorkflowSessionContext(snapshot = {}) {
  const status = String(snapshot.status || 'unknown');
  const sessionCount = Number.isSafeInteger(snapshot.sessionCount) ? snapshot.sessionCount : 0;
  if (status === 'none') {
    return {
      schemaVersion: 1,
      status: 'none',
      sessionCount: 0,
      sessionId: '',
      routes: [],
      missingObligationIds: [],
      authorizationReceiptIds: [],
      attempt: { key: '', state: 'ready' },
      lastGate: { status: 'not-run', reason: '' },
      source: 'workflow-session-context',
    };
  }
  if (status === 'ambiguous') {
    return {
      schemaVersion: 1,
      status: 'ambiguous',
      sessionCount,
      sessionId: '',
      routes: [],
      missingObligationIds: [],
      authorizationReceiptIds: [],
      attempt: { key: '', state: 'unknown' },
      lastGate: { status: 'unknown', reason: 'multiple-active-workflow-sessions' },
      source: 'workflow-session-context',
    };
  }
  if (status !== 'active') {
    return {
      schemaVersion: 1,
      status: 'unknown',
      sessionCount,
      sessionId: String(snapshot.sessionId || ''),
      routes: [],
      missingObligationIds: [],
      authorizationReceiptIds: [],
      attempt: { key: '', state: 'unknown' },
      lastGate: { status: 'unknown', reason: 'workflow-session-context-unavailable' },
      source: 'workflow-session-context',
    };
  }
  const context = String(snapshot.context || '');
  return {
    schemaVersion: 1,
    status: 'active',
    sessionCount: 1,
    sessionId: String(snapshot.sessionId || ''),
    routes: compactList(contextField(context, 'routes')),
    missingObligationIds: compactList(contextField(context, 'missing')),
    authorizationReceiptIds: compactList(contextField(context, 'authorizations')),
    attempt: attemptFrom(contextField(context, 'attempt')),
    lastGate: gateFrom(contextField(context, 'gate')),
    source: 'workflow-session-context',
  };
}
