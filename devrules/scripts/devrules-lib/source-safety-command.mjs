import path from 'node:path';

import { createSourceCheckpoint } from './source-safety-checkpoint.mjs';
import { reconcileSource } from './source-safety-reconcile.mjs';
import { inspectSourcePublishReadiness } from './source-release-plan.mjs';
import { inspectSourceState } from './source-safety-state.mjs';

function renderState(data) {
  console.log(`devrules source: ${data.relation}`);
  console.log(`Repository: ${data.repo}`);
  console.log(`Branch: ${data.repository.branch || 'DETACHED'} -> ${data.repository.upstream || 'NO UPSTREAM'}`);
  console.log(`Commits: ahead=${data.repository.ahead}, behind=${data.repository.behind}; dirty=${data.changes.length}`);
  console.log(`Remote freshness: ${data.remoteFreshness}`);
  console.log(`Safe action: ${data.plan.operation} — ${data.plan.reason}`);
}

function renderCheckpoint(data) {
  console.log(`devrules source checkpoint: ${data.status}`);
  console.log(`Repository: ${data.repo}`);
  if (data.checkpointId) console.log(`Checkpoint: ${data.checkpointId}`);
  if (data.localPath) console.log(`Local recovery: ${data.localPath}`);
  if (data.sharedPath) console.log(`Shared journal: ${data.sharedPath}`);
  for (const blocker of data.blockers || []) console.log(`- ${blocker}`);
}

function renderReconcile(data) {
  console.log(`devrules source reconcile: ${data.status}`);
  console.log(`Repository: ${data.repo}`);
  console.log(`Operation: ${data.operation}`);
  if (data.checkpoint?.checkpointId) console.log(`Checkpoint: ${data.checkpoint.checkpointId}`);
  if (data.mergeCommit) console.log(`Merge commit: ${data.mergeCommit}`);
  for (const blocker of data.blockers || []) console.log(`- ${blocker}`);
  for (const action of data.actions || []) console.log(`- ${action}`);
}

function renderPublishReadiness(data) {
  console.log(`devrules source publish readiness: ${data.status}`);
  console.log(`Latest release: ${data.latestRelease.tag || 'none'} (${data.latestRelease.commit || 'no commit'})`);
  console.log(`Recommended release: ${data.recommendation.level} -> ${data.recommendation.version}`);
  console.log(`Candidate: ${data.candidate.version || 'unset'} revision=${data.candidate.revision}`);
  for (const issue of data.metadataIssues || []) console.log(`- ${issue}`);
  for (const reason of data.blockingReasons || []) console.log(`- BLOCK: ${reason}`);
}

export async function runSourceSafetyCommand(action, options, context) {
  const sourceRoot = path.resolve(context.sourceRoot);
  let result;
  let renderer;
  if (action === 'status') {
    result = await inspectSourceState(sourceRoot, { fetch: options.fetch === true });
    renderer = renderState;
  } else if (action === 'checkpoint') {
    result = await createSourceCheckpoint(sourceRoot, {
      apply: context.apply,
      fetch: options.fetch === true,
      homeDir: context.homeDir,
      deviceId: options['device-id'],
    });
    renderer = renderCheckpoint;
  } else if (action === 'reconcile') {
    result = await reconcileSource(sourceRoot, {
      apply: context.apply,
      homeDir: context.homeDir,
      deviceId: options['device-id'],
    });
    renderer = renderReconcile;
  } else if (action === 'publish-readiness') {
    result = await inspectSourcePublishReadiness(sourceRoot, { fetch: true });
    renderer = renderPublishReadiness;
  } else {
    throw new Error('source command requires status, checkpoint, reconcile, or publish-readiness');
  }
  context.output(result, options, renderer);
  const failed = result.status === 'blocked'
    || result.status === 'failed'
    || result.status === 'conflict'
    || action === 'publish-readiness' && !['development', 'ready-for-push', 'ready-for-tag', 'tagged', 'released'].includes(result.status);
  if (failed) process.exitCode = 1;
  return result;
}
