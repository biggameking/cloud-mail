import { sha256, stableRef } from './retrospective-privacy.mjs';
import { parseJsonl } from './retrospective-source-jsonl.mjs';
import { readJsonSafe, stringsFromContent, sanitizedEvent, retainEvent, TERMINAL_RECORD_TYPES, sessionCompletion, parsedProjectIdentity, normalizedRole, normalizedTimestamp } from './retrospective-source-shared.mjs';

function codexParent(payload) {
  const source = payload?.source || payload?.thread_source;
  if (source && typeof source === 'object') {
    return String(source?.subagent?.thread_spawn?.parent_thread_id || source?.parent_thread_id || '');
  }
  if (typeof source === 'string' && source.startsWith('{')) {
    try {
      const value = JSON.parse(source);
      return String(value?.subagent?.thread_spawn?.parent_thread_id || value?.parent_thread_id || '');
    } catch {
      return '';
    }
  }
  return '';
}

function codexRoleAndTexts(payload) {
  const type = String(payload?.type || '');
  if (type === 'user_message') return { role: 'user', texts: stringsFromContent(payload.message || payload.content || '') };
  if (type === 'agent_message') return { role: 'assistant', texts: stringsFromContent(payload.message || payload.content || '') };
  if (type === 'function_call' || type === 'custom_tool_call') {
    return { role: 'tool-call', texts: stringsFromContent(payload.arguments || payload.input || payload.name || '') };
  }
  if (type === 'function_call_output' || type === 'custom_tool_call_output') {
    return { role: 'tool-output', texts: stringsFromContent(payload.output || payload.content || '') };
  }
  if (['reasoning', 'context', 'turn_context', 'task_started', 'task_complete'].includes(type)) {
    return { role: '', texts: [] };
  }
  if (['user', 'assistant', 'system', 'tool'].includes(payload?.role)) {
    return { role: payload.role, texts: stringsFromContent(payload.content || payload.message || '') };
  }
  return { role: '', texts: [] };
}

export async function parseCodexUnit(unit, options) {
  let sessionId = String(options.previousSession?.sessionId || '');
  let parentSessionId = String(options.previousSession?.parentSessionId || '');
  let projectPath = '';
  let firstAt = '';
  let lastAt = '';
  let model = String(options.previousSession?.model || '');
  let terminalAt = '';
  let terminalReason = '';
  const schemaTypes = new Set();
  const events = [];
  const result = await parseJsonl(unit.files[0], async (record, index) => {
    const payload = record?.payload || {};
    const topType = String(record?.type || '');
    const payloadType = String(payload?.type || '');
    schemaTypes.add(`${topType}:${payloadType}`);
    const timestamp = normalizedTimestamp(record?.timestamp || payload?.timestamp);
    if (timestamp && (!firstAt || timestamp < firstAt)) firstAt = timestamp;
    if (timestamp && (!lastAt || timestamp > lastAt)) lastAt = timestamp;
    if (topType === 'session_meta') {
      sessionId = String(payload.id || payload.session_id || sessionId);
      projectPath = String(payload.cwd || projectPath);
      parentSessionId = codexParent(payload) || parentSessionId;
    }
    if (topType === 'turn_context') {
      projectPath = String(payload.cwd || projectPath);
      model = String(payload.model || model);
    }
    if (TERMINAL_RECORD_TYPES.has(topType) || TERMINAL_RECORD_TYPES.has(payloadType)) {
      terminalAt = timestamp || terminalAt;
      terminalReason = 'explicit-terminal-marker';
    }
    const extracted = codexRoleAndTexts(payload);
    for (const text of extracted.texts) {
      const event = sanitizedEvent(sessionId || unit.unitRef, extracted.role, text, timestamp, index, options);
      retainEvent(events, event, options);
    }
  }, options);
  const identity = await parsedProjectIdentity(projectPath, options);
  return {
    sessionId: sessionId || unit.unitRef,
    parentSessionId,
    sourceId: unit.sourceId,
    ...identity,
    firstAt,
    lastAt,
    model,
    events,
    recordCount: result.recordCount,
    malformedCount: result.malformedCount,
    completion: sessionCompletion(unit, { terminalAt, terminalReason, lastAt }),
    checkpointOffset: result.checkpointOffset,
    parsedBytes: result.bytesRead,
    schemaFingerprint: `sha256:${sha256([...schemaTypes].sort().join('\n'))}`,
  };
}

function claudeRoleAndTexts(record) {
  if (record?.message && ['user', 'assistant', 'system', 'tool'].includes(record.message.role)) {
    return { role: record.message.role, texts: stringsFromContent(record.message.content) };
  }
  if (record?.type === 'user' && typeof record?.content === 'string') {
    return { role: 'user', texts: [record.content] };
  }
  return { role: '', texts: [] };
}

