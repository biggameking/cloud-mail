import {
  assertDesignHubPublicSafe,
  canonicalDesignHubValue,
  designHubDigest,
} from './contract.mjs';
import {
  DESIGN_DIRECTION_CAPABILITY,
  DIRECTION_AXIS_KEYS,
  DesignDirectionContractError,
  validateDesignDirectionContract,
} from './direction-contract.mjs';
import {
  directionAxisFingerprint,
  directionDifferentAxes,
  normalizedDirectionText,
} from './direction-semantics.mjs';

const GENERIC_COPY = [
  /\ball[- ]?in[- ]?one\b/i,
  /\beverything you need\b/i,
  /\bseamless(?:ly)?\b/i,
  /\bsupercharge\b/i,
  /\bredefine\b/i,
  /\bempower\b/i,
  /\bnext[- ]generation\b/i,
  /一站式/u,
  /无缝/u,
  /赋能/u,
  /重新定义/u,
  /极致体验/u,
  /开启.{0,12}之旅/u,
];
const METRIC = /(?:^|[^\d])(?:\d{1,3}%|\d+(?:\.\d+)?\+)(?:$|[^\d])/g;
const BLUE = new Set(['blue', 'indigo', 'cyan', 'azure', 'navy']);
const PURPLE = new Set(['purple', 'violet', 'magenta', 'lavender']);

function fail(code, contractPath = '$') {
  throw new DesignDirectionContractError(code, contractPath);
}

function allText(value) {
  if (value == null) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(allText);
  if (typeof value === 'object') return Object.values(value).flatMap(allText);
  return [];
}

function assertNoGenericCopy(seed, path) {
  const text = allText({
    name: seed.name,
    thesis: seed.thesis,
    signatureMove: seed.signatureMove,
    axes: seed.axes,
  }).join(' ');
  for (const pattern of GENERIC_COPY) {
    if (pattern.test(text)) fail('generic-ai-copy', path);
  }
}

function assertApprovedMetrics(seed, contentLock, path) {
  const text = allText(seed).join(' ');
  const matches = [...text.matchAll(METRIC)].map(([match]) => match.trim());
  if (!matches.length) return;
  for (const match of matches) {
    if (!contentLock.approvedLiteralMetrics.some((approved) => match.includes(approved))) {
      fail('unapproved-literal-metric', path);
    }
  }
}

function assertPaletteGovernance(seed, path) {
  const governance = seed.paletteGovernance;
  if (!governance.gradientUsed) return;
  const hues = new Set(governance.gradientHues.map((entry) => entry.toLowerCase()));
  const bluePurple = [...hues].some((entry) => BLUE.has(entry))
    && [...hues].some((entry) => PURPLE.has(entry));
  if (bluePurple) {
    if (governance.semanticRole === 'none' || governance.rationale.trim().length < 24) {
      fail('unjustified-blue-purple-gradient', `${path}.paletteGovernance`);
    }
  }
}

function assertContainerGovernance(seed, path) {
  const governance = seed.containerGovernance;
  if (governance.maxContainmentDepth > 2) fail('containment-depth', `${path}.containerGovernance.maxContainmentDepth`);
  if (governance.surfaceStrategy === 'bounded-panels' && governance.containerBudget > 3) {
    fail('container-saturation', `${path}.containerGovernance.containerBudget`);
  }
  const text = normalizedDirectionText(`${seed.thesis} ${seed.axes.componentVoice.description} ${governance.rationale}`);
  if (/card inside card|card within card|panel inside panel|surface inside surface|卡片套卡片|面板套面板/u.test(text)) {
    fail('false-containment-language', `${path}.containerGovernance`);
  }
}

function intentBoundary(intent) {
  if (!intent || typeof intent !== 'object') fail('intent-required', '$intent');
  if (intent.mode !== 'open') fail('open-mode-required', '$intent.mode');
  if (!['high', 'flagship'].includes(intent.risk)) fail('high-impact-required', '$intent.risk');
  if (!['ready', 'ready-with-open-decisions'].includes(intent.compilationStatus)) {
    fail('intent-not-ready', '$intent.compilationStatus');
  }
  if (intent.unresolvedDecisions?.status === 'blocked') fail('intent-blocked', '$intent.unresolvedDecisions.status');
  if (intent.directionPolicy?.candidateGeneration !== 'deferred') {
    fail('candidate-generation-not-deferred', '$intent.directionPolicy.candidateGeneration');
  }
  if (intent.outputPolicy?.projectAuthorityPromotion !== 'forbidden') {
    fail('intent-authority-boundary', '$intent.outputPolicy.projectAuthorityPromotion');
  }
  if (!/^project-[a-f0-9]{16}$/.test(intent.projectRef || '')) fail('project-ref-required', '$intent.projectRef');
}

