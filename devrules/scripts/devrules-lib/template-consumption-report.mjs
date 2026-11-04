/**
 * Projection-side consumption report: which released template each maintained
 * project's own `devrules/` projection currently records consuming, and how far
 * behind the release installed on this device that is.
 *
 * Why this module exists at all, since most of the territory was already taken:
 *
 * - The per-project consumption record already exists. Every projection writes
 *   `<project>/devrules/.template-sync.json` with `source.{templateId, version,
 *   revision, commit, manifestHash}` and `updatedAt`. Nothing needed to be added
 *   there.
 * - A per-project read-only comparison already exists: `devrules audit --repo`
 *   (via `auditTemplateContent`) reports `current` / `update-available` /
 *   `conflict` / `blocked` with the consumed and baseline identity.
 * - `devrules template auto-update status` already aggregates projects, but only
 *   as the *outcome of the last run* (`applied` / `current` / `deferred` plus
 *   file counts), and it reads that from a persisted attempt record.
 *
 * What was missing is the join: one read-only answer to "for every maintained
 * project, which release does it actually consume right now, and who is
 * behind?". That question is exactly the one a stale attempt record cannot
 * answer — if the daily run never happened, `applied`/`current` describe a run
 * that did not occur, and the only way to learn the truth was to run
 * `devrules audit --repo <dir>` once per project and read `source` by hand.
 *
 * Design commitments:
 *
 * 1. Report, never act. This module only reads. It never syncs, repairs,
 *    rewrites a projection state, or promotes a project.
 * 2. Fail closed on untrusted state. A projection state that fails its own
 *    normalization is reported as `unknown`, never as `current`: an unreadable
 *    or malformed record must not be able to look like a satisfied one.
 * 3. Never invent an ordering. "Behind" requires two ordered revisions. If
 *    either side lacks one, the verdict is `unknown` with the reason, not a
 *    guessed comparison.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './repo-init-assets.mjs';
import { loadTemplateSyncState } from './template-sync-state.mjs';
import { resolveTemplateSyncModuleResources } from './template-sync-module-resources.mjs';

export const CONSUMPTION_REPORT_SCHEMA_VERSION = 1;
export const CONSUMPTION_STATUSES = Object.freeze(['current', 'behind', 'ahead', 'unknown', 'missing']);

const PROJECTION_STATE_RELATIVE_PATH = 'devrules/.template-sync.json';

/** Normalize a release/source identity into a comparable shape. */
function releaseIdentity(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const revision = Number(source.revision);
  return {
    templateId: typeof source.templateId === 'string' ? source.templateId : '',
    version: typeof source.version === 'string' ? source.version : '',
    revision: Number.isFinite(revision) && revision >= 0 ? revision : null,
    commit: typeof source.commit === 'string' ? source.commit : '',
    manifestHash: typeof source.manifestHash === 'string' ? source.manifestHash : '',
  };
}

function hasIdentity(identity) {
  return Boolean(identity.templateId || identity.version || identity.commit) || identity.revision !== null;
}

/**
 * Compare a projection's recorded release against the release installed here.
 *
 * Ordering is deliberate. A same-commit match is checked before revisions so
 * that a re-tagged release of the same tree reads as `current` rather than as a
 * spurious revision difference.
 */
export function classifyConsumption(consumedValue, currentValue) {
  const consumed = releaseIdentity(consumedValue);
  const current = releaseIdentity(currentValue);

  if (!hasIdentity(consumed)) {
    return { status: 'unknown', reason: 'the projection records no template release identity' };
  }
  if (!hasIdentity(current)) {
    return { status: 'unknown', reason: 'the installed release identity is unavailable, so no comparison is possible' };
  }
  if (consumed.templateId && current.templateId && consumed.templateId !== current.templateId) {
    return {
      status: 'unknown',
      reason: `the projection records template ${consumed.templateId}, not ${current.templateId}`,
    };
  }
  if (consumed.commit && current.commit && consumed.commit === current.commit) {
    return { status: 'current', reason: 'the projection records the installed release commit' };
  }
  if (consumed.revision === null || current.revision === null) {
    return {
      status: 'unknown',
      reason: 'the projection and the installed release differ, but no ordered revision is available to compare them',
    };
  }
  if (consumed.revision === current.revision) {
    return { status: 'current', reason: 'the projection records the installed release revision' };
  }
  if (consumed.revision < current.revision) {
    return {
      status: 'behind',
      behindBy: current.revision - consumed.revision,
      reason: `the projection records revision ${consumed.revision}; this device installs revision ${current.revision}`,
    };
  }
  return {
    status: 'ahead',
    aheadBy: consumed.revision - current.revision,
    reason: `the projection records revision ${consumed.revision}, ahead of the installed revision ${current.revision}`,
  };
}

/**
 * Read one project's recorded consumption.
 *
 * A project that has no projection state is `missing`, not `current`. The
 * distinction matters: the failure this report exists to catch is a project
 * silently drifting away from the template, and "there is no record" is not
 * evidence of agreement.
 */
