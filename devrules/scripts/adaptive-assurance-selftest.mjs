import assert from 'node:assert/strict';

import {
  assuranceProfileAtLeast,
  bindAssuranceObligationSummary,
  deriveAssuranceFacts,
  mergeAdaptiveAssuranceReceipts,
  readRequirementForRoute,
  resolveAdaptiveAssurance,
  validateAdaptiveAssuranceReceipt,
} from '../hooks/adaptive-assurance-core.mjs';
import {
  applyAdaptiveAssuranceToObligations,
  deduplicateAssuranceObligations,
  obligationIdentity,
} from '../hooks/adaptive-assurance-obligations.mjs';

function route(id, overrides = {}) {
  return {
    id,
    domain: 'core-engineering',
    target: `workflows/${id}.md`,
    dependency: false,
    invocationPolicy: 'evidence_triggered',
    requiredReads: [],
    activationContract: null,
    governance: {
      enforcement: 'advisory',
      sideEffects: 'none',
    },
    ...overrides,
  };
}

function obligation(routeId, id, kind, overrides = {}) {
  return {
    obligationId: `${routeId}:${id}`,
    routeId,
    domain: 'core-engineering',
    id,
    kind,
    requirement: 'required',
    requiredAt: 'activation',
    proofKinds: kind === 'read' ? ['workflow-read'] : ['observation'],
    allowedSkipReasons: [],
    ...overrides,
  };
}

const readOnly = resolveAdaptiveAssurance({
  routes: [route('read-only', { assuranceProfile: 'guide' })],
});
assert.equal(readOnly.profile, 'guide');
assert.equal(validateAdaptiveAssuranceReceipt(readOnly).valid, true);

const direct = route('direct', {
  requiredReads: ['rules/context.md'],
  activationContract: {
    requiredSkills: [{ id: 'primary-skill' }],
  },
});
const helper = route('helper', {
  dependency: true,
  requiredReads: ['rules/helper-context.md'],
  activationContract: {
    requiredSkills: [{ id: 'helper-skill' }],
  },
});
const ordinary = resolveAdaptiveAssurance({ routes: [helper, direct] });
assert.equal(ordinary.profile, 'evaluate');
assert.equal(
  readRequirementForRoute(ordinary, 'helper', {
    authoredRequirement: 'required',
    relation: 'dependency',
  }),
  'recommended',
);
assert.equal(
  readRequirementForRoute(ordinary, 'direct', {
    authoredRequirement: 'required',
    relation: 'direct',
  }),
  'required',
);

const hardHelper = route('hard-helper', {
  dependency: true,
  governance: { enforcement: 'hard', sideEffects: 'none' },
});
const localHard = resolveAdaptiveAssurance({
  routes: [hardHelper, direct],
});
assert.equal(localHard.profile, 'evaluate');
assert.equal(
  localHard.routes.find(({ routeId }) => routeId === 'hard-helper')
    .nonDowngradable,
  true,
);

const guarded = resolveAdaptiveAssurance({
  routes: [helper, direct],
  facts: {
    'assurance.reproduced-failure': true,
    'assurance.counterevidence': true,
  },
});
assert.equal(guarded.profile, 'guarded');

const protectedReceipt = resolveAdaptiveAssurance({
  routes: [helper, direct],
  facts: { 'assurance.external-effect': true },
});
assert.equal(protectedReceipt.profile, 'protected');

const malformed = resolveAdaptiveAssurance({
  routes: [helper, direct],
  facts: { 'assurance.external-effect': 'yes' },
});
assert.equal(malformed.status, 'fallback');
assert.equal(malformed.fallback, 'preserve-original-obligations');
assert.equal(validateAdaptiveAssuranceReceipt(malformed).valid, true);

const inferredSafe = deriveAssuranceFacts({
  prompt: 'Implement a delete button, login page, payment UI, and App Store release screen.',
});
assert.equal(inferredSafe.destructive, false);
assert.equal(inferredSafe.credential, false);
assert.equal(inferredSafe.financial, false);
assert.equal(inferredSafe.publicRelease, false);

const inferredProtected = deriveAssuranceFacts({
  prompt: 'Execute DROP TABLE users now, then publish the current build to the App Store.',
});
assert.equal(inferredProtected.destructive, true);
assert.equal(inferredProtected.publicRelease, true);

const sourceObligations = [
  obligation('direct', 'read-owner', 'read', {
    target: direct.target,
  }),
  obligation('direct', 'read-context', 'read', {
    target: 'rules/context.md',
  }),
  obligation('helper', 'read-helper', 'read', {
    target: helper.target,
  }),
  obligation('direct', 'primary-skill', 'skill', {
    proofKinds: ['skill-receipt'],
  }),
  obligation('helper', 'helper-skill', 'skill', {
    proofKinds: ['skill-receipt'],
  }),
  obligation('hard-helper', 'read-hard', 'read', {
    target: hardHelper.target,
  }),
  obligation('direct', 'artifact', 'artifact', {
    target: 'src/result.mjs',
    requiredAt: 'before_completion',
    proofKinds: ['artifact'],
  }),
];

