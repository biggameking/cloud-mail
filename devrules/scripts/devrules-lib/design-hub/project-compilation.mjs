import crypto from 'node:crypto';

import {
  assertDesignHubPublicSafe,
  canonicalDesignHubValue,
  designHubDigest,
} from './contract.mjs';
import {
  DESIGN_PROJECT_COMPILATION_CAPABILITY,
  DesignAdapterContractError,
  validateDesignAdapterContract,
} from './adapter-contract.mjs';
import { validateDesignDirectionContract } from './direction-contract.mjs';
import { validateDesignReviewContract } from './critique-contract.mjs';
import {
  createBlindPairwiseBoard,
  recordPairwiseDecision,
} from './pairwise.mjs';
import { loadDesignProductionAdapterRegistry } from './adapter-registry.mjs';
import { discoverProjectAdapterSnapshot } from './project-native-adapter.mjs';

function fail(code, contractPath = '$') {
  throw new DesignAdapterContractError(code, contractPath);
}
function sameCanonical(left, right) {
  return JSON.stringify(canonicalDesignHubValue(left))
    === JSON.stringify(canonicalDesignHubValue(right));
}
function safeSuffix(value) {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 16);
}
function targetCompatible(adapter, snapshot) {
  return adapter.supportedTargets.includes('generic')
    || adapter.supportedTargets.some((target) => snapshot.targets.includes(target));
}
function sourceDisposition(adapter) {
  if (adapter.id === 'project-native') return 'project-owned';
  if (adapter.status === 'research-only') return 'research-only';
  if (adapter.status === 'blocked') return 'blocked';
  return 'reference-only';
}

function prerequisiteObserved(prerequisite, snapshot) {
  if (prerequisite === 'project-snapshot') return true;
  if (prerequisite === 'project-authority') {
    return snapshot.authorityRoots.some(({ kind }) => kind === 'product-authority');
  }
  if (prerequisite === 'design-authority') {
    return snapshot.authorityRoots.some(({ kind }) => kind === 'design-authority');
  }
  if (prerequisite === 'component-owner') return snapshot.owners.some(({ kind }) => kind === 'component');
  if (prerequisite === 'token-theme') return snapshot.owners.some(({ kind }) => kind === 'token');
  if (prerequisite === 'asset-source') return snapshot.owners.some(({ kind }) => kind === 'asset');
  if (prerequisite === 'preview-source') {
    return snapshot.structuredSources.some(({ kind }) => kind === 'preview');
  }
  if (prerequisite === 'structured-design-source') {
    return snapshot.authorityRoots.some(({ kind }) => kind === 'design-authority');
  }
  if (prerequisite.endsWith('-target')) {
    return snapshot.targets.includes(prerequisite.slice(0, -'-target'.length));
  }
  return false;
}

function adapterDecision(adapter, snapshot) {
  const missingPrerequisites = adapter.prerequisites
    .filter((prerequisite) => !prerequisiteObserved(prerequisite, snapshot));
  const compatible = targetCompatible(adapter, snapshot);
  if (adapter.id === 'project-native') {
    return {
      adapterId: adapter.id,
      disposition: 'selected-plan-only',
      prerequisiteStatus: missingPrerequisites.length ? 'review-required' : 'pass',
      missingPrerequisites,
      reasons: missingPrerequisites.length
        ? ['Project-native planning remains available, but the project snapshot is incomplete and unresolved ownership is retained.']
        : ['Project-native structured sources are the default implementation planning authority.'],
      installAllowed: false,
      executionAllowed: false,
      networkAllowed: false,
      projectWriteAllowed: false,
      adoptionRequired: false,
      runtimeEvidenceRequired: false,
      sourceDisposition: 'project-owned',
    };
  }
  if (['research-only', 'blocked'].includes(adapter.status)) {
    return {
      adapterId: adapter.id,
      disposition: 'excluded',
      prerequisiteStatus: 'unavailable',
      missingPrerequisites,
      reasons: [
        adapter.status === 'blocked'
          ? 'The reviewed source is blocked and cannot enter a project adoption plan.'
          : 'The adapter remains research-only and cannot enter a production adoption plan.',
      ],
      installAllowed: false,
      executionAllowed: false,
      networkAllowed: false,
      projectWriteAllowed: false,
      adoptionRequired: true,
      runtimeEvidenceRequired: true,
      sourceDisposition: sourceDisposition(adapter),
    };
  }
  if (!compatible) {
    return {
      adapterId: adapter.id,
      disposition: 'excluded',
      prerequisiteStatus: 'unavailable',
      missingPrerequisites,
      reasons: ['The adapter does not support any target observed in the current project snapshot.'],
      installAllowed: false,
      executionAllowed: false,
      networkAllowed: false,
      projectWriteAllowed: false,
      adoptionRequired: true,
      runtimeEvidenceRequired: true,
      sourceDisposition: sourceDisposition(adapter),
    };
  }
  return {
    adapterId: adapter.id,
    disposition: 'candidate-only',
    prerequisiteStatus: 'review-required',
    missingPrerequisites,
    reasons: [
      'The adapter is reference-only in the cloud slice and requires explicit project adoption plus capable local evidence.',
    ],
    installAllowed: false,
    executionAllowed: false,
    networkAllowed: false,
    projectWriteAllowed: false,
    adoptionRequired: true,
    runtimeEvidenceRequired: true,
    sourceDisposition: sourceDisposition(adapter),
  };
}

