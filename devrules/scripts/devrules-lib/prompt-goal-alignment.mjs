// Optional goal-alignment spine for the existing structured-prompt v1
// contract. The protected goal identity is separate from the mutable
// implementation/assumption interpretation so downstream work can detect
// context drift without freezing an evidence-backed route change.

import crypto from 'node:crypto';

import { validateSchemaValue } from './schema-validate.mjs';

export const GOAL_ALIGNMENT_SCHEMA_VERSION = 1;

const GOAL_ANCHOR_ID = /^ga-[a-f0-9]{24}$/;
const INTERPRETATION_ID = /^gi-[a-f0-9]{24}$/;
const ALIGNMENT_SOURCES = new Set([
  'explicit',
  'conversation',
  'repository',
  'platform',
  'safety',
  'inferred',
]);
const PROTECTED_ALIGNMENT_SOURCES = new Set([
  'explicit',
  'conversation',
  'repository',
  'platform',
  'safety',
]);
const SOLUTION_STRENGTHS = new Set(['suggested', 'required']);
const ASSUMPTION_CONFIDENCE = new Set(['low', 'medium', 'high']);
const ASSUMPTION_IMPACT = new Set(['low', 'medium', 'high']);
const ASSUMPTION_VALIDATION_MODES = new Set([
  'repository_evidence',
  'probe',
  'runtime_evidence',
  'user_decision',
  'not_required',
]);
const ASSUMPTION_DEFAULT_DECISIONS = new Set(['proceed', 'ask', 'defer']);
const NON_INTERACTIVE_VALIDATION = new Set([
  'repository_evidence',
  'probe',
  'runtime_evidence',
]);

export function cleanPromptText(value) {
  return String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

function compareText(left, right) {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function normalizePromptTextSet(values) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map(cleanPromptText)
    .filter(Boolean))].sort(compareText);
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonicalize(value[key])]),
    );
  }
  if (typeof value === 'string') return cleanPromptText(value);
  return value;
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function contentId(prefix, value) {
  return `${prefix}-${crypto.createHash('sha256').update(canonicalJson(value)).digest('hex').slice(0, 24)}`;
}

function assertKnownKeys(input, allowed, label) {
  const unexpected = Object.keys(input).filter((key) => !allowed.has(key));
  if (unexpected.length > 0) {
    throw new Error(`${label} contains unknown field(s): ${unexpected.sort(compareText).join(', ')}`);
  }
}

