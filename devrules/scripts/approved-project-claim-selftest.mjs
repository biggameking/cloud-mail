#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  completeAcceptedProjectPendingDecision,
  enqueueProjectPendingDecision,
  resolveProjectPendingDecision,
} from '../hooks/project-portfolio-core.mjs';
import { planApprovedProjectClaims } from './device-daily-update.mjs';

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-approved-claim-'));
try {
  const repoPath = path.join(temporary, 'workspace', 'known-project');
  const dataRoot = path.join(temporary, 'decisions');
  const queued = enqueueProjectPendingDecision({
    repoPath,
    kind: 'project-location',
    projectId: 'project-known',
    deviceId: 'device-current',
    subjectKey: 'project-known:device-current',
    question: 'Claim this exact recognized Git root?',
  }, { dataRoot, now: '2026-09-04T08:00:00.000Z' });
  resolveProjectPendingDecision(queued.decision.decisionId, 'accepted', {
    dataRoot, apply: true, now: '2026-09-04T08:01:00.000Z',
  });
  const accepted = JSON.parse(await fs.readFile(queued.filePath, 'utf8'));
  assert.equal(planApprovedProjectClaims([accepted], {
    workspaceRoot: path.join(temporary, 'workspace'),
  }).length, 1);
  assert.equal(completeAcceptedProjectPendingDecision(accepted.decisionId, {
    dataRoot, now: '2026-09-04T08:02:00.000Z',
  }).status, 'dry-run');
  const completed = completeAcceptedProjectPendingDecision(accepted.decisionId, {
    dataRoot, apply: true, now: '2026-09-04T08:02:00.000Z',
  });
  assert.equal(completed.decision.resolution.disposition, 'completed');
  assert.equal(planApprovedProjectClaims([completed.decision], {
    workspaceRoot: path.join(temporary, 'workspace'),
  }).length, 0);
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}

process.stdout.write('approved project claim selftest: PASS\n');
