const ENVIRONMENT_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_VALUE_LENGTH = 8 * 1024;

/**
 * Parse one explicit child-process environment overlay without ever logging its value.
 * This is intentionally a small, non-secret transport for deterministic flags such as
 * test opt-ins; credential material must use the credential service boundary instead.
 */
export function parseHeavyRunEnvironmentAssignment(raw) {
  const text = String(raw ?? '');
  const separator = text.indexOf('=');
  if (separator <= 0) throw new Error('--set-env expects NAME=VALUE');
  const name = text.slice(0, separator);
  const value = text.slice(separator + 1);
  if (!ENVIRONMENT_NAME.test(name)) {
    throw new Error(`--set-env has an invalid environment name: ${name}`);
  }
  if (value.length > MAX_VALUE_LENGTH) {
    throw new Error(`--set-env value for ${name} exceeds ${MAX_VALUE_LENGTH} characters`);
  }
  if (/[\0\r\n]/.test(value)) {
    throw new Error(`--set-env value for ${name} contains a forbidden control character`);
  }
  return [name, value];
}

/**
 * Merge explicit overlays into the launcher environment and return only the names
 * for machine-readable evidence. Values never enter a rendered result or receipt.
 */
export function mergeHeavyRunEnvironment(overlays = {}, base = process.env) {
  const entries = Object.entries(overlays || {});
  const environment = { ...base };
  for (const [name, value] of entries) environment[name] = value;
  return { environment, names: entries.map(([name]) => name).sort() };
}