function parseJsonObject(raw, label) {
  const text = String(raw || '').trim();
  if (!text.startsWith('{')) return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} JSON is invalid: ${error.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${label} JSON must be an object`);
  }
  return parsed;
}

function normalizeSource(value, label, fallback = 'explicit') {
  const source = cleanPromptText(value || fallback);
  if (!ALIGNMENT_SOURCES.has(source)) {
    throw new Error(`${label}.source must be one of: ${[...ALIGNMENT_SOURCES].join('|')}`);
  }
  return source;
}

function normalizeAlignmentItem(raw, label, extraKeys = []) {
  const parsed = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw
    : parseJsonObject(raw, label);
  const input = parsed || { item: raw, source: 'explicit' };
  assertKnownKeys(input, new Set(['item', 'source', 'sourceRef', ...extraKeys]), label);
  const item = cleanPromptText(input.item);
  if (!item) throw new Error(`${label}.item is required`);
  const source = normalizeSource(input.source, label);
  const result = { item, source };
  const sourceRef = cleanPromptText(input.sourceRef);
  if (sourceRef) result.sourceRef = sourceRef;
  return result;
}

function normalizeSolutionItem(raw, label) {
  const parsed = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw
    : parseJsonObject(raw, label);
  const input = parsed || { item: raw, source: 'explicit', strength: 'suggested' };
  const item = normalizeAlignmentItem(input, label, ['strength']);
  const strength = cleanPromptText(input.strength || 'suggested');
  if (!SOLUTION_STRENGTHS.has(strength)) {
    throw new Error(`${label}.strength must be suggested|required`);
  }
  return { ...item, strength };
}

function normalizeAssumption(raw, label) {
  const input = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw
    : parseJsonObject(raw, label);
  if (!input) throw new Error(`${label} must be a JSON object`);
  assertKnownKeys(input, new Set([
    'item',
    'source',
    'sourceRef',
    'confidence',
    'impactIfWrong',
    'validationMode',
    'validationPlan',
    'defaultDecision',
    'evidenceRefs',
  ]), label);
  const item = cleanPromptText(input.item);
  if (!item) throw new Error(`${label}.item is required`);
  const source = normalizeSource(input.source, label, 'inferred');
  const confidence = cleanPromptText(input.confidence);
  const impactIfWrong = cleanPromptText(input.impactIfWrong);
  const validationMode = cleanPromptText(input.validationMode);
  const validationPlan = cleanPromptText(input.validationPlan);
  const defaultDecision = cleanPromptText(input.defaultDecision);
  if (!ASSUMPTION_CONFIDENCE.has(confidence)) {
    throw new Error(`${label}.confidence must be low|medium|high`);
  }
  if (!ASSUMPTION_IMPACT.has(impactIfWrong)) {
    throw new Error(`${label}.impactIfWrong must be low|medium|high`);
  }
  if (!ASSUMPTION_VALIDATION_MODES.has(validationMode)) {
    throw new Error(`${label}.validationMode is invalid`);
  }
  if (!validationPlan) throw new Error(`${label}.validationPlan is required`);
  if (!ASSUMPTION_DEFAULT_DECISIONS.has(defaultDecision)) {
    throw new Error(`${label}.defaultDecision must be proceed|ask|defer`);
  }
  const result = {
    item,
    source,
    confidence,
    impactIfWrong,
    validationMode,
    validationPlan,
    defaultDecision,
    evidenceRefs: normalizePromptTextSet(input.evidenceRefs || []),
  };
  const sourceRef = cleanPromptText(input.sourceRef);
  if (sourceRef) result.sourceRef = sourceRef;
  return result;
}

function itemKey(value) {
  return cleanPromptText(value?.item).toLowerCase();
}

function sortedItems(values, normalizer, label) {
  const items = (Array.isArray(values) ? values : []).map(
    (value, index) => normalizer(value, `${label}[${index}]`),
  );
  items.sort((left, right) => {
    const byItem = compareText(itemKey(left), itemKey(right));
    return byItem || compareText(canonicalJson(left), canonicalJson(right));
  });
  return items;
}

function identitySet(values) {
  const byCanonicalValue = new Map();
  for (const value of Array.isArray(values) ? values : []) {
    const normalized = typeof value === 'string' ? cleanPromptText(value) : canonicalize(value);
    const key = canonicalJson(normalized);
    if (key !== '""') byCanonicalValue.set(key, normalized);
  }
  return [...byCanonicalValue.entries()]
    .sort(([left], [right]) => compareText(left, right))
    .map(([, value]) => value);
}

function protectedItemIdentity(item) {
  return { item: cleanPromptText(item.item) };
}

function goalAlignmentBodies(value) {
  const alignment = value.goalAlignment;
  const outcomeSource = normalizeSource(
    alignment.outcomeSource,
    'outcome',
    'explicit',
  );
  const outcomeSourceRef = cleanPromptText(alignment.outcomeSourceRef);
  const solutions = sortedItems(
    alignment.solutionPreferences,
    normalizeSolutionItem,
    'solutionPreferences',
  );
  const locked = sortedItems(
    alignment.lockedConstraints,
    normalizeAlignmentItem,
    'lockedConstraints',
  );
  const allowed = sortedItems(
    alignment.allowedChanges,
    normalizeAlignmentItem,
    'allowedChanges',
  );
  const nonGoals = sortedItems(
    alignment.nonGoals,
    normalizeAlignmentItem,
    'nonGoals',
  );
  const assumptions = sortedItems(
    alignment.assumptions,
    normalizeAssumption,
    'assumptions',
  );
  const protectedBody = {
    schemaVersion: GOAL_ALIGNMENT_SCHEMA_VERSION,
    intent: cleanPromptText(value.intent),
    goals: normalizePromptTextSet(value.goals),
    acceptance: normalizePromptTextSet(value.acceptance),
    requiredSolutions: solutions
      .filter((item) => item.strength === 'required')
      .map(protectedItemIdentity),
    lockedConstraints: locked.map(protectedItemIdentity),
    allowedChanges: allowed.map(protectedItemIdentity),
    nonGoals: nonGoals.map(protectedItemIdentity),
  };
  const goalAnchorId = contentId('ga', protectedBody);
  const interpretationBody = {
    goalAnchorId,
    outcomeSource,
    ...(outcomeSourceRef ? { outcomeSourceRef } : {}),
    solutionPreferences: solutions,
    lockedConstraints: locked,
    allowedChanges: allowed,
    nonGoals,
    assumptions,
    constraints: identitySet(value.constraints),
    tradeoffs: identitySet(value.tradeoffs),
    openQuestions: normalizePromptTextSet(value.openQuestions),
  };
  return {
    normalized: {
      schemaVersion: GOAL_ALIGNMENT_SCHEMA_VERSION,
      goalAnchorId,
      interpretationId: contentId('gi', interpretationBody),
      outcomeSource,
      ...(outcomeSourceRef ? { outcomeSourceRef } : {}),
      solutionPreferences: solutions,
      lockedConstraints: locked,
      allowedChanges: allowed,
      nonGoals,
      assumptions,
    },
  };
}

export function createGoalAlignment(input) {
  return goalAlignmentBodies({
    intent: cleanPromptText(input?.intent),
    goals: normalizePromptTextSet(input?.goals),
    acceptance: normalizePromptTextSet(input?.acceptance),
    constraints: Array.isArray(input?.constraints) ? input.constraints : [],
    tradeoffs: Array.isArray(input?.tradeoffs) ? input.tradeoffs : [],
    openQuestions: Array.isArray(input?.openQuestions) ? input.openQuestions : [],
    goalAlignment: {
      outcomeSource: input?.outcomeSource || 'explicit',
      outcomeSourceRef: input?.outcomeSourceRef || '',
      solutionPreferences: input?.solutionPreferences || [],
      lockedConstraints: input?.lockedConstraints || [],
      allowedChanges: input?.allowedChanges || [],
      nonGoals: input?.nonGoals || [],
      assumptions: input?.assumptions || [],
    },
  }).normalized;
}

function assertNoDuplicateItems(values, label, errors) {
  const seen = new Set();
  for (const item of values) {
    const key = itemKey(item);
    if (seen.has(key)) {
      errors.push(`goalAlignment.${label} contains duplicate item: ${item.item}`);
    }
    seen.add(key);
  }
}

function validateSource(item, label, { protectedField = false } = {}) {
  const errors = [];
  if (!ALIGNMENT_SOURCES.has(item.source)) {
    errors.push(`goalAlignment.${label}.source is invalid`);
    return errors;
  }
  if (protectedField && !PROTECTED_ALIGNMENT_SOURCES.has(item.source)) {
    errors.push(`goalAlignment.${label} cannot turn an inferred item into a protected boundary`);
  }
  if (
    ['conversation', 'repository', 'platform', 'safety'].includes(item.source)
    && !cleanPromptText(item.sourceRef)
  ) {
    errors.push(`goalAlignment.${label}.sourceRef is required for source ${item.source}`);
  }
  return errors;
}

function validateGoalAlignmentSemantics(value, { expectedGoalAnchor = '' } = {}) {
  const errors = [];
  const alignment = value?.goalAlignment;
  if (!alignment) {
    if (expectedGoalAnchor) {
      errors.push('goalAlignment is required when --expect-goal-anchor is supplied');
    }
    return errors;
  }
  if (!Array.isArray(value.acceptance) || value.acceptance.length === 0) {
    errors.push('anchored structured prompt requires at least one observable acceptance condition');
  }

  let normalized;
  try {
    normalized = goalAlignmentBodies(value).normalized;
  } catch (error) {
    errors.push(error.message);
    return errors;
  }

  const expectedAnchor = cleanPromptText(expectedGoalAnchor);
  if (expectedAnchor && !GOAL_ANCHOR_ID.test(expectedAnchor)) {
    errors.push('expected goal anchor must match ga-<24 lowercase hex characters>');
  }
  if (!GOAL_ANCHOR_ID.test(String(alignment.goalAnchorId || ''))) {
    errors.push('goalAlignment.goalAnchorId must be a content-derived ga id');
  } else if (alignment.goalAnchorId !== normalized.goalAnchorId) {
    errors.push(`goalAlignment.goalAnchorId does not match protected goal content; expected ${normalized.goalAnchorId}`);
  }
  if (!INTERPRETATION_ID.test(String(alignment.interpretationId || ''))) {
    errors.push('goalAlignment.interpretationId must be a content-derived gi id');
  } else if (alignment.interpretationId !== normalized.interpretationId) {
    errors.push(`goalAlignment.interpretationId does not match interpretation content; expected ${normalized.interpretationId}`);
  }
  if (expectedAnchor && GOAL_ANCHOR_ID.test(expectedAnchor) && alignment.goalAnchorId !== expectedAnchor) {
    errors.push(`protected goal drift: expected ${expectedAnchor}, received ${alignment.goalAnchorId}`);
  }

  for (const [label, items, protectedField] of [
    ['solutionPreferences', normalized.solutionPreferences, false],
    ['lockedConstraints', normalized.lockedConstraints, true],
    ['allowedChanges', normalized.allowedChanges, true],
    ['nonGoals', normalized.nonGoals, true],
  ]) {
    assertNoDuplicateItems(items, label, errors);
    items.forEach((item, index) => {
      errors.push(...validateSource(item, `${label}[${index}]`, {
        protectedField: protectedField
          || (label === 'solutionPreferences' && item.strength === 'required'),
      }));
    });
  }

  errors.push(...validateSource({
    source: normalized.outcomeSource,
    sourceRef: normalized.outcomeSourceRef,
  }, 'outcome', { protectedField: true }));

  assertNoDuplicateItems(normalized.assumptions, 'assumptions', errors);
  normalized.assumptions.forEach((item, index) => {
    errors.push(...validateSource(item, `assumptions[${index}]`));
    if (item.impactIfWrong === 'high' && item.validationMode === 'not_required') {
      errors.push(`goalAlignment.assumptions[${index}] high-impact assumption requires validation`);
    }
    if (
      item.defaultDecision === 'proceed'
      && item.validationMode === 'not_required'
      && item.impactIfWrong !== 'low'
    ) {
      errors.push(`goalAlignment.assumptions[${index}] may skip validation only when impactIfWrong is low`);
    }
    if (
      item.defaultDecision === 'proceed'
      && item.validationMode !== 'not_required'
      && !NON_INTERACTIVE_VALIDATION.has(item.validationMode)
    ) {
      errors.push(`goalAlignment.assumptions[${index}] may proceed only with repository, probe, or runtime validation`);
    }
    if (
      item.defaultDecision === 'proceed'
      && NON_INTERACTIVE_VALIDATION.has(item.validationMode)
      && item.evidenceRefs.length === 0
    ) {
      errors.push(`goalAlignment.assumptions[${index}] may proceed only after validation evidence is recorded`);
    }
    if (item.validationMode === 'user_decision' && item.defaultDecision !== 'ask') {
      errors.push(`goalAlignment.assumptions[${index}] user_decision validation requires defaultDecision ask`);
    }
    if (item.defaultDecision === 'ask' && item.validationMode !== 'user_decision') {
      errors.push(`goalAlignment.assumptions[${index}] defaultDecision ask requires user_decision validation`);
    }
  });

  const protectedCategories = [
    ['required solution', normalized.solutionPreferences.filter((item) => item.strength === 'required')],
    ['locked constraint', normalized.lockedConstraints],
    ['allowed change', normalized.allowedChanges],
    ['non-goal', normalized.nonGoals],
  ];
  const categoryByItem = new Map();
  for (const [category, items] of protectedCategories) {
    for (const item of items) {
      const key = itemKey(item);
      const previous = categoryByItem.get(key);
      if (previous && previous !== category) {
        errors.push(`goalAlignment item appears in both ${previous} and ${category}: ${item.item}`);
      } else {
        categoryByItem.set(key, category);
      }
    }
  }
  for (const assumption of normalized.assumptions) {
    const category = categoryByItem.get(itemKey(assumption));
    if (category) {
      errors.push(`goalAlignment assumption duplicates protected ${category}: ${assumption.item}`);
    }
  }

  const asks = normalized.assumptions.filter((item) => item.defaultDecision === 'ask');
  if (asks.length > 1) {
    errors.push('goalAlignment may retain at most one assumption requiring a user decision');
  }
  if (
    asks.length === 1
    && (!Array.isArray(value.openQuestions) || value.openQuestions.length !== 1)
  ) {
    errors.push('one material open question is required for an assumption whose defaultDecision is ask');
  }
  return errors;
}

export function validateStructuredPromptValue(value, schema, options = {}) {
  const schemaErrors = validateSchemaValue(value, schema, schema).slice(0, 50);
  const semanticErrors = validateGoalAlignmentSemantics(value, options).slice(0, 50);
  return {
    valid: schemaErrors.length === 0 && semanticErrors.length === 0,
    schemaErrors,
    semanticErrors,
    errors: [...schemaErrors, ...semanticErrors],
  };
}
