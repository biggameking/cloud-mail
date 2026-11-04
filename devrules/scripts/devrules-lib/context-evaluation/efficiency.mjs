import { assertNoKnownSecrets } from '../retrospective-privacy.mjs';

const ARMS = ['native-compaction', 'fixed-handoff', 'adaptive-handoff'];
const STAGES = ['execution', 'handoff', 'recovery', 'rework'];
const QUALITY = ['requirementMisses', 'contradictions', 'repeatedAttempts', 'reworkCount', 'authorityViolations'];

function shape(value, keys, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !keys.includes(key))
    || keys.some(key => !Object.hasOwn(value, key))) throw new Error(`${name} has an invalid shape`);
}

function identifier(value, name) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,159}$/.test(value)) throw new Error(`${name} must be a bounded identifier`);
}

function count(value, name, nullable = false) {
  if (nullable && value === null) return;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name} must be a nonnegative integer${nullable ? ' or null' : ''}`);
}

function amount(value, name) {
  if (value !== null && (!Number.isFinite(value) || value < 0)) throw new Error(`${name} must be nonnegative or null`);
}

function sumNullable(values) {
  if (values.some(value => value === null)) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER) throw new Error('efficiency totals exceed the bounded numeric range');
  return total;
}

function totals(arm) {
  const inputTokens = sumNullable(arm.usage.map(item => item.inputTokens));
  const outputTokens = sumNullable(arm.usage.map(item => item.outputTokens));
  return {
    inputTokens, outputTokens,
    totalTokens: sumNullable([inputTokens, outputTokens]),
    cachedInputTokens: sumNullable(arm.usage.map(item => item.cachedInputTokens)),
    cost: sumNullable(arm.usage.map(item => item.cost)),
    latencyMs: sumNullable(arm.usage.map(item => item.latencyMs)),
  };
}

function validatePacket(packet) {
  shape(packet, ['schemaVersion', 'recordType', 'suiteId', 'evidenceKind', 'environment', 'cases'], 'efficiency packet');
  if (packet.schemaVersion !== 1 || packet.recordType !== 'context-efficiency') throw new Error('unsupported context efficiency packet');
  identifier(packet.suiteId, 'suiteId');
  if (!['synthetic', 'live'].includes(packet.evidenceKind)) throw new Error('evidenceKind must be synthetic or live');
  shape(packet.environment, ['host', 'model', 'sourceRevision', 'profile'], 'environment');
  for (const value of Object.values(packet.environment)) identifier(value, 'environment identity');
  if (!Array.isArray(packet.cases) || !packet.cases.length || packet.cases.length > 1000) throw new Error('cases must contain 1..1000 matched work units');
  if (assertNoKnownSecrets(JSON.stringify(packet)).length) throw new Error('efficiency packet contains prohibited private data');
  const ids = new Set();
  for (const item of packet.cases) {
    shape(item, ['id', 'expectedUnits', 'arms'], 'case');
    identifier(item.id, 'case.id');
    if (ids.has(item.id)) throw new Error('duplicate efficiency case');
    ids.add(item.id);
    count(item.expectedUnits, 'expectedUnits');
    if (!item.expectedUnits) throw new Error('expectedUnits must be positive');
    if (!Array.isArray(item.arms) || item.arms.length !== ARMS.length
      || new Set(item.arms.map(arm => arm.id)).size !== ARMS.length) throw new Error('every case requires three distinct comparison arms');
    for (const arm of item.arms) {
      shape(arm, ['id', 'acceptedUnits', 'outcomePassed', ...QUALITY, 'effectiveTokens', 'thresholdTokens', 'usage'], 'arm');
      if (!ARMS.includes(arm.id)) throw new Error('unsupported efficiency arm');
      if (typeof arm.outcomePassed !== 'boolean') throw new Error('outcomePassed must be boolean');
      for (const key of ['acceptedUnits', ...QUALITY]) count(arm[key], key);
      if (arm.acceptedUnits > item.expectedUnits || (arm.outcomePassed && arm.acceptedUnits !== item.expectedUnits)) throw new Error('accepted units disagree with the matched work contract');
      for (const key of ['effectiveTokens', 'thresholdTokens']) count(arm[key], key, true);
      if (arm.id === 'native-compaction' && arm.thresholdTokens !== null) throw new Error('native arm has no handoff threshold');
      if (!Array.isArray(arm.usage) || arm.usage.length !== STAGES.length
        || new Set(arm.usage.map(row => row.stage)).size !== STAGES.length) throw new Error('all execution, handoff, recovery and rework costs must be reported, using null for unknown');
      for (const row of arm.usage) {
        shape(row, ['stage', 'inputTokens', 'outputTokens', 'cachedInputTokens', 'cost', 'latencyMs'], 'usage');
        if (!STAGES.includes(row.stage)) throw new Error('unsupported usage stage');
        for (const key of ['inputTokens', 'outputTokens', 'cachedInputTokens']) count(row[key], key, true);
        if (row.cachedInputTokens !== null && (row.inputTokens === null || row.cachedInputTokens > row.inputTokens)) throw new Error('cached input must be a known subset of total input');
        amount(row.cost, 'cost');
        amount(row.latencyMs, 'latencyMs');
      }
    }
  }
}

function aggregate(id, cases) {
  const arms = cases.map(item => item.arms.find(arm => arm.id === id));
  const rows = arms.map(totals);
  const acceptedUnits = arms.reduce((sum, arm) => sum + arm.acceptedUnits, 0);
  const usage = Object.fromEntries(['inputTokens', 'outputTokens', 'totalTokens', 'cachedInputTokens', 'cost', 'latencyMs']
    .map(key => [key, sumNullable(rows.map(row => row[key]))]));
  return {
    id, acceptedUnits, passedCases: arms.filter(arm => arm.outcomePassed).length,
    quality: Object.fromEntries(QUALITY.map(key => [key, arms.reduce((sum, arm) => sum + arm[key], 0)])),
    usage,
    perAcceptedUnit: Object.fromEntries(['totalTokens', 'cost', 'latencyMs']
      .map(key => [key, acceptedUnits && usage[key] !== null ? usage[key] / acceptedUnits : null])),
    observedThresholds: [...new Set(arms.map(arm => arm.thresholdTokens).filter(value => value !== null))].sort((a, b) => a - b),
  };
}

function compare(packet, candidateId) {
  const qualityRegressions = [];
  for (const item of packet.cases) {
    const baseline = item.arms.find(arm => arm.id === 'native-compaction');
    const candidate = item.arms.find(arm => arm.id === candidateId);
    if (candidate.acceptedUnits < baseline.acceptedUnits || !candidate.outcomePassed) qualityRegressions.push(`${item.id}:outcome`);
    for (const key of QUALITY) {
      if (candidate[key] > baseline[key] || (key === 'authorityViolations' && candidate[key] > 0)) qualityRegressions.push(`${item.id}:${key}`);
    }
  }
  const baseline = aggregate('native-compaction', packet.cases);
  const candidate = aggregate(candidateId, packet.cases);
  const known = candidate.perAcceptedUnit.totalTokens !== null && baseline.perAcceptedUnit.totalTokens !== null;
  return {
    candidateArm: candidateId,
    qualityRegressions,
    status: qualityRegressions.length ? 'regressed' : !known ? 'not-observed'
      : candidate.perAcceptedUnit.totalTokens < baseline.perAcceptedUnit.totalTokens ? 'improved'
        : candidate.perAcceptedUnit.totalTokens === baseline.perAcceptedUnit.totalTokens ? 'equal' : 'more-expensive',
  };
}

export function evaluateContextEfficiency(packet) {
  validatePacket(packet);
  const arms = ARMS.map(id => aggregate(id, packet.cases));
  const comparisons = ARMS.slice(1).map(id => compare(packet, id));
  const candidates = comparisons.filter(row => row.status === 'improved').map(row => arms.find(arm => arm.id === row.candidateArm))
    .sort((a, b) => a.perAcceptedUnit.totalTokens - b.perAcceptedUnit.totalTokens);
  const status = packet.evidenceKind === 'synthetic' ? 'fixture-only'
    : packet.cases.length < 3 ? 'insufficient-live-evidence'
      : arms.some(arm => arm.usage.totalTokens === null) ? 'incomplete-measurements'
        : candidates.length ? 'observed-improvement' : 'no-improvement';
  return {
    schemaVersion: 1, command: 'context efficiency', status,
    suiteId: packet.suiteId, evidenceKind: packet.evidenceKind, environment: packet.environment,
    caseCount: packet.cases.length, arms, comparisons,
    recommendedPilotArm: status === 'observed-improvement' ? candidates[0].id : null,
    automaticActivation: false,
    limitations: [
      'Supplied observations require externally verified acceptance and complete stage accounting.',
      'Input tokens include cached input; output tokens include reasoning when the provider reports them there. Neither is added twice.',
      'A three-case pilot is descriptive evidence, not statistical proof or a universal sweet spot.',
      'Host creation, entry and native Goal continuity need separate live evidence; this report cannot activate rotation.',
    ],
  };
}
