#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  createPrivateCatalogEntry, createPrivateKnowledgeCatalog,
  validatePrivateCatalogEntry, validatePrivateKnowledgeCatalog,
} from './private-catalog.mjs';

const entry = createPrivateCatalogEntry({
  entryId: 'private-entry:boundary-fixture', title: 'Boundary fixture',
  classification: 'confidential', sourceSetId: 'source-set:fixture',
  sourceDigests: [`sha256:${'a'.repeat(64)}`],
  sourcePolicies: [{ sourceId: 'source:fixture', rightsClass: 'third-party-copyrighted', confidentialityClass: 'internal', egressPolicy: 'local-only' }],
  formationOutcome: 'REFERENCE_PACKAGE', state: 'private-only',
  contentLocator: 'private-vault:fixture', evidenceRefs: ['review:fixture'],
});
const catalog = createPrivateKnowledgeCatalog({ observedAt: '2026-09-20T10:00:00Z', entries: [entry] });
assert.deepEqual(validatePrivateCatalogEntry(entry), []);
assert.deepEqual(validatePrivateKnowledgeCatalog(catalog), []);
let rejected = 0;
function invalid(value, validate, field) {
  const before = JSON.stringify(value);
  const issues = validate(value);
  assert.ok(Array.isArray(issues) && issues.some((issue) => issue.includes(field)), `missing ${field} diagnostic`);
  assert.equal(JSON.stringify(value), before, 'validation must preserve caller input');
  rejected += 1;
}
for (const value of [null, false, 1, '', [], {}]) {
  const changed = structuredClone(entry);
  changed.state = 'eligible-for-promotion-review';
  changed.generalizationReview = value;
  invalid(changed, validatePrivateCatalogEntry, 'generalizationReview');
}
for (const state of ['not-reviewed', 'pass']) {
  for (const value of [null, false, 1, {}, { toString: null }]) {
    const changed = structuredClone(entry);
    changed.generalizationReview.state = state;
    changed.generalizationReview.evidenceRefs = value;
    invalid(changed, validatePrivateCatalogEntry, 'evidenceRefs');
  }
}
for (const field of ['entryId', 'sourceSetId', 'knowledgeIrId', 'candidateId', 'candidateBundleId', 'evaluationId', 'contentLocator']) {
  invalid({ ...structuredClone(entry), [field]: { toString: null } }, validatePrivateCatalogEntry, field);
}
for (const mutate of [
  (value) => { value.sourcePolicies[0].sourceId = { toString: null }; },
  (value) => { value.generalizationReview.reviewedBy = { toString: null }; },
  (value) => { value.evidenceRefs = [{ toString: null }]; },
]) {
  const changed = structuredClone(entry); mutate(changed);
  invalid(changed, validatePrivateCatalogEntry, 'privateEntry');
}
for (const value of [null, false, 1, '', [], {}, { entryId: null }, { entryId: { toString: null } }]) {
  invalid({ ...structuredClone(catalog), entries: [entry, value] }, validatePrivateKnowledgeCatalog, 'entries[1]');
}
invalid({ ...catalog, catalogId: { toString: null } }, validatePrivateKnowledgeCatalog, 'catalogId');
invalid({ ...catalog, entries: [entry, entry] }, validatePrivateKnowledgeCatalog, 'duplicated');
console.log(`private catalog boundary selftest: PASS (${rejected} malformed records rejected without coercion crashes)`);
