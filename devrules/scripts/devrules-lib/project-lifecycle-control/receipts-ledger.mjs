import fs from 'node:fs/promises';
import path from 'node:path';

import { nowIso, sha256 } from './format.mjs';
import { resolveRepositoryPath } from './safe-files.mjs';

const MAX_ARTIFACT_BYTES = 16 * 1024 * 1024;

function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

export function addReceipt(index, receipt) {
  const receipts = Array.isArray(index?.receipts) ? [...index.receipts] : [];
  const exact = receipts.find((item) => item.id === receipt.id);
  if (exact) return { index: { ...index, receipts }, status: 'unchanged', receipt: exact };
  const contradiction = receipts.find((item) => (
    item.capabilityId === receipt.capabilityId
    && item.artifact?.sha256
    && item.artifact.sha256 === receipt.artifact?.sha256
    && item.binding?.sourceFingerprint === receipt.binding?.sourceFingerprint
    && item.status !== receipt.status
  ));
  if (contradiction) {
    throw new Error(`artifact ${receipt.artifact?.path || receipt.id} already has conflicting status ${contradiction.status}`);
  }
  const stored = {
    ...receipt,
    sequence: Math.max(0, ...receipts.map((item) => Number(item.sequence) || 0)) + 1,
  };
  receipts.push(stored);
  return {
    index: {
      schemaVersion: 1,
      recordType: 'project-lifecycle-receipt-index',
      receipts,
    },
    status: 'added',
    receipt: stored,
  };
}

export function reconcileReceipts(index, capabilities, snapshot, events) {
  const eventSet = new Set((events || []).map((event) => event.type || event));
  let changed = 0;
  const receipts = (index?.receipts || []).map((receipt) => {
    if (receipt.stale) return receipt;
    const capability = capabilities.get(receipt.capabilityId);
    if (!capability) return { ...receipt, stale: true, invalidatedAt: nowIso(), invalidationReasons: ['capability no longer exists'] };
    const reasons = (capability.invalidatesOn || []).filter((event) => eventSet.has(event));
    if (reasons.length) {
      changed += 1;
      return {
        ...receipt,
        stale: true,
        invalidatedAt: nowIso(),
        invalidationReasons: reasons,
      };
    }
    if (receipt.binding?.lastReconciledSourceFingerprint !== snapshot.source.sourceFingerprint) {
      changed += 1;
      return {
        ...receipt,
        binding: {
          ...receipt.binding,
          lastReconciledSourceFingerprint: snapshot.source.sourceFingerprint,
        },
        lastReconciledAt: nowIso(),
      };
    }
    return receipt;
  });
  return {
    index: {
      schemaVersion: 1,
      recordType: 'project-lifecycle-receipt-index',
      receipts,
    },
    changed,
  };
}

export function latestReceiptsByCapability(index) {
  const latest = new Map();
  for (const receipt of index?.receipts || []) {
    const current = latest.get(receipt.capabilityId);
    const currentSequence = Number(current?.sequence) || 0;
    const nextSequence = Number(receipt.sequence) || 0;
    if (!current || nextSequence > currentSequence || (
      nextSequence === currentSequence && String(current.recordedAt) <= String(receipt.recordedAt)
    )) latest.set(receipt.capabilityId, receipt);
  }
  return latest;
}

export function receiptUsability(receipt, snapshot) {
  if (!receipt) return { usable: false, reason: 'missing' };
  if (receipt.stale) return { usable: false, reason: 'stale' };
  if (receipt.binding?.lastReconciledSourceFingerprint !== snapshot.source.sourceFingerprint) {
    return { usable: false, reason: 'unreconciled-source' };
  }
  if (receipt.contradictions?.length) return { usable: false, reason: 'contradicted' };
  return { usable: true, reason: 'current' };
}

export async function verifyReceiptArtifacts(repo, stateRoot, index) {
  let changed = 0;
  const receipts = [];
  for (const receipt of index?.receipts || []) {
    if (receipt.stale || !receipt.artifact?.path) {
      receipts.push(receipt);
      continue;
    }
    try {
      const resolved = await resolveRepositoryPath(repo, receipt.artifact.path, {
        label: 'recorded receipt artifact',
        mustExist: true,
        file: true,
      });
      if (inside(stateRoot, resolved.target)) throw new Error('recorded artifact entered lifecycle state directory');
      const stat = await fs.lstat(resolved.target);
      if (stat.size > MAX_ARTIFACT_BYTES) throw new Error('recorded artifact exceeds size limit');
      const actual = sha256(await fs.readFile(resolved.target));
      if (actual !== receipt.artifact.sha256) throw new Error('recorded artifact bytes changed');
      receipts.push(receipt);
    } catch (error) {
      changed += 1;
      receipts.push({
        ...receipt,
        stale: true,
        invalidatedAt: nowIso(),
        invalidationReasons: [...new Set([...(receipt.invalidationReasons || []), error.message])],
      });
    }
  }
  return {
    index: {
      schemaVersion: 1,
      recordType: 'project-lifecycle-receipt-index',
      receipts,
    },
    changed,
  };
}
