import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import { readTaskArtifactRegistry, runTaskArtifactCommand } from './task-artifact-registry.mjs';
import { applyTaskArtifactRemoval, planTaskArtifactCleanup } from './task-artifact-cleanup.mjs';

export async function testApplyInspectsOnlyItsArtifact(root, { claim, inventory }) {
  const registryFile = path.join(root, 'bounded-apply.json');
  const artifactRoot = path.join(root, 'bounded-apply');
  const claimedAt = new Date('2026-07-29T02:00:00.000Z');
  const releasedAt = new Date('2026-07-29T03:00:00.000Z');
  for (const artifactId of ['selected', 'unrelated']) {
    const artifactPath = path.join(artifactRoot, artifactId);
    await fs.mkdir(artifactPath, { recursive: true });
    await claim({ registryFile, artifactRoot, artifactPath, artifactId, now: claimedAt });
    await runTaskArtifactCommand({
      command: 'artifact-release', apply: true, filePath: registryFile,
      projectId: 'project', taskId: 'task', artifactId, now: releasedAt,
    });
  }
  const nowMs = releasedAt.getTime() + 241 * 60 * 1000;
  const plan = await planTaskArtifactCleanup({ filePath: registryFile, inventory, nowMs });
  assert.equal(plan.actions.length, 2);
  const action = plan.actions.find((item) => item.artifactId === 'selected');
  const readdir = fs.readdir;
  let unrelatedReads = 0;
  fs.readdir = async (target, ...args) => {
    if (target === path.join(artifactRoot, 'unrelated')) unrelatedReads += 1;
    return readdir(target, ...args);
  };
  try {
    const result = await applyTaskArtifactRemoval(action, { filePath: registryFile, inventory, nowMs });
    assert.equal(result.applied, true);
    assert.equal(unrelatedReads, 0, 'one apply must not walk another artifact tree');
  } finally {
    fs.readdir = readdir;
  }
  const registry = await readTaskArtifactRegistry({ filePath: registryFile });
  const unrelated = registry.registry.artifacts.find((item) => item.artifactId === 'unrelated');
  assert.deepEqual(unrelated, JSON.parse(plan.actions.find((item) => item.artifactId === 'unrelated').recordIdentity),
    'unrelated records remain unchanged');
}
