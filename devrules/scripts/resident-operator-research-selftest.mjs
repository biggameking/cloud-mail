import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { residentPaths, defaultResidentPolicy } from './devrules-lib/resident/contract.mjs';
import { researchAction, loadResearch, researchMissions, researchStatus } from './devrules-lib/resident/research.mjs';
import { saveUnderstanding } from './devrules-lib/resident/understanding.mjs';
import { buildMissionPrompt, missionAdmission, missionSignalHash, runMissionAdvance } from './devrules-lib/resident/mission-runner.mjs';

// Claim: vague intent becomes a bounded plan/experiment/evidence/review loop in
// the existing mission lane; missing/stale evidence and exhausted budgets deny
// advancement. Independent oracle: fixed fixtures and the user's research-only
// contract. Boundary: persisted state, real CLI output, admission and prompt.
// Challenges: corrupt schema, missing/changed artifact, wrong mode/path, quota,
// concurrency and time expiry. Limits: no market alpha or live model quality.
const root = await fs.mkdtemp(new URL('./.resident-research-test-', import.meta.url));
const paths = residentPaths({ dataRoot: root, configRoot: root, homeDir: root });
const repo = path.join(root, 'sample');
await fs.mkdir(repo);
const understanding = { schemaVersion: 1, recordType: 'devrules-resident-understanding', generatedAt: new Date().toISOString(),
  localRepos: [{ name: 'sample', path: repo }], missions: [] };
const now = new Date();
const request = { repo: 'sample', mode: 'research-only', intent: 'Find a smaller representation, without sacrificing correctness.',
  assumptions: 'Offline fixture only; no purchases, no live funds.', budget: { maxExperiments: 2, maxMinutes: 10, maxDataCostUSD: 0 } };
