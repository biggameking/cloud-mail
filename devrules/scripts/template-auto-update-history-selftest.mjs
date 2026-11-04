#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  appendTemplateAutoUpdateHistory,
  readTemplateAutoUpdateHistory,
} from './devrules-lib/template-auto-update-history.mjs';
import { readTemplateAutoUpdateStatus } from './devrules-lib/template-auto-update-status.mjs';
import { renderTemplateAutoUpdateResult } from './devrules-lib/template-auto-update-command.mjs';

const RELEASE = {
  templateId: 'selftest/devrules',
  version: '5.48.0',
  revision: 266,
  commit: 'a'.repeat(40),
  tagName: 'v5.48.0',
  tagObject: 'b'.repeat(40),
};

function result(status, checkedAt, additions = {}) {
  return {
    schemaVersion: 1,
    kind: 'devrules-template-auto-update-status',
    status,
    checkedAt,
    apply: true,
    authorization: 'manual-apply',
    updateApplied: additions.updateApplied === true,
    releases: {
      current: { ...RELEASE, version: '5.47.0', revision: 265 },
      candidate: RELEASE,
      rejected: [],
      blockedMajor: [],
    },
    installedRelease: additions.updateApplied ? { installed: true, source: RELEASE } : null,
    activation: {
      runtimeSwitched: additions.updateApplied === true,
      sentinel: {
        schemaVersion: 1,
        status: additions.activationStatus || 'pass',
        surfaces: [
          {
            id: 'runtime',
            status: additions.activationStatus || 'pass',
            reasonCode: additions.activationStatus === 'fail' ? 'runtime-readback-failed' : 'fresh-runtime-readback',
            expectedRelease: RELEASE,
            observedRelease: additions.activationStatus === 'fail' ? null : RELEASE,
          },
        ],
      },
      rollback: additions.rollback || null,
    },
    projects: {
      discoveredCount: 2,
      appliedCount: additions.updateApplied ? 2 : 0,
      currentCount: 0,
      uncheckedCount: 0,
      deferredCount: 0,
      partialAppliedCount: 0,
      manualOnlyProjectCount: 0,
    },
    ...(additions.reason ? { reason: additions.reason } : {}),
  };
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-update-history-selftest-'));
  try {
    const historyPath = path.join(root, 'device', 'history.jsonl');
    const absent = await readTemplateAutoUpdateHistory({ historyPath });
    assert.equal(absent.status, 'never-recorded');
    assert.equal(absent.total, 0);

    const first = await appendTemplateAutoUpdateHistory(
      result('pass', '2026-09-01T00:00:00.000Z', { updateApplied: true }),
      { historyPath },
    );
    const secret = 'https://token-value@example.invalid/private/path';
    const second = await appendTemplateAutoUpdateHistory(
      result('failed', '2026-09-01T01:00:00.000Z', {
        activationStatus: 'fail',
        reason: `device activation failed at ${secret}`,
        rollback: { attempted: true, runtime: true, deviceSurfaces: true, errors: [] },
      }),
      { historyPath },
    );
    assert.equal(first.sequence, 1);
    assert.equal(second.sequence, 2);
    assert.notEqual(first.entryDigest, second.entryDigest);

    const stored = await fs.readFile(historyPath, 'utf8');
    assert.doesNotMatch(stored, /token-value|private\/path/);
    if (process.platform !== 'win32') assert.equal((await fs.stat(historyPath)).mode & 0o777, 0o600);

    const history = await readTemplateAutoUpdateHistory({ historyPath, limit: 1 });
    assert.equal(history.status, 'pass');
    assert.equal(history.total, 2);
    assert.equal(history.records.length, 1);
    assert.equal(history.records[0].sequence, 2);
    assert.equal(history.records[0].failure.category, 'activation-rollback');
    assert.equal(history.records[0].growthCandidate.status, 'candidate');
    assert.equal(history.records[0].growthCandidate.promotion, 'review-required');
    assert.equal(history.records[0].previousEntryDigest, first.entryDigest);

    const statusPath = path.join(root, 'device', 'legacy-status.json');
    const statusValue = {
      ...result('deferred', '2026-08-31T00:00:00.000Z', { updateApplied: true }),
      runtime: { configPath: '/old/runtime.json', templateRoot: '/old/releases/v5.47.0', workspaceRoots: [] },
    };
    await fs.writeFile(statusPath, `${JSON.stringify(statusValue)}\n`);
    assert.equal((await readTemplateAutoUpdateStatus({ statusPath })).status, 'deferred',
      'the append-only history extension must preserve status schema v1 compatibility');
    const live = await readTemplateAutoUpdateStatus({
      statusPath,
      includeRuntimeReadback: true,
      now: () => new Date('2026-09-01T03:00:00.000Z'),
      readRuntimeLocation: async () => ({
        configPath: '/current/runtime.json',
        sourceRoot: '/source',
        templateRoot: '/current/releases/v5.48.0',
        workspaceRoots: [],
      }),
      inspectRuntimeRelease: async () => ({ source: RELEASE }),
    });
    assert.equal(live.statusSource, 'last-persisted-attempt');
    assert.equal(live.runtimeReadback.status, 'pass');
    assert.equal(live.runtimeReadback.reconciliation.status, 'live-runtime-confirmed-history-stale');
    assert.equal(live.runtimeReadback.reconciliation.releaseMatches, true);
    const unavailable = await readTemplateAutoUpdateStatus({
      statusPath,
      includeRuntimeReadback: true,
      readRuntimeLocation: async () => { throw Object.assign(new Error('unavailable'), { code: 'EHOSTUNREACH' }); },
    });
    assert.equal(unavailable.runtimeReadback.status, 'unavailable');
    assert.equal(unavailable.status, 'deferred');

    // --- projection consumption readback -------------------------------------
    //
    // The readback answers a question the persisted attempt cannot: what does
    // each project's own projection actually consume. The fixture is built so
    // the two candidate baselines differ by exactly one revision
    // (`releases.current` is r265, the installed/observed release is r266), so
    // choosing the wrong baseline changes the verdict rather than merely
    // changing a number.
    assert.equal(live.projectionConsumption, undefined, 'the consumption readback must stay opt-in');

    const behindProject = path.join(root, 'project-behind');
    await fs.mkdir(path.join(behindProject, 'devrules'), { recursive: true });
    await fs.writeFile(
      path.join(behindProject, 'devrules', '.template-sync.json'),
      `${JSON.stringify({
        schemaVersion: 4,
        updatedAt: '2026-08-28T03:36:05.664Z',
        source: { ...RELEASE, version: '5.47.0', revision: 265, commit: 'c'.repeat(40), manifestHash: 'd'.repeat(64) },
        modules: {},
        files: {},
        removedFiles: {},
      })}\n`,
    );

    const recordedOnly = await readTemplateAutoUpdateStatus({
      statusPath,
      includeProjectionConsumption: true,
      projects: [{ name: 'Behind', path: behindProject }],
    });
    // The recorded sentinel observed r266, so the project at r265 is behind —
    // not current. Reading `releases.current` (r265) as the baseline would call
    // it current and silently hide a release of real drift.
    assert.equal(recordedOnly.projectionConsumption.summary.behind, 1);
    assert.equal(recordedOnly.projectionConsumption.summary.current, 0);
    assert.equal(recordedOnly.projectionConsumption.projects[0].behindBy, 1);
    assert.equal(recordedOnly.projectionConsumption.comparedAgainst.revision, 266);
    assert.equal(recordedOnly.projectionConsumption.comparedAgainst.baselineSource, 'runtime-sentinel-observation');

    // With a live readback the verified runtime outranks every recorded identity.
    const withConsumption = await readTemplateAutoUpdateStatus({
      statusPath,
      includeProjectionConsumption: true,
      includeRuntimeReadback: true,
      now: () => new Date('2026-09-01T03:00:00.000Z'),
      readRuntimeLocation: async () => ({
        configPath: '/current/runtime.json',
        sourceRoot: '/source',
        templateRoot: '/current/releases/v5.48.0',
        workspaceRoots: [],
      }),
      inspectRuntimeRelease: async () => ({ source: RELEASE }),
      projects: [{ name: 'Behind', path: behindProject }],
    });
    assert.equal(withConsumption.projectionConsumption.summary.behind, 1);
    assert.equal(withConsumption.projectionConsumption.comparedAgainst.revision, 266);
    assert.equal(withConsumption.projectionConsumption.comparedAgainst.baselineSource, 'live-runtime-readback');

    // Rendering keeps the two claims apart: the run outcome says what the last
    // attempt did, the consumption line says what each projection now records.
    const rendered = renderTemplateAutoUpdateResult(withConsumption);
    assert.match(rendered, /Projection consumption: current=0, behind=1, ahead=0, unknown=0, missing=0 of 1/);
    assert.match(rendered, /against v5\.48\.0 r266 \(live-runtime-readback\)/);
    assert.match(rendered, /Behind: behind \(behind by 1\) — records v5\.47\.0 r265, synced 2026-08-28T03:36:05\.664Z/);
    assert.match(rendered, /^Projects: discovered=/m);
    assert.doesNotMatch(rendered, /^Projects:.*behind=/m, 'consumed drift must not be folded into the run-outcome line');

    // A project that is already current is summarised but not itemised, so the
    // detail list stays a list of things to act on.
    const currentProject = path.join(root, 'project-current');
    await fs.mkdir(path.join(currentProject, 'devrules'), { recursive: true });
    await fs.writeFile(
      path.join(currentProject, 'devrules', '.template-sync.json'),
      `${JSON.stringify({
        schemaVersion: 4,
        updatedAt: '2026-09-01T02:00:00.000Z',
        source: { ...RELEASE, manifestHash: 'e'.repeat(64) },
        modules: {},
        files: {},
        removedFiles: {},
      })}\n`,
    );
    const mixed = await readTemplateAutoUpdateStatus({
      statusPath,
      includeProjectionConsumption: true,
      projects: [{ name: 'Behind', path: behindProject }, { name: 'Current', path: currentProject }],
    });
    assert.equal(mixed.projectionConsumption.summary.current, 1);
    assert.equal(mixed.projectionConsumption.summary.behind, 1);
    const mixedRendered = renderTemplateAutoUpdateResult(mixed);
    assert.match(mixedRendered, /Behind: behind/);
    assert.doesNotMatch(mixedRendered, /Current: current/, 'a current project needs no detail line');

    // A record with no maintained projects says so rather than reporting a
    // clean run over zero projects.
    const noProjects = await readTemplateAutoUpdateStatus({ statusPath, includeProjectionConsumption: true });
    assert.equal(noProjects.projectionConsumption.summary.total, 0);
    assert.match(noProjects.projectionConsumption.reason, /no maintained project is recorded/);

    const tamperedLines = stored.trimEnd().split('\n');
    const tampered = JSON.parse(tamperedLines[0]);
    tampered.status = 'failed';
    tamperedLines[0] = JSON.stringify(tampered);
    await fs.writeFile(historyPath, `${tamperedLines.join('\n')}\n`);
    assert.equal((await readTemplateAutoUpdateHistory({ historyPath })).status, 'invalid',
      'changing a historical record without rebuilding the chain must fail visibly');

    if (process.platform !== 'win32') {
      const canary = path.join(root, 'history-canary.jsonl');
      const link = path.join(root, 'device', 'history-link.jsonl');
      await fs.writeFile(canary, 'canary\n');
      await fs.symlink(canary, link);
      assert.equal((await readTemplateAutoUpdateHistory({ historyPath: link })).status, 'invalid');
      await assert.rejects(
        appendTemplateAutoUpdateHistory(result('pass', '2026-09-01T02:00:00.000Z'), { historyPath: link }),
        /not a regular file/,
      );
      assert.equal(await fs.readFile(canary, 'utf8'), 'canary\n');
    }

    process.stdout.write('template auto-update history selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`template auto-update history selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
