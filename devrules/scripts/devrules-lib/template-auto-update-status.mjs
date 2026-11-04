import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readProjectionConsumption } from './template-consumption-report.mjs';
import { readLiveRuntime } from './template-auto-update-status-readback.mjs';

const STATUS_KIND = 'devrules-template-auto-update-status';

function env(options) { return options.env || process.env; }

function now(options) { return (options.now || (() => new Date()))().toISOString(); }

function defaultStatusPath(options = {}) {
  return path.resolve(env(options).DEVRULES_TEMPLATE_AUTO_UPDATE_STATUS
    || path.join(options.homeDir || os.homedir(), '.config', 'devrules', 'template-auto-update-status.json'));
}

function envelope(status, options, additions = {}) {
  return { schemaVersion: 1, kind: STATUS_KIND, status, checkedAt: now(options), ...additions };
}

export async function readTemplateAutoUpdateStatus(options = {}) {
  const statusPath = options.statusPath || defaultStatusPath(options);
  try {
    const parsed = JSON.parse(await fs.readFile(statusPath, 'utf8'));
    if (parsed?.schemaVersion !== 1 || parsed?.kind !== STATUS_KIND) {
      return envelope('invalid', options, { statusPath, reason: 'invalid status schema or kind' });
    }
    const result = { ...parsed, statusPath, statusSource: 'last-persisted-attempt' };
    if (options.includeRuntimeReadback === true) result.runtimeReadback = await readLiveRuntime(options, result);
    // The persisted attempt records an *outcome* per project (`applied` /
    // `current` / `deferred`) and no release identity at all, so it cannot say
    // how far behind a deferred project actually is. Reading each project's own
    // consumption record is the only way to answer that, and it is read-only.
    if (options.includeProjectionConsumption === true) {
      result.projectionConsumption = await readProjectionConsumption({ recordedStatus: result, ...options });
    }
    return result;
  } catch (error) {
    return error?.code === 'ENOENT'
      ? envelope('never-run', options, { statusPath })
      : envelope('invalid', options, { statusPath, reason: error.message });
  }
}