export async function parseClaudeUnit(unit, options) {
  let sessionId = String(options.previousSession?.sessionId || '');
  let projectPath = '';
  let firstAt = '';
  let lastAt = '';
  let terminalAt = '';
  const schemaTypes = new Set();
  const events = [];
  const result = await parseJsonl(unit.files[0], async (record, index) => {
    sessionId = String(record?.sessionId || sessionId);
    projectPath = String(record?.cwd || projectPath);
    schemaTypes.add(String(record?.type || 'unknown'));
    const timestamp = normalizedTimestamp(record?.timestamp);
    if (timestamp && (!firstAt || timestamp < firstAt)) firstAt = timestamp;
    if (timestamp && (!lastAt || timestamp > lastAt)) lastAt = timestamp;
    if (TERMINAL_RECORD_TYPES.has(String(record?.type || ''))) terminalAt = timestamp || terminalAt;
    const extracted = claudeRoleAndTexts(record);
    for (const text of extracted.texts) {
      const event = sanitizedEvent(sessionId || unit.unitRef, extracted.role, text, timestamp, index, options);
      retainEvent(events, event, options);
    }
  }, options);
  const identity = await parsedProjectIdentity(projectPath, options);
  return {
    sessionId: sessionId || unit.unitRef,
    parentSessionId: '',
    sourceId: unit.sourceId,
    ...identity,
    firstAt,
    lastAt,
    model: '',
    events,
    recordCount: result.recordCount,
    malformedCount: result.malformedCount,
    completion: sessionCompletion(unit, {
      terminalAt,
      terminalReason: terminalAt ? 'explicit-terminal-marker' : '',
      lastAt,
    }),
    checkpointOffset: result.checkpointOffset,
    parsedBytes: result.bytesRead,
    schemaFingerprint: `sha256:${sha256([...schemaTypes].sort().join('\n'))}`,
  };
}

export async function parseFactoryUnit(unit, options) {
  let sessionId = String(options.previousSession?.sessionId || '');
  let projectPath = '';
  let firstAt = '';
  let lastAt = '';
  let terminalAt = '';
  const schemaTypes = new Set();
  const events = [];
  const result = await parseJsonl(unit.files[0], async (record, index) => {
    const type = String(record?.type || 'unknown');
    schemaTypes.add(`${type}:${Object.keys(record || {}).sort().join(',')}`);
    if (type === 'session_start') {
      sessionId = String(record?.id || sessionId);
      projectPath = String(record?.cwd || projectPath);
    }
    const timestamp = normalizedTimestamp(record?.timestamp);
    if (timestamp && (!firstAt || timestamp < firstAt)) firstAt = timestamp;
    if (timestamp && (!lastAt || timestamp > lastAt)) lastAt = timestamp;
    if (TERMINAL_RECORD_TYPES.has(type)) terminalAt = timestamp || terminalAt;
    if (type !== 'message') return;
    const role = normalizedRole(record?.message?.role);
    const texts = stringsFromContent(record?.message?.content);
    for (const text of texts) {
      const event = sanitizedEvent(sessionId || unit.unitRef, role || 'unknown', text, timestamp, index, options);
      retainEvent(events, event, options);
    }
  }, options);
  const identity = await parsedProjectIdentity(projectPath, options);
  return {
    sessionId: sessionId || unit.unitRef,
    parentSessionId: '',
    sourceId: unit.sourceId,
    ...identity,
    firstAt,
    lastAt,
    model: '',
    events,
    recordCount: result.recordCount,
    malformedCount: result.malformedCount,
    completion: sessionCompletion(unit, {
      terminalAt,
      terminalReason: terminalAt ? 'explicit-terminal-marker' : '',
      lastAt,
    }),
    checkpointOffset: result.checkpointOffset,
    parsedBytes: result.bytesRead,
    schemaFingerprint: `sha256:${sha256([...schemaTypes].sort().join('\n'))}`,
  };
}

function collectGeminiMessages(value, output = [], depth = 0) {
  if (!value || typeof value !== 'object' || depth > 10) return output;
  if (Array.isArray(value)) {
    for (const item of value) collectGeminiMessages(item, output, depth + 1);
    return output;
  }
  const role = normalizedRole(value.role || value.author || value.sender);
  if (role) {
    const texts = stringsFromContent(value.content ?? value.parts ?? value.text ?? value.message);
    if (texts.length) {
      output.push({
        role,
        texts,
        timestamp: String(value.timestamp || value.createdAt || value.time || ''),
      });
    }
  }
  for (const [key, child] of Object.entries(value)) {
    if (['content', 'parts', 'text', 'message'].includes(key) && role) continue;
    if (/token|credential|oauth|secret|cookie|auth/i.test(key)) continue;
    collectGeminiMessages(child, output, depth + 1);
  }
  return output;
}

