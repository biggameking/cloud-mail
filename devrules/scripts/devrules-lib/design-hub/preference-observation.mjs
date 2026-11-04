import crypto from 'node:crypto';

import {
  assertDesignHubPublicSafe,
  canonicalDesignHubValue,
  designHubDigest,
} from './contract.mjs';
import {
  DIRECTION_AXIS_KEYS,
  validateDesignDirectionContract,
} from './direction-contract.mjs';
import { validateDesignReviewContract } from './critique-contract.mjs';
import {
  createBlindPairwiseBoard,
  recordPairwiseDecision,
} from './pairwise.mjs';
import {
  DESIGN_PREFERENCE_CAPABILITY,
  DesignPreferenceContractError,
  preferenceSetsEqual,
  validateDesignPreferenceContract,
} from './preference-contract.mjs';

function fail(code, contractPath = '$') {
  throw new DesignPreferenceContractError(code, contractPath);
}
function sameCanonical(left, right) {
  return JSON.stringify(canonicalDesignHubValue(left))
    === JSON.stringify(canonicalDesignHubValue(right));
}
function opaqueSuffix(value, size = 16) {
  return crypto.createHash('sha256')
    .update(JSON.stringify(canonicalDesignHubValue(value)))
    .digest('hex')
    .slice(0, size);
}
function compactText(value, preferredKeys = []) {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value)) {
    const joined = value.filter((entry) => typeof entry === 'string' && entry.trim())
      .join('; ')
      .trim();
    if (joined) return joined;
  }
  if (value && typeof value === 'object') {
    for (const key of preferredKeys) {
      const candidate = value[key];
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
      if (Array.isArray(candidate)) {
        const joined = candidate
          .filter((entry) => typeof entry === 'string' && entry.trim())
          .join('; ')
          .trim();
        if (joined) return joined;
      }
    }
    const strings = Object.values(value)
      .filter((entry) => typeof entry === 'string' && entry.trim())
      .slice(0, 3);
    if (strings.length) return strings.join('; ');
  }
  const canonical = JSON.stringify(canonicalDesignHubValue(value));
  return canonical.length >= 4
    ? canonical
    : 'No explicit design mechanism text was available.';
}
function mechanismText(value) {
  return compactText(value, [
    'mechanism', 'strategy', 'intent', 'description', 'layout', 'role',
    'continuity', 'treatment', 'system', 'value',
  ]).slice(0, 1200);
}
function mechanismEvidence(value) {
  return compactText(value, [
    'rationale', 'evidence', 'why', 'reason', 'constraints', 'tradeoffs',
  ]).slice(0, 1200);
}
function candidateRole(decisionReceipt, candidateId) {
  if (decisionReceipt.outcome === 'candidate') {
    return decisionReceipt.selectedCandidateId === candidateId
      ? 'selected'
      : 'alternative';
  }
  if (decisionReceipt.outcome === 'tie') return 'shared';
  return 'alternative';
}
function authorityFromCandidateSet(candidateSet) {
  return canonicalDesignHubValue(candidateSet.authority);
}

