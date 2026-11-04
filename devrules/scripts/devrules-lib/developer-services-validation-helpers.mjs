export const ACCOUNT_REF_PATTERN = /^[a-z][a-z0-9-]*:[a-z0-9][a-z0-9._-]*$/;
export const RECORD_ID_PATTERN = /^[a-z0-9][a-z0-9._:-]*$/;
export const KNOWN_ASSIGNMENT_ROLES = new Set([
  'daily-development',
  'open-source-publication',
  'creative-model-route',
]);

export function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function issue(severity, code, filePath, field, message) {
  return { severity, code, file: filePath || '', field, message };
}

export function requiredText(record, field, errors, filePath) {
  if (!hasText(record?.[field])) {
    errors.push(issue('error', 'REQUIRED_TEXT', filePath, field, `${field} must be a non-empty string`));
    return '';
  }
  return record[field].trim();
}

export function validateEnum(value, allowed, field, errors, filePath) {
  if (!allowed.has(value)) {
    errors.push(issue(
      'error',
      'INVALID_ENUM',
      filePath,
      field,
      `${field} must be one of: ${[...allowed].join(', ')}`,
    ));
  }
}
