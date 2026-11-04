import fs from 'node:fs/promises';
import path from 'node:path';

import { DIMENSIONS } from './constants.mjs';
import { canonicalize, nowIso, sha256, stableFingerprint } from './format.mjs';
import { normalizeRelative } from './safe-files.mjs';
import {
  anyPath,
  classifyEvents,
  detectProductKinds,
  scanDimensions,
} from './scanner-classification.mjs';
import {
  git,
  hashDirtyBoundary,
  parseStatusZ,
  repositoryFiles,
} from './scanner-inventory.mjs';

export async function scanRepository(requestedRepo, previousSnapshot = null) {
  const requestedRoot = path.resolve(requestedRepo);
  const requestedStat = await fs.lstat(requestedRoot).catch(() => null);
  if (!requestedStat?.isDirectory() || requestedStat.isSymbolicLink()) {
    throw new Error(`project lifecycle repo must be a real directory: ${requestedRoot}`);
  }

  const topLevel = git(requestedRoot, ['rev-parse', '--show-toplevel']);
  const requestedReal = await fs.realpath(requestedRoot);
  const topLevelReal = topLevel.ok ? await fs.realpath(path.resolve(topLevel.stdout)) : requestedReal;
  if (topLevel.ok && topLevelReal !== requestedReal) {
    throw new Error(`project lifecycle repo must be the exact Git worktree root: ${requestedRoot}`);
  }
  const root = topLevelReal;
  const gitAvailable = topLevel.ok;
  const branchResult = git(root, ['branch', '--show-current']);
  const headResult = git(root, ['rev-parse', 'HEAD']);
  const treeResult = git(root, ['rev-parse', 'HEAD^{tree}']);
  const remoteResult = git(root, ['remote', 'get-url', 'origin']);
  const statusResult = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { trim: false });
  const statusEntries = statusResult.ok ? parseStatusZ(statusResult.stdout) : [];
  const dirtyPaths = [...new Set(statusEntries.flatMap((entry) => entry.paths))].sort();
  const dirtyBoundary = await hashDirtyBoundary(root, statusEntries);
  const fileInventory = await repositoryFiles(root, gitAvailable);
  const files = fileInventory.files;
  const productKinds = detectProductKinds(files);
  const dimensions = scanDimensions(files);

  const headCommit = headResult.ok ? headResult.stdout : '';
  const headTree = treeResult.ok ? treeResult.stdout : '';
  const sourceFingerprint = stableFingerprint({
    gitAvailable,
    headCommit,
    headTree,
    dirtyBoundary: dirtyBoundary.fingerprint,
    dirtyComplete: dirtyBoundary.complete,
    inventoryFallback: gitAvailable ? '' : stableFingerprint(files),
  });

  const inventoryDigest = stableFingerprint({ files, truncated: fileInventory.truncated, source: fileInventory.source });
  const signals = {
    devrulesInstalled: anyPath(files, [/(^|\/)devrules\/always-readme\.md$/i, /(^|\/)always-readme\.md$/i]),
    hasProductDefinition: dimensions.product_definition.status === 'in_progress',
    hasDesignAuthority: dimensions.experience_content.status === 'in_progress',
    hasImplementation: dimensions.engineering.status === 'in_progress',
    hasTests: dimensions.quality_reliability.status === 'in_progress',
    hasAppleReleaseMaterial: anyPath(files, [/(^|\/)docs\/(app-store|testflight)(\/|$)/i]),
    hasAssuranceReceipts: anyPath(files, [/docs\/app-store\/releases\/[^/]+\/assurance\/.*-receipt\.json$/i]),
    hasLaunchPlan: anyPath(files, [/docs\/app-store\/releases\/[^/]+\/launch-plan\.json$/i]),
  };

  let changedPaths = [];
  let changedPathEvidence = 'none';
  let broadChange = false;
  const oldHead = previousSnapshot?.source?.headCommit || '';
  if (previousSnapshot) {
    if (gitAvailable && oldHead && headCommit && oldHead !== headCommit) {
      const ancestry = git(root, ['merge-base', '--is-ancestor', oldHead, headCommit]);
      const diff = git(root, ['diff', '--name-only', '-z', `${oldHead}..${headCommit}`], { trim: false });
      if (diff.ok) {
        changedPaths.push(...diff.stdout.split('\0').map(normalizeRelative).filter(Boolean));
        changedPathEvidence = ancestry.ok ? 'git-forward-diff' : 'git-non-forward-diff';
        if (!ancestry.ok) broadChange = true;
      } else broadChange = true;
    }
    const oldDirty = new Set(previousSnapshot.source?.dirtyPaths || []);
    if (previousSnapshot.source?.dirtyBoundaryFingerprint !== dirtyBoundary.fingerprint) {
      for (const current of dirtyPaths) changedPaths.push(current);
      for (const prior of oldDirty) if (!dirtyPaths.includes(prior)) changedPaths.push(prior);
      if (changedPathEvidence === 'none') changedPathEvidence = 'dirty-boundary-diff';
    }
    if (previousSnapshot.source?.sourceFingerprint !== sourceFingerprint && !changedPaths.length) {
      broadChange = true;
      changedPathEvidence = 'fingerprint-only';
    }
  }
  changedPaths = [...new Set(changedPaths)].sort();
  const derivedEvents = previousSnapshot
    ? classifyEvents(changedPaths, { broad: broadChange })
    : [];
  // Receipt bookkeeping may advance HEAD without changing an executable input.
  // Keep full source identity for acceptance; only retry suppression uses this lineage.
  const evidenceOnlyChange = previousSnapshot && !broadChange
    && derivedEvents.every((event) => event === 'control_plane_evidence_changed');
  const executionFingerprint = evidenceOnlyChange
    ? previousSnapshot.source.executionFingerprint || previousSnapshot.source.sourceFingerprint
    : sourceFingerprint;

  const snapshot = {
    schemaVersion: 1,
    recordType: 'devrules-project-lifecycle-snapshot',
    observedAt: nowIso(),
    repository: {
      requestedRoot,
      canonicalRoot: root,
      gitAvailable,
      branch: branchResult.ok ? branchResult.stdout : '',
      remoteIdentity: remoteResult.ok ? sha256(remoteResult.stdout) : '',
    },
    source: {
      headCommit,
      headTree,
      clean: dirtyPaths.length === 0,
      dirtyPaths,
      dirtyBoundaryComplete: dirtyBoundary.complete,
      dirtyBoundaryFingerprint: dirtyBoundary.fingerprint,
      sourceFingerprint,
      executionFingerprint,
    },
    inventory: {
      source: fileInventory.source,
      fileCount: files.length,
      truncated: fileInventory.truncated,
      digest: inventoryDigest,
    },
    product: {
      kinds: productKinds,
      apple: productKinds.includes('apple'),
    },
    signals,
    dimensions: canonicalize(Object.fromEntries(DIMENSIONS.map((id) => [id, dimensions[id]]))),
    changes: {
      previousSourceFingerprint: previousSnapshot?.source?.sourceFingerprint || '',
      paths: changedPaths,
      evidence: changedPathEvidence,
      broad: broadChange,
      events: derivedEvents,
    },
  };
  snapshot.snapshotFingerprint = stableFingerprint({
    repository: snapshot.repository,
    source: snapshot.source,
    inventory: snapshot.inventory,
    product: snapshot.product,
    signals: snapshot.signals,
    dimensions: snapshot.dimensions,
  });
  return snapshot;
}