export async function readProjectConsumption(project, currentRelease, options = {}) {
  const repoPath = typeof project?.path === 'string' ? project.path.trim() : '';
  const name = String(project?.name || (repoPath ? path.basename(repoPath) : '') || '(unnamed project)');
  const base = { name, projectId: String(project?.projectId || ''), path: repoPath };
  if (!repoPath) return { ...base, status: 'unknown', reason: 'the project record carries no path' };

  const statePath = path.join(repoPath, PROJECTION_STATE_RELATIVE_PATH);
  let stateExists = false;
  try {
    const stat = await fs.lstat(statePath);
    stateExists = stat.isFile() && !stat.isSymbolicLink();
  } catch {
    stateExists = false;
  }
  if (!stateExists) {
    return {
      ...base,
      status: 'missing',
      reason: 'the project has no readable projection state, so it records no consumed release',
    };
  }

  let state;
  try {
    // Use the same canonical module resource scope as the synchronization
    // writer. The projection itself cannot declare additional trusted paths.
    const templateRoot = options.templateRoot || fileURLToPath(new URL('../../', import.meta.url));
    const scope = await resolveTemplateSyncModuleResources(templateRoot, TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES);
    state = await loadTemplateSyncState(repoPath, scope.directoryNames, scope.rootFiles);
  } catch (error) {
    return {
      ...base,
      status: 'unknown',
      reason: `the projection state could not be read: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  // Fail closed: a state that fails its own normalization cannot be trusted to
  // report a release, even if it happens to carry a parseable version.
  const validationErrors = Array.isArray(state.validationErrors) ? state.validationErrors : [];
  if (validationErrors.length > 0) {
    return {
      ...base,
      status: 'unknown',
      untrusted: true,
      reason: `the projection state failed its own validation: ${validationErrors[0]}`,
    };
  }

  const consumed = releaseIdentity(state.source);
  const verdict = classifyConsumption(consumed, currentRelease);
  return {
    ...base,
    ...verdict,
    consumed,
    consumedUpdatedAt: typeof state.updatedAt === 'string' ? state.updatedAt : '',
    stateSchemaVersion: state.schemaVersion,
    untrusted: false,
  };
}

/** Derive the maintained project list from a persisted auto-update status. */
export function recordedProjects(recordedStatus) {
  const workspaces = recordedStatus?.projects?.workspaces;
  if (!Array.isArray(workspaces)) return [];
  return workspaces.flatMap((workspace) => (Array.isArray(workspace?.projects) ? workspace.projects : []));
}

/**
 * Derive the release this device installs, from a persisted status record.
 *
 * Precedence is the whole point of this function, and it is not the obvious
 * order. A persisted attempt carries *three* different release identities:
 *
 *   - `activation.sentinel.surfaces[runtime].observedRelease` — what the runtime
 *     actually resolved on the last check;
 *   - `installedRelease.source` — what the release installer recorded;
 *   - `releases.current` — the baseline *that attempt started from*.
 *
 * `releases.current` is the trap. It reads like "the current release", but it is
 * the attempt's own starting point, so on a device where the attempt is stale it
 * can name a release that is no longer installed. Comparing every project
 * against it would understate how far behind they are by exactly one release.
 * So it is a last resort, and the chosen source is surfaced to the reader as
 * `baselineSource` rather than hidden. The observed/installed-first order also
 * mirrors `recordedRuntimeRelease` in template-auto-update-status-readback.mjs,
 * so the report agrees with the reconciliation that already exists.
 */
const RELEASE_BASELINE_PRECEDENCE = Object.freeze([
  'live-runtime-readback',
  'runtime-sentinel-observation',
  'installed-release',
  'attempt-baseline',
]);

export function recordedRelease(recordedStatus) {
  const observedRelease = recordedStatus?.activation?.sentinel?.surfaces
    ?.find((surface) => surface?.id === 'runtime')?.observedRelease;
  const candidates = [
    recordedStatus?.runtimeReadback?.release,
    observedRelease,
    recordedStatus?.installedRelease?.source,
    recordedStatus?.releases?.current,
  ];
  for (const [index, value] of candidates.entries()) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return { ...value, baselineSource: RELEASE_BASELINE_PRECEDENCE[index] };
    }
  }
  return null;
}

export async function projectsConsumption(projects, currentRelease, options = {}) {
  const list = (Array.isArray(projects) ? projects : []).filter((project) => project && typeof project === 'object');
  const rows = [];
  for (const project of list) rows.push(await readProjectConsumption(project, currentRelease, options));
  rows.sort((left, right) => left.name.localeCompare(right.name) || left.path.localeCompare(right.path));

  const summary = { total: rows.length, current: 0, behind: 0, ahead: 0, unknown: 0, missing: 0 };
  for (const row of rows) summary[row.status] += 1;

  return {
    schemaVersion: CONSUMPTION_REPORT_SCHEMA_VERSION,
    source: 'projection-consumption-readback',
    comparedAgainst: {
      ...releaseIdentity(currentRelease),
      // Provenance matters as much as the numbers: a baseline taken from a
      // stale attempt record is a weaker claim than one read from the live
      // runtime, and the reader must be able to tell them apart.
      baselineSource: typeof currentRelease?.baselineSource === 'string' ? currentRelease.baselineSource : 'explicit',
    },
    summary,
    projects: rows,
  };
}

/**
 * Read-only entry point for the status command. Accepts an explicit project
 * list for tests; otherwise it reads the projects the persisted attempt
 * recorded.
 */
export async function readProjectionConsumption(options = {}) {
  const recordedStatus = options.recordedStatus || {};
  const projects = Array.isArray(options.projects) ? options.projects : recordedProjects(recordedStatus);
  const currentRelease = options.currentRelease || recordedRelease(recordedStatus);
  const report = await projectsConsumption(projects, currentRelease, options);
  return {
    ...report,
    // Stated plainly so a reader does not mistake "no drift" for "no projects".
    reason: projects.length === 0
      ? 'no maintained project is recorded in the persisted attempt, so no projection could be compared'
      : '',
  };
}
