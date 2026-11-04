#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditCommerceLocalizationBundle,
  runCommerceLocalizationCommand,
} from './devrules-lib/commerce-localization-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function validBundle() {
  return {
    schemaVersion: 1,
    catalogId: 'sample-ios-1.0.0-1-commerce-localizations',
    platform: 'app-store-connect',
    candidateId: 'sample-ios-1.0.0-1',
    policy: {
      coverage: 'all-release-locales',
      nativeReviewRequired: true,
      ownerApprovalRequired: true,
      dynamicPriceOrOfferCopyAllowed: false,
      sameLevelSubscriptionProductIds: ['sample.pro.monthly', 'sample.pro.yearly'],
    },
    fieldLimits: {
      productDisplayNameMinCharacters: 2,
      productDisplayNameMaxCharacters: 30,
      productDescriptionMaxCharacters: 45,
      subscriptionGroupProjectMaxCharacters: 30,
    },
    subscriptionGroup: { providerResourceId: '123', referenceName: 'Sample Pro' },
    products: [
      { key: 'monthly', productId: 'sample.pro.monthly', kind: 'auto-renewable-subscription', duration: 'one-month', entitlementId: 'pro', displayNameIncludesPurchaseCadence: true, targetGroupLevel: 1 },
      { key: 'yearly', productId: 'sample.pro.yearly', kind: 'auto-renewable-subscription', duration: 'one-year', entitlementId: 'pro', displayNameIncludesPurchaseCadence: true, targetGroupLevel: 1 },
      { key: 'lifetime', productId: 'sample.pro.lifetime', kind: 'non-consumable', duration: 'lifetime', entitlementId: 'pro', displayNameIncludesPurchaseCadence: true },
    ],
    releaseLocales: ['en-US', 'zh-Hans'],
    localizations: ['en-US', 'zh-Hans'].map((locale) => ({
      locale,
      nativeReview: 'approved',
      ownerApproval: 'approved',
      subscriptionGroup: { displayName: 'Sample Pro', appNameDisplayOption: 'use-app-name' },
      products: {
        monthly: { displayName: 'Sample Pro Monthly', description: 'All Pro features, billed monthly' },
        yearly: { displayName: 'Sample Pro Yearly', description: 'All Pro features, billed yearly' },
        lifetime: { displayName: 'Sample Pro Lifetime', description: 'All Pro features, one-time purchase' },
      },
      providerReadback: {
        subscriptionGroup: 'saved',
        monthly: 'saved',
        yearly: 'saved',
        lifetime: 'saved',
      },
    })),
    providerBaseline: { checkedAt: '2026-08-17', noWrite: true, evidenceRef: 'baseline' },
    providerMutation: { status: 'applied', authorizationRef: 'approval-1', appliedAt: '2026-08-17T01:00:00Z' },
    providerReadback: { status: 'passed', evidenceRef: 'readback-1', checkedAt: '2026-08-17T01:10:00Z' },
  };
}

assert.equal(auditCommerceLocalizationBundle(validBundle(), { stage: 'draft' }).status, 'pass');
assert.equal(auditCommerceLocalizationBundle(validBundle(), { stage: 'submission' }).status, 'pass');

const pending = validBundle();
pending.localizations.forEach((entry) => {
  entry.nativeReview = 'pending';
  entry.ownerApproval = 'pending';
  Object.keys(entry.providerReadback).forEach((key) => { entry.providerReadback[key] = 'missing'; });
});
pending.providerMutation = { status: 'not-authorized', authorizationRef: '', appliedAt: '' };
pending.providerReadback = { status: 'blocked', evidenceRef: '', checkedAt: '' };
assert.equal(auditCommerceLocalizationBundle(pending, { stage: 'draft' }).status, 'pass');
const pendingSubmission = auditCommerceLocalizationBundle(pending, { stage: 'submission' });
assert.equal(pendingSubmission.status, 'blocked');
assert.ok(pendingSubmission.findings.some((finding) => finding.code === 'approval_pending'));
assert.ok(pendingSubmission.findings.some((finding) => finding.code === 'provider_localization_missing'));
assert.ok(pendingSubmission.findings.some((finding) => finding.code === 'terminal_provider_readback_missing'));