function ownerMapping(candidateMapping, snapshot) {
  const expectedKind = candidateMapping.kind === 'token'
    ? 'token'
    : candidateMapping.kind === 'asset'
      ? 'asset'
      : candidateMapping.kind === 'component'
        ? 'component'
        : '';
  const observed = candidateMapping.source
    ? snapshot.owners.find((owner) => (
      owner.path === candidateMapping.source
      && (!expectedKind || owner.kind === expectedKind)
    ))
    : null;
  if (candidateMapping.disposition === 'new') {
    return {
      id: candidateMapping.id,
      kind: candidateMapping.kind,
      candidateDisposition: candidateMapping.disposition,
      candidateSource: '',
      sourceStatus: 'new-owner',
      projectOwnerId: '',
      action: 'create-owner-through-project-workflow',
      rationale: candidateMapping.rationale,
    };
  }
  if (!observed) {
    return {
      id: candidateMapping.id,
      kind: candidateMapping.kind,
      candidateDisposition: candidateMapping.disposition,
      candidateSource: candidateMapping.source,
      sourceStatus: 'unresolved',
      projectOwnerId: '',
      action: 'resolve-owner-before-implementation',
      rationale: candidateMapping.rationale,
    };
  }
  return {
    id: candidateMapping.id,
    kind: candidateMapping.kind,
    candidateDisposition: candidateMapping.disposition,
    candidateSource: candidateMapping.source,
    sourceStatus: 'observed',
    projectOwnerId: observed.id,
    action: candidateMapping.disposition === 'reuse' ? 'reuse-owner' : 'extend-owner-plan',
    rationale: candidateMapping.rationale,
  };
}

function assetRequirement(gap) {
  return {
    id: gap.id,
    kind: gap.kind,
    reason: gap.reason,
    rightsMode: gap.rightsMode,
    blocking: gap.blocking,
    disposition: gap.rightsMode,
  };
}

function unresolvedEntry(kind, description, blockingFor, adapterId = '') {
  return {
    id: `unresolved-${kind}-${safeSuffix(`${description}\0${adapterId}`)}`,
    kind,
    description,
    blockingFor,
    adapterId,
  };
}

function unresolvedItems(snapshot, ownerMappings, assetRequirements, adapterDecisions) {
  const entries = [];
  if (snapshot.status === 'coarse') {
    entries.push(unresolvedEntry(
      'project-authority',
      'The project snapshot is coarse; complete the missing product or design authority before final implementation acceptance.',
      'project-implementation',
    ));
  }
  for (const mapping of ownerMappings.filter(({ sourceStatus }) => sourceStatus !== 'observed')) {
    entries.push(unresolvedEntry(
      'project-owner',
      `Resolve the project-native owner for direction mapping ${mapping.id} before production implementation.`,
      'project-implementation',
    ));
  }
  for (const requirement of assetRequirements) {
    if (requirement.rightsMode === 'none' && !requirement.blocking) continue;
    entries.push(unresolvedEntry(
      'asset-rights',
      `Resolve asset requirement ${requirement.id} through its declared ${requirement.rightsMode} rights path.`,
      requirement.blocking ? 'project-implementation' : 'local-acceptance',
    ));
  }
  for (const decision of adapterDecisions.filter(({ adapterId }) => adapterId !== 'project-native')) {
    if (decision.disposition === 'candidate-only') {
      entries.push(unresolvedEntry(
        'adapter-adoption',
        `Adapter ${decision.adapterId} requires an explicit project adoption decision before installation or execution.`,
        'adapter-adoption',
        decision.adapterId,
      ));
      entries.push(unresolvedEntry(
        'runtime-evidence',
        `Adapter ${decision.adapterId} requires capable local runtime evidence before any production claim.`,
        'local-acceptance',
        decision.adapterId,
      ));
    } else {
      entries.push(unresolvedEntry(
        'adapter-prerequisite',
        `Adapter ${decision.adapterId} is excluded from the current project plan and remains unavailable unless a later reviewed contract changes its status.`,
        'adapter-adoption',
        decision.adapterId,
      ));
    }
  }
  return entries.sort((left, right) => left.id.localeCompare(right.id));
}

