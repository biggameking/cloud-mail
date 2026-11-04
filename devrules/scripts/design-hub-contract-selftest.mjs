import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DesignHubContractError,
  validateDesignHubContract,
} from './devrules-lib/design-hub/contract.mjs';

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

const contracts = [
  ['source-registry', 'design-hub/source-registry.json'],
  ['source-atlas', 'docs/design-hub/source-atlas.json'],
  ['storage-policy', 'design-hub/storage-policy.json'],
  ['design-brief', 'templates/design-hub/design-brief.template.json'],
  ['design-session', 'templates/design-hub/design-session.template.json'],
  ['candidate-plan', 'templates/design-hub/candidate-plan.template.json'],
  ['direction-card', 'templates/design-hub/direction-card.template.json'],
  ['critique-bundle', 'templates/design-hub/critique-bundle.template.json'],
  ['pairwise-preference', 'templates/design-hub/pairwise-preference.template.json'],
  ['design-decision-receipt', 'templates/design-hub/design-decision-receipt.template.json'],
  ['session-bundle-receipt', 'templates/design-hub/session-bundle-receipt.template.json'],
];

const loaded = new Map();
for (const [kind, relativePath] of contracts) {
  const value = await json(relativePath);
  loaded.set(kind, value);
  const result = validateDesignHubContract(kind, value);
  assert.equal(result.status, 'valid');
  assert.match(result.digest, /^sha256:[a-f0-9]{64}$/);
}
assert.equal(loaded.get('source-atlas').sources.length, 36);

const unknown = clone(loaded.get('design-brief'));
unknown.unreviewed = true;
rejected(() => validateDesignHubContract('design-brief', unknown), 'unknown-field');

for (const unsafeValue of [
  `Bearer ${'A'.repeat(24)}`,
  `ghp_${'A'.repeat(20)}`,
  ['-----BEGIN PRIVATE', 'KEY-----', 'unsafe', '-----END PRIVATE', 'KEY-----'].join(' '),
  `postgres${'ql'}://user:pass@example.invalid/database`,
  `/Users/${'example'}/private-file`,
  `SUPABASE_ACCESS_${'TOKEN'}=${'A'.repeat(24)}`,
]) {
  const unsafe = clone(loaded.get('design-brief'));
  unsafe.primaryTask = unsafeValue;
  rejected(() => validateDesignHubContract('design-brief', unsafe), 'unsafe-public-value');
}

const unsafeField = clone(loaded.get('direction-card'));
unsafeField.paletteLogic = { [`access_${'token'}`]: 'not-a-value' };
rejected(() => validateDesignHubContract('direction-card', unsafeField), 'sensitive-field');

const badAtlas = clone(loaded.get('source-atlas'));
badAtlas.sources[0].status = 'unreviewed';
rejected(() => validateDesignHubContract('source-atlas', badAtlas), 'enum-value');

const blockedAtlas = clone(loaded.get('source-atlas'));
const blocked = blockedAtlas.sources.find(({ status }) => status === 'blocked');
assert.ok(blocked);
blocked.integrationMode = 'optional-adapter';
rejected(() => validateDesignHubContract('source-atlas', blockedAtlas), 'blocked-source-ingestion');

const candidateLeak = clone(loaded.get('candidate-plan'));
candidateLeak.candidateCount = 1;
candidateLeak.candidates = ['candidate-a'];
rejected(() => validateDesignHubContract('candidate-plan', candidateLeak), 'candidate-count');

const pair = clone(loaded.get('pairwise-preference'));
pair.right = pair.left;
rejected(() => validateDesignHubContract('pairwise-preference', pair), 'pair-identical');

const critic = clone(loaded.get('critique-bundle'));
critic.critics[0].criticalVeto = true;
rejected(() => validateDesignHubContract('critique-bundle', critic), 'critical-veto-unbound');

process.stdout.write('design-hub contract selftest: PASS\n');
