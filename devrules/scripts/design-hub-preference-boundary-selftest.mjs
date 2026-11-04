import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import { compilePreferenceObservation } from './devrules-lib/design-hub/preference-observation.mjs';
import { planPreferencePromotion } from './devrules-lib/design-hub/preference-resolution.mjs';
import { assertConfirmationBindings } from './devrules-lib/design-hub/preference-evidence.mjs';
import { preferenceFixture } from './design-hub-preference-fixtures.mjs';

const templateRoot = fileURLToPath(new URL('..', import.meta.url));
const f = await preferenceFixture();
try {
  const base = { templateRoot, request: f.promotionRequest, observations: [f.firstObservation, f.secondObservation], confirmations: [f.firstAttribution] };
  const argsFor = (observations, request = {}, extra = {}) => ({ ...base, ...extra, observations,
    request: { ...base.request, observationDigests: observations.map(designHubDigest).sort(), ...request } });
  const changedAuthority = `sha256:${'d'.repeat(64)}`;
  const laterObservation = structuredClone(f.secondObservation);
  laterObservation.context.authority.projectAuthorityDigest = changedAuthority;
  laterObservation.decisionProof.projectAuthorityDigest = changedAuthority;
  const laterConfirmation = { ...f.secondAttribution, projectAuthorityDigest: changedAuthority };
  laterObservation.attributionDigest = designHubDigest(laterConfirmation);
  const successive = [f.firstObservation, laterObservation];
  const successiveConfirmations = [f.firstAttribution, laterConfirmation];
  for (const observations of [successive, [...successive].reverse()]) {
    assert.doesNotThrow(() => assertConfirmationBindings(successiveConfirmations, observations, base.request));
  }
  const successiveRequest = { explicitConfirmationDigests: successiveConfirmations.map(designHubDigest).sort() };
  const successiveResult = await planPreferencePromotion(argsFor(successive, successiveRequest, { confirmations: successiveConfirmations }));
  assert.equal(successiveResult.observed.independentDecisionCount, 2);
  assert.equal(successiveResult.record.provenance.userConfirmed, true);
  assert.deepEqual(successiveResult, await planPreferencePromotion(argsFor([...successive].reverse(), successiveRequest, { confirmations: [...successiveConfirmations].reverse() })));
  for (const invalid of [
    { ...f.firstAttribution, projectAuthorityDigest: changedAuthority },
    { ...f.firstAttribution, projectRef: 'project-2222222222222222' },
    { ...f.firstAttribution, decisionReceiptDigest: `sha256:${'e'.repeat(64)}` },
  ]) {
    assert.throws(() => assertConfirmationBindings([invalid], successive, base.request), /confirmation-decision-binding/);
  }
  assert.throws(() => assertConfirmationBindings([{ ...f.firstAttribution, userRef: 'user-2222222222222222' }], successive, base.request), /confirmation-user-binding/);
  const observe = (attribution, context = f.context, proof = f.proof) => compilePreferenceObservation({ ...proof, context, attribution }).observation;
  const narrow = observe({ ...f.firstAttribution, attributionId: 'narrow-duplicate', scopeSuggestion: 'task' });
  for (const observations of [[f.firstObservation, narrow, f.secondObservation], [narrow, f.firstObservation, f.secondObservation]]) {
    await assert.rejects(planPreferencePromotion(argsFor(observations)), /promotion-exceeds-attribution-scope/);
  }
  const confirmations = [{ ...f.firstAttribution, attributionId: 'narrow-confirmation', scopeSuggestion: 'task' }];
  await assert.rejects(planPreferencePromotion(argsFor(base.observations,
    { explicitConfirmationDigests: confirmations.map(designHubDigest) }, { confirmations })), /promotion-exceeds-confirmation-scope/);
  const alternate = observe({ ...f.firstAttribution, attributionId: 'alternate-context' }, { ...f.context, platform: 'desktop' });
  const mixed = [f.firstObservation, alternate, f.secondObservation];
  const first = await planPreferencePromotion(argsFor(mixed));
  const second = await planPreferencePromotion(argsFor([...mixed].reverse()));
  assert.deepEqual(first, second, 'input order must not alter evidence, constraints or the receipt');
  assert.deepEqual(first.record.constraints.platforms, ['desktop', 'mobile']);
  assert.equal(first.observed.independentDecisionCount, 2);
  const otherDomain = observe({ ...f.firstAttribution, attributionId: 'other-domain' }, { ...f.context, productDomain: 'healthcare' });
  for (const observations of [[f.firstObservation, otherDomain, f.secondObservation], [otherDomain, f.firstObservation, f.secondObservation]]) {
    await assert.rejects(planPreferencePromotion(argsFor(observations)), /promotion-decision-context-conflict/);
  }

  const model = (proof, attribution) => observe({ ...attribution, actorType: 'model', explicitness: 'inferred' }, f.context, proof);
  const inferred = [model(f.proof, f.firstAttribution), model(f.secondProof, f.secondAttribution)];
  const neutral = observe({ ...f.firstAttribution, attributionId: 'neutral-user', likedMechanismKeys: [], equivalentMechanismKeys: [f.selectedMechanism.mechanismKey] });
  const modelOnly = await planPreferencePromotion(argsFor(inferred, { explicitConfirmationDigests: [] }, { confirmations: [] }));
  const plusNeutral = await planPreferencePromotion(argsFor([...inferred, neutral], { explicitConfirmationDigests: [] }, { confirmations: [] }));
  assert.deepEqual(plusNeutral.record, modelOnly.record, 'equivalence does not confirm a model-inferred preference');
  assert.equal(plusNeutral.record.provenance.userConfirmed, false);

  const duplicateConflict = observe({ ...f.conflictAttribution, attributionId: 'second-conflict-attribution' }, f.context, f.conflictProof);
  const conflictObservations = [f.firstObservation, f.secondObservation, f.conflictObservation, duplicateConflict];
  const conflictRequest = { conflictObservationDigests: [f.conflictObservation, duplicateConflict].map(designHubDigest).sort() };
  const conflict = await planPreferencePromotion(argsFor(conflictObservations, conflictRequest));
  assert.deepEqual(conflict, await planPreferencePromotion(argsFor([...conflictObservations].reverse(), conflictRequest)));
  assert.equal(conflict.status, 'contested'); assert.equal(conflict.observed.conflictDecisionCount, 1);
  assert.equal(conflict.record.conflictObservationDigests.length, 2);

  const { record } = await planPreferencePromotion(base);
  const early = { ...record, updatedAt: '2026-08-30T12:00:00Z', confidence: 0.71 };
  const later = { ...record, updatedAt: '2026-08-30T12:00:00.100Z', confidence: 0.72 };
  const withExisting = (existingRecords, asOf = '2026-08-31') => argsFor(base.observations,
    { asOf, existingRecordDigests: existingRecords.map(designHubDigest).sort() }, { existingRecords });
  const promoted = await planPreferencePromotion(withExisting([early, later]));
  assert.equal(promoted.record.supersedesRecordDigest, designHubDigest(later));
  assert.deepEqual(promoted, await planPreferencePromotion(withExisting([later, early])));
  const sameInstant = { ...later, updatedAt: '2026-08-30T12:00:00.000Z' };
  await assert.rejects(planPreferencePromotion(withExisting([early, sameInstant])), /promotion-existing-record-time-conflict/);
  const future = { ...record, updatedAt: '2026-08-31T12:00:00Z' };
  await assert.rejects(planPreferencePromotion(withExisting([future], '2026-08-30')), /promotion-updated-before-existing-record/);
} finally { await f.cleanup(); }
console.log('design preference evidence boundary selftest: PASS');