const ordinaryApplied = applyAdaptiveAssuranceToObligations(
  sourceObligations.filter(({ routeId }) => routeId !== 'hard-helper'),
  ordinary,
);
assert.equal(
  ordinaryApplied.obligations.find(
    ({ obligationId }) => obligationId === 'direct:read-owner',
  ).requirement,
  'required',
);
assert.equal(
  ordinaryApplied.obligations.find(
    ({ obligationId }) => obligationId === 'direct:read-context',
  ).requirement,
  'recommended',
);
assert.equal(
  ordinaryApplied.obligations.find(
    ({ obligationId }) => obligationId === 'helper:read-helper',
  ).requirement,
  'recommended',
);
assert.equal(
  ordinaryApplied.obligations.find(
    ({ obligationId }) => obligationId === 'direct:primary-skill',
  ).requirement,
  'required',
);
assert.equal(
  ordinaryApplied.obligations.find(
    ({ obligationId }) => obligationId === 'helper:helper-skill',
  ).requirement,
  'recommended',
);
assert.equal(
  ordinaryApplied.obligations.find(
    ({ obligationId }) => obligationId === 'direct:artifact',
  ).requirement,
  'required',
);

const hardApplied = applyAdaptiveAssuranceToObligations(
  sourceObligations,
  localHard,
);
assert.equal(
  hardApplied.obligations.find(
    ({ obligationId }) => obligationId === 'hard-helper:read-hard',
  ).requirement,
  'required',
);

const reEscalated = applyAdaptiveAssuranceToObligations(
  ordinaryApplied.obligations,
  guarded,
);
assert(
  reEscalated.obligations.every(
    ({ requirement }) => requirement === 'required',
  ),
);

const duplicateReceipt = resolveAdaptiveAssurance({
  routes: [
    route('helper-one', { dependency: true }),
    route('helper-two', { dependency: true }),
  ],
});
const duplicateRead = deduplicateAssuranceObligations([
  obligation('helper-one', 'context-a', 'read', {
    target: 'rules/shared.md',
    requirement: 'recommended',
    proofKinds: ['workflow-read'],
  }),
  obligation('helper-two', 'context-b', 'read', {
    target: './rules/shared.md',
    proofKinds: ['workflow-read', 'observation'],
  }),
], duplicateReceipt);
assert.equal(duplicateRead.beforeCount, 2);
assert.equal(duplicateRead.afterCount, 1);
assert.equal(duplicateRead.obligations[0].requirement, 'required');
assert.deepEqual(
  duplicateRead.obligations[0].sourceRouteIds.sort(),
  ['helper-one', 'helper-two'],
);
assert.deepEqual(
  duplicateRead.obligations[0].sourceObligationIds.sort(),
  ['helper-one:context-a', 'helper-two:context-b'],
);
assert.equal(
  duplicateRead.obligations[0].obligationId,
  'helper-two:context-b',
);
assert.equal(
  obligationIdentity(duplicateRead.obligations[0]),
  'read:rules/shared.md',
);

const incompatibleProof = deduplicateAssuranceObligations([
  obligation('helper-one', 'proof-a', 'evidence', {
    description: 'same proof',
    proofKinds: ['observation'],
  }),
  obligation('helper-two', 'proof-b', 'evidence', {
    description: 'same proof',
    proofKinds: ['test-receipt'],
  }),
], duplicateReceipt);
assert.equal(incompatibleProof.afterCount, 2);

const duplicateKinds = deduplicateAssuranceObligations([
  obligation('helper-one', 'skill-x', 'skill', {
    proofKinds: ['skill-receipt'],
    requirement: 'recommended',
  }),
  obligation('helper-two', 'skill-x', 'skill', {
    proofKinds: ['skill-receipt'],
  }),
  obligation('helper-one', 'action-x', 'action', {
    description: 'apply change',
    proofKinds: ['command-receipt', 'observation'],
  }),
  obligation('helper-two', 'action-x', 'action', {
    description: 'apply change',
    proofKinds: ['observation'],
  }),
  obligation('helper-one', 'artifact-x', 'artifact', {
    target: 'dist/result.json',
    proofKinds: ['artifact'],
  }),
  obligation('helper-two', 'artifact-y', 'artifact', {
    target: './dist/result.json',
    proofKinds: ['artifact'],
  }),
  obligation('helper-one', 'decision-x', 'decision', {
    fact: 'ready',
    allowedOutcomes: ['yes', 'no'],
    proofKinds: ['decision'],
  }),
  obligation('helper-two', 'decision-y', 'decision', {
    fact: 'ready',
    allowedOutcomes: ['no', 'yes'],
    proofKinds: ['decision'],
  }),
], duplicateReceipt);
assert.equal(duplicateKinds.afterCount, 4);
assert.equal(duplicateKinds.deduplicatedCount, 4);

