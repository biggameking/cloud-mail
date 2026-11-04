import assert from 'node:assert/strict';

import {
  buildWorkflowActivationPlan,
  mergeWorkflowActivationPlans,
  verifyWorkflowActivationPlan,
} from '../hooks/workflow-activation-core.mjs';
import {
  buildAdaptiveFlowProjection,
} from './devrules-lib/adaptive-flow-projection.mjs';

const host = {
  id: 'generic',
  tier: 0,
  adapterStatus: 'test',
  limitations: [],
  capabilities: [
    'context-injection',
    'skill-dispatch',
    'receipt-verification',
    'completion-gate',
  ],
  events: ['onPrompt'],
};

function route(id, overrides = {}) {
  return {
    id,
    domain: 'core-engineering',
    target: `workflows/${id}.md`,
    dependency: false,
    invocationPolicy: 'evidence_triggered',
    requiredReads: [],
    conditionalRoutes: [],
    suggestedAssets: [],
    authorityGates: [],
    skipPolicy: {
      skippable: true,
      requiresReason: false,
      allowedReasons: [],
    },
    protectedAction: null,
    activationContract: null,
    governance: {
      enforcement: 'advisory',
      governs: 'agent',
      sideEffects: 'none',
      completionGateMode: 'advisory',
      completionEvidence: 'machine-observable',
    },
    ...overrides,
  };
}

function evidenceForRequired(plan) {
  return {
    schemaVersion: 1,
    planId: plan.planId,
    observations: plan.obligations
      .filter(
        ({ requirement, state }) => (
          requirement === 'required' && state === 'pending'
        ),
      )
      .map((obligation) => ({
        obligationId: obligation.obligationId,
        status: 'satisfied',
        proofKind: obligation.proofKinds[0],
        reference: `receipt:${obligation.obligationId}`,
        ...(obligation.kind === 'decision'
          ? { outcome: obligation.allowedOutcomes[0] }
          : {}),
      })),
  };
}

const direct = route('direct', {
  requiredReads: ['rules/direct-support.md'],
  activationContract: {
    schemaVersion: 1,
    requiredSkills: [{
      id: 'direct-skill',
      requirement: 'required',
      requiredAt: 'activation',
      proofKinds: ['skill-receipt'],
    }],
  },
});
const helper = route('helper', {
  dependency: true,
  activationContract: {
    schemaVersion: 1,
    requiredSkills: [{
      id: 'helper-skill',
      requirement: 'required',
      requiredAt: 'activation',
      proofKinds: ['skill-receipt'],
    }],
  },
});


const unmatched = buildWorkflowActivationPlan(
  [],
  { hostProfile: host, stage: 'activation' },
);
assert.equal(unmatched.status, 'no-match');
assert.equal(unmatched.enforcement, 'unprotected');
assert.equal(unmatched.assurance.profile, 'evaluate');

const ordinary = buildWorkflowActivationPlan(
  [helper, direct],
  { hostProfile: host, stage: 'activation' },
);
assert.equal(ordinary.assurance.profile, 'evaluate');
assert.equal(ordinary.assurance.status, 'active');
assert.equal(ordinary.activations.length, 2);
assert.equal(
  ordinary.host.assuranceDigest,
  ordinary.assurance.digest,
);
assert(
  ordinary.obligations.some(
    ({ routeId, kind, target, requirement }) => (
      routeId === 'direct'
      && kind === 'read'
      && target === direct.target
      && requirement === 'required'
    ),
  ),
);
assert(
  ordinary.obligations.some(
    ({ routeId, kind, target, requirement }) => (
      routeId === 'direct'
      && kind === 'read'
      && target === 'rules/direct-support.md'
      && requirement === 'recommended'
    ),
  ),
);
assert(
  ordinary.obligations.some(
    ({ routeId, kind, requirement }) => (
      routeId === 'helper'
      && kind === 'read'
      && requirement === 'recommended'
    ),
  ),
);
assert(
  ordinary.obligations.some(
    ({ routeId, kind, requirement }) => (
      routeId === 'direct'
      && kind === 'skill'
      && requirement === 'required'
    ),
  ),
);
assert(
  ordinary.obligations.some(
    ({ routeId, kind, requirement }) => (
      routeId === 'helper'
      && kind === 'skill'
      && requirement === 'recommended'
    ),
  ),
);


const helperOnly = buildWorkflowActivationPlan(
  [helper],
  { hostProfile: host, stage: 'activation' },
);
const mergedPlan = mergeWorkflowActivationPlans([
  ordinary,
  helperOnly,
]);
assert.equal(
  mergedPlan.routing.selectedRoutes.includes('direct'),
  true,
);
assert.equal(
  mergedPlan.routing.selectedRoutes.includes('helper'),
  true,
);
assert.equal(
  mergeWorkflowActivationPlans([mergedPlan, helperOnly]).planId,
  mergedPlan.planId,
);


const legacyShape = structuredClone(ordinary);
delete legacyShape.assurance;
delete legacyShape.assuranceSummary;
const legacyMerged = mergeWorkflowActivationPlans([
  legacyShape,
  helperOnly,
]);
assert.equal(legacyMerged.assurance.status, 'fallback');
assert(
  legacyMerged.obligations.every(
    ({ requirement }) => requirement === 'required',
  ),
);

