function sameValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function valueType(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

function joinPath(base, key) {
  if (typeof key === 'number') return base + '[' + key + ']';
  return /^[A-Za-z_$][\w$]*$/.test(key) ? base + '.' + key : base + '[' + JSON.stringify(key) + ']';
}

function localRef(root, reference) {
  if (!reference.startsWith('#/')) return null;
  let current = root;
  for (const segment of reference.slice(2).split('/')) {
    const key = segment.replace(/~1/g, '/').replace(/~0/g, '~');
    current = current?.[key];
  }
  return current && typeof current === 'object' ? current : null;
}

function issue(code, path, message) {
  return { code, field: path, message };
}

function matchesType(value, expected) {
  if (expected === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (expected === 'integer') return Number.isInteger(value);
  if (expected === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (expected === 'array') return Array.isArray(value);
  if (expected === 'null') return value === null;
  return typeof value === expected;
}

function validateNode(value, schema, root, path, errors) {
  if (!schema || typeof schema !== 'object') return;
  if (schema.$ref) {
    const target = localRef(root, schema.$ref);
    if (!target) errors.push(issue('SCHEMA_REF', path, 'Unsupported or unresolved schema reference: ' + schema.$ref + '.'));
    else validateNode(value, target, root, path, errors);
    return;
  }

  if (Array.isArray(schema.anyOf)) {
    const matched = schema.anyOf.some((candidate) => {
      const candidateErrors = [];
      validateNode(value, candidate, root, path, candidateErrors);
      return candidateErrors.length === 0;
    });
    if (!matched) errors.push(issue('SCHEMA_ANY_OF', path, 'Value does not match any allowed schema.'));
  }
  if (schema.not) {
    const excludedErrors = [];
    validateNode(value, schema.not, root, path, excludedErrors);
    if (excludedErrors.length === 0) errors.push(issue('SCHEMA_NOT', path, 'Value matches an explicitly excluded schema.'));
  }
  if ('const' in schema && !sameValue(value, schema.const)) {
    errors.push(issue('SCHEMA_CONST', path, 'Value must equal ' + JSON.stringify(schema.const) + '.'));
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((entry) => sameValue(value, entry))) {
    errors.push(issue('SCHEMA_ENUM', path, 'Value is not in the allowed set.'));
  }

  if (schema.type !== undefined) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowed.some((expected) => matchesType(value, expected))) {
      errors.push(issue('SCHEMA_TYPE', path, 'Expected ' + allowed.join(' or ') + ', received ' + valueType(value) + '.'));
      return;
    }
  }

  if (typeof value === 'string') {
    if (Number.isInteger(schema.minLength) && value.length < schema.minLength) {
      errors.push(issue('SCHEMA_MIN_LENGTH', path, 'String must contain at least ' + schema.minLength + ' character(s).'));
    }
    if (Number.isInteger(schema.maxLength) && value.length > schema.maxLength) {
      errors.push(issue('SCHEMA_MAX_LENGTH', path, 'String must contain at most ' + schema.maxLength + ' character(s).'));
    }
    if (typeof schema.pattern === 'string') {
      try {
        if (!new RegExp(schema.pattern).test(value)) errors.push(issue('SCHEMA_PATTERN', path, 'String does not match the required pattern.'));
      } catch {
        errors.push(issue('SCHEMA_PATTERN_INVALID', path, 'Schema contains an invalid pattern.'));
      }
    }
    if (schema.format === 'date-time' && (!Number.isFinite(Date.parse(value)) || !/^\d{4}-\d{2}-\d{2}T/.test(value))) {
      errors.push(issue('SCHEMA_FORMAT', path, 'String must use ISO date-time format.'));
    }
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      errors.push(issue('SCHEMA_MINIMUM', path, 'Number must be at least ' + schema.minimum + '.'));
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      errors.push(issue('SCHEMA_MAXIMUM', path, 'Number must be at most ' + schema.maximum + '.'));
    }
  }

  if (Array.isArray(value)) {
    if (Number.isInteger(schema.minItems) && value.length < schema.minItems) {
      errors.push(issue('SCHEMA_MIN_ITEMS', path, 'Array must contain at least ' + schema.minItems + ' item(s).'));
    }
    if (Number.isInteger(schema.maxItems) && value.length > schema.maxItems) {
      errors.push(issue('SCHEMA_MAX_ITEMS', path, 'Array must contain at most ' + schema.maxItems + ' item(s).'));
    }
    if (schema.uniqueItems === true) {
      const identities = value.map((entry) => JSON.stringify(entry));
      if (new Set(identities).size !== identities.length) errors.push(issue('SCHEMA_UNIQUE_ITEMS', path, 'Array items must be unique.'));
    }
    if (schema.items) value.forEach((entry, index) => validateNode(entry, schema.items, root, joinPath(path, index), errors));
  }

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const properties = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
    for (const key of schema.required || []) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) {
        errors.push(issue('SCHEMA_REQUIRED', joinPath(path, key), 'Required property is missing.'));
      }
    }
    for (const [key, entry] of Object.entries(value)) {
      if (properties[key]) validateNode(entry, properties[key], root, joinPath(path, key), errors);
      else if (schema.additionalProperties === false) {
        errors.push(issue('SCHEMA_ADDITIONAL_PROPERTY', joinPath(path, key), 'Additional property is not allowed.'));
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        validateNode(entry, schema.additionalProperties, root, joinPath(path, key), errors);
      }
    }
  }
}

export function validateJsonSchema(value, schema) {
  const errors = [];
  validateNode(value, schema, schema, '$', errors);
  return errors;
}
