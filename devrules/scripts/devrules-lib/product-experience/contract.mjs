import { createHash } from 'node:crypto';

export const METHODS = ['interaction', 'visual', 'runtime', 'user-study'];
export const RESULTS = ['passed', 'failed', 'not-observed'];
export function digest(value) {
  const canonical = (item) => Array.isArray(item) ? item.map(canonical)
    : item && typeof item === 'object' ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, canonical(item[key])])) : item;
  return `sha256:${createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}
export function text(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > 12000) throw new Error(`${label} requires bounded nonempty text`);
  return value;
}
export function object(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} requires an object`);
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Error(`${label} has unsupported field: ${key}`);
}
export function list(value, label, { empty = false } = {}) {
  if (!Array.isArray(value) || (!empty && !value.length) || value.length > 256) throw new Error(`${label} requires a bounded array`);
  return value;
}
export function choice(value, values, label) {
  if (!values.includes(value)) throw new Error(`${label} must be one of ${values.join(', ')}`);
}
export function unique(items, key, label) {
  if (new Set(items.map((item) => key ? item[key] : item)).size !== items.length) throw new Error(`${label} contains duplicate identities`);
}
export function validateContract(value) {
  object(value, ['schemaVersion', 'initiativeId', 'intent', 'outcomes', 'criteria', 'phases'], 'contract');
  if (value.schemaVersion !== 1) throw new Error('unsupported experience contract version');
  text(value.initiativeId, 'initiativeId');
  object(value.intent, ['user', 'context', 'task', 'nonGoals'], 'intent');
  for (const key of ['user', 'context', 'task']) text(value.intent[key], `intent.${key}`);
  list(value.intent.nonGoals, 'nonGoals', { empty: true }).forEach((item) => text(item, 'nonGoal'));
  list(value.outcomes, 'outcomes').forEach((item) => {
    object(item, ['id', 'userResult', 'sourceRef'], 'outcome');
    for (const key of ['id', 'userResult', 'sourceRef']) text(item[key], `outcome.${key}`);
  });
  unique(value.outcomes, 'id', 'outcomes');
  list(value.criteria, 'criteria').forEach((item) => {
    object(item, ['id', 'outcomeId', 'claim', 'method', 'blocking'], 'criterion');
    for (const key of ['id', 'outcomeId', 'claim']) text(item[key], `criterion.${key}`);
    if (!value.outcomes.some((outcome) => outcome.id === item.outcomeId)) throw new Error('criterion references unknown user outcome');
    choice(item.method, METHODS, 'criterion.method');
    if (typeof item.blocking !== 'boolean') throw new Error('criterion.blocking must be boolean');
  });
  unique(value.criteria, 'id', 'criteria');
  if (value.outcomes.some((outcome) => !value.criteria.some((criterion) => criterion.outcomeId === outcome.id))) throw new Error('every anchored user outcome requires an explicit criterion');
  list(value.phases, 'phases').forEach((phase) => {
    object(phase, ['id', 'criterionIds', 'repairCapabilityId', 'expansionCapabilityIds'], 'phase');
    text(phase.id, 'phase.id'); text(phase.repairCapabilityId, 'repairCapabilityId');
    list(phase.criterionIds, 'phase.criterionIds').forEach((id) => {
      if (!value.criteria.some((item) => item.id === id)) throw new Error('phase references unknown criterion');
    });
    unique(phase.criterionIds, null, 'phase.criterionIds');
    if (!phase.criterionIds.some((id) => value.criteria.find((item) => item.id === id).blocking)) throw new Error('each phase requires at least one falsifiable blocking criterion');
    list(phase.expansionCapabilityIds, 'phase.expansionCapabilityIds').forEach((id) => text(id, 'expansion capability'));
    unique(phase.expansionCapabilityIds, null, 'phase.expansionCapabilityIds');
    if (phase.expansionCapabilityIds.includes(phase.repairCapabilityId)) throw new Error('the repair prerequisite cannot depend on its own experience review');
  });
  unique(value.phases, 'id', 'phases');
  if (new Set(value.phases.map((phase) => phase.repairCapabilityId)).size !== 1) throw new Error('experience phases must share one existing safe repair owner');
  if (value.criteria.some((item) => !value.phases.some((phase) => phase.criterionIds.includes(item.id)))) throw new Error('criterion is not assigned to a phase');
  return structuredClone(value);
}
export function actor(value, producerId, label) {
  object(value, ['id', 'transportRef'], label);
  text(value.id, `${label}.id`); text(value.transportRef, `${label}.transportRef`);
  if (value.id === producerId) throw new Error('product producer cannot supply independent experience acceptance');
}
export function firstUsePacket(contract, phase, candidate, roundId) {
  const ids = new Set(contract.criteria.filter((item) => phase.criterionIds.includes(item.id)).map((item) => item.outcomeId));
  return {
    schemaVersion: 1, recordType: 'product-experience-first-use', roundId,
    initiativeId: contract.initiativeId, phaseId: phase.id,
    intent: structuredClone(contract.intent),
    outcomes: contract.outcomes.filter((item) => ids.has(item.id)).map(({ id, userResult }) => ({ id, userResult })),
    candidate: { id: candidate.id, entry: candidate.entry, environment: candidate.environment },
    instructions: [
      'Use a fresh independent context with no producer transcript, source inspection or supplied click route.',
      'Operate the normal product surface. Record attempted actions, visible outcomes and raw evidence before reading criterion reviews or developer explanations.',
      'Do not repair the product, inject data through hidden APIs, or substitute internal state for normal user operations.',
      'Report failed and unobserved outcomes explicitly. Agent operation is not evidence of real human preferences or long-term value.',
    ],
  };
}