function knowledgeBoundary(intent, knowledgeReceipt) {
  if (!knowledgeReceipt || typeof knowledgeReceipt !== 'object') fail('knowledge-receipt-required', '$knowledgeReceipt');
  if (!['ready', 'complete', 'complete-with-review-required'].includes(knowledgeReceipt.status)) {
    fail('knowledge-receipt-not-ready', '$knowledgeReceipt.status');
  }
  if (!Array.isArray(knowledgeReceipt.results) || knowledgeReceipt.results.length < 1) {
    fail('knowledge-results-required', '$knowledgeReceipt.results');
  }
  const authority = knowledgeReceipt.authority || {};
  if (authority.projectRef !== intent.projectRef) fail('knowledge-project-binding', '$knowledgeReceipt.authority.projectRef');
  const intentDigest = designHubDigest(intent);
  if (authority.intentDigest && authority.intentDigest !== intentDigest) {
    fail('knowledge-intent-binding', '$knowledgeReceipt.authority.intentDigest');
  }
}

function eligibleMechanismIndex(knowledgeReceipt) {
  const index = new Map();
  for (const result of knowledgeReceipt.results || []) {
    if (!result?.id || index.has(result.id)) fail('knowledge-result-id-duplicate', '$knowledgeReceipt.results');
    const prohibited = result.kind === 'source-metadata'
      || result.adapterRisk === 'prohibited'
      || result.adapterRisk === 'review-required'
      || ['research-only', 'benchmark-only', 'review-required'].includes(result.sourceDisposition);
    index.set(result.id, { ...result, eligible: !prohibited });
  }
  return index;
}

function mechanismBindings(seed, index, path) {
  const bindings = [];
  for (const ref of seed.mechanismRefs) {
    const result = index.get(ref);
    if (!result) fail('mechanism-ref-unknown', `${path}.mechanismRefs`);
    if (!result.eligible) fail('mechanism-ref-not-adoptable', `${path}.mechanismRefs`);
    const recordDigest = result.provenance?.recordDigest;
    if (!/^sha256:[a-f0-9]{64}$/.test(recordDigest || '')) fail('mechanism-provenance-missing', `${path}.mechanismRefs`);
    bindings.push({
      id: result.id,
      owner: result.owner,
      kind: result.kind,
      sourceDisposition: result.sourceDisposition,
      recordDigest,
    });
  }
  return bindings.sort((left, right) => left.id.localeCompare(right.id));
}

function assertProjectAuthorityAnchored(seeds, index) {
  const projectIds = new Set([...index.values()]
    .filter((entry) => entry.eligible && (entry.owner === 'project-authority' || entry.sourceDisposition === 'project-authority'))
    .map((entry) => entry.id));
  if (!projectIds.size) return;
  seeds.forEach((seed, indexValue) => {
    if (!seed.mechanismRefs.some((id) => projectIds.has(id))) {
      fail('project-authority-anchor-required', `$.candidateSeeds[${indexValue}].mechanismRefs`);
    }
  });
}

function compileCandidate(seed, contentLock, bindingIndex, path) {
  assertNoGenericCopy(seed, path);
  assertApprovedMetrics(seed, contentLock, path);
  assertPaletteGovernance(seed, path);
  assertContainerGovernance(seed, path);
  const axisFingerprints = Object.fromEntries(DIRECTION_AXIS_KEYS.map((axis) => [axis, directionAxisFingerprint(seed.axes[axis])]));
  const mechanismBindingsValue = mechanismBindings(seed, bindingIndex, path);
  const contentLockDigest = designHubDigest(contentLock);
  const candidate = {
    ...canonicalDesignHubValue(seed),
    axisFingerprints,
    mechanismBindings: mechanismBindingsValue,
    contentLockDigest,
  };
  return {
    ...candidate,
    candidateDigest: designHubDigest(candidate),
  };
}