export function verifyPreferenceDecisionProof({
  candidateSet,
  critiqueBundle,
  pairwiseRequest,
  blindBoard,
  decisionReceipt,
}) {
  validateDesignDirectionContract('direction-candidate-set', candidateSet);
  validateDesignReviewContract('evidence-bound-critique-bundle', critiqueBundle);
  validateDesignReviewContract('pairwise-comparison-request', pairwiseRequest);
  validateDesignReviewContract('blind-pairwise-board', blindBoard);
  validateDesignReviewContract('pairwise-decision-receipt', decisionReceipt);
  if (decisionReceipt.status === 'blocked' || decisionReceipt.outcome === 'blocked') {
    fail('blocked-decision-observation-forbidden', '$decisionReceipt');
  }
  const rebuilt = createBlindPairwiseBoard({
    candidateSet,
    critiqueBundle,
    request: pairwiseRequest,
  }).board;
  if (!sameCanonical(rebuilt, blindBoard)) {
    fail('preference-board-proof-mismatch', '$blindBoard');
  }
  const replayed = recordPairwiseDecision({
    board: blindBoard,
    critiqueBundle,
    request: pairwiseRequest,
    input: {
      schemaVersion: 1,
      decisionId: decisionReceipt.decisionId,
      boardDigest: decisionReceipt.boardDigest,
      choice: decisionReceipt.choice,
      reasons: [...decisionReceipt.reasons],
      rejectedTraits: [...decisionReceipt.rejectedTraits],
      selectionOwner: decisionReceipt.selectionOwner,
      observedAt: decisionReceipt.observedAt,
    },
  }).receipt;
  if (!sameCanonical(replayed, decisionReceipt)) {
    fail('preference-decision-proof-mismatch', '$decisionReceipt');
  }
  return {
    candidateSetDigest: designHubDigest(candidateSet),
    critiqueBundleDigest: designHubDigest(critiqueBundle),
    pairwiseRequestDigest: designHubDigest(pairwiseRequest),
    blindBoardDigest: designHubDigest(blindBoard),
    decisionReceiptDigest: designHubDigest(decisionReceipt),
    projectAuthorityDigest: candidateSet.authority.projectAuthorityDigest,
    intentDigest: candidateSet.intentDigest,
    contentLockDigest: candidateSet.contentLockDigest,
  };
}

function assertContextBinding({ candidateSet, context, attribution, proof }) {
  if (context.userRef !== attribution.userRef) {
    fail('preference-user-binding', '$context.userRef');
  }
  if (context.projectRef !== candidateSet.projectRef
    || context.projectRef !== attribution.projectRef) {
    fail('preference-project-binding', '$context.projectRef');
  }
  const authority = authorityFromCandidateSet(candidateSet);
  if (!sameCanonical(context.authority, authority)
    || context.authority.projectAuthorityDigest !== attribution.projectAuthorityDigest
    || context.authority.projectAuthorityDigest !== proof.projectAuthorityDigest) {
    fail('preference-authority-binding', '$context.authority');
  }
  if (context.intentDigest !== candidateSet.intentDigest
    || context.intentDigest !== proof.intentDigest) {
    fail('preference-intent-binding', '$context.intentDigest');
  }
  if (context.contentLockDigest !== candidateSet.contentLockDigest
    || context.contentLockDigest !== proof.contentLockDigest) {
    fail('preference-content-lock-binding', '$context.contentLockDigest');
  }
  const allowedSurfaces = new Set(candidateSet.contentLock.surfaceIds);
  if (context.surfaceIds.some((surfaceId) => !allowedSurfaces.has(surfaceId))) {
    fail('preference-surface-binding', '$context.surfaceIds');
  }
  if (context.locale !== candidateSet.contentLock.locale) {
    fail('preference-locale-binding', '$context.locale');
  }
  if (context.appearance !== candidateSet.contentLock.appearance) {
    fail('preference-appearance-binding', '$context.appearance');
  }
  if (attribution.actorType === 'project-owner'
    && attribution.projectAuthorityDigest
      !== candidateSet.authority.projectAuthorityDigest) {
    fail('project-owner-authority-binding', '$attribution.projectAuthorityDigest');
  }
}