const options = { apply: true, now, understanding };
try {
  const dry = await researchAction(paths, 'start', null, request, { ...options, apply: false });
  assert.equal(dry.applied, false);
  assert.equal(dry.completionScope, 'bounded-research-request');
  assert.equal(dry.overallTaskAcceptance, 'NOT_EVALUATED');
  assert.equal((await loadResearch(paths)).requests.length, 0);
  const start = await researchAction(paths, 'start', null, request, options);
  const id = start.request.id;
  assert.equal((await researchAction(paths, 'start', null, request, options)).created, false);
  await assert.rejects(researchAction(paths, 'start', null, { ...request, mode: 'live' }, options), /no live funds/);
  await assert.rejects(researchAction(paths, 'start', null, { ...request, repo: 'unknown' }, options), /ledger/);
  const routes = [
    { id: 'plain', hypothesis: 'Plain JSON is the smallest.', test: 'Measure UTF-8 bytes.', falsifier: 'A reversible representation is smaller.', costs: 'Zero data spend; CPU measured locally.' },
    { id: 'gzip', hypothesis: 'gzip improves repeated data.', test: 'Measure bytes and decompress.', falsifier: 'Compressed bytes exceed plain or roundtrip changes content.', costs: 'Zero paid data; local CPU/memory only.' },
  ];
  await assert.rejects(researchAction(paths, 'plan', id, { routes: [routes[0]] }, options), /2–6/);
  await researchAction(paths, 'plan', id, { routes }, options);
  const missions = researchMissions(understanding, (await loadResearch(paths)).requests, now);
  assert.equal(missions[0].path, repo);
  assert.equal(missions[0].researchOnly, true);
  assert.equal(researchMissions({ ...understanding, localRepos: [] }, (await loadResearch(paths)).requests).length, 0);
  const prompt = buildMissionPrompt({ mission: missions[0], paths });
  for (const term of ['至少比较两条', '真实订单', '滑点', 'Gas', 'begin', 'invalidation', '经验只作为候选', '不是原始产品需求', '通知送达']) assert.ok(prompt.includes(term), term);
  const policy = defaultResidentPolicy(); policy.missions.enabled = true; policy.repos.assisted = ['sample'];
  assert.equal(missionAdmission({ mission: missions[0], policy, state: {}, liveRepos: new Set(['sample']) }).reason, 'live-session');
  assert.equal(missionAdmission({ mission: missions[0], policy, state: {}, busyRepos: new Set(['sample']) }).reason, 'mission-running');
  policy.repos.assisted = [];
  assert.equal(missionAdmission({ mission: missions[0], policy, state: {} }).reason, 'repo-not-assisted');
  const oldHash = missionSignalHash(missions[0]);
  await assert.rejects(researchAction(paths, 'begin', id, { routeId: 'plain', reservedCostUSD: 1, procedure: 'Measure.' }, options), /budget exhausted/);
  await researchAction(paths, 'begin', id, { routeId: 'plain', reservedCostUSD: 0, procedure: 'Run local byte-count test.' }, options);
  await assert.rejects(researchAction(paths, 'review', id, {}, options), /artifact evidence/);
  await assert.rejects(researchAction(paths, 'observe', id, { artifact: '../escape', observation: 'ok' }, options), /unsafe/);
  await assert.rejects(researchAction(paths, 'observe', id, { artifact: 'missing.json', observation: 'ok' }, options));
  const artifact = path.join(repo, 'result.json');
  await fs.writeFile(artifact, '{"plainBytes":200,"gzipBytes":40,"roundtrip":true}\n');
  await researchAction(paths, 'observe', id, { artifact: 'result.json', observation: 'gzip is smaller; the plain hypothesis is refuted on this fixture.' }, options);
  const review = { decision: 'reject', conclusion: 'Plain is not the smallest for this repeated fixture.', applicability: 'Only this fixture; not all payloads.', invalidation: 'New data with gzip larger or a failed roundtrip.', stop: false };
  await fs.appendFile(artifact, 'changed');
  await assert.rejects(researchAction(paths, 'review', id, review, options), /changed/);
  await fs.writeFile(artifact, '{"plainBytes":200,"gzipBytes":40,"roundtrip":true}\n');
  await researchAction(paths, 'review', id, review, options);
  const entry = (await loadResearch(paths)).requests[0];
  assert.equal(entry.lessons[0].authority, 'candidate-only');
  assert.equal(entry.phase, 'experimenting');
  const future = { ...entry, id: 'res-ffffffffffffffffffffffff', intent: 'A later related study.', lessons: [] };
  const reuse = researchMissions(understanding, [{ ...entry, phase: 'settled' }, future]);
  assert.equal(reuse[0].researchLessons[0].authority, 'candidate-only');
  assert.match(buildMissionPrompt({ mission: reuse[0], paths }), /Plain is not the smallest/);
  assert.notEqual(missionSignalHash(researchMissions(understanding, [entry])[0]), oldHash);
  await researchAction(paths, 'begin', id, { routeId: 'gzip', reservedCostUSD: 0, procedure: 'Second sample; stop at two.' }, options);
  await researchAction(paths, 'observe', id, { artifact: 'result.json', observation: 'Second bounded sample.' }, options);
  const settled = await researchAction(paths, 'review', id, { ...review, decision: 'retain' }, options);
  assert.equal(settled.request.phase, 'settled');
  assert.equal(settled.completionScope, 'bounded-research-request');
  assert.equal(settled.overallTaskAcceptance, 'NOT_EVALUATED');
  assert.equal((await loadResearch(paths)).requests[0].phase, 'settled');
  await assert.rejects(researchAction(paths, 'begin', id, {}, options), /settled/);
  assert.equal(researchMissions(understanding, (await loadResearch(paths)).requests).length, 0);
  const expired = { ...entry, startedAt: '2000-01-01T00:00:00Z' };
  assert.equal(researchStatus(expired), 'time-budget-exhausted');
  const noSpawn = await runMissionAdvance({ mission: { repo: 'sample', path: repo, research: [expired] }, spawnProcess: () => { throw new Error('must not spawn'); } });
  assert.equal(noSpawn.reason, 'research-time-budget-exhausted');
  await saveUnderstanding(paths, understanding);
  const cli = fileURLToPath(new URL('./devrules.mjs', import.meta.url));
  const parsed = JSON.parse(execFileSync(process.execPath, [cli, 'resident', 'research', 'list', '--all', '--data-root', root, '--config-root', root, '--json'], { encoding: 'utf8' }));
  assert.equal(parsed.requests[0].lessons.length, 2);
  const store = path.join(paths.dataRoot, 'research.json');
  const bad = '{"schemaVersion":99,"recordType":"devrules-resident-research","requests":[]}';
  await fs.writeFile(store, bad);
  await assert.rejects(researchAction(paths, 'start', null, request, options), /preserved unchanged/);
  assert.equal(await fs.readFile(store, 'utf8'), bad);
  console.log('resident research selftest: PASS (bounded loop, evidence correction, existing admission, CLI, challenged denials)');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
