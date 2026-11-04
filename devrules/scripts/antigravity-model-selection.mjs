/**
 * Device-local, privacy-safe model selection shared by the dashboard launcher
 * and the account-scoped Gemini pool. The user-facing model is intentionally
 * independent from reasoning effort. Antigravity's CLI catalog sometimes
 * encodes effort in the concrete model id, so the adapter resolves the pair
 * back to that id only at invocation time.
 */

const MODEL_DEFINITIONS = Object.freeze([
  Object.freeze({
    id: 'gemini-3.8-flash',
    title: 'Gemini 3.8 Flash',
    cliModels: Object.freeze({
      low: 'gemini-3.8-flash-low',
      medium: 'gemini-3.8-flash-medium',
      high: 'gemini-3.8-flash-high',
    }),
  }),
  Object.freeze({
    id: 'gemini-3.7-flash',
    title: 'Gemini 3.7 Flash',
    cliModels: Object.freeze({
      low: 'gemini-3.7-flash-low',
      medium: 'gemini-3.7-flash-medium',
      high: 'gemini-3.7-flash-high',
    }),
  }),
  Object.freeze({
    id: 'gemini-3.6-flash',
    title: 'Gemini 3.6 Flash',
    cliModels: Object.freeze({
      low: 'gemini-3.6-flash-low',
      medium: 'gemini-3.6-flash-medium',
      high: 'gemini-3.6-flash-high',
    }),
  }),
  Object.freeze({
    id: 'gemini-3.5-flash',
    title: 'Gemini 3.5 Flash',
    cliModels: Object.freeze({
      low: 'gemini-3.5-flash-low',
      medium: 'gemini-3.5-flash-medium',
      high: 'gemini-3.5-flash-high',
    }),
  }),
  Object.freeze({
    id: 'gemini-3.1-pro',
    title: 'Gemini 3.1 Pro',
    cliModels: Object.freeze({
      low: 'gemini-3.1-pro-low',
      medium: 'gemini-3.1-pro-high',
      high: 'gemini-3.1-pro-high',
    }),
  }),
  Object.freeze({
    id: 'claude-sonnet-4-6',
    title: 'Claude Sonnet 4.6',
    cliModels: Object.freeze({
      low: 'claude-sonnet-4-6',
      medium: 'claude-sonnet-4-6',
      high: 'claude-sonnet-4-6',
    }),
  }),
  Object.freeze({
    id: 'claude-opus-4-6',
    title: 'Claude Opus 4.6',
    cliModels: Object.freeze({
      low: 'claude-opus-4-6-thinking',
      medium: 'claude-opus-4-6-thinking',
      high: 'claude-opus-4-6-thinking',
    }),
  }),
  Object.freeze({
    id: 'gpt-oss-120b',
    title: 'GPT OSS 120B',
    cliModels: Object.freeze({
      low: 'gpt-oss-120b-medium',
      medium: 'gpt-oss-120b-medium',
      high: 'gpt-oss-120b-medium',
    }),
  }),
]);

export const MODEL_OPTIONS = Object.freeze(
  MODEL_DEFINITIONS.map(({ id, title }) => Object.freeze({ id, title })),
);

export const EFFORT_OPTIONS = Object.freeze(['low', 'medium', 'high']);

export const DEFAULT_TARGET = Object.freeze({
  provider: 'antigravity',
  model: 'gemini-3.8-flash-high',
  effort: 'high',
  authPolicy: 'existing_device_login_only',
});

export const MODEL_SELECTION_KIND = 'external-model-selection';

const MODEL_BY_ID = new Map(MODEL_DEFINITIONS.map((definition) => [definition.id, definition]));
const LEGACY_MODEL_TO_ID = new Map(
  MODEL_DEFINITIONS.flatMap((definition) => Object.values(definition.cliModels)
    .map((cliModel) => [cliModel, definition.id])),
);

function modelDefinition(model) {
  return MODEL_BY_ID.get(model) || MODEL_DEFINITIONS.find((definition) => definition.id === LEGACY_MODEL_TO_ID.get(model));
}

export function canonicalModelId(model) {
  return modelDefinition(model)?.id || null;
}

export function cliModelFor(model, effort) {
  const definition = modelDefinition(model);
  if (!definition || !isAllowedEffort(effort)) return null;
  return definition.cliModels[effort] || null;
}

export function isAllowedCliModel(model) {
  return LEGACY_MODEL_TO_ID.has(model);
}

export function isAllowedModel(model) {
  return MODEL_BY_ID.has(model);
}

export function isAllowedEffort(effort) {
  return EFFORT_OPTIONS.includes(effort);
}

export function isValidTarget(target) {
  return target?.provider === DEFAULT_TARGET.provider
    && isAllowedCliModel(target?.model)
    && isAllowedEffort(target?.effort)
    && target?.authPolicy === DEFAULT_TARGET.authPolicy;
}

export function targetFromSelection(selection) {
  const model = canonicalModelId(selection?.model);
  const cliModel = cliModelFor(model, selection?.effort);
  const target = {
    provider: selection?.provider,
    model: cliModel,
    effort: selection?.effort,
    authPolicy: selection?.authPolicy,
  };
  if (!isValidTarget(target)) throw new Error('invalid-model-selection');
  return target;
}

export function defaultSelection() {
  return {
    schemaVersion: 1,
    kind: MODEL_SELECTION_KIND,
    locked: true,
    provider: DEFAULT_TARGET.provider,
    model: 'gemini-3.8-flash',
    effort: DEFAULT_TARGET.effort,
    authPolicy: DEFAULT_TARGET.authPolicy,
  };
}

export function validateSelection(value) {
  if (value?.schemaVersion !== 1 || value.kind !== MODEL_SELECTION_KIND || value.locked !== true) {
    throw new Error('invalid-model-selection');
  }
  const model = canonicalModelId(value.model);
  if (!model || !isAllowedEffort(value.effort)) throw new Error('invalid-model-selection');
  const normalized = { ...value, model };
  targetFromSelection(normalized);
  return normalized;
}
