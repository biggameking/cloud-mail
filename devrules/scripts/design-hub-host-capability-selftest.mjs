import assert from 'node:assert/strict';

import {
  hostCapabilityRegistry,
  validateHostCapabilityRegistry,
} from '../hooks/host-capability-registry.mjs';

const registry = hostCapabilityRegistry();
assert.deepEqual(validateHostCapabilityRegistry(registry), []);

const expected = {
  'design.hub-contract': [
    'validate-design-contract',
    'inspect-rights-safe-source-metadata',
    'discover-bounded-project-authority',
    'plan-create-only-design-session',
  ],
  'design.intent': [
    'compile-authority-bound-design-intent',
    'compile-authentic-content-state-fixtures',
    'compile-surface-graph',
    'preserve-unresolved-design-decisions',
    'emit-deterministic-intent-receipt',
  ],
  'design.knowledge-retrieval': [
    'load-reviewed-design-knowledge-catalogs',
    'rank-project-authority-first',
    'enforce-rights-fit-not-for-and-freshness',
    'emit-deterministic-knowledge-receipt',
    'create-identity-stripped-clean-room-author-brief',
  ],
  'design.direction-synthesis': [
    'bind-same-content-direction-inputs',
    'compile-two-or-three-unselected-directions',
    'enforce-structural-diversity-and-anti-template-controls',
    'bind-owner-asset-risk-and-mechanism-provenance',
    'manage-device-private-candidate-workspace',
    'emit-deterministic-direction-receipt',
  ],
  'design.critique': [
    'bind-current-candidate-runtime-evidence',
    'compile-bounded-multi-role-critique',
    'preserve-role-contradictions',
    'enforce-non-overridable-critical-vetoes',
    'degrade-unobserved-visual-claims-honestly',
    'emit-deterministic-critique-receipt',
  ],
  'design.pairwise-preference': [
    'create-blind-randomized-pairwise-board',
    'enforce-same-candidate-set-and-content-lock',
    'record-left-right-tie-or-reject-both',
    'keep-decision-candidate-observation-only',
    'require-fresh-evidence-for-repair',
    'manage-device-private-review-workspace',
  ],
  'design.project-compilation': [
    'bind-selected-direction-and-decision',
    'discover-project-native-structured-sources',
    'preserve-healthy-project-stack',
    'plan-optional-adapter-use',
    'preserve-generated-file-ownership-and-regeneration',
    'emit-zero-write-project-compilation-receipt',
  ],
};

for (const [id, operations] of Object.entries(expected)) {
  const capability = registry.capabilities[id];
  assert.ok(capability, id);
  assert.equal(capability.identity, `${id}@1`);
  assert.deepEqual(capability.operations, operations);
  assert.deepEqual(capability.requiredSemantics, operations);
  assert.equal(capability.fallback.owner, 'design-intelligence-hub');
  assert.ok(capability.fallback.instruction);
}

assert.doesNotMatch(JSON.stringify(registry.capabilities['design.knowledge-retrieval']), /source body|raw screenshot|credential value/i);
assert.doesNotMatch(JSON.stringify(registry.capabilities['design.direction-synthesis']), /select winner|promote authority|write production ui|learn preference/i);
assert.doesNotMatch(JSON.stringify(registry.capabilities['design.critique']), /aggregate aesthetic score|override critical veto|invent visual evidence/i);
assert.doesNotMatch(JSON.stringify(registry.capabilities['design.pairwise-preference'].operations), /persistent preference|global preference|project authority write/i);
assert.doesNotMatch(JSON.stringify(registry.capabilities['design.project-compilation'].operations), /install dependency|execute adapter|write production ui|promote authority|migrate stack/i);

process.stdout.write('design-hub host capability selftest: PASS\n');
