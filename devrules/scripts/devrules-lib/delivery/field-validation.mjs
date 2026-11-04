/**
 * Small field validators shared by the delivery contract modules.
 *
 * Extracted so `manifest-contract.mjs` and `experience-contract.mjs` can share
 * one definition of "valid text/enum/known-field" instead of diverging copies.
 */

export const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const clean = (value) => typeof value === 'string' ? value.trim() : '';

export const issue = (errors, field, message) => errors.push({ field, message });

export function requireText(errors, value, field, { pattern, max = 4000 } = {}) {
  const result = clean(value);
  if (!result) issue(errors, field, 'must be a non-empty string');
  else if (result.length > max) issue(errors, field, `must be at most ${max} characters`);
  else if (pattern && !pattern.test(result)) issue(errors, field, 'has an invalid format');
  return result;
}

export function requireEnum(errors, value, field, allowed) {
  if (!allowed.includes(value)) issue(errors, field, `must be one of: ${allowed.join(', ')}`);
}

export function requireKnownFields(errors, value, field, allowed) {
  if (!object(value)) return;
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) issue(errors, `${field}.${key}`, 'is not an allowed field');
  }
}