export function preferenceMechanismCatalog({
  candidateSet,
  blindBoard,
  decisionReceipt,
}) {
  validateDesignDirectionContract('direction-candidate-set', candidateSet);
  validateDesignReviewContract('blind-pairwise-board', blindBoard);
  validateDesignReviewContract('pairwise-decision-receipt', decisionReceipt);
  const comparedIds = new Set(
    blindBoard.presentationOrder.map(({ candidateId }) => candidateId),
  );
  const candidates = candidateSet.candidates.filter(({ id }) => comparedIds.has(id));
  if (candidates.length !== 2) {
    fail('preference-pair-candidate-coverage', '$candidateSet.candidates');
  }
  const mechanisms = [];
  for (const candidate of candidates) {
    for (const dimension of DIRECTION_AXIS_KEYS) {
      const value = candidate.axes?.[dimension];
      if (value === undefined) {
        fail('preference-axis-unavailable', `$candidate.${dimension}`);
      }
      const suffix = opaqueSuffix({ dimension, value });
      mechanisms.push({
        mechanismKey: `axis-${dimension.toLowerCase()}-${suffix}`.slice(0, 120),
        candidateId: candidate.id,
        dimension,
        axisId: `${dimension.toLowerCase()}-${suffix.slice(0, 10)}`.slice(0, 120),
        mechanism: mechanismText(value),
        evidence: mechanismEvidence(value),
        candidateRole: candidateRole(decisionReceipt, candidate.id),
      });
    }
    const signatureSuffix = opaqueSuffix({ signatureMove: candidate.signatureMove });
    mechanisms.push({
      mechanismKey: `signature-${signatureSuffix}`,
      candidateId: candidate.id,
      dimension: 'signature-move',
      axisId: `identity-signature-${signatureSuffix.slice(0, 8)}`,
      mechanism: mechanismText(candidate.signatureMove),
      evidence: mechanismEvidence(candidate.signatureMove),
      candidateRole: candidateRole(decisionReceipt, candidate.id),
    });
  }
  for (const trait of decisionReceipt.rejectedTraits) {
    const suffix = opaqueSuffix({ rejectedTrait: trait });
    mechanisms.push({
      mechanismKey: `rejected-trait-${suffix}`,
      candidateId: '',
      dimension: 'rejected-trait',
      axisId: `rejected-trait-${suffix.slice(0, 8)}`,
      mechanism: trait,
      evidence: 'Explicitly recorded as a rejected trait in the exact Phase 4 decision receipt.',
      candidateRole: 'rejected-trait',
    });
  }
  mechanisms.sort((left, right) => left.mechanismKey.localeCompare(right.mechanismKey));
  const identities = new Map();
  for (const mechanism of mechanisms) {
    const previous = identities.get(mechanism.mechanismKey);
    if (previous) {
      if (previous.dimension !== mechanism.dimension || previous.mechanism !== mechanism.mechanism) fail('preference-mechanism-key-collision', '$mechanisms');
      identities.set(mechanism.mechanismKey, {...previous, candidateId:'', candidateRole:'shared'});
    } else identities.set(mechanism.mechanismKey, mechanism);
  }
  return [...identities.values()];
}

function attributionSource(attribution) {
  if (attribution.actorType === 'model') {
    return { sourceKind: 'model-inference', confidenceSeed: 0.2 };
  }
  if (attribution.actorType === 'project-owner') {
    return { sourceKind: 'project-authority', confidenceSeed: 0.68 };
  }
  return { sourceKind: 'explicit-user', confidenceSeed: 0.62 };
}
function attributionReason(attribution, polarity) {
  return `${polarity}: ${attribution.reasons.join('; ')}`.slice(0, 1200);
}

