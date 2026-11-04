import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DesignDirectionContractError,
  validateDesignDirectionContract,
} from './devrules-lib/design-hub/direction-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = [
  ['direction-synthesis-request', 'templates/design-hub/direction-synthesis-request.template.json'],
  ['direction-candidate-set', 'templates/design-hub/direction-candidate-set.template.json'],
  ['candidate-workspace-receipt', 'templates/design-hub/candidate-workspace-receipt.template.json'],
  ['direction-retry-plan', 'templates/design-hub/direction-retry-plan.template.json'],
];
const loaded = new Map();
for (const [kind, relative] of fixtures) {
  const value = JSON.parse(await fs.readFile(path.join(root, relative), 'utf8'));
  loaded.set(kind, value);
  assert.equal(validateDesignDirectionContract(kind, value).status, 'valid', kind);
}
const unknown = structuredClone(loaded.get('direction-synthesis-request'));
unknown.unreviewed = true;
assert.throws(
  () => validateDesignDirectionContract('direction-synthesis-request', unknown),
  (error) => error instanceof DesignDirectionContractError && error.code === 'unknown-field',
);
const count = structuredClone(loaded.get('direction-synthesis-request'));
count.candidateCount = 3;
assert.throws(() => validateDesignDirectionContract('direction-synthesis-request', count), /candidate-count-mismatch/);
const anti = structuredClone(loaded.get('direction-synthesis-request'));
anti.candidateSeeds[0].antiReferenceResponses.pop();
assert.throws(() => validateDesignDirectionContract('direction-synthesis-request', anti), /anti-reference-response-incomplete/);
const digest = structuredClone(loaded.get('direction-candidate-set'));
digest.candidates[0].thesis += ' changed';
assert.throws(() => validateDesignDirectionContract('direction-candidate-set', digest), /candidate-digest-mismatch/);
const pair = structuredClone(loaded.get('direction-candidate-set'));
pair.pairwiseDiversity[0].differentAxes = ['hierarchy', 'typography', 'palette'];
assert.throws(() => validateDesignDirectionContract('direction-candidate-set', pair), /macrostructure-diversity-required/);
const workspace = structuredClone(loaded.get('candidate-workspace-receipt'));
workspace.projectWriteCount = 1;
assert.throws(() => validateDesignDirectionContract('candidate-workspace-receipt', workspace), /project-write-boundary/);
console.log('design-hub direction contract selftest: PASS');