function collectPiMessages(record) {
  const message = record?.message || record;
  const role = normalizedRole(message?.role);
  if (!role) return [];
  const timestamp = String(message.timestamp || record.timestamp || '');
  const blocks = Array.isArray(message.content) ? message.content : [message.content];
  return blocks.flatMap((block) => {
    if (block?.type === 'thinking') return [];
    if (block?.type === 'toolCall') {
      // Structured keys are redacted even when their values are shorter than
      // token patterns. The existing text redactor still owns all event output.
      const text = JSON.stringify({ tool: block.name, callId: block.id, arguments: block.arguments },
        (key, value) => /token|credential|oauth|secret|cookie|auth|password|passwd|api[_-]?key/i.test(key)
          ? '<REDACTED:SECRET>' : value);
      return [{ role: 'tool-call', texts: [text], timestamp, toolCallId: block.id }];
    }
    const texts = stringsFromContent(block);
    return texts.length ? [{ role, texts, timestamp, toolCallId: message.toolCallId }] : [];
  });
}

export async function parseGeminiUnit(unit, options) {
  const filePath = unit.files[0];
  let sessionId = String(options.previousSession?.sessionId || unit.unitRef);
  let projectPath = '';
  let firstAt = '';
  let lastAt = '';
  let recordCount = 0;
  let malformedCount = 0;
  let parseResult = null;
  let terminalAt = '';
  let terminalReason = '';
  let goalState = '';
  const schemaTypes = new Set();
  const events = [];
  const accept = (record, recordIndex) => {
    recordCount += 1;
    if (record && typeof record === 'object' && !Array.isArray(record)) {
      const type = String(record.type || record.eventType || '').toLowerCase();
      const explicitSessionId = record.sessionId
        || record.conversationId
        || (['session', 'conversation'].includes(type) ? record.id : '');
      if (explicitSessionId) sessionId = String(explicitSessionId);
      projectPath = String(record.cwd || record.projectRoot || record.directory || projectPath || '');
      schemaTypes.add(Object.keys(record).sort().join(','));
      const status = String(record.status || record.state || '').toLowerCase();
      if (TERMINAL_RECORD_TYPES.has(type) || ['completed', 'complete', 'archived', 'closed'].includes(status)) {
        terminalAt = String(record.completedAt || record.archivedAt || record.closedAt || record.timestamp || terminalAt || '');
        terminalReason = 'session-metadata-terminal';
      }
      if (record.customType === 'devrules-goal') {
        const observedGoalState = String(record.data?.goal?.status || record.data?.status || '').toLowerCase();
        if (observedGoalState) goalState = observedGoalState;
      }
    }
    const messages = unit.adapter === 'pi-jsonl' ? collectPiMessages(record) : collectGeminiMessages(record);
    for (let index = 0; index < messages.length; index += 1) {
      const message = messages[index];
      const timestamp = normalizedTimestamp(message.timestamp);
      if (timestamp && (!firstAt || timestamp < firstAt)) firstAt = timestamp;
      if (timestamp && (!lastAt || timestamp > lastAt)) lastAt = timestamp;
      for (const text of message.texts) {
        const event = sanitizedEvent(sessionId, message.role, text, timestamp, `${recordIndex}:${index}`, options);
        if (event && unit.adapter === 'pi-jsonl' && message.toolCallId) {
          event.toolCallRef = stableRef('tool-call', `${sessionId}:${message.toolCallId}`);
        }
        retainEvent(events, event, options);
      }
    }
  };
  if (filePath.endsWith('.jsonl')) {
    parseResult = await parseJsonl(filePath, async (record, index) => accept(record, index), options);
    malformedCount = parseResult.malformedCount;
  } else {
    const record = await readJsonSafe(filePath);
    if (!record) throw new Error('malformed generic JSON conversation');
    accept(record, 0);
  }
  const identity = await parsedProjectIdentity(projectPath, options);
  const completion = goalState === 'active'
    ? { state: 'ongoing', reason: 'active-goal', observedAt: lastAt || '' }
    : ['complete', 'completed', 'blocked'].includes(goalState)
      ? { state: 'terminal', reason: `goal-${goalState}`, observedAt: lastAt || '' }
      : sessionCompletion(unit, { terminalAt, terminalReason, lastAt });
  return {
    sessionId,
    parentSessionId: '',
    sourceId: unit.sourceId,
    ...identity,
    firstAt,
    lastAt,
    model: '',
    events,
    recordCount,
    malformedCount,
    completion,
    checkpointOffset: parseResult?.checkpointOffset,
    parsedBytes: parseResult?.bytesRead,
    schemaFingerprint: `sha256:${sha256([...schemaTypes].sort().join('\n'))}`,
  };
}
