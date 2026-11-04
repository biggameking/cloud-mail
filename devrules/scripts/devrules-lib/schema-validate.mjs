// Shared minimal JSON Schema (draft 2020-12 subset) validator used by
// devrules CLI command modules. Supports $ref, const, enum, type, string
// (minLength/pattern), array (minItems/maxItems/uniqueItems/items), object
// (required/properties/additionalProperties/minProperties), number/integer
// (minimum/maximum). Unknown keywords (if/then/allOf and friends) are ignored
// so callers enforce those conditions in code.

function jsonType(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function schemaValueEqual(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function schemaReference(root, reference) {
  if (!reference.startsWith('#/')) throw new Error(`unsupported schema reference: ${reference}`);
  return reference
    .slice(2)
    .split('/')
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce((value, part) => value?.[part], root);
}

export function validateSchemaValue(value, schema, root, pointer = '$', errors = []) {
  if (!schema || typeof schema !== 'object') return errors;
  if (schema.$ref) {
    const resolved = schemaReference(root, schema.$ref);
    if (!resolved) errors.push(`${pointer}: unresolved schema reference ${schema.$ref}`);
    else validateSchemaValue(value, resolved, root, pointer, errors);
    return errors;
  }
  if (Object.hasOwn(schema, 'const') && !schemaValueEqual(value, schema.const)) {
    errors.push(`${pointer}: must equal ${JSON.stringify(schema.const)}`);
  }
  if (schema.enum && !schema.enum.some((candidate) => schemaValueEqual(value, candidate))) {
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
    if (Number.isFinite(schema.maxItems) && value.length > schema.maxItems) {
      errors.push(`${pointer}: must contain no more than ${schema.maxItems} items`);
    }
    if (schema.uniqueItems) {
      const keys = value.map((item) => JSON.stringify(item));
      if (new Set(keys).size !== keys.length) errors.push(`${pointer}: array items must be unique`);
    }
    if (schema.items) {
      value.forEach((item, index) => validateSchemaValue(item, schema.items, root, `${pointer}[${index}]`, errors));
    }
  }
  if (schema.type === 'object') {
    if (Number.isFinite(schema.minProperties) && Object.keys(value).length < schema.minProperties) {
      errors.push(`${pointer}: must contain at least ${schema.minProperties} properties`);
    }
    for (const key of schema.required || []) {
      if (!Object.hasOwn(value, key)) errors.push(`${pointer}.${key}: required property is missing`);
    }
    for (const [key, child] of Object.entries(value)) {
      if (schema.properties?.[key]) {
        validateSchemaValue(child, schema.properties[key], root, `${pointer}.${key}`, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${pointer}.${key}: unexpected property`);
      }
    }
  }
  if (schema.type === 'number' || schema.type === 'integer') {
    if (Number.isFinite(schema.minimum) && value < schema.minimum) {
      errors.push(`${pointer}: must be at least ${schema.minimum}`);
    }
    if (Number.isFinite(schema.maximum) && value > schema.maximum) {
      errors.push(`${pointer}: must be no more than ${schema.maximum}`);
    }
    if (schema.type === 'integer' && !Number.isInteger(value)) {
      errors.push(`${pointer}: expected integer`);
    }
  }
  return errors;
}

export async function validateAgainstSchemaFile(value, schemaPath) {
  const fs = await import('node:fs/promises');
  const schema = JSON.parse(await fs.readFile(schemaPath, 'utf8'));
  const errors = validateSchemaValue(value, schema, schema);
  return { valid: errors.length === 0, errors };
}