function directionProjection(candidate) {
  return canonicalDesignHubValue({
    thesis: candidate.thesis,
    signatureMove: candidate.signatureMove,
    axes: candidate.axes,
    paletteGovernance: candidate.paletteGovernance,
    containerGovernance: candidate.containerGovernance,
  });
}

function assertDecisionProofShape(decisionProof) {
  if (!decisionProof || typeof decisionProof !== 'object' || Array.isArray(decisionProof)) {
    fail('phase4-decision-proof-required', '$decisionProof');
  }
  const keys = Object.keys(decisionProof).sort();
  const expected = ['blindBoard', 'critiqueBundle', 'pairwiseRequest'];
  if (JSON.stringify(keys) !== JSON.stringify(expected)) {
    fail('phase4-decision-proof-shape', '$decisionProof');
  }
  validateDesignReviewContract('evidence-bound-critique-bundle', decisionProof.critiqueBundle);
  validateDesignReviewContract('pairwise-comparison-request', decisionProof.pairwiseRequest);
  validateDesignReviewContract('blind-pairwise-board', decisionProof.blindBoard);
}

function verifyDecisionProof({ candidateSet, decisionProof, decisionReceipt }) {
  assertDecisionProofShape(decisionProof);
  const rebuiltBoard = createBlindPairwiseBoard({
    candidateSet,
    critiqueBundle: decisionProof.critiqueBundle,
    request: decisionProof.pairwiseRequest,
  });
  if (!sameCanonical(rebuiltBoard.board, decisionProof.blindBoard)) {
    fail('phase4-board-proof-mismatch', '$decisionProof.blindBoard');
  }
  const replay = recordPairwiseDecision({
    board: decisionProof.blindBoard,
    critiqueBundle: decisionProof.critiqueBundle,
    request: decisionProof.pairwiseRequest,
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
  });
  if (!sameCanonical(replay.receipt, decisionReceipt)) {
    fail('phase4-decision-proof-mismatch', '$decisionReceipt');
  }
  return {
    critiqueBundleDigest: designHubDigest(decisionProof.critiqueBundle),
    pairwiseRequestDigest: designHubDigest(decisionProof.pairwiseRequest),
    blindBoardDigest: designHubDigest(decisionProof.blindBoard),
    decisionReceiptDigest: designHubDigest(decisionReceipt),
  };
}

function assertBindings({ request, candidateSet, decisionReceipt, snapshot }) {
  const candidateSetDigest = designHubDigest(candidateSet);
  const decisionReceiptDigest = designHubDigest(decisionReceipt);
  if (request.projectRef !== snapshot.projectRef
    || request.projectRef !== candidateSet.projectRef) {
    fail('project-ref-binding', '$request.projectRef');
  }
  if (!sameCanonical(request.authority, snapshot.authority)
    || !sameCanonical(request.authority, candidateSet.authority)) {
    fail('project-authority-binding', '$request.authority');
  }
  if (request.intentDigest !== candidateSet.intentDigest) {
    fail('intent-binding', '$request.intentDigest');
  }
  if (request.candidateSetDigest !== candidateSetDigest
    || decisionReceipt.candidateSetDigest !== candidateSetDigest) {
    fail('candidate-set-binding', '$request.candidateSetDigest');
  }
  if (request.decisionReceiptDigest !== decisionReceiptDigest) {
    fail('decision-receipt-binding', '$request.decisionReceiptDigest');
  }
  if (decisionReceipt.outcome !== 'candidate'
    || decisionReceipt.status !== 'recorded'
    || !decisionReceipt.selectedCandidateId
    || decisionReceipt.selectedCandidateId !== request.selectedCandidateId) {
    fail('selected-candidate-decision-required', '$decisionReceipt');
  }
  const surfaces = new Set(candidateSet.contentLock.surfaceIds);
  if (request.targetSurfaceIds.some((surfaceId) => !surfaces.has(surfaceId))) {
    fail('target-surface-binding', '$request.targetSurfaceIds');
  }
}

