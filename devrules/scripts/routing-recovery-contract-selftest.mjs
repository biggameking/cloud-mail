#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const corpus = JSON.parse(await fs.readFile(
  path.join(templateRoot, 'scripts', 'routing-recovery-corpus.json'),
  'utf8',
));
const registry = JSON.parse(await fs.readFile(
  path.join(templateRoot, 'hooks', 'hooks.json'),
  'utf8',
));

assert.equal(corpus.schemaVersion, 1);
assert.deepEqual(corpus.policy, {
  selectionAuthority: 'advisory',
  routeBudgetMeaning: 'context-injection-only',
  recoveryActivation: 'anomaly-or-explicit',
  broadImpactHandling: 'preserve-explicit-contracts',
});
assert(Array.isArray(corpus.cases) && corpus.cases.length >= 6);

const routeIds = new Set(registry.hooks.map(({ id }) => id));
const caseIds = new Set();
const scenarios = new Set();
for (const fixture of corpus.cases) {
  assert(fixture.id && !caseIds.has(fixture.id), `duplicate recovery case ${fixture.id}`);
  caseIds.add(fixture.id);
  scenarios.add(fixture.scenario);
  assert(['direct', 'uncertain', 'unresolved'].includes(fixture.target?.assessment));
  for (const id of [
    ...(fixture.target?.mustSuggest || []),
    ...(fixture.target?.mustNotSuggest || []),
  ]) {
    assert(routeIds.has(id), `${fixture.id} references unknown route ${id}`);
  }

  const result = routeFractalContext(templateRoot, {
    prompt: fixture.query?.prompt,
    relPaths: fixture.query?.relPaths,
    command: fixture.query?.command,
    maxRoutes: 3,
    recoveryMode: 'always',
    rejectedRoutes: fixture.query?.rejectedRoutes,
  });
  assert.equal(result.receipt.schemaVersion, 3);
  assert.equal(
    result.receipt.assessment?.status,
    fixture.target.assessment,
    `${fixture.id} assessment changed`,
  );
  assert.equal(result.receipt.assessment?.advisory, true);
  assert.deepEqual(
    result.receipt.candidateRoutes.map(({ id }) => id),
    fixture.target.phase2Candidates,
    `${fixture.id} phase-two candidates changed`,
  );
  for (const candidate of result.receipt.candidateRoutes) {
    assert(['selected', 'excluded'].includes(candidate.disposition));
    assert(['direct', 'corroborated'].includes(candidate.evidenceStrength));
    assert(Array.isArray(candidate.via) && candidate.via.length > 0);
  }
  assert.equal(result.receipt.recovery.activated, true);
  assert.equal(result.receipt.recovery.indexAvailable, true);
  assert(result.receipt.recovery.catalogBytesRead > 0);
  assert(result.receipt.recovery.probedDomains.length > 0);
  for (const candidate of result.receipt.recovery.suggestedRoutes) {
    assert.equal(candidate.disposition, 'suggested');
    assert(['weak', 'direct', 'corroborated'].includes(candidate.evidenceStrength));
    assert(candidate.target && Array.isArray(candidate.via) && candidate.via.length > 0);
  }
  const suggestedIds = new Set([
    ...result.receipt.candidateRoutes.map(({ id }) => id),
    ...result.receipt.recovery.suggestedRoutes.map(({ id }) => id),
  ]);
  for (const id of fixture.target.mustSuggest) {
    assert(suggestedIds.has(id), `${fixture.id} must suggest ${id}`);
  }
  for (const id of fixture.target.mustNotSuggest) {
    assert(!suggestedIds.has(id), `${fixture.id} must not suggest ${id}`);
  }
  for (const rejected of fixture.query?.rejectedRoutes || []) {
    assert(
      result.receipt.rejectedRoutes.some(({ id }) => id === rejected.id),
      `${fixture.id} must record rejected route ${rejected.id}`,
    );
    assert.doesNotMatch(
      JSON.stringify(result.receipt),
      new RegExp(rejected.reason.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      `${fixture.id} receipt must not copy a free-form rejection reason`,
    );
  }
  assert.deepEqual(
    result.receipt.matchedDomains.map(({ id }) => id),
    fixture.baseline.matchedDomains,
    `${fixture.id} matched-domain baseline changed`,
  );
  assert.deepEqual(
    result.receipt.selectedNodes.map(({ id }) => id),
    fixture.baseline.selectedNodes,
    `${fixture.id} selected-node baseline changed`,
  );
  assert.deepEqual(
    result.receipt.excludedCandidates.map(({ id }) => id),
    fixture.baseline.excludedCandidates,
    `${fixture.id} excluded-candidate baseline changed`,
  );
  assert.doesNotMatch(
    JSON.stringify(result.receipt),
    new RegExp(fixture.query.prompt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    `${fixture.id} receipt must not copy the prompt`,
  );
}

for (const required of [
  'matched-domain-without-leaf',
  'cross-domain-with-budget-exclusion',
  'corroborated-cross-domain-evidence',
  'explicit-broad-impact-contract',
  'unresolved-with-negative-evidence',
  'agent-rejection-and-lateral-reselection',
]) {
  assert(scenarios.has(required), `recovery corpus must cover ${required}`);
}

const cliPath = path.join(templateRoot, 'scripts', 'routing-query.mjs');
const recoveredCli = spawnSync(process.execPath, [
  cliPath,
  '--repo',
  templateRoot,
  '--prompt',
  corpus.cases.find(({ id }) => id === 'domain-without-leaf').query.prompt,
  '--recover',
  '--json',
], { encoding: 'utf8' });
assert.equal(recoveredCli.status, 0, recoveredCli.stderr);
assert(
  JSON.parse(recoveredCli.stdout).receipt.recovery.suggestedRoutes
    .some(({ id }) => id === 'devrules-system-change'),
);

const rejectedCli = spawnSync(process.execPath, [
  cliPath,
  '--repo',
  templateRoot,
  '--prompt',
  corpus.cases.find(({ id }) => id === 'rejected-primary-route').query.prompt,
  '--reject',
  'landing-page',
  '--explain',
], { encoding: 'utf8' });
assert.equal(rejectedCli.status, 0, rejectedCli.stderr);
assert.match(rejectedCli.stdout, /SUGGEST ui-design-standards/);
assert.doesNotMatch(rejectedCli.stdout, /SUGGEST landing-page/);

const invalidReject = spawnSync(process.execPath, [
  cliPath,
  '--repo',
  templateRoot,
  '--reject',
  '../unsafe',
], { encoding: 'utf8' });
assert.notEqual(invalidReject.status, 0);
assert.match(invalidReject.stderr, /--reject requires a stable route id/);

console.log('routing recovery contract selftest: PASS');
