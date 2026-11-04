import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DESIGN_INTENT_DEFERRED_CAPABILITIES,
  DESIGN_INTENT_IMPLEMENTED_CAPABILITIES,
  DesignHubContractError,
  validateDesignIntentContract,
} from './devrules-lib/design-hub/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function json(relativePath) {
  return JSON.parse(await fs.readFile(path.join(root, ...relativePath.split('/')), 'utf8'));
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function rejected(callback, code) {
  assert.throws(callback, (error) => error instanceof DesignHubContractError && error.code === code);
}

const templates = [
  ['preference-context', 'templates/design-hub/preference-context.template.json'],
  ['surface-graph', 'templates/design-hub/surface-graph.template.json'],
  ['content-state-fixtures', 'templates/design-hub/content-state-fixtures.template.json'],
  ['unresolved-decision-ledger', 'templates/design-hub/unresolved-decision-ledger.template.json'],
  ['design-intent', 'templates/design-hub/design-intent.template.json'],
];

const loaded = new Map();
for (const [kind, relativePath] of templates) {
  const value = await json(relativePath);
  loaded.set(kind, value);
  const result = validateDesignIntentContract(kind, value);
  assert.equal(result.status, 'valid');
  assert.match(result.digest, /^sha256:[a-f0-9]{64}$/);
}

assert.deepEqual(
  [...loaded.get('design-intent').implementedCapabilities].sort(),
  [...DESIGN_INTENT_IMPLEMENTED_CAPABILITIES].sort(),
);
assert.deepEqual(
  [...loaded.get('design-intent').deferredCapabilities].sort(),
  [...DESIGN_INTENT_DEFERRED_CAPABILITIES].sort(),
);

const unknown = clone(loaded.get('design-intent'));
unknown.unreviewed = true;
rejected(() => validateDesignIntentContract('design-intent', unknown), 'unknown-field');

const unsafeWrite = clone(loaded.get('design-intent'));
unsafeWrite.outputPolicy.writes = 'apply';
rejected(() => validateDesignIntentContract('design-intent', unsafeWrite), 'intent-write-boundary');

const unsafePromotion = clone(loaded.get('design-intent'));
unsafePromotion.outputPolicy.projectAuthorityPromotion = 'allowed';
rejected(() => validateDesignIntentContract('design-intent', unsafePromotion), 'intent-authority-promotion');

const unsafeCandidate = clone(loaded.get('design-intent'));
unsafeCandidate.outputPolicy.candidateGeneration = 'allowed';
rejected(() => validateDesignIntentContract('design-intent', unsafeCandidate), 'intent-candidate-generation');

const exactOwner = clone(loaded.get('design-intent'));
exactOwner.mode = 'exact-reproduction';
exactOwner.surfaceGraph.mode = 'exact-reproduction';
exactOwner.directionPolicy.executionOwner = 'design-direction-exploration';
rejected(() => validateDesignIntentContract('design-intent', exactOwner), 'exact-reproduction-owner');

const badPreference = clone(loaded.get('preference-context'));
badPreference.status = 'provided';
badPreference.source = 'none';
rejected(() => validateDesignIntentContract('preference-context', badPreference), 'preference-context-state');

const badLedger = clone(loaded.get('unresolved-decision-ledger'));
badLedger.status = 'open';
rejected(() => validateDesignIntentContract('unresolved-decision-ledger', badLedger), 'decision-ledger-status');

const secret = clone(loaded.get('design-intent'));
secret.productIntent.primaryTask = `Bearer ${'A'.repeat(24)}`;
rejected(() => validateDesignIntentContract('design-intent', secret), 'unsafe-public-value');

process.stdout.write('design-hub intent contract selftest: PASS\n');
