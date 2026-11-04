import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLAN_SCHEMA_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../templates/ops/apple-app-review-risk/review-risk-plan.schema.json',
);

function jsonType(value) {
  if (Array.isArray(value)) return 'array';
  if (value === null) return 'null';
  return typeof value;
}

function equal(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function validateValue(value, schema, pointer = '$', errors = []) {
  if (!schema || typeof schema !== 'object') return errors;
  if (Object.hasOwn(schema, 'const') && !equal(value, schema.const)) {
    errors.push(`${pointer}: must equal ${JSON.stringify(schema.const)}`);
  }
  if (schema.enum && !schema.enum.some((candidate) => equal(value, candidate))) {
    errors.push(`${pointer}: must be one of ${schema.enum.map((item) => JSON.stringify(item)).join(', ')}`);
  }
  const typeMatches = schema.type === 'integer'
    ? Number.isInteger(value)
    : !schema.type || jsonType(value) === schema.type;
  if (!typeMatches) {
    errors.push(`${pointer}: expected ${schema.type}, received ${jsonType(value)}`);
    return errors;
  }
  if (schema.type === 'string') {
    if (Number.isFinite(schema.minLength) && Array.from(value).length < schema.minLength) {
      errors.push(`${pointer}: must contain at least ${schema.minLength} characters`);
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${pointer}: does not match ${schema.pattern}`);
    }
  }
  if (schema.type === 'array') {
    if (Number.isFinite(schema.minItems) && value.length < schema.minItems) {
      errors.push(`${pointer}: must contain at least ${schema.minItems} items`);
    }
    if (schema.uniqueItems) {
      const keys = value.map((item) => JSON.stringify(item));
      if (new Set(keys).size !== keys.length) errors.push(`${pointer}: array items must be unique`);
    }
    if (schema.items) {
      value.forEach((item, index) => validateValue(item, schema.items, `${pointer}[${index}]`, errors));
    }
  }
  if (schema.type === 'object') {
    for (const key of schema.required || []) {
      if (!Object.hasOwn(value, key)) errors.push(`${pointer}.${key}: required property is missing`);
    }
    for (const [key, child] of Object.entries(value)) {
      if (schema.properties?.[key]) {
        validateValue(child, schema.properties[key], `${pointer}.${key}`, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${pointer}.${key}: unexpected property`);
      }
    }
  }
  if ((schema.type === 'number' || schema.type === 'integer') && Number.isFinite(schema.minimum)) {
    if (value < schema.minimum) errors.push(`${pointer}: must be at least ${schema.minimum}`);
  }
  return errors;
}

export async function validateReviewRiskPlanSchema(plan) {
  const schema = JSON.parse(await fs.readFile(PLAN_SCHEMA_PATH, 'utf8'));
  const errors = validateValue(plan, schema);
  if (errors.length) {
    throw new Error(`review-risk plan schema validation failed:\n- ${errors.slice(0, 30).join('\n- ')}`);
  }
}