const verification = verifyWorkflowActivationPlan(
  ordinary,
  evidenceForRequired(ordinary),
  { stage: 'activation' },
);
assert.equal(verification.status, 'pass');

const guarded = buildWorkflowActivationPlan(
  [helper, direct],
  {
    hostProfile: host,
    stage: 'activation',
    assuranceFacts: {
      'assurance.reproduced-failure': true,
      'assurance.observability': 'weak',
    },
  },
);
assert.equal(guarded.assurance.profile, 'guarded');
assert(
  guarded.obligations.every(
    ({ requirement }) => requirement === 'required',
  ),
);
assert.notEqual(guarded.planId, ordinary.planId);

const protectedPlan = buildWorkflowActivationPlan(
  [helper, direct],
  {
    hostProfile: host,
    stage: 'activation',
    assuranceFacts: {
      'assurance.external-effect': true,
    },
  },
);
assert.equal(protectedPlan.assurance.profile, 'protected');
assert(
  protectedPlan.obligations.every(
    ({ requirement }) => requirement === 'required',
  ),
);
assert.notEqual(protectedPlan.planId, guarded.planId);

const fallback = buildWorkflowActivationPlan(
  [helper, direct],
  {
    hostProfile: host,
    stage: 'activation',
    assuranceFacts: {
      'assurance.external-effect': 'yes',
    },
  },
);
assert.equal(fallback.assurance.status, 'fallback');
assert(
  fallback.obligations.every(
    ({ requirement }) => requirement === 'required',
  ),
);

const hardDependency = route('hard-helper', {
  dependency: true,
  governance: {
    enforcement: 'hard',
    governs: 'agent',
    sideEffects: 'none',
    completionGateMode: 'enforced',
    completionEvidence: 'machine-observable',
  },
});
const hardDependencyPlan = buildWorkflowActivationPlan(
  [hardDependency, direct],
  { hostProfile: host, stage: 'activation' },
);
assert.equal(hardDependencyPlan.assurance.profile, 'evaluate');
assert(
  hardDependencyPlan.obligations
    .filter(({ routeId }) => routeId === 'hard-helper')
    .every(({ requirement }) => requirement === 'required'),
);

const hardDirect = route('hard-direct', {
  governance: {
    enforcement: 'hard',
    governs: 'release',
    sideEffects: 'external',
    completionGateMode: 'enforced',
    completionEvidence: 'machine-observable',
  },
});
const hardDirectPlan = buildWorkflowActivationPlan(
  [hardDirect],
  { hostProfile: host, stage: 'activation' },
);
// A hard label retains every obligation but is not a protected fact.
assert.equal(hardDirectPlan.assurance.profile, 'guarded');
assert(
  hardDirectPlan.obligations.every(
    ({ requirement }) => requirement === 'required',
  ),
);
const protectedDirectPlan = buildWorkflowActivationPlan(
  [{ ...hardDirect, protectedAction: { requiresExplicitAuthority: true } }],
  { hostProfile: host, stage: 'activation' },
);
assert.equal(protectedDirectPlan.assurance.profile, 'protected');

const tampered = structuredClone(ordinary);
tampered.assurance.profile = 'protected';
const invalid = verifyWorkflowActivationPlan(
  tampered,
  evidenceForRequired(tampered),
  { stage: 'activation' },
);
assert.equal(invalid.status, 'invalid');
assert(
  invalid.issues.some((issue) => (
    issue.startsWith('adaptive assurance:')
  )),
);

const flow = buildAdaptiveFlowProjection({
  mode: 'explain',
  scope: 'current',
  repoName: 'fixture',
  routing: {
    status: 'direct',
    routes: [direct, helper],
    assessment: { reason: 'adaptive-assurance-selftest' },
    recovery: [],
    inputProvenance: { interpretedPromptDigest: 'sha256:selftest' },
    interpretation: { status: 'direct' },
    receiptId: 'routing:selftest',
  },
  plan: ordinary,
  lifecycle: {
    status: 'report',
    initiativeId: '',
    currentBrief: { state: 'active', phase: { value: '' }, evidence: [], nextActions: [] },
  },
  session: { status: 'none', routes: [] },
  boundary: {
    status: 'current',
    outcome: 'continue-current',
    decisionId: 'boundary:selftest',
    owner: { id: 'direct', target: direct.target },
    reasonCodes: ['adaptive-assurance-selftest'],
    requiredAction: { kind: 'execute', value: direct.target },
    hostSupport: { capabilities: [] },
    limitations: [],
  },
});
assert.equal(flow.status, 'report');
assert(
  flow.nonBlockingRecommendations.some(
    ({ routeId }) => routeId === 'helper',
  ),
);
assert.equal(
  flow.recommendedActions.some(
    ({ id }) => id.startsWith('helper:'),
  ),
  false,
);
assert.equal(
  flow.obligations.recommendedReads.length > 0,
  true,
);
assert.equal(
  flow.assurance.profile,
  'evaluate',
);

console.log('adaptive assurance integration selftest: PASS');