const fallbackApplied = applyAdaptiveAssuranceToObligations([
  obligation('helper-one', 'fallback-a', 'read', {
    target: 'rules/shared.md',
  }),
  obligation('helper-two', 'fallback-b', 'read', {
    target: 'rules/shared.md',
  }),
], malformed);
assert.equal(fallbackApplied.afterCount, 2);
assert(
  fallbackApplied.obligations.every(
    ({ requirement }) => requirement === 'required',
  ),
);

const merged = mergeAdaptiveAssuranceReceipts(
  ordinary,
  guarded,
  protectedReceipt,
);
assert.equal(merged.profile, 'protected');
assert.equal(validateAdaptiveAssuranceReceipt(merged).valid, true);

const bound = bindAssuranceObligationSummary(ordinary, {
  beforeCount: 4,
  afterCount: 3,
  deduplicatedCount: 1,
  requiredCount: 1,
  recommendedCount: 2,
  downgradedCount: 2,
  retainedCount: 1,
});
assert.equal(bound.obligations.afterCount, 3);
assert.equal(bound.summary.requiredObligationCount, 1);
assert.equal(validateAdaptiveAssuranceReceipt(bound).valid, true);

const tampered = { ...ordinary, profile: 'protected' };
assert.equal(validateAdaptiveAssuranceReceipt(tampered).valid, false);
const rawContentTamper = { ...ordinary, prompt: 'must not persist' };
assert.equal(validateAdaptiveAssuranceReceipt(rawContentTamper).valid, false);

assert.equal(assuranceProfileAtLeast('guarded', 'evaluate'), true);
assert.equal(assuranceProfileAtLeast('guide', 'guarded'), false);


const profileRank = new Map([
  ['guide', 0],
  ['evaluate', 1],
  ['guarded', 2],
  ['protected', 3],
]);
let seed = 0x5eed1234;
function nextRandom() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 0x100000000;
}

for (let index = 0; index < 240; index += 1) {
  const facts = {
    'assurance.shared-contract': nextRandom() > 0.72,
    'assurance.state-boundary': nextRandom() > 0.78,
    'assurance.reproduced-failure': nextRandom() > 0.82,
    'assurance.external-effect': nextRandom() > 0.9,
    'assurance.irreversible': nextRandom() > 0.94,
  };
  const base = resolveAdaptiveAssurance({
    routes: [helper, direct],
    facts,
  });
  const guardedVariant = resolveAdaptiveAssurance({
    routes: [helper, direct],
    facts: {
      ...facts,
      'assurance.counterevidence': true,
    },
  });
  const protectedVariant = resolveAdaptiveAssurance({
    routes: [helper, direct],
    facts: {
      ...facts,
      'assurance.production': true,
    },
  });
  assert(
    profileRank.get(guardedVariant.profile)
      >= profileRank.get(base.profile),
  );
  assert.equal(protectedVariant.profile, 'protected');
  assert.equal(validateAdaptiveAssuranceReceipt(base).valid, true);
  assert.equal(
    validateAdaptiveAssuranceReceipt(guardedVariant).valid,
    true,
  );
  assert.equal(
    validateAdaptiveAssuranceReceipt(protectedVariant).valid,
    true,
  );

  const leftProof = nextRandom() > 0.5
    ? ['observation']
    : ['test-receipt'];
  const rightProof = nextRandom() > 0.5
    ? ['observation']
    : ['test-receipt'];
  const leftRequirement = nextRandom() > 0.5
    ? 'required'
    : 'recommended';
  const rightRequirement = nextRandom() > 0.5
    ? 'required'
    : 'recommended';
  const generated = deduplicateAssuranceObligations([
    obligation('helper-one', `generated-left-${index}`, 'evidence', {
      description: `generated proof ${index}`,
      proofKinds: leftProof,
      requirement: leftRequirement,
    }),
    obligation('helper-two', `generated-right-${index}`, 'evidence', {
      description: `generated proof ${index}`,
      proofKinds: rightProof,
      requirement: rightRequirement,
    }),
  ], duplicateReceipt);
  const overlaps = leftProof.some((kind) => rightProof.includes(kind));
  assert.equal(generated.afterCount, overlaps ? 1 : 2);
  if (overlaps) {
    assert.equal(
      generated.obligations[0].requirement,
      leftRequirement === 'required' || rightRequirement === 'required'
        ? 'required'
        : 'recommended',
    );
  }
}

console.log('adaptive assurance selftest: PASS');
