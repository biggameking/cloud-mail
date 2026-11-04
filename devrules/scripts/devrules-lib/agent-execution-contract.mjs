const ID_PATTERN = /^[a-z0-9][a-z0-9._:-]{0,127}$/;
const SAFE_AUTO_RUN_BOUNDARIES = new Set([
  'local-read',
  'task-scoped-local-write',
  'provider-read',
]);
const AUTHORITY_BOUNDARIES = new Set([
  ...SAFE_AUTO_RUN_BOUNDARIES,
  'human-decision',
  'device-interaction',
  'provider-write',
  'financial-or-legal',
  'public-release',
]);
const CAPABILITY_AVAILABILITY = new Set([
  'available',
  'approval-required',
  'unavailable',
  'not-exposed',
]);
const EFFECTS = new Set([
  'local-read',
  'local-write',
  'provider-read',
  'provider-write',
  'device-interaction',
  'human-decision',
  'financial-or-legal',
  'public-release',
]);
const ACTION_KINDS = new Set([
  'command',
  'workflow',
  'decision',
  'evidence',
]);
const EXECUTION_MODES = new Set([
  'machine-command',
  'specialist-handoff',
  'authority-handoff',
]);

function requiredText(value, label, maxChars = 500) {
  const text = String(value || '').trim();
  if (!text) throw new Error(`${label} is required`);
  if (text.length > maxChars) throw new Error(`${label} must be at most ${maxChars} characters`);
  if (/[\r\n\u0000]/u.test(text)) throw new Error(`${label} must be one line`);
  return text;
}

function optionalText(value, label, maxChars = 500) {
  const text = String(value || '').trim();
  return text ? requiredText(text, label, maxChars) : '';
}

function identifier(value, label) {
  const id = requiredText(value, label, 128);
  if (!ID_PATTERN.test(id)) {
    throw new Error(`${label} must use lowercase path-safe identifier characters`);
  }
  return id;
}

function stringList(values, label, allowed = null) {
  if (!Array.isArray(values)) throw new Error(`${label} must be an array`);
  return [...new Set(values.map((value, index) => {
    const text = requiredText(value, `${label}[${index}]`, 500);
    if (allowed && !allowed.has(text)) throw new Error(`${label} contains unsupported value: ${text}`);
    return text;
  }))];
}

function commandArgs(values, label) {
  if (!Array.isArray(values)) throw new Error(`${label} must be an array`);
  return values.map((value, index) => requiredText(value, `${label}[${index}]`, 1000));
}

