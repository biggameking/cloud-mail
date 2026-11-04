import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DesignReviewContractError,
  validateDesignReviewContract,
} from './devrules-lib/design-hub/critique-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = async (relative) => JSON.parse(
  await fs.readFile(path.join(root, ...relative.split('/')), 'utf8'),
);
const fixtures = [
  ['critic-registry', 'design-hub/critic-registry.json'],
  ['candidate-evidence-bundle', 'templates/design-hub/candidate-evidence-bundle.template.json'],
  ['candidate-evidence-verification', 'templates/design-hub/candidate-evidence-verification.template.json'],
  ['critique-request', 'templates/design-hub/critique-request.template.json'],
  ['critic-observation-set', 'templates/design-hub/critic-observation-set.template.json'],
  ['evidence-bound-critique-bundle', 'templates/design-hub/evidence-bound-critique-bundle.template.json'],
  ['pairwise-comparison-request', 'templates/design-hub/pairwise-comparison-request.template.json'],
  ['blind-pairwise-board', 'templates/design-hub/blind-pairwise-board.template.json'],
  ['pairwise-decision-input', 'templates/design-hub/pairwise-decision-input.template.json'],
  ['pairwise-decision-receipt', 'templates/design-hub/pairwise-decision-receipt.template.json'],
  ['repair-cycle-plan', 'templates/design-hub/repair-cycle-plan.template.json'],
  ['review-workspace-receipt', 'templates/design-hub/review-workspace-receipt.template.json'],
];
const values = new Map();
for (const [kind, relative] of fixtures) {
  const value = await read(relative);
  values.set(kind, value);
  assert.equal(validateDesignReviewContract(kind, value).status, 'valid', kind);
}
function rejected(callback, code) {
  assert.throws(
    callback,
    (error) => error instanceof DesignReviewContractError && error.code === code,
  );
}

const unknown = structuredClone(values.get('critique-request'));
unknown.totalAestheticScore = 92;
rejected(() => validateDesignReviewContract('critique-request', unknown), 'unknown-field');

const score = structuredClone(values.get('critique-request'));
score.policies.scalarScore = 'weighted-average';
rejected(() => validateDesignReviewContract('critique-request', score), 'scalar-score-policy');

const selfReview = structuredClone(values.get('critique-request'));
selfReview.evaluatorSeparation.criticActorIds = [
  selfReview.evaluatorSeparation.generatorActorId,
];
rejected(
  () => validateDesignReviewContract('critique-request', selfReview),
  'generator-sole-evaluator',
);

const staleRepair = structuredClone(values.get('critique-request'));
staleRepair.repairContext = {
  status: 'repair-iteration',
  previousEvidenceBundleDigest: staleRepair.evidenceBundleDigest,
  repairPlanDigest: `sha256:${'a'.repeat(64)}`,
};
rejected(
  () => validateDesignReviewContract('critique-request', staleRepair),
  'fresh-evidence-required',
);

const evidence = structuredClone(values.get('critic-observation-set'));
evidence.observations[0].findings[0].evidenceRefs = [];
rejected(
  () => validateDesignReviewContract('critic-observation-set', evidence),
  'observed-finding-evidence-required',
);

const unobservedVeto = structuredClone(values.get('critic-observation-set'));
const unobservedFinding = unobservedVeto.observations[0].findings[0];
unobservedFinding.status = 'not-observed';
unobservedFinding.evidenceRefs = [];
unobservedFinding.polarity = 'concern';
unobservedFinding.severity = 'critical';
unobservedFinding.finding = '';
unobservedFinding.repairHypothesis = '';
unobservedFinding.vetoClass = 'accessibility-blocker';
rejected(
  () => validateDesignReviewContract('critic-observation-set', unobservedVeto),
  'veto-finding-invalid',
);

const duplicateFinding = structuredClone(values.get('critic-observation-set'));
duplicateFinding.observations.push({...structuredClone(duplicateFinding.observations[0]), candidateId:'candidate-b'});
duplicateFinding.observations[1].findings[0].id =
  duplicateFinding.observations[0].findings[0].id;
rejected(
  () => validateDesignReviewContract('critic-observation-set', duplicateFinding),
  'finding-id-global-duplicate',
);

const verification = structuredClone(values.get('candidate-evidence-verification'));
verification.records[0].format = 'json-verified';
rejected(
  () => validateDesignReviewContract('candidate-evidence-verification', verification),
  'screenshot-verification-format',
);

const veto = structuredClone(values.get('evidence-bound-critique-bundle'));
veto.criticalVetoes = [{
  id: 'veto-template',
  candidateId: 'candidate-a',
  class: 'accessibility-blocker',
  role: 'accessibility',
  findingId: 'accessibility-template',
  evidenceRefs: ['candidate-a-default-390'],
  reason: 'The primary action cannot be reached by keyboard users.',
  overrideAllowed: true,
}];
rejected(
  () => validateDesignReviewContract('evidence-bound-critique-bundle', veto),
  'critical-veto-override',
);

const callerOrder = structuredClone(values.get('pairwise-comparison-request'));
callerOrder.randomizationNonce = 'caller-controlled';
rejected(
  () => validateDesignReviewContract('pairwise-comparison-request', callerOrder),
  'unknown-field',
);

const inconsistentDecision = structuredClone(values.get('pairwise-decision-receipt'));
inconsistentDecision.choice = 'A';
inconsistentDecision.outcome = 'candidate';
inconsistentDecision.selectedCandidateId = 'candidate-b';
rejected(
  () => validateDesignReviewContract('pairwise-decision-receipt', inconsistentDecision),
  'decision-outcome-mismatch',
);

const persistent = structuredClone(values.get('pairwise-decision-receipt'));
persistent.preferencePersistence = 'persist';
rejected(
  () => validateDesignReviewContract('pairwise-decision-receipt', persistent),
  'preference-persistence-policy',
);

const workspaceState = structuredClone(values.get('review-workspace-receipt'));
workspaceState.writeMode = 'create-only';
rejected(
  () => validateDesignReviewContract('review-workspace-receipt', workspaceState),
  'workspace-write-state',
);

console.log('design-hub critique contract selftest: PASS');
