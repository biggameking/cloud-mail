import fs from 'node:fs';

const LAYERS = new Set(['visual-language', 'typography', 'layout', 'motion-language', 'interaction-pattern', 'rendering-technique', 'accessibility', 'production-constraint']);
const ROLES = new Set(['tutorial', 'demo', 'case-study', 'production-example', 'reference', 'roundup', 'spotlight']);
const TRIGGERS = new Set(['load', 'scroll', 'pointer', 'focus', 'drag', 'navigation', 'media', 'time', 'system-state']);
const PATHS = new Set(['none', 'linear', 'arc', 'depth', 'scroll-linked', 'pointer-linked', 'custom']);
const RIGHTS = new Set(['reference-only', 'licensed-reuse', 'original']);

export function loadDesignEvidenceBundle(file) {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`invalid design evidence bundle: ${error.message}`);
  }
  validateDesignEvidenceBundle(value);
  return value;
}

export function validateDesignEvidenceBundle(value) {
  object(value, 'bundle', ['schemaVersion', 'recordType', 'source', 'receiptRef', 'observations', 'fit', 'privacy']);
  if (value.schemaVersion !== 1 || value.recordType !== 'design-evidence-bundle') fail('bundle identity is invalid');
  object(value.source, 'source', ['label', 'canonicalUrl', 'revision', 'rightsMode']);
  boundedString(value.source.label, 'source.label', 1, 120);
  canonicalUrl(value.source.canonicalUrl);
  if (value.source.revision !== null) boundedString(value.source.revision, 'source.revision', 1, 160);
  member(value.source.rightsMode, RIGHTS, 'source.rightsMode');
  if (!/^acquisition-[a-f0-9]{20}$/.test(value.receiptRef)) fail('receiptRef must reference an External Acquisition Receipt');
  array(value.observations, 'observations', 1, 100);
  const ids = new Set();
  for (const [index, observation] of value.observations.entries()) {
    const at = `observations[${index}]`;
    object(observation, at, ['id', 'sourceRole', 'designLayers', 'surface', 'viewport', 'trigger', 'sequence', 'fallback']);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(observation.id) || ids.has(observation.id)) fail(`${at}.id must be unique kebab-case`);
    ids.add(observation.id);
    member(observation.sourceRole, ROLES, `${at}.sourceRole`);
    array(observation.designLayers, `${at}.designLayers`, 1, LAYERS.size, true);
    for (const layer of observation.designLayers) member(layer, LAYERS, `${at}.designLayers`);
    boundedString(observation.surface, `${at}.surface`, 1, 160);
    object(observation.viewport, `${at}.viewport`, ['width', 'height']);
    integer(observation.viewport.width, `${at}.viewport.width`, 240, 10000);
    integer(observation.viewport.height, `${at}.viewport.height`, 240, 10000);
    member(observation.trigger, TRIGGERS, `${at}.trigger`);
    array(observation.sequence, `${at}.sequence`, 2, 20);
    for (const [stepIndex, step] of observation.sequence.entries()) validateStep(step, `${at}.sequence[${stepIndex}]`);
    object(observation.fallback, `${at}.fallback`, ['reducedMotion', 'narrowViewport']);
    boundedString(observation.fallback.reducedMotion, `${at}.fallback.reducedMotion`, 3, 300);
    boundedString(observation.fallback.narrowViewport, `${at}.fallback.narrowViewport`, 3, 300);
  }
  object(value.fit, 'fit', ['retain', 'reject']);
  for (const key of ['retain', 'reject']) {
    array(value.fit[key], `fit.${key}`, 1, 100, true);
    for (const item of value.fit[key]) boundedString(item, `fit.${key}`, 3, 240);
  }
  object(value.privacy, 'privacy', ['containsPersonalData', 'containsSecrets']);
  if (value.privacy.containsPersonalData !== false || value.privacy.containsSecrets !== false) fail('privacy flags must both be false');
  return { valid: true };
}

export function summarizeDesignEvidenceBundle(bundle) {
  validateDesignEvidenceBundle(bundle);
  const triggerCounts = countValues(bundle.observations.map((item) => item.trigger));
  const layerCounts = countValues(bundle.observations.flatMap((item) => item.designLayers));
  const motionProperties = countValues(bundle.observations.flatMap((item) => item.sequence.flatMap((step) => step.motion.properties)));
  return {
    schemaVersion: 1,
    receiptRef: bundle.receiptRef,
    observationCount: bundle.observations.length,
    sequenceStepCount: bundle.observations.reduce((sum, item) => sum + item.sequence.length, 0),
    triggers: triggerCounts,
    designLayers: layerCounts,
    motionProperties,
    fallbacks: { reducedMotion: bundle.observations.length, narrowViewport: bundle.observations.length },
    retain: [...bundle.fit.retain].sort(),
    reject: [...bundle.fit.reject].sort(),
  };
}

function validateStep(step, at) {
  object(step, at, ['state', 'visualChange', 'motion']);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(step.state)) fail(`${at}.state must be kebab-case`);
  boundedString(step.visualChange, `${at}.visualChange`, 3, 300);
  object(step.motion, `${at}.motion`, ['properties', 'durationMs', 'easing', 'spatialPath', 'interruptible']);
  array(step.motion.properties, `${at}.motion.properties`, 0, 12, true);
  for (const property of step.motion.properties) {
    if (typeof property !== 'string' || !/^[a-z][a-z0-9-]*$/.test(property)) fail(`${at}.motion.properties contains an invalid property`);
  }
  if (step.motion.durationMs !== null) integer(step.motion.durationMs, `${at}.motion.durationMs`, 0, 60000);
  if (step.motion.easing !== null) boundedString(step.motion.easing, `${at}.motion.easing`, 1, 80);
  member(step.motion.spatialPath, PATHS, `${at}.motion.spatialPath`);
  if (typeof step.motion.interruptible !== 'boolean') fail(`${at}.motion.interruptible must be boolean`);
}

function canonicalUrl(value) {
  boundedString(value, 'source.canonicalUrl', 1, 500);
  let parsed;
  try { parsed = new URL(value); } catch { fail('source.canonicalUrl must be a valid URL'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    fail('source.canonicalUrl must be public HTTPS without credentials, query, or fragment');
  }
}

function object(value, at, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${at} must be an object`);
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(`${at} has missing or unknown fields`);
}

function array(value, at, min, max, unique = false) {
  if (!Array.isArray(value) || value.length < min || value.length > max) fail(`${at} must contain ${min}-${max} items`);
  if (unique && new Set(value).size !== value.length) fail(`${at} must contain unique items`);
}

function boundedString(value, at, min, max) {
  if (typeof value !== 'string' || value.length < min || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) fail(`${at} must be a ${min}-${max} character string`);
}

function integer(value, at, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) fail(`${at} must be an integer from ${min} to ${max}`);
}

function member(value, allowed, at) {
  if (!allowed.has(value)) fail(`${at} has an unsupported value`);
}

function countValues(values) {
  return Object.fromEntries([...new Set(values)].sort().map((value) => [value, values.filter((item) => item === value).length]));
}

function fail(message) {
  throw new Error(`invalid design evidence bundle: ${message}`);
}
