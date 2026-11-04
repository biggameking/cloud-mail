import { deepFreezeReview, reviewDigest } from './contract.mjs';

export function createReviewDiff(beforeArtifact, afterArtifact, options = {}) {
  if (!beforeArtifact?.digest || !afterArtifact?.digest) throw new Error('review diff requires before and after artifacts');
  if (beforeArtifact.digest === afterArtifact.digest) throw new Error('review revision content is unchanged');
  const before = String(beforeArtifact.content || '').split('\n');
  const after = String(afterArtifact.content || '').split('\n');
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < before.length - prefix && suffix < after.length - prefix
    && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix += 1;
  const removed = before.slice(prefix, before.length - suffix);
  const added = after.slice(prefix, after.length - suffix);
  const semantic = {
    schemaVersion: 1,
    diffId: String(options.diffId || `diff-${afterArtifact.revision}`),
    before: { digest: beforeArtifact.digest, revision: beforeArtifact.revision },
    after: { digest: afterArtifact.digest, revision: afterArtifact.revision },
    hunk: {
      beforeStartLine: prefix + 1,
      beforeLineCount: removed.length,
      afterStartLine: prefix + 1,
      afterLineCount: added.length,
      removed,
      added,
    },
    createdAt: String(options.createdAt || new Date().toISOString()),
  };
  return deepFreezeReview({ ...semantic, digest: reviewDigest(semantic) });
}

export function renderReviewDiff(diff) {
  if (!diff) return 'No revision diff.';
  return [
    `Diff ${diff.diffId}`,
    `Before: ${diff.before.digest} (revision ${diff.before.revision})`,
    `After: ${diff.after.digest} (revision ${diff.after.revision})`,
    '',
    ...diff.hunk.removed.map((line) => `- ${line}`),
    ...diff.hunk.added.map((line) => `+ ${line}`),
  ].join('\n');
}
