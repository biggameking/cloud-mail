import assert from 'node:assert/strict';
import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';

import {
  compileDesignIntent,
  discoverDesignIntentAuthorities,
  inspectDesignHubBrief,
} from './devrules-lib/design-hub/index.mjs';

const execFile = promisify(execFileCallback);
const requireReal = process.argv.includes('--require-real');
const json = process.argv.includes('--json');
const pilots = [
  {
    id: 'mature-private-product',
    path: process.env.DEVRULES_DIH_PILOT_MATURE_REPO || '',
    expected: 'mature',
  },
  {
    id: 'coarse-private-product',
    path: process.env.DEVRULES_DIH_PILOT_COARSE_REPO || '',
    expected: 'coarse',
  },
];

function brief(discovery, id) {
  return {
    schemaVersion: 1,
    briefId: `brief-${id}`,
    projectRef: discovery.projectRef,
    authority: { ...discovery.authority },
    mode: 'audit-repair',
    risk: 'medium',
    surfaceIds: ['surface-primary'],
    states: ['default'],
    viewports: ['390x844'],
    platforms: ['project-native'],
    primaryTask: 'Preserve the authentic primary task while auditing the current design authority.',
    contentHierarchy: [
      { priority: 'P1', id: 'primary-task', summary: 'The current project-owned primary task.' },
    ],
    authenticContentFixtures: [
      { id: 'fixture-default', state: 'default', description: 'A bounded project-owned default-state fixture.' },
    ],
    constraints: ['Do not change product truth or project design authority.'],
    protectedBehavior: ['Preserve current project-owned behavior.'],
    currentOwners: ['project-native-authority'],
    openQuestions: [],
    successEvidence: ['read-only-deterministic-pilot'],
  };
}

async function gitState(repoPath) {
  const { stdout } = await execFile('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], {
    cwd: repoPath,
    encoding: 'buffer',
    maxBuffer: 8 * 1024 * 1024,
  });
  return Buffer.from(stdout);
}

const available = pilots.filter(({ path }) => path);
if (requireReal && available.length !== pilots.length) {
  throw new Error('Design Hub real pilot repositories are required');
}

const results = [];
for (const pilot of available) {
  const before = await gitState(pilot.path);
  const discovery = await discoverDesignIntentAuthorities(pilot.path);
  assert.notEqual(discovery.status, 'conflict');
  const input = brief(discovery, pilot.id);
  const inspection = await inspectDesignHubBrief({ repoPath: pilot.path, brief: input });
  const first = await compileDesignIntent({ repoPath: pilot.path, brief: input });
  const second = await compileDesignIntent({ repoPath: pilot.path, brief: structuredClone(input) });
  const after = await gitState(pilot.path);
  assert.deepEqual(after, before, `${pilot.id} worktree changed`);
  assert.deepEqual(first, second, `${pilot.id} intent is not deterministic`);
  assert.equal(inspection.writeMode, 'none');
  assert.equal(first.writeMode, 'none');
  assert.equal(first.intent.outputPolicy.writes, 'none');
  assert.equal(first.intent.outputPolicy.projectAuthorityPromotion, 'forbidden');
  results.push({
    pilotId: pilot.id,
    authorityStatus: discovery.status,
    intentStatus: first.status,
    sufficiency: inspection.sufficiency.status,
    openDecisionCount: first.intent.unresolvedDecisions.decisions.length,
    deterministic: true,
    projectWriteCount: 0,
    candidateGeneration: first.intent.directionPolicy.candidateGeneration,
  });
}

const result = {
  schemaVersion: 1,
  status: available.length === pilots.length ? 'pass' : 'synthetic-only-real-pilots-pending',
  requiredPilotCount: pilots.length,
  executedPilotCount: available.length,
  pilots: results,
  privacy: 'repository names, paths, source bodies, screenshots, private UI, and raw preferences are excluded',
};

if (json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
else process.stdout.write(`design-hub pilot selftest: ${result.status === 'pass' ? 'PASS' : 'PENDING'}\n`);
if (requireReal && result.status !== 'pass') process.exitCode = 1;