const missingLocale = validBundle();
missingLocale.localizations.pop();
assert.ok(auditCommerceLocalizationBundle(missingLocale, { stage: 'draft' }).findings.some((finding) => finding.code === 'locale_coverage_mismatch'));

const longName = validBundle();
longName.localizations[0].products.monthly.displayName = 'x'.repeat(31);
assert.ok(auditCommerceLocalizationBundle(longName, { stage: 'draft' }).findings.some((finding) => finding.code === 'localized_text_limit'));

const longDescription = validBundle();
longDescription.localizations[0].products.monthly.description = 'x'.repeat(46);
assert.ok(auditCommerceLocalizationBundle(longDescription, { stage: 'draft' }).findings.some((finding) => finding.code === 'localized_text_limit'));

const markup = validBundle();
markup.localizations[0].products.monthly.displayName = '<b>Monthly</b>';
assert.ok(auditCommerceLocalizationBundle(markup, { stage: 'draft' }).findings.some((finding) => finding.code === 'localized_text_markup'));

const price = validBundle();
price.localizations[0].products.monthly.description = 'All Pro features for $2.99 monthly';
assert.ok(auditCommerceLocalizationBundle(price, { stage: 'draft' }).findings.some((finding) => finding.code === 'hardcoded_price_claim'));

const offer = validBundle();
offer.localizations[0].products.yearly.description = 'All Pro features with a free trial';
assert.ok(auditCommerceLocalizationBundle(offer, { stage: 'draft' }).findings.some((finding) => finding.code === 'hardcoded_offer_claim'));

const mismatchedLevel = validBundle();
mismatchedLevel.products[1].targetGroupLevel = 2;
assert.ok(auditCommerceLocalizationBundle(mismatchedLevel, { stage: 'draft' }).findings.some((finding) => finding.code === 'same_entitlement_level_mismatch'));

const oneTimeOnly = validBundle();
oneTimeOnly.products = [oneTimeOnly.products[2]];
oneTimeOnly.policy.sameLevelSubscriptionProductIds = [];
delete oneTimeOnly.subscriptionGroup;
oneTimeOnly.localizations.forEach((entry) => {
  delete entry.subscriptionGroup;
  entry.products = { lifetime: entry.products.lifetime };
  entry.providerReadback = { lifetime: 'saved' };
});
assert.equal(auditCommerceLocalizationBundle(oneTimeOnly, { stage: 'draft' }).status, 'pass');

const template = JSON.parse(await fs.readFile(
  path.join(root, 'templates/commerce/apple-commerce-localization.template.json'),
  'utf8',
));
assert.equal(template.policy.coverage, 'all-release-locales');
assert.equal(template.policy.dynamicPriceOrOfferCopyAllowed, false);
assert.equal(template.fieldLimits.productDisplayNameMaxCharacters, 30);
assert.equal(template.fieldLimits.productDescriptionMaxCharacters, 45);
assert.equal(template.providerMutation.status, 'not-authorized');

const [commerceIndex, appleWorkflow] = await Promise.all([
  fs.readFile(path.join(root, 'templates/commerce/README.md'), 'utf8'),
  fs.readFile(path.join(root, 'workflows/apple-app-store-launch.md'), 'utf8'),
]);
assert.match(commerceIndex, /apple-commerce-localization\.template\.json/);
assert.match(appleWorkflow, /commerce\s+localization audit/);

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-commerce-localization-'));
try {
  await fs.writeFile(path.join(tempRoot, 'bundle.json'), `${JSON.stringify(validBundle(), null, 2)}\n`);
  const result = await runCommerceLocalizationCommand('audit', {
    repo: tempRoot,
    bundle: 'bundle.json',
    stage: 'submission',
  });
  assert.equal(result.status, 'pass');
  await assert.rejects(
    () => runCommerceLocalizationCommand('audit', { repo: tempRoot, bundle: '../outside.json' }),
    /must stay inside/,
  );
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}

console.log('commerce localization self-test passed');
