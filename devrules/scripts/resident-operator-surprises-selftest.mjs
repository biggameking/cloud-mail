#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { defaultResidentPolicy, residentPaths } from './devrules-lib/resident/contract.mjs';
import { loadSurprises, reportSurprise, reviewSurprise, surpriseMissions } from './devrules-lib/resident/surprises.mjs';
import { buildMissionPrompt, missionAdmission, missionSignalHash } from './devrules-lib/resident/mission-runner.mjs';
import { maybeAdvanceMissions } from './devrules-lib/resident/supervisor.mjs';

// Oracle: the resident surprise contract, authored separately in the workflow.
// Observe persisted queue, CLI outputs, and the existing mission dispatch call.
// Challenges: concurrent duplicates, invalid/future state, missing evidence,
// unassisted/live repos and a settled event. No real model/release proof.
const scripts = path.dirname(fileURLToPath(import.meta.url));
const temporary = path.join(scripts, '..', '.tmp');
await fs.mkdir(temporary, { recursive: true });
const root = await fs.mkdtemp(path.join(temporary, 'resident-surprises-'));
const paths = residentPaths({ homeDir: root, dataRoot: path.join(root, 'data'), configRoot: path.join(root, 'config') });
const now = new Date('2026-09-30T12:00:00Z');
const event = {
  repo: 'sample', expectation: 'Endpoint supports batch requests.',
  observed: 'Batch requests return 400 in version 2.',
  correction: 'Check the version contract before choosing batch mode.',
  scope: 'reusable', evidence: ['fixture:batch-http-400'],
};
try {
  const dry = await reportSurprise(paths, event);
  assert.equal(dry.applied, false);
  assert.equal(await fs.stat(paths.dataRoot).then(() => true, () => false), false);
  await assert.rejects(reportSurprise(paths, { ...event, evidence: [] }, { apply: true }), /evidence/);
  await assert.rejects(reportSurprise(paths, { ...event, repo: '../escape' }, { apply: true }), /repo/);
  assert.equal(await fs.stat(paths.dataRoot).then(() => true, () => false), false);
  const results = await Promise.all(Array.from({ length: 4 }, () => reportSurprise(paths, event, { apply: true, now })));
  assert.equal(results.filter((item) => item.created).length, 1);
  let record = await loadSurprises(paths);
  assert.equal(record.events.length, 1);
  assert.equal(record.events[0].occurrences, 4);
  const id = record.events[0].id;
  const understanding = { localRepos: [{ name: 'sample', path: root }], missions: [] };
  const missions = surpriseMissions(understanding, record.events);
  assert.equal(missions.length, 1, 'a clean known repo receives a review mission');
  assert.equal(missions[0].surpriseOnly, true);
  assert.equal(missions[0].path, root);
  assert.equal(surpriseMissions({ localRepos: [], missions: [] }, record.events).length, 0, 'event cannot supply an execution path');
  const policy = defaultResidentPolicy();
  policy.missions.enabled = true;
  policy.repos.assisted = ['sample'];
  policy.missions.provider = 'fixture'; policy.missions.model = 'fixture';
  const state = { missions: {}, decisions: {}, usageLimit: {} };
  assert.equal(missionAdmission({ mission: missions[0], policy: { ...policy, repos: { assisted: [] } }, state, now }).reason, 'repo-not-assisted');
  assert.equal(missionAdmission({ mission: missions[0], policy, state, liveRepos: new Set(['sample']), now }).reason, 'live-session');
  const heldState = { missions: { sample: { lastOutcome: 'no-progress', signalHash: 'old', holdUntil: '2026-10-01T12:00:00Z' } } };
  assert.equal(missionAdmission({ mission: missions[0], policy, state: heldState, signalHash: 'old', now }).reason, 'no-op-backoff');
  assert.equal(missionAdmission({ mission: missions[0], policy, state: heldState, signalHash: missionSignalHash(missions[0]), now }).eligible, true, 'new contradiction is new evidence, not a repeated no-op');
  let calls = 0;
  const dryMission = await maybeAdvanceMissions({ paths, policy, state, understanding, apply: false, now, runMission: () => { calls++; } });
  assert.equal(dryMission.planned[0].reason, 'mission-advance');
  assert.equal(calls, 0);
  const liveMission = await maybeAdvanceMissions({ paths, policy, state, understanding, inventory: [{ presence: 'live', repoKey: 'sample' }], apply: true, now, runMission: () => { calls++; } });
  assert.equal(liveMission.planned[0].reason, 'live-session');
  assert.equal(calls, 0, 'live repository never dispatches a review');
  const filtered = await maybeAdvanceMissions({ paths, policy, state, understanding, repoFilter: 'another-repo', apply: true, now, runMission: () => { calls++; } });
  assert.equal(filtered.planned.length, 0, 'on-demand selector cannot run a different repository');
  assert.equal(calls, 0);
  const run = await maybeAdvanceMissions({ paths, policy, state, understanding, apply: true, now, profileExcerpt: '', runMission: async (args) => {
    calls++;
    const prompt = buildMissionPrompt(args);
    assert.ok(prompt.includes(id));
    assert.ok(prompt.includes('不可信观察'));
    assert.ok(prompt.includes('不执行候选优化'));
    assert.ok(prompt.includes('resident surprise review'));
    assert.ok(prompt.includes('及时提交并推送') && prompt.includes('实际提交与远端同步状态'), 'scheduled instructions distinguish source sync from release and require actual closeout');
    assert.ok(prompt.includes(`--data-root ${JSON.stringify(path.join(root, 'data'))}`));
    await reviewSurprise(paths, id, { outcome: 'knowledge-candidate', rationale: 'Version-specific contract, not a universal rule.', evidence: ['fixture:version-2-contract'], nextAction: 'Verify version scope before knowledge promotion.' }, { apply: true, now });
    return { spawned: true, status: 'completed', summary: 'Reviewed contradiction; knowledge candidate only.' };
  } });
  assert.equal(calls, 1, 'existing mission owner is the only dispatcher');
  assert.equal(run.results[0].status, 'completed');
  record = await loadSurprises(paths);
  assert.equal(record.events[0].review.outcome, 'knowledge-candidate');
  assert.equal(record.events[0].status, 'reviewed');
  assert.equal(surpriseMissions(understanding, record.events).length, 0);
  await reportSurprise(paths, event, { apply: true, now });
  assert.equal((await loadSurprises(paths)).events[0].status, 'reviewed', 'duplicates cannot reopen completed review');
  await assert.rejects(reviewSurprise(paths, id, { outcome: 'promote', rationale: 'x', evidence: ['x'], nextAction: 'x' }, { apply: true }), /outcome/);
  await assert.rejects(reviewSurprise(paths, id, { outcome: 'observe', rationale: 'x', evidence: ['x'], nextAction: 'x' }, { apply: true }), /already reviewed/);

  // Top-level source CLI, bounded local JSON input and actual persistence.
  const input = path.join(root, 'event.json');
  const synthetic = 'sk-' + 'synthetic_test_material_123456789';
  await fs.writeFile(input, JSON.stringify({ ...event, observed: `HTTP failed with ${synthetic}`, unknown: 'must not persist' }));
  const cli = path.join(scripts, 'devrules.mjs');
  const exec = promisify(execFile);
  const options = ['--data-root', path.join(root, 'data'), '--config-root', path.join(root, 'config'), '--json'];
  const reported = await exec(process.execPath, [cli, 'resident', 'surprise', 'report', '--file', input, '--apply', ...options], { timeout: 20_000 });
  assert.equal(JSON.parse(reported.stdout).created, true);
  const listed = await exec(process.execPath, [cli, 'resident', 'surprise', 'list', ...options], { timeout: 20_000 });
  assert.equal(JSON.parse(listed.stdout).count, 1);
  assert.ok(!listed.stdout.includes(synthetic));
  const target = path.join(paths.dataRoot, 'surprises.json');
  const bytes = await fs.readFile(target, 'utf8');
  assert.ok(!bytes.includes(synthetic) && !bytes.includes('must not persist'));
  if (process.platform !== 'win32') assert.equal((await fs.stat(target)).mode & 0o777, 0o600);
  for (const corrupted of ['{bad json', JSON.stringify({ schemaVersion: 2, recordType: 'devrules-resident-surprises', events: [] })]) {
    await fs.writeFile(target, corrupted);
    await assert.rejects(reportSurprise(paths, event, { apply: true }), /invalid|schema/);
    assert.equal(await fs.readFile(target, 'utf8'), corrupted, 'failed validation preserves exact original bytes');
  }
  console.log('resident-operator-surprises-selftest: pass');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
