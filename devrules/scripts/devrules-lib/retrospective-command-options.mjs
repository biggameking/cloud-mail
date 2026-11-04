import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultRetrospectiveSourceDescriptors } from './retrospective-sources.mjs';
import { retrospectivePaths } from './retrospective-storage.mjs';

export const DEFAULT_LOOKBACK_DAYS = 7;
export const DEFAULT_RETENTION_DAYS = 180;
export const DEFAULT_MAX_EVIDENCE_CHARS = 600;
export const DEFAULT_MAX_EVIDENCE_PER_CANDIDATE = 5;
export const TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');


export function option(options, camel, dashed = camel) {
  return options[camel] ?? options[dashed];
}

export function numberOption(options, camel, dashed, fallback, minimum = 0) {
  const raw = option(options, camel, dashed);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < minimum) throw new Error(`invalid --${dashed}: ${raw}`);
  return value;
}

export function commandPaths(options = {}) {
  return retrospectivePaths({
    homeDir: option(options, 'homeDir', 'home-dir') || os.homedir(),
    dataRoot: option(options, 'dataRoot', 'data-root'),
    configRoot: option(options, 'configRoot', 'config-root'),
  });
}

export function sourceOptions(options, paths, now = '') {
  const descriptors = options.sourceDescriptors
    || defaultRetrospectiveSourceDescriptors({ homeDir: paths.homeDir });
  const selected = String(option(options, 'source') || '').trim();
  return {
    homeDir: paths.homeDir, now: now || option(options, 'now') || new Date().toISOString(),
    descriptors: selected
      ? descriptors.filter((descriptor) => descriptor.id === selected)
      : descriptors,
  };
}

export function registryOptions(options, paths) {
  return {
    homeDir: paths.homeDir,
    env: options.env,
    platform: options.platform,
    hostname: options.hostname,
    runtimeDeviceId: option(options, 'runtimeDeviceId', 'runtime-device-id'),
    registryRoot: option(options, 'registryRoot', 'registry-root'),
    portfolio: options.portfolio,
  };
}

// Validate configuration before source parsing, lock creation, or derived writes.
// Otherwise a bad parse option is caught as malformed conversation content.
export function validatedRunOptions(options) {
  const result = { ...options };
  for (const [camel, dashed, fallback, minimum] of [
    ['retentionDays', 'retention-days', DEFAULT_RETENTION_DAYS, 1],
    ['maxEvidenceChars', 'max-evidence-chars', DEFAULT_MAX_EVIDENCE_CHARS, 80],
    ['maxRetainedPerCategory', 'max-retained-per-category', 40, 1],
    ['maxEvidencePerCandidate', 'max-evidence-per-candidate', DEFAULT_MAX_EVIDENCE_PER_CANDIDATE, 1],
    ...(options.backfill === true ? [] : [['sinceDays', 'since-days', DEFAULT_LOOKBACK_DAYS, 0]]),
  ]) result[camel] = numberOption(options, camel, dashed, fallback, minimum);
  return result;
}