export function compilePreferenceObservation({
  candidateSet,
  critiqueBundle,
  pairwiseRequest,
  blindBoard,
  decisionReceipt,
  attribution,
  context,
}) {
  validateDesignPreferenceContract('preference-attribution', attribution);
  const proof = verifyPreferenceDecisionProof({
    candidateSet,
    critiqueBundle,
    pairwiseRequest,
    blindBoard,
    decisionReceipt,
  });
  if (attribution.decisionReceiptDigest !== proof.decisionReceiptDigest) {
    fail('preference-attribution-decision-binding', '$attribution.decisionReceiptDigest');
  }
  assertContextBinding({ candidateSet, context, attribution, proof });

  const mechanisms = preferenceMechanismCatalog({
    candidateSet,
    blindBoard,
    decisionReceipt,
  });
  const byKey = new Map(mechanisms.map((entry) => [entry.mechanismKey, entry]));
  const attributed = new Map();
  for (const [keys, polarity] of [
    [attribution.likedMechanismKeys, 'prefer'],
    [attribution.rejectedMechanismKeys, 'avoid'],
    [attribution.equivalentMechanismKeys, 'equivalent'],
  ]) {
    for (const key of keys) {
      if (!byKey.has(key)) {
        fail('preference-attribution-mechanism-unknown', '$attribution');
      }
      attributed.set(key, polarity);
    }
  }
  const source = attributionSource(attribution);
  const signals = mechanisms.map((mechanism) => {
    const polarity = attributed.get(mechanism.mechanismKey) || 'uncertain';
    if (polarity === 'uncertain') {
      return {
        mechanismKey: mechanism.mechanismKey,
        polarity,
        sourceKind: 'pairwise-derived',
        confidenceSeed: 0.2,
        reason: 'The exact decision compared this mechanism, but no explicit attribution proves that it caused the selection.',
      };
    }
    return {
      mechanismKey: mechanism.mechanismKey,
      polarity,
      sourceKind: source.sourceKind,
      confidenceSeed: source.confidenceSeed,
      reason: attributionReason(attribution, polarity),
    };
  });
  const attributionDigest = designHubDigest(attribution);
  const observationId = `preference-observation-${opaqueSuffix({
    userRef: context.userRef,
    projectRef: context.projectRef,
    decisionReceiptDigest: proof.decisionReceiptDigest,
    attributionDigest,
  }, 32)}`;
  const observation = {
    schemaVersion: 1,
    observationId,
    capability: DESIGN_PREFERENCE_CAPABILITY,
    decisionProof: proof,
    decision: {
      outcome: decisionReceipt.outcome,
      selectedCandidateId: decisionReceipt.selectedCandidateId,
      selectionOwner: decisionReceipt.selectionOwner,
      observedAt: decisionReceipt.observedAt,
    },
    context: structuredClone(context),
    attribution: {
      actorType: attribution.actorType,
      explicitness: attribution.explicitness,
      scopeSuggestion: attribution.scopeSuggestion,
    },
    attributionDigest,
    mechanismCandidates: mechanisms,
    signals,
    promotion: 'candidate-only',
    persistence: 'device-private-only',
    status: 'observed',
  };
  validateDesignPreferenceContract('preference-observation', observation);
  assertDesignHubPublicSafe(observation);
  return {
    schemaVersion: 1,
    command: 'design-hub preference observe',
    status: 'observed',
    proof,
    observation,
    observationDigest: designHubDigest(observation),
    projectWrites: 0,
    sharedGitWrites: 0,
    networkRequests: 0,
    limitations: [
      'candidate-only-until-scope-promotion',
      'selection-does-not-imply-all-selected-mechanisms-were-liked',
      'non-attributed-mechanisms-remain-uncertain',
      'same-decision-receipt-counts-once-during-promotion',
      'raw-runtime-evidence-not-copied',
      'structural-replay-does-not-authenticate-actor-or-authorize-persistence',
      'device-private-persistence-only',
    ],
  };
}

export function compilePreferenceCatalog(input) {
  const proof = verifyPreferenceDecisionProof(input);
  const mechanisms = preferenceMechanismCatalog(input);
  const result = {
    schemaVersion: 1,
    command: 'design-hub preference catalog',
    status: 'ready',
    proof,
    decision: {
      outcome: input.decisionReceipt.outcome,
      selectedCandidateId: input.decisionReceipt.selectedCandidateId,
      selectionOwner: input.decisionReceipt.selectionOwner,
    },
    mechanisms,
    mechanismCount: mechanisms.length,
    writes: 0,
    limitations: [
      'catalog-does-not-assert-causality',
      'catalog-does-not-persist-preference',
      'explicit-attribution-required-for-actionable-signal',
    ],
  };
  assertDesignHubPublicSafe(result);
  return result;
}

export function assertPreferenceContextEquivalent(left, right) {
  if (!preferenceSetsEqual(left.surfaceIds, right.surfaceIds)
    || !sameCanonical(
      { ...left, surfaceIds: [] },
      { ...right, surfaceIds: [] },
    )) {
    fail('preference-context-mismatch', '$context');
  }
}
