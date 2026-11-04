import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { validateExternalSidecarCatalog, sealExternalSidecarCatalog,
  normalizeExternalSidecarSource } from '../../../scripts/devrules-lib/external-capability-sidecar-contract.mjs';

const file = fileURLToPath(new URL('../../external-capability-sidecars/catalog.json', import.meta.url));
const catalog = JSON.parse(await fs.readFile(file, 'utf8'));

test('Hermes is one immutable universal candidate, not an installed execution provider', () => {
  assert.equal(validateExternalSidecarCatalog(catalog), catalog);
  const matches = catalog.sidecars.filter(({ id }) => id === 'hermes-agent');
  assert.equal(matches.length, 1);
  const record = matches[0];
  assert.equal(record.state, 'candidate');
  assert.equal(record.distribution.mode, 'universal');
  assert.equal(record.distribution.synced, true);
  assert.equal(record.source.ref, '96ed0e71ea2d75d325cc05c3e6468d213de2408d');
  assert.deepEqual(record.source, normalizeExternalSidecarSource(record.source.canonical));
  assert.ok(Object.values(record.authority).every((value) => value === false));
  assert.equal(record.installationState, undefined);
  assert.equal(record.enabled, undefined);
  assert.ok(catalog.sidecars.some(({ id }) => id === 'img2threejs'));
});

test('candidate registration cannot smuggle authorization or mutable source identity', () => {
  for (const mutation of [
    (r) => { r.authority.executionAuthorized = true; },
    (r) => { r.source.ref = 'main'; },
    (r) => { r.source.identity = 'git:sha256:' + '0'.repeat(64); },
  ]) {
    const invalid = structuredClone(catalog);
    mutation(invalid.sidecars.find(({ id }) => id === 'hermes-agent'));
    assert.throws(() => validateExternalSidecarCatalog(sealExternalSidecarCatalog(invalid)));
  }
});
