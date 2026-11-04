import { stableRef } from './retrospective-privacy.mjs';
import { USER_GOVERNANCE_SIGNAL_CATEGORIES } from './retrospective-signal-rules.mjs';

const RECEIPT_WINDOW_MS = 36 * 60 * 60 * 1000;

function timestampValue(value) {
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function receiptOutcome(receipts, verificationSignalCount) {
  const statuses = receipts.flatMap((receipt) => (
    Array.isArray(receipt.verification) ? receipt.verification : []
  )).map((item) => String(item?.status || ''));
  const passed = statuses.includes('pass');
  const failed = statuses.includes('fail');
  const blocked = statuses.includes('blocked');
  if (passed && (failed || blocked)) return 'reworked';
  if (passed) return 'verified-first-pass';
  if (blocked) return 'blocked';
  if (failed) return 'failed';
  if (verificationSignalCount > 0) return 'verified-transcript';
  return 'unverified';
}

function receiptsForFamily(family, receipts) {
  const projectRefs = new Set(family.receiptProjectRefs || family.projectRefs || []);
  const firstAt = timestampValue(family.firstAt);
  const lastAt = timestampValue(family.lastAt);
  return (Array.isArray(receipts) ? receipts : []).filter((receipt) => {
    const completedAt = timestampValue(receipt?.completedAt);
    return projectRefs.has(receipt?.repoRef)
      && completedAt > 0
      && (!firstAt || completedAt >= firstAt)
      && (!lastAt || completedAt <= lastAt + RECEIPT_WINDOW_MS);
  });
}

export function buildRetrospectiveExecutionChains(families = [], receipts = []) {
  return families.map((family) => {
    const directiveSignals = (family.signals || []).filter((signal) => (
      signal.role === 'user' && USER_GOVERNANCE_SIGNAL_CATEGORIES.has(signal.category)
    ));
    const verificationSignals = (family.signals || []).filter(
      (signal) => signal.category === 'verification-evidence',
    );
    const matchedReceipts = receiptsForFamily(family, receipts);
    const outcome = receiptOutcome(matchedReceipts, verificationSignals.length);
    const directiveObserved = directiveSignals.length > 0;
    const actionObserved = family.implementationIntent === true
      && Number(family.assistantEventCount || 0) > 0
      && Number(family.toolEventCount || 0) > 0;
    const outcomeObserved = outcome !== 'unverified';
    const receiptRefs = [...new Set(matchedReceipts.map((receipt) => receipt.receiptId).filter(Boolean))].sort();
    const checkpointEvidenceCount = matchedReceipts.filter((receipt) => receipt.headSha).length;
    const complete = directiveObserved && actionObserved && outcomeObserved;
    return {
      schemaVersion: 1,
      chainRef: stableRef('execution-chain', family.familyRef),
      familyRef: family.familyRef,
      unitRefs: [...new Set(family.unitRefs || [])].sort(),
      firstAt: family.firstAt || '',
      lastAt: family.lastAt || '',
      coverage: complete ? 'complete' : 'partial',
      outcome,
      stages: {
        directive: {
          status: directiveObserved ? 'observed' : 'missing',
          signalRefs: directiveSignals.map((signal) => signal.signalRef).filter(Boolean).sort(),
        },
        action: {
          status: actionObserved ? 'observed' : 'missing',
          assistantEventCount: Number(family.assistantEventCount || 0),
          toolEventCount: Number(family.toolEventCount || 0),
        },
        outcome: {
          status: outcomeObserved ? 'observed' : 'missing',
          verificationSignalRefs: verificationSignals.map((signal) => signal.signalRef).filter(Boolean).sort(),
          receiptRefs,
        },
        checkpoint: {
          status: checkpointEvidenceCount > 0 ? 'receipt-observed' : 'missing',
          receiptRefs,
          evidenceCount: checkpointEvidenceCount,
        },
      },
    };
  });
}

export function summarizeCandidateExecution(familyRefs, chainByFamily) {
  const chains = [...new Set(familyRefs || [])]
    .map((familyRef) => chainByFamily.get(familyRef))
    .filter(Boolean);
  const count = (outcome) => chains.filter((chain) => chain.outcome === outcome).length;
  return {
    familyCount: new Set(familyRefs || []).size,
    chainCount: chains.length,
    completeCount: chains.filter((chain) => chain.coverage === 'complete').length,
    receiptBackedCount: chains.filter((chain) => chain.stages.checkpoint.status === 'receipt-observed').length,
    firstPassCount: count('verified-first-pass'),
    reworkCount: count('reworked'),
    blockedCount: count('blocked'),
    failedCount: count('failed'),
    unverifiedCount: count('unverified'),
    chainRefs: chains.map((chain) => chain.chainRef).sort(),
  };
}
