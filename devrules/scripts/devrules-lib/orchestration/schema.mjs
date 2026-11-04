import {
  OrchestrationError,
  assertExactKeys,
  assertJsonValue,
  assertPlainObject,
} from './contract.mjs';

const SCHEMA_KEYS = Object.freeze([
  'type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const',
  'minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems',
]);
const JSON_TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']);

function integer(value, label, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label} must be an integer >= ${minimum}`);
  }
  return value;
}

export function validateOutputSchema(schema, options = {}) {
  const maxDepth = Number(options.maxDepth || 12);
  const maxProperties = Number(options.maxProperties || 128);
  assertJsonValue(schema, 'output schema', { maxDepth: maxDepth + 2, maxBytes: Number(options.maxBytes || 32 * 1024) });
  function visit(current, label, depth) {
    if (depth > maxDepth) throw new OrchestrationError('ORCH_SCHEMA_INVALID', 'output schema exceeds the maximum depth');
    assertExactKeys(current, SCHEMA_KEYS, label);
    if (!JSON_TYPES.has(current.type)) throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label}.type is unsupported`);
    if (current.enum !== undefined) {
      if (!Array.isArray(current.enum) || !current.enum.length || current.enum.length > 64) {
        throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label}.enum must contain 1-64 JSON values`);
      }
    }
    if (current.const !== undefined) assertJsonValue(current.const, `${label}.const`, { maxBytes: 8 * 1024 });
    if (current.type === 'object') {
      if (current.properties === undefined) current.properties = {};
      assertPlainObject(current.properties, `${label}.properties`);
      const names = Object.keys(current.properties);
      if (names.length > maxProperties) throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label} has too many properties`);
      if (current.additionalProperties !== undefined && typeof current.additionalProperties !== 'boolean') {
        throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label}.additionalProperties must be boolean`);
      }
      if (current.required !== undefined) {
        if (!Array.isArray(current.required) || new Set(current.required).size !== current.required.length
          || current.required.some((name) => typeof name !== 'string' || !Object.hasOwn(current.properties, name))) {
          throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label}.required must contain unique declared property names`);
        }
      }
      for (const name of names) visit(current.properties[name], `${label}.properties.${name}`, depth + 1);
    } else if (current.properties !== undefined || current.required !== undefined || current.additionalProperties !== undefined) {
      throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label} uses object keywords with type ${current.type}`);
    }
    if (current.type === 'array') {
      if (!current.items) throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label}.items is required for arrays`);
      visit(current.items, `${label}.items`, depth + 1);
      if (current.minItems !== undefined) integer(current.minItems, `${label}.minItems`);
      if (current.maxItems !== undefined) integer(current.maxItems, `${label}.maxItems`);
      if (current.minItems !== undefined && current.maxItems !== undefined && current.minItems > current.maxItems) {
        throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label}.minItems exceeds maxItems`);
      }
    } else if (current.items !== undefined || current.minItems !== undefined || current.maxItems !== undefined) {
      throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label} uses array keywords with type ${current.type}`);
    }
    if (current.type === 'string') {
      if (current.minLength !== undefined) integer(current.minLength, `${label}.minLength`);
      if (current.maxLength !== undefined) integer(current.maxLength, `${label}.maxLength`);
      if (current.minLength !== undefined && current.maxLength !== undefined && current.minLength > current.maxLength) {
        throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label}.minLength exceeds maxLength`);
      }
    } else if (current.minLength !== undefined || current.maxLength !== undefined) {
      throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label} uses string keywords with type ${current.type}`);
    }
    if (current.type === 'number' || current.type === 'integer') {
      for (const key of ['minimum', 'maximum']) {
        if (current[key] !== undefined && !Number.isFinite(current[key])) {
          throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label}.${key} must be finite`);
        }
      }
      if (current.minimum !== undefined && current.maximum !== undefined && current.minimum > current.maximum) {
        throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label}.minimum exceeds maximum`);
      }
    } else if (current.minimum !== undefined || current.maximum !== undefined) {
      throw new OrchestrationError('ORCH_SCHEMA_INVALID', `${label} uses number keywords with type ${current.type}`);
    }
    return current;
  }
  return visit(structuredClone(schema), 'output schema', 0);
}

function typeMatches(value, type) {
  if (type === 'null') return value === null;
  if (type === 'array') return Array.isArray(value);
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'integer') return Number.isSafeInteger(value);
  return typeof value === type;
}

export function validateStructuredOutput(value, schema, label = 'node output') {
  const normalized = validateOutputSchema(schema);
  assertJsonValue(value, label, { maxBytes: 2 * 1024 * 1024 });
  const issues = [];
  function check(current, currentSchema, pointer) {
    if (!typeMatches(current, currentSchema.type)) {
      issues.push(`${pointer} must be ${currentSchema.type}`);
      return;
    }
    if (currentSchema.enum && !currentSchema.enum.some((candidate) => JSON.stringify(candidate) === JSON.stringify(current))) {
      issues.push(`${pointer} is outside enum`);
    }
    if (Object.hasOwn(currentSchema, 'const') && JSON.stringify(currentSchema.const) !== JSON.stringify(current)) {
      issues.push(`${pointer} does not match const`);
    }
    if (currentSchema.type === 'object') {
      for (const required of currentSchema.required || []) if (!Object.hasOwn(current, required)) issues.push(`${pointer}.${required} is required`);
      if (currentSchema.additionalProperties === false) {
        for (const key of Object.keys(current)) if (!Object.hasOwn(currentSchema.properties || {}, key)) issues.push(`${pointer}.${key} is not allowed`);
      }
      for (const [key, childSchema] of Object.entries(currentSchema.properties || {})) {
        if (Object.hasOwn(current, key)) check(current[key], childSchema, `${pointer}.${key}`);
      }
    } else if (currentSchema.type === 'array') {
      if (currentSchema.minItems !== undefined && current.length < currentSchema.minItems) issues.push(`${pointer} has too few items`);
      if (currentSchema.maxItems !== undefined && current.length > currentSchema.maxItems) issues.push(`${pointer} has too many items`);
      current.forEach((child, index) => check(child, currentSchema.items, `${pointer}[${index}]`));
    } else if (currentSchema.type === 'string') {
      if (currentSchema.minLength !== undefined && current.length < currentSchema.minLength) issues.push(`${pointer} is too short`);
      if (currentSchema.maxLength !== undefined && current.length > currentSchema.maxLength) issues.push(`${pointer} is too long`);
    } else if (currentSchema.type === 'number' || currentSchema.type === 'integer') {
      if (currentSchema.minimum !== undefined && current < currentSchema.minimum) issues.push(`${pointer} is below minimum`);
      if (currentSchema.maximum !== undefined && current > currentSchema.maximum) issues.push(`${pointer} is above maximum`);
    }
  }
  check(value, normalized, label);
  return Object.freeze({ valid: issues.length === 0, issues: Object.freeze(issues), schema: Object.freeze(normalized) });
}