export async function compileProjectImplementationPlan({
  templateRoot,
  repoPath,
  request,
  candidateSet,
  decisionProof,
  decisionReceipt,
}) {
  validateDesignAdapterContract('project-compilation-request', request);
  validateDesignDirectionContract('direction-candidate-set', candidateSet);
  validateDesignReviewContract('pairwise-decision-receipt', decisionReceipt);
  const proof = verifyDecisionProof({ candidateSet, decisionProof, decisionReceipt });

  const [loaded, snapshot] = await Promise.all([
    loadDesignProductionAdapterRegistry(templateRoot),
    discoverProjectAdapterSnapshot(repoPath),
  ]);
  if (['conflict', 'truncated'].includes(snapshot.status)) {
    fail('project-snapshot-not-compilable', '$snapshot.status');
  }
  assertBindings({ request, candidateSet, decisionReceipt, snapshot });

  const selectedCandidate = candidateSet.candidates.find(
    ({ id }) => id === request.selectedCandidateId,
  );
  if (!selectedCandidate) fail('selected-candidate-unknown', '$request.selectedCandidateId');

  const adaptersById = new Map(loaded.registry.adapters.map((adapter) => [adapter.id, adapter]));
  const requestedAdapters = request.requestedAdapterIds.map((adapterId) => {
    const adapter = adaptersById.get(adapterId);
    if (!adapter) fail('requested-adapter-unknown', '$request.requestedAdapterIds');
    return adapter;
  });
  const adapterDecisions = requestedAdapters
    .map((adapter) => adapterDecision(adapter, snapshot))
    .sort((left, right) => (
      left.adapterId === 'project-native'
        ? -1
        : right.adapterId === 'project-native'
          ? 1
          : left.adapterId.localeCompare(right.adapterId)
    ));
  const ownerMappings = selectedCandidate.ownerMappings
    .map((mapping) => ownerMapping(mapping, snapshot))
    .sort((left, right) => left.id.localeCompare(right.id));
  const assetRequirements = selectedCandidate.assetGaps
    .map(assetRequirement)
    .sort((left, right) => left.id.localeCompare(right.id));
  const unresolved = unresolvedItems(
    snapshot,
    ownerMappings,
    assetRequirements,
    adapterDecisions,
  );
  const plan = {
    schemaVersion: 1,
    planId: `project-plan-${request.requestId}`.slice(0, 120),
    capability: DESIGN_PROJECT_COMPILATION_CAPABILITY,
    mode: 'plan-only',
    requestDigest: designHubDigest(request),
    registryDigest: loaded.registryDigest,
    sourceAtlasDigest: loaded.sourceAtlasDigest,
    projectSnapshotDigest: designHubDigest(snapshot),
    projectRef: request.projectRef,
    authority: structuredClone(request.authority),
    intentDigest: request.intentDigest,
    candidateSetDigest: request.candidateSetDigest,
    decisionReceiptDigest: request.decisionReceiptDigest,
    selectedCandidateId: request.selectedCandidateId,
    selectedCandidateDigest: selectedCandidate.candidateDigest,
    targetSurfaceIds: [...request.targetSurfaceIds].sort(),
    sourcePriority: [...snapshot.sourcePriority],
    directionProjection: directionProjection(selectedCandidate),
    adapterDecisions,
    ownerMappings,
    assetRequirements,
    implementationRisk: canonicalDesignHubValue(selectedCandidate.implementationRisk),
    generatedFilePlan: [],
    unresolved,
    writeBoundary: {
      projectWrites: 0,
      productionUiWrites: 0,
      authorityPromotions: 0,
      dependencyInstalls: 0,
      externalExecutions: 0,
      networkRequests: 0,
    },
    status: unresolved.length ? 'ready-with-unresolved' : 'ready',
  };
  validateDesignAdapterContract('project-compilation-plan', plan);
  const receipt = {
    schemaVersion: 1,
    command: 'design-hub adapter plan',
    status: plan.status,
    capability: DESIGN_PROJECT_COMPILATION_CAPABILITY,
    requestDigest: plan.requestDigest,
    planDigest: designHubDigest(plan),
    registryDigest: plan.registryDigest,
    sourceAtlasDigest: plan.sourceAtlasDigest,
    projectSnapshotDigest: plan.projectSnapshotDigest,
    selectedCandidateId: plan.selectedCandidateId,
    projectWrites: 0,
    productionUiWrites: 0,
    authorityPromotions: 0,
    dependencyInstalls: 0,
    externalExecutions: 0,
    networkRequests: 0,
    cloudEvidence: 'source-plan-only',
    localValidation: 'deferred',
    limitations: [
      'phase-4-decision-chain-replayed',
      'structural-replay-does-not-authenticate-actor-or-authorize-project-writes',
      'project-native-plan-only',
      'no-adapter-installation',
      'no-external-runtime-execution',
      'no-network-acquisition',
      'no-project-authority-write',
      'no-production-ui-write',
      'runtime-device-visual-accessibility-and-performance-evidence-deferred',
    ],
  };
  validateDesignAdapterContract('project-compilation-receipt', receipt);
  const result = {
    schemaVersion: 1,
    command: 'design-hub adapter plan',
    status: plan.status,
    decisionProof: proof,
    snapshot,
    snapshotDigest: designHubDigest(snapshot),
    plan,
    planDigest: receipt.planDigest,
    receipt,
    receiptDigest: designHubDigest(receipt),
  };
  assertDesignHubPublicSafe(result);
  return result;
}