function repositoryRelativePath(value, label) {
  const normalized = requiredText(value, label, 500).replaceAll('\\', '/').replace(/^\.\//u, '');
  if (
    normalized.startsWith('/')
    || /^[A-Za-z]:\//u.test(normalized)
    || normalized.split('/').includes('..')
  ) {
    throw new Error(`${label} must be a repository-relative path`);
  }
  return normalized;
}

export function createAgentCommand(raw, label = 'command') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${label} must be an object`);
  }
  return {
    program: requiredText(raw.program, `${label}.program`, 200),
    args: commandArgs(raw.args || [], `${label}.args`),
  };
}

function expectedReceipt(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('expectedReceipt must be an object');
  }
  return {
    path: repositoryRelativePath(raw.path, 'expectedReceipt.path'),
    recordType: optionalText(raw.recordType, 'expectedReceipt.recordType', 200),
    freshness: optionalText(raw.freshness || 'current-candidate', 'expectedReceipt.freshness', 100),
  };
}

function rerunGate(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('rerunGate must be an object');
  }
  return {
    command: createAgentCommand(raw.command, 'rerunGate.command'),
    expectedStatus: optionalText(raw.expectedStatus || 'pass', 'rerunGate.expectedStatus', 100),
    canAutoRun: raw.canAutoRun !== false,
  };
}

export function createAgentCapability(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('capability must be an object');
  }
  const availability = requiredText(raw.availability || 'available', 'capability.availability', 40);
  if (!CAPABILITY_AVAILABILITY.has(availability)) {
    throw new Error(`unsupported capability availability: ${availability}`);
  }
  return {
    id: identifier(raw.id, 'capability.id'),
    availability,
    effects: stringList(raw.effects || [], 'capability.effects', EFFECTS),
    description: optionalText(raw.description, 'capability.description'),
  };
}

export function createAgentAction(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('action must be an object');
  }
  const kind = requiredText(raw.kind, 'action.kind', 40);
  if (!ACTION_KINDS.has(kind)) throw new Error(`unsupported action kind: ${kind}`);
  const authorityKind = requiredText(
    typeof raw.authorityBoundary === 'object'
      ? raw.authorityBoundary?.kind
      : raw.authorityBoundary,
    'action.authorityBoundary',
    80,
  );
  if (!AUTHORITY_BOUNDARIES.has(authorityKind)) {
    throw new Error(`unsupported authority boundary: ${authorityKind}`);
  }
  const canAutoRun = raw.canAutoRun === true;
  if (canAutoRun && !SAFE_AUTO_RUN_BOUNDARIES.has(authorityKind)) {
    throw new Error(`action cannot auto-run across ${authorityKind}`);
  }
  const executionMode = requiredText(
    raw.executionMode || (raw.command ? 'machine-command' : (
      SAFE_AUTO_RUN_BOUNDARIES.has(authorityKind)
        ? 'specialist-handoff'
        : 'authority-handoff'
    )),
    'action.executionMode',
    80,
  );
  if (!EXECUTION_MODES.has(executionMode)) {
    throw new Error(`unsupported action execution mode: ${executionMode}`);
  }
  if (executionMode === 'machine-command' && !raw.command) {
    throw new Error('machine-command action requires command');
  }
  if (executionMode !== 'machine-command' && raw.command) {
    throw new Error(`${executionMode} action must not expose a command`);
  }
  if (canAutoRun && executionMode !== 'machine-command') {
    throw new Error('only machine-command actions can auto-run');
  }
  if (executionMode === 'specialist-handoff' && !SAFE_AUTO_RUN_BOUNDARIES.has(authorityKind)) {
    throw new Error(`specialist handoff cannot cross ${authorityKind}`);
  }
  if (executionMode === 'authority-handoff' && SAFE_AUTO_RUN_BOUNDARIES.has(authorityKind)) {
    throw new Error(`authority handoff requires a retained authority boundary, got ${authorityKind}`);
  }
  const canAutoContinue = raw.canAutoContinue === true
    || (raw.canAutoContinue !== false && (
      executionMode === 'specialist-handoff'
      || (executionMode === 'machine-command' && canAutoRun)
    ));
  if (canAutoContinue && executionMode === 'authority-handoff') {
    throw new Error(`action cannot auto-continue across ${authorityKind}`);
  }
  const action = {
    id: identifier(raw.id, 'action.id'),
    capabilityId: identifier(raw.capabilityId, 'action.capabilityId'),
    kind,
    target: optionalText(raw.target, 'action.target'),
    executionMode,
    canAutoRun,
    canAutoContinue,
    authorityBoundary: {
      kind: authorityKind,
      explicitApprovalRequired: !SAFE_AUTO_RUN_BOUNDARIES.has(authorityKind),
      externalMutationAllowed: false,
    },
    reason: optionalText(raw.reason, 'action.reason', 1000),
    expectedReceipt: expectedReceipt(raw.expectedReceipt),
    rerunGate: rerunGate(raw.rerunGate),
  };
  if (raw.command) action.command = createAgentCommand(raw.command);
  return action;
}

export function createAgentResult(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('execution result must be an object');
  }
  const capabilities = (raw.capabilities || []).map(createAgentCapability);
  const capabilityIds = new Set(capabilities.map(({ id }) => id));
  if (capabilityIds.size !== capabilities.length) {
    throw new Error('execution result capability ids must be unique');
  }
  const nextActions = (raw.nextActions || []).map(createAgentAction);
  const actionIds = new Set();
  for (const action of nextActions) {
    if (!capabilityIds.has(action.capabilityId)) {
      throw new Error(`action references undeclared capability: ${action.capabilityId}`);
    }
    if (actionIds.has(action.id)) throw new Error(`duplicate action id: ${action.id}`);
    actionIds.add(action.id);
  }
  const externalWriteAttempted = raw.externalWriteAttempted === true;
  if (externalWriteAttempted && raw.authority?.externalWritesAllowed !== true) {
    throw new Error('external write attempted without execution authority');
  }
  return {
    schemaVersion: 1,
    recordType: 'devrules-agent-execution-result',
    status: requiredText(raw.status, 'execution result status', 100),
    scope: structuredClone(raw.scope || {}),
    authority: {
      maximumEffect: requiredText(raw.authority?.maximumEffect || 'local-read', 'authority.maximumEffect', 100),
      externalWritesAllowed: raw.authority?.externalWritesAllowed === true,
      retainedApprovalGates: stringList(
        raw.authority?.retainedApprovalGates || [],
        'authority.retainedApprovalGates',
      ),
    },
    freshness: structuredClone(raw.freshness || {}),
    writeAttempted: raw.writeAttempted === true,
    externalWriteAttempted,
    capabilities,
    nextActions,
    evidenceRefs: stringList(raw.evidenceRefs || [], 'evidenceRefs'),
  };
}
