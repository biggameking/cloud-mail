import { assertNoKnownSecrets, sha256 } from '../retrospective-privacy.mjs';

const MAX_BYTES = 48 * 1024;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const ACCOUNTING_KEYS = ['inputTokens', 'outputTokens', 'cost', 'noProgressTurns', 'failedAttempts', 'handoffs'];

function shape(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !keys.includes(key))
    || keys.some(key => !Object.hasOwn(value, key))) throw new Error(`${label} has an invalid shape`);
}

function text(value, label, max = 2048) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f\x7f]/.test(value)) {
    throw new Error(`${label} must be bounded nonempty text`);
  }
}

function list(values, label, validate, minimum = 0) {
  if (!Array.isArray(values) || values.length < minimum || values.length > 128) throw new Error(`${label} must be a bounded list`);
  for (const value of values) validate(value);
}

function identified(values, label, validate, minimum = 0) {
  list(values, label, value => { text(value?.id, `${label}.id`, 128); validate(value); }, minimum);
  if (new Set(values.map(value => value.id)).size !== values.length) throw new Error(`${label} has duplicate ids`);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

export function contextHandoffDigest(value) {
  return `sha256:${sha256(JSON.stringify(canonical(value)))}`;
}

function validateAccounting(value) {
  shape(value, ACCOUNTING_KEYS, 'accounting');
  for (const key of ACCOUNTING_KEYS) {
    if (['inputTokens', 'outputTokens', 'cost'].includes(key) && value[key] === null) continue;
    if (!Number.isFinite(value[key]) || value[key] < 0
      || (key !== 'cost' && !Number.isSafeInteger(value[key]))) throw new Error(`accounting.${key} is invalid`);
  }
}

export function validateContextHandoffState(state) {
  shape(state, ['schemaVersion', 'initiativeId', 'anchorTaskId', 'sourceTaskId', 'project', 'phaseId',
    'entryIdentity', 'objective', 'requirements', 'corrections', 'decisions', 'failures',
    'nextActions', 'workspace', 'accounting', 'sources'], 'handoff state');
  if (state.schemaVersion !== 1) throw new Error('handoff state schemaVersion must be 1');
  if (Buffer.byteLength(JSON.stringify(state)) > MAX_BYTES) throw new Error('handoff exceeds bounded capacity; retain source references rather than truncate requirements');
  if (assertNoKnownSecrets(JSON.stringify(state)).length) throw new Error('handoff contains prohibited private data');
  for (const key of ['initiativeId', 'anchorTaskId', 'sourceTaskId', 'phaseId']) text(state[key], key, 128);
  shape(state.project, ['logicalProjectId', 'logicalDeviceId', 'repositoryRef'], 'project');
  for (const value of Object.values(state.project)) text(value, 'project identity', 256);
  shape(state.entryIdentity, ['repository', 'git', 'devrulesRuntime', 'projectTruth', 'phaseGoal', 'continuationArtifact'], 'entryIdentity');
  for (const value of Object.values(state.entryIdentity)) text(value, 'entry identity');
  identified(state.sources, 'sources', source => {
    shape(source, ['id', 'ref', 'digest', 'kind'], 'source');
    text(source.ref, 'source.ref', 512);
    if (!/^repo:[^\r\n]+$/.test(source.ref) || !DIGEST.test(source.digest)
      || !['authority', 'user-correction', 'verification', 'artifact', 'history'].includes(source.kind)) throw new Error('source must reference exact canonical repository bytes');
  }, 1);
  const sources = new Map(state.sources.map(source => [source.id, source]));
  const refs = (values, label, kind) => {
    list(values, label, id => {
      text(id, label, 128);
      if (!sources.has(id) || (kind && sources.get(id).kind !== kind)) throw new Error(`${label} has a missing or inappropriate source`);
    }, 1);
    if (new Set(values).size !== values.length) throw new Error(`${label} has duplicate sources`);
  };
  shape(state.objective, ['text', 'sourceIds'], 'objective');
  text(state.objective.text, 'objective.text');
  refs(state.objective.sourceIds, 'objective.sourceIds');
  identified(state.requirements, 'requirements', requirement => {
    shape(requirement, ['id', 'text', 'status', 'sourceIds', 'evidenceSourceIds'], 'requirement');
    text(requirement.text, 'requirement.text');
    if (!['pending', 'active', 'verified', 'blocked'].includes(requirement.status)) throw new Error('requirement status is invalid');
    refs(requirement.sourceIds, 'requirement.sourceIds');
    list(requirement.evidenceSourceIds, 'requirement.evidenceSourceIds', id => {
      if (sources.get(id)?.kind !== 'verification') throw new Error('requirement evidence must reference a verification source');
    });
    if (requirement.status === 'verified' && !requirement.evidenceSourceIds.length) throw new Error('verified requirement requires evidence');
  }, 1);
  identified(state.corrections, 'corrections', correction => {
    shape(correction, ['id', 'text', 'sourceIds'], 'correction');
    text(correction.text, 'correction.text');
    refs(correction.sourceIds, 'correction.sourceIds', 'user-correction');
  });
  identified(state.decisions, 'decisions', decision => {
    shape(decision, ['id', 'text', 'status', 'sourceIds'], 'decision');
    text(decision.text, 'decision.text');
    if (!['confirmed', 'proposed', 'rejected'].includes(decision.status)) throw new Error('decision status is invalid');
    refs(decision.sourceIds, 'decision.sourceIds');
  });
  identified(state.failures, 'failures', failure => {
    shape(failure, ['id', 'actionId', 'attemptKey', 'reason', 'sourceIds'], 'failure');
    for (const key of ['actionId', 'attemptKey', 'reason']) text(failure[key], `failure.${key}`);
    refs(failure.sourceIds, 'failure.sourceIds');
  });
  const requirements = new Map(state.requirements.map(requirement => [requirement.id, requirement]));
  identified(state.nextActions, 'nextActions', action => {
    shape(action, ['id', 'criterionId', 'text', 'attemptKey', 'sourceIds'], 'next action');
    text(action.text, 'next action.text');
    text(action.attemptKey, 'next action.attemptKey');
    if (!requirements.has(action.criterionId) || requirements.get(action.criterionId).status === 'verified') throw new Error('next action must address an unmet criterion');
    if (state.failures.some(failure => failure.actionId === action.id && failure.attemptKey === action.attemptKey)) throw new Error('next action repeats an unchanged failed attempt');
    refs(action.sourceIds, 'next action.sourceIds');
  }, 1);
  shape(state.workspace, ['revision', 'dirtyPaths'], 'workspace');
  text(state.workspace.revision, 'workspace.revision', 256);
  list(state.workspace.dirtyPaths, 'workspace.dirtyPaths', entry => {
    shape(entry, ['path', 'digest', 'owner', ...(Object.hasOwn(entry, 'indexDigest') ? ['indexDigest'] : [])], 'dirty path');
    text(entry.path, 'dirty path.path', 512);
    text(entry.owner, 'dirty path.owner', 128);
    if (!DIGEST.test(entry.digest) && entry.digest !== 'absent') throw new Error('dirty path digest is invalid');
    if (Object.hasOwn(entry, 'indexDigest') && !DIGEST.test(entry.indexDigest) && entry.indexDigest !== 'absent') throw new Error('staged path digest is invalid');
    if (entry.digest !== 'absent' && !state.sources.some(source => source.ref === `repo:${entry.path}` && source.digest === entry.digest)) throw new Error('dirty path requires an exact source reference');
  });
  if (new Set(state.workspace.dirtyPaths.map(entry => entry.path)).size !== state.workspace.dirtyPaths.length) throw new Error('duplicate dirty paths');
  validateAccounting(state.accounting);
  if (state.accounting.failedAttempts < state.failures.length) throw new Error('accounting loses recorded failures');
  return state;
}

export function buildContextHandoffPacket(state) {
  validateContextHandoffState(state);
  const snapshot = JSON.parse(JSON.stringify(state));
  const packet = {
    schemaVersion: 1,
    recordType: 'context-handoff',
    persistent: {
      initiativeId: snapshot.initiativeId, anchorTaskId: snapshot.anchorTaskId, project: snapshot.project,
      objective: snapshot.objective,
      requirements: snapshot.requirements.map(({ status, evidenceSourceIds, ...requirement }) => requirement),
      corrections: snapshot.corrections,
      decisions: snapshot.decisions.filter(decision => decision.status === 'confirmed'),
    },
    working: {
      sourceTaskId: snapshot.sourceTaskId, phaseId: snapshot.phaseId, entryIdentity: snapshot.entryIdentity,
      criteria: snapshot.requirements.map(({ id, status, evidenceSourceIds }) => ({ id, status, evidenceSourceIds })),
      failures: snapshot.failures, nextActions: snapshot.nextActions, workspace: snapshot.workspace, accounting: snapshot.accounting,
    },
    archive: { sources: snapshot.sources, decisions: snapshot.decisions.filter(decision => decision.status !== 'confirmed') },
  };
  return { ...packet, packetDigest: contextHandoffDigest(packet) };
}

export function contextHandoffState(packet) {
  shape(packet, ['schemaVersion', 'recordType', 'persistent', 'working', 'archive', 'packetDigest'], 'handoff packet');
  const { packetDigest, ...core } = packet;
  if (packet.schemaVersion !== 1 || packet.recordType !== 'context-handoff' || packetDigest !== contextHandoffDigest(core)) throw new Error('handoff packet digest or schema is invalid');
  shape(packet.persistent, ['initiativeId', 'anchorTaskId', 'project', 'objective', 'requirements', 'corrections', 'decisions'], 'persistent');
  shape(packet.working, ['sourceTaskId', 'phaseId', 'entryIdentity', 'criteria', 'failures', 'nextActions', 'workspace', 'accounting'], 'working');
  shape(packet.archive, ['sources', 'decisions'], 'archive');
  const { criteria, ...working } = packet.working;
  identified(criteria, 'criteria', criterion => shape(criterion, ['id', 'status', 'evidenceSourceIds'], 'criterion'), 1);
  list(packet.persistent.requirements, 'requirements', requirement => shape(requirement, ['id', 'text', 'sourceIds'], 'persistent requirement'), 1);
  if (criteria.length !== packet.persistent.requirements.length) throw new Error('handoff criterion coverage is incomplete');
  const state = {
    schemaVersion: 1, ...packet.persistent, ...working,
    requirements: packet.persistent.requirements.map(requirement => {
      const criterion = criteria.find(item => item.id === requirement.id);
      if (!criterion) throw new Error('handoff criterion coverage is incomplete');
      return { ...requirement, status: criterion.status, evidenceSourceIds: criterion.evidenceSourceIds };
    }),
    decisions: [...packet.persistent.decisions, ...packet.archive.decisions], sources: packet.archive.sources,
  };
  validateContextHandoffState(state);
  if (packet.persistent.decisions.some(decision => decision.status !== 'confirmed')
    || packet.archive.decisions.some(decision => decision.status === 'confirmed')) throw new Error('handoff decision tiers are inconsistent');
  return state;
}

export function verifyContextHandoffEntry(packet, observed) {
  const state = contextHandoffState(packet);
  shape(observed, ['packetDigest', 'entryIdentity', 'workspace', 'accounting', 'nextActionId'], 'observed entry');
  validateAccounting(observed.accounting);
  const issues = [];
  if (observed.packetDigest !== packet.packetDigest) issues.push('packet-mismatch');
  if (contextHandoffDigest(observed.entryIdentity) !== contextHandoffDigest(state.entryIdentity)) issues.push('entry-identity-changed');
  if (contextHandoffDigest(observed.workspace) !== contextHandoffDigest(state.workspace)) issues.push('workspace-changed');
  for (const key of ACCOUNTING_KEYS) {
    if (state.accounting[key] === null && observed.accounting[key] !== null) issues.push(`accounting-unknown-replaced:${key}`);
    if (state.accounting[key] !== null && (observed.accounting[key] === null || observed.accounting[key] < state.accounting[key])) issues.push(`accounting-reset:${key}`);
  }
  if (observed.nextActionId !== state.nextActions[0].id) issues.push('first-action-mismatch');
  return { status: issues.length ? 'revalidation-required' : 'pass', issues, packetDigest: packet.packetDigest, nativeGoalTransferred: false };
}

export function renderContextHandoff(packet) {
  const state = contextHandoffState(packet);
  return [
    '# 工作交接', '', `目标：${state.objective.text}`, `任务：${state.initiativeId}；原始对话：${state.anchorTaskId}`,
    `阶段：${state.phaseId}；当前执行对话：${state.sourceTaskId}`,
    `项目与设备：${JSON.stringify(state.project)}`,
    `接手身份：${JSON.stringify(state.entryIdentity)}`,
    '', '## 需求与验收', ...state.requirements.map(item => `- [${item.status}] ${item.id}：${item.text}（来源：${item.sourceIds.join(', ')}；证据：${item.evidenceSourceIds.join(', ') || '尚未验证'}）`),
    '', '## 用户纠正', ...state.corrections.map(item => `- ${item.text}（来源：${item.sourceIds.join(', ')}）`),
    '', '## 决策', ...state.decisions.map(item => `- [${item.status}] ${item.text}（来源：${item.sourceIds.join(', ')}）`),
    '', '## 已失败的尝试', ...state.failures.map(item => `- ${item.actionId} / ${item.attemptKey}：${item.reason}（来源：${item.sourceIds.join(', ')}）`),
    '', '## 接手后的动作', ...state.nextActions.map(item => `- ${item.id} → ${item.criterionId}：${item.text}（输入版本：${item.attemptKey}；来源：${item.sourceIds.join(', ')}）`),
    '', '## 工作现场与累计消耗', `版本：${state.workspace.revision}`, `未提交改动：${JSON.stringify(state.workspace.dirtyPaths)}`,
    `累计记录：${JSON.stringify(state.accounting)}；null 表示未测得，不能当作零。`,
    '', '## 原始资料索引', ...state.sources.map(item => `- ${item.id}：${item.ref}；${item.digest}；${item.kind}`),
    '', `交接包：${packet.packetDigest}`, '接手前须重新核对文件、工作现场和计数。任务目标的继承不证明原生 Goal 已迁移。', '',
  ].join('\n');
}

export function verifyContextHandoffRefresh(previous, next) {
  const before = contextHandoffState(previous);
  const after = contextHandoffState(next);
  if (contextHandoffDigest(previous.persistent) !== contextHandoffDigest(next.persistent)
    || before.sourceTaskId !== after.sourceTaskId || before.phaseId !== after.phaseId
    || before.entryIdentity.repository !== after.entryIdentity.repository
    || before.entryIdentity.continuationArtifact !== after.entryIdentity.continuationArtifact) throw new Error('refresh cannot change the carried contract, owner or immutable identity');
  for (const key of ACCOUNTING_KEYS) {
    if (before.accounting[key] !== null && (after.accounting[key] === null || after.accounting[key] < before.accounting[key])) throw new Error('refresh cannot reset accounting');
  }
  for (const failure of before.failures) {
    if (!after.failures.some(item => contextHandoffDigest(item) === contextHandoffDigest(failure))) throw new Error('refresh cannot discard failed attempts');
  }
  for (const decision of before.decisions.filter(item => item.status === 'rejected')) {
    if (!after.decisions.some(item => contextHandoffDigest(item) === contextHandoffDigest(decision))) throw new Error('refresh cannot discard rejected decisions');
  }
}

// Task identity and cumulative expenditure alone are not changed work.
export function contextHandoffWorkDigest(packet) {
  const state = contextHandoffState(packet);
  return contextHandoffDigest(Object.fromEntries(['objective', 'requirements', 'corrections', 'decisions', 'failures', 'nextActions', 'workspace', 'sources'].map(key => [key, state[key]])));
}

export function verifyContextHandoffContinuation(previous, next, { successorTaskId, accounting } = {}) {
  const before = contextHandoffState(previous);
  const after = contextHandoffState(next);
  if (after.sourceTaskId !== successorTaskId || before.initiativeId !== after.initiativeId
    || before.anchorTaskId !== after.anchorTaskId || before.phaseId !== after.phaseId
    || contextHandoffDigest(before.project) !== contextHandoffDigest(after.project)
    || contextHandoffDigest(before.objective) !== contextHandoffDigest(after.objective)) throw new Error('continuation cannot replace the initiative, anchor, project, phase, objective or accepted executor');
  for (const key of ACCOUNTING_KEYS) {
    const floor = accounting?.[key] ?? before.accounting[key];
    if (floor !== null && (after.accounting[key] === null || after.accounting[key] < floor)) throw new Error(`continuation cannot reset accounting.${key}`);
  }
  if (after.accounting.handoffs <= (accounting?.handoffs ?? before.accounting.handoffs)) throw new Error('continuation must count the next handoff');
  for (const requirement of before.requirements) {
    const carried = after.requirements.find(item => item.id === requirement.id);
    if (!carried || carried.text !== requirement.text || contextHandoffDigest(carried.sourceIds) !== contextHandoffDigest(requirement.sourceIds)) throw new Error('continuation cannot discard or redefine a requirement');
  }
  for (const key of ['corrections', 'failures']) {
    for (const item of before[key]) if (!after[key].some(carried => contextHandoffDigest(carried) === contextHandoffDigest(item))) throw new Error(`continuation cannot discard ${key}`);
  }
  for (const decision of before.decisions.filter(item => item.status !== 'proposed')) {
    if (!after.decisions.some(item => contextHandoffDigest(item) === contextHandoffDigest(decision))) throw new Error('continuation cannot discard confirmed or rejected decisions');
  }
  if (contextHandoffWorkDigest(previous) === contextHandoffWorkDigest(next)) throw new Error('unchanged work cannot rotate again; change the causal attempt or split the work');
}
