import fs from 'node:fs/promises';
import path from 'node:path';

function integer(value, fallback = -1) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : fallback;
}

export function normalizeRetrospectiveRuntime(value = {}) {
  return {
    templateId: String(value?.templateId || ''),
    version: String(value?.version || ''),
    revision: integer(value?.revision),
  };
}

export function compareRetrospectiveRuntime(left, right) {
  const a = normalizeRetrospectiveRuntime(left);
  const b = normalizeRetrospectiveRuntime(right);
  if (!a.templateId || !b.templateId || a.templateId !== b.templateId) return null;
  if (a.revision < 0 || b.revision < 0) return null;
  return Math.sign(a.revision - b.revision);
}

export function runtimeIsNewerThan(value, baseline) {
  return compareRetrospectiveRuntime(value, baseline) === 1;
}

export async function readRetrospectiveRuntime(templateRoot, override) {
  if (override) return normalizeRetrospectiveRuntime(override);
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(templateRoot, 'template.json'), 'utf8'));
    return normalizeRetrospectiveRuntime(manifest);
  } catch {
    return normalizeRetrospectiveRuntime();
  }
}

export function stampRetrospectiveRuntime(session, runtime) {
  const devrulesRuntime = normalizeRetrospectiveRuntime(runtime);
  return {
    ...session,
    devrulesRuntime,
    signals: (session.signals || []).map((signal) => ({ ...signal, devrulesRuntime })),
  };
}