function pairwiseDiversity(candidates) {
  const pairs = [];
  for (let leftIndex = 0; leftIndex < candidates.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < candidates.length; rightIndex += 1) {
      const left = candidates[leftIndex];
      const right = candidates[rightIndex];
      const differentAxes = directionDifferentAxes(left, right);
      if (!differentAxes.includes('macrostructure')) {
        fail('macrostructure-diversity-required', `$.candidates[${leftIndex}:${rightIndex}]`);
      }
      if (differentAxes.length < 3) {
        fail('insufficient-structural-diversity', `$.candidates[${leftIndex}:${rightIndex}]`);
      }
      pairs.push({
        left: left.id,
        right: right.id,
        differentAxes,
        requiredAxisPresent: true,
        status: 'pass',
      });
    }
  }
  return pairs;
}

export function compileDirectionCandidates({ request, intent, knowledgeReceipt }) {
  validateDesignDirectionContract('direction-synthesis-request', request);
  intentBoundary(intent);
  knowledgeBoundary(intent, knowledgeReceipt);
  const intentDigest = designHubDigest(intent);
  const knowledgeReceiptDigest = designHubDigest(knowledgeReceipt);
  if (request.intentDigest !== intentDigest) fail('intent-digest-mismatch', '$.intentDigest');
  if (request.knowledgeReceiptDigest !== knowledgeReceiptDigest) {
    fail('knowledge-receipt-digest-mismatch', '$.knowledgeReceiptDigest');
  }
  const bindingIndex = eligibleMechanismIndex(knowledgeReceipt);
  assertProjectAuthorityAnchored(request.candidateSeeds, bindingIndex);
  const candidates = request.candidateSeeds.map((seed, index) => (
    compileCandidate(seed, request.contentLock, bindingIndex, `$.candidateSeeds[${index}]`)
  ));
  const diversity = pairwiseDiversity(candidates);
  const candidateSet = {
    schemaVersion: 1,
    candidateSetId: request.candidateSetId,
    requestId: request.requestId,
    capability: DESIGN_DIRECTION_CAPABILITY,
    projectRef: intent.projectRef,
    authority: canonicalDesignHubValue(intent.authority),
    intentDigest,
    knowledgeReceiptDigest,
    contentLock: canonicalDesignHubValue(request.contentLock),
    contentLockDigest: designHubDigest(request.contentLock),
    candidateCount: candidates.length,
    candidates,
    pairwiseDiversity: diversity,
    selection: {
      status: 'unselected',
      selectionOwner: request.selectionPolicy.selectionOwner,
      rejectBothAllowed: true,
      selectedCandidateId: '',
    },
    writePolicy: canonicalDesignHubValue(request.writePolicy),
    status: 'compiled',
  };
  validateDesignDirectionContract('direction-candidate-set', candidateSet);
  assertDesignHubPublicSafe(candidateSet);
  return {
    schemaVersion: 1,
    command: 'design-hub directions compile',
    status: 'compiled',
    candidateSet,
    candidateSetDigest: designHubDigest(candidateSet),
    limitations: [
      'no-candidate-rendering',
      'no-aesthetic-critic-ensemble',
      'no-pairwise-selection',
      'no-project-authority-write',
      'no-preference-learning',
      'no-project-compilation',
    ],
  };
}

export function createDirectionRetryPlan(candidateSet, reason, requiredChanges) {
  validateDesignDirectionContract('direction-candidate-set', candidateSet);
  if (typeof reason !== 'string' || reason.trim().length < 20) fail('retry-reason-required', '$reason');
  if (!Array.isArray(requiredChanges) || !requiredChanges.length) fail('retry-changes-required', '$requiredChanges');
  const candidateSetDigest = designHubDigest(candidateSet);
  const retryPlan = {
    schemaVersion: 1,
    retryId: `retry-${candidateSet.candidateSetId}`.slice(0, 120),
    candidateSetDigest,
    reason: reason.trim(),
    rejectedCandidateIds: candidateSet.candidates.map(({ id }) => id),
    preservedLocks: {
      contentLockDigest: candidateSet.contentLockDigest,
      intentDigest: candidateSet.intentDigest,
      knowledgeReceiptDigest: candidateSet.knowledgeReceiptDigest,
    },
    requiredChanges: [...new Set(requiredChanges.map((entry) => String(entry).trim()).filter(Boolean))],
    status: 'retry-required',
  };
  validateDesignDirectionContract('direction-retry-plan', retryPlan);
  return retryPlan;
}
