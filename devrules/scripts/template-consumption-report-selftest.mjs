#!/usr/bin/env node
// Projection consumption report: classification, fail-closed behaviour, and the
// guarantee that a read-only report stays read-only.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  CONSUMPTION_STATUSES,
  classifyConsumption,
  projectsConsumption,
  readProjectConsumption,
  readProjectionConsumption,
  recordedProjects,
  recordedRelease,
} from './devrules-lib/template-consumption-report.mjs';

const CURRENT = Object.freeze({
  templateId: 'jojonax/devrules',
  version: '5.76.2',
  revision: 328,
  commit: 'a'.repeat(40),
});

/** Write a project fixture whose projection state is (or is not) present. */
async function withProject(stateValue, callback) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-consumption-'));
  try {
    const repo = path.join(root, 'project');
    await fs.mkdir(repo, { recursive: true });
    if (stateValue !== undefined) {
      await fs.mkdir(path.join(repo, 'devrules'), { recursive: true });
      const text = typeof stateValue === 'string' ? stateValue : `${JSON.stringify(stateValue, null, 2)}\n`;
      await fs.writeFile(path.join(repo, 'devrules', '.template-sync.json'), text);
    }
    await callback({ root, repo });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

/** A projection state that normalizes cleanly. */
function validState(overrides = {}) {
  return {
    schemaVersion: 4,
    updatedAt: '2026-09-24T10:00:00.000Z',
    source: { ...CURRENT, manifestHash: 'b'.repeat(64) },
    modules: {},
    files: {},
    removedFiles: {},
    ...overrides,
  };
}

// --- classification ---------------------------------------------------------

// The ordinary cases.
//
// Ordering by revision is only ever reached when the commits differ: an equal
// commit is deliberately short-circuited to `current` first (see the re-tag
// case below). So a revision-ordering fixture must vary the commit too —
// spreading CURRENT alone would silently test the equal-commit path instead.
const OTHER_COMMIT = 'c'.repeat(40);
assert.equal(classifyConsumption(CURRENT, CURRENT).status, 'current');
assert.deepEqual(
  (({ status, behindBy }) => ({ status, behindBy }))(
    classifyConsumption({ ...CURRENT, revision: 300, commit: OTHER_COMMIT }, CURRENT),
  ),
  { status: 'behind', behindBy: 28 },
);
assert.deepEqual(
  (({ status, aheadBy }) => ({ status, aheadBy }))(
    classifyConsumption({ ...CURRENT, revision: 400, commit: OTHER_COMMIT }, CURRENT),
  ),
  { status: 'ahead', aheadBy: 72 },
);

// A re-tagged release of the same tree must read as current, not as a revision
// difference. Commit equality is checked before revisions for exactly this case.
assert.equal(
  classifyConsumption({ ...CURRENT, revision: 999, version: '9.9.9' }, CURRENT).status,
  'current',
  'a same-commit release must be current regardless of the recorded revision',
);

// Every verdict stays inside the declared vocabulary, so a consumer can switch
// on status without an unhandled case. The pairs deliberately cover both the
// equal-commit short-circuit and the revision-ordering branches.
for (const [consumed, current] of [
  [CURRENT, CURRENT],
  [{ ...CURRENT, revision: 1, commit: OTHER_COMMIT }, CURRENT],
  [{ ...CURRENT, revision: 9999, commit: OTHER_COMMIT }, CURRENT],
  [{}, CURRENT],
  [CURRENT, {}],
  [{ ...CURRENT, templateId: 'other/template' }, CURRENT],
  [{ version: '5.0.0' }, CURRENT],
]) {
  assert.ok(
    CONSUMPTION_STATUSES.includes(classifyConsumption(consumed, current).status),
    'classifyConsumption must return a declared status',
  );
}

// --- fail closed ------------------------------------------------------------

// A different template is not comparable, even if a commit happens to be equal.
assert.equal(classifyConsumption({ ...CURRENT, templateId: 'other/template' }, CURRENT).status, 'unknown');

// Without two ordered revisions no comparison is invented.
const unordered = classifyConsumption({ version: '5.0.0', commit: 'c'.repeat(40) }, CURRENT);
assert.equal(unordered.status, 'unknown', 'an unorderable difference must not be guessed');
assert.match(unordered.reason, /no ordered revision/);

// A projection that records nothing is not "current".
assert.equal(classifyConsumption({}, CURRENT).status, 'unknown');
// An unknown installed release cannot be used as a baseline at all.
assert.equal(classifyConsumption(CURRENT, {}).status, 'unknown');

// --- per-project reads ------------------------------------------------------

// No projection state at all is `missing`, never `current`. "There is no
// record" is not evidence of agreement.
await withProject(undefined, async ({ repo }) => {
  const row = await readProjectConsumption({ name: 'NoState', path: repo }, CURRENT);
  assert.equal(row.status, 'missing', 'a project with no projection state must not read as current');
  assert.match(row.reason, /no readable projection state/);
});

// A malformed state file fails closed as `unknown` and is marked untrusted.
await withProject('{ this is not json', async ({ repo }) => {
  const row = await readProjectConsumption({ name: 'Malformed', path: repo }, CURRENT);
  assert.equal(row.status, 'unknown', 'a malformed state must not read as current');
  assert.equal(row.untrusted, true);
});

// A state that fails its own normalization must not report a release, even
// though its `source` block is perfectly parseable.
await withProject(validState({ modules: 'not-an-object' }), async ({ repo }) => {
  const row = await readProjectConsumption({ name: 'Untrusted', path: repo }, CURRENT);
  assert.equal(row.status, 'unknown', 'an untrusted state must not report a release');
  assert.equal(row.untrusted, true);
  assert.match(row.reason, /failed its own validation/);
});

// The happy path: a clean state at the installed release reads as current, with
// the recorded sync time surfaced so the reader can judge staleness.
await withProject(validState(), async ({ repo }) => {
  const row = await readProjectConsumption({ name: 'Current', path: repo }, CURRENT);
  assert.equal(row.status, 'current');
  assert.equal(row.untrusted, false);
  assert.equal(row.consumedUpdatedAt, '2026-09-24T10:00:00.000Z');
  assert.equal(row.stateSchemaVersion, 4);
});

// The writer includes exact module resources outside the historical directory
// list. Their valid state must read back; unrelated project files still cannot
// enlarge that scope merely by existing or naming themselves in the state.
const moduleEntry = {
  sourceHash: 'd'.repeat(64), syncedHash: 'd'.repeat(64),
  targetPresence: 'present', ownership: 'template', sourceOwnership: 'shared',
  moduleId: 'configuration', sourceCommit: CURRENT.commit, sourceRevision: CURRENT.revision,
};
const moduleState = { modules: { configuration: { source: CURRENT } } };
await withProject(validState({ ...moduleState, files: { 'design-hub/adapter-registry.json': moduleEntry } }), async ({ repo }) => {
  const row = await readProjectConsumption({ name: 'ModuleResource', path: repo }, CURRENT);
  assert.equal(row.status, 'current', 'a canonical module resource must survive writer-to-reader validation');
  assert.equal(row.untrusted, false);
});
await withProject(validState({ ...moduleState, files: { 'unmanaged/data.json': moduleEntry } }), async ({ repo }) => {
  await fs.mkdir(path.join(repo, 'devrules', 'unmanaged'));
  await fs.writeFile(path.join(repo, 'devrules', 'unmanaged', 'data.json'), '{}');
  const row = await readProjectConsumption({ name: 'UnmanagedResource', path: repo }, CURRENT);
  assert.equal(row.status, 'unknown');
  assert.equal(row.untrusted, true);
  assert.match(row.reason, /outside the managed template scope/);
});

// A clean state behind the installed release reads as behind. The commit must
// differ from the installed one, or the equal-commit short-circuit would
// correctly report `current` and the revision path would go untested.
await withProject(
  validState({ source: { ...CURRENT, revision: 300, commit: OTHER_COMMIT, manifestHash: 'b'.repeat(64) } }),
  async ({ repo }) => {
    const row = await readProjectConsumption({ name: 'Behind', path: repo }, CURRENT);
    assert.equal(row.status, 'behind');
    assert.equal(row.behindBy, 28);
  },
);

// A symlinked state path is not a readable consumption record: following it
// would let a link decide what the report claims.
await withProject(validState(), async ({ repo }) => {
  const statePath = path.join(repo, 'devrules', '.template-sync.json');
  const realPath = path.join(repo, 'devrules', 'real-state.json');
  await fs.rename(statePath, realPath);
  await fs.symlink(realPath, statePath);
  const row = await readProjectConsumption({ name: 'Symlinked', path: repo }, CURRENT);
  assert.equal(row.status, 'missing', 'a symlinked state must not be followed');
});

// --- aggregation ------------------------------------------------------------

// The two buckets mean different things and must not be merged:
//   `missing` — no consumption evidence at all (the record names a path, but
//               nothing readable is there to report a release).
//   `unknown` — there is a record, but it cannot be compared or trusted.
// A project directory that no longer exists is *absent evidence*, so it lands
// in `missing`; only a record that is present-but-unusable is `unknown`.
const rows = await projectsConsumption(
  [
    { name: 'Zeta', path: '/nowhere/zeta' },
    { name: 'Alpha', path: '/nowhere/alpha' },
    { name: 'NoPath' },
  ],
  CURRENT,
);
assert.deepEqual(rows.summary, { total: 3, current: 0, behind: 0, ahead: 0, unknown: 1, missing: 2 });
assert.equal(rows.comparedAgainst.revision, 328);
assert.deepEqual(
  rows.projects.map((row) => row.name),
  ['Alpha', 'NoPath', 'Zeta'],
  'the report must be sorted deterministically by name',
);
assert.equal(rows.projects.find((row) => row.name === 'NoPath').reason, 'the project record carries no path');
assert.equal(rows.projects.find((row) => row.name === 'NoPath').status, 'unknown');
assert.ok(
  rows.projects.filter((row) => row.status === 'missing').every((row) => /no readable projection state/.test(row.reason)),
  'an unreachable project must be reported as absent evidence, not silently bucketed',
);

// A summary that does not add up would let drift hide inside the counts.
const sum = Object.entries(rows.summary).filter(([key]) => key !== 'total').reduce((total, [, value]) => total + value, 0);
assert.equal(rows.summary.total, sum, 'the summary buckets must account for every project');

// Deriving the project list and baseline from a persisted attempt.
const recorded = {
  projects: { workspaces: [{ projects: [{ name: 'A', path: '/nowhere/a' }] }, { projects: [{ name: 'B', path: '/nowhere/b' }] }] },
  releases: { current: { ...CURRENT } },
};
assert.equal(recordedProjects(recorded).length, 2);
assert.equal(recordedProjects({}).length, 0);
assert.equal(recordedRelease(recorded).revision, 328);
assert.equal(recordedRelease({}), null);

// --- baseline precedence ----------------------------------------------------

// The trap this guards. A real persisted attempt (observed on this device)
// carries three identities at once:
//   releases.current                          -> the baseline that attempt
//                                                STARTED from (v5.76.2 r328)
//   installedRelease.source                   -> what is actually installed
//                                                (v5.76.4 r330)
//   activation...observedRelease              -> what the runtime resolved
//                                                (v5.76.4 r330)
// Reading `releases.current` as "the installed release" would compare every
// project against a baseline one release behind the truth, understating their
// drift by exactly that gap. The observed/installed identity must win.
const conflictingAttempt = {
  releases: { current: { templateId: 'jojonax/devrules', version: '5.76.2', revision: 328, commit: 'a'.repeat(40) } },
  installedRelease: { source: { templateId: 'jojonax/devrules', version: '5.76.4', revision: 330, commit: 'd'.repeat(40) } },
  activation: {
    sentinel: {
      surfaces: [
        { id: 'not-runtime', observedRelease: { templateId: 'jojonax/devrules', version: '9.9.9', revision: 9999 } },
        { id: 'runtime', observedRelease: { templateId: 'jojonax/devrules', version: '5.76.4', revision: 330, commit: 'd'.repeat(40) } },
      ],
    },
  },
};
assert.equal(recordedRelease(conflictingAttempt).revision, 330, 'the installed identity must not be shadowed by the attempt baseline');
assert.equal(recordedRelease(conflictingAttempt).baselineSource, 'runtime-sentinel-observation');

// Without a sentinel observation the installed release still wins over the
// attempt baseline.
const withoutSentinel = { ...conflictingAttempt, activation: {} };
assert.equal(recordedRelease(withoutSentinel).revision, 330);
assert.equal(recordedRelease(withoutSentinel).baselineSource, 'installed-release');

// A live readback outranks every recorded identity.
assert.equal(
  recordedRelease({ ...conflictingAttempt, runtimeReadback: { release: { version: '5.76.5', revision: 331 } } }).baselineSource,
  'live-runtime-readback',
);

// Only when nothing else exists does the attempt baseline get used — and it is
// labelled as such rather than passed off as the installed release.
const attemptOnly = recordedRelease({ releases: { current: { ...CURRENT } } });
assert.equal(attemptOnly.revision, 328);
assert.equal(attemptOnly.baselineSource, 'attempt-baseline');

// An explicit baseline (the test/CLI path) is labelled `explicit` so a reader
// never has to guess where the comparison came from.
const explicit = await projectsConsumption([{ name: 'A', path: '/nowhere/a' }], CURRENT);
assert.equal(explicit.comparedAgainst.baselineSource, 'explicit');
assert.equal(explicit.comparedAgainst.revision, 328);

const derived = await readProjectionConsumption({ recordedStatus: { ...conflictingAttempt, projects: recorded.projects } });
assert.equal(derived.comparedAgainst.revision, 330, 'the report must compare against the installed release, not the attempt baseline');
assert.equal(derived.comparedAgainst.baselineSource, 'runtime-sentinel-observation');
assert.equal(derived.summary.total, 2);

// No recorded project must be reported as such rather than as a clean run.
const empty = await readProjectionConsumption({ recordedStatus: {} });
assert.equal(empty.summary.total, 0);
assert.match(empty.reason, /no maintained project is recorded/);

// --- read-only --------------------------------------------------------------

// The whole point of the report is that reading it changes nothing. Snapshot
// the fixture's bytes and mode, run the report, and compare.
await withProject(validState(), async ({ repo }) => {
  const statePath = path.join(repo, 'devrules', '.template-sync.json');
  const before = await fs.readFile(statePath);
  const beforeStat = await fs.stat(statePath);
  await projectsConsumption([{ name: 'ReadOnly', path: repo }], CURRENT);
  const after = await fs.readFile(statePath);
  const afterStat = await fs.stat(statePath);
  assert.deepEqual(after, before, 'the report must not rewrite projection state');
  assert.equal(afterStat.mtimeMs, beforeStat.mtimeMs, 'the report must not touch the state file');
  assert.deepEqual(
    (await fs.readdir(repo)).sort(),
    ['devrules'],
    'the report must not create files beside the projection',
  );
});

process.stdout.write('Template consumption report selftest: PASS\n');
