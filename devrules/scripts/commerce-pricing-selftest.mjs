#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditPricingPolicy,
  runCommercePricingCommand,
} from './devrules-lib/commerce-pricing-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function validPolicy() {
  return {
    schemaVersion: 1,
    catalogId: 'local-utility-pro',
    scope: {
      productArchetype: 'pure-local',
      recurringServiceCost: 'negligible',
      paidValueRunsOnDevice: true,
    },
    strategy: {
      primaryConversion: 'lifetime',
      yearlyRole: 'genuine-anchor',
      monthlyRole: 'low-commitment-entry',
      chinaProfile: 'reach-98',
    },
    prices: {
      usd: { monthly: 2.99, yearly: 29.99, lifetime: 49.99, launchLifetime: 29.99 },
      cny: { monthly: 8.8, yearly: 68, lifetime: 98, launchLifetime: 68 },
    },
    pricingDecision: {
      objective: 'maximize-paid-user-reach',
      adjustmentFromReference: 'same',
      proposalSummary: 'Use the reference launch prices for this compact local utility.',
      recommendationRationale: 'Observed substitutes use similar one-time prices and this product has comparable local features.',
      volumeFirstRationale: 'The proposal keeps lifetime affordable for price-sensitive utility buyers.',
      whyNotLower: 'A lower price would not materially reduce the remaining purchase friction in the observed comparison set.',
      whyNotHigher: 'A higher price would reduce reach in a dense substitute market.',
      competitorResearch: {
        checkedAt: '2026-08-05',
        market: 'United States and mainland China',
        substituteDensity: 'high',
        alternatives: [{
          name: 'Comparable local utility',
          pricingSummary: 'Monthly, yearly, and one-time options observed.',
          featureComparison: 'Similar core export workflow with fewer local customization options.',
          sourceRef: 'project-evidence/competitor-review.md',
          observedAt: '2026-08-05',
        }],
      },
      productAssessment: {
        coreFunctions: ['local export', 'offline editing'],
        differentiation: 'Faster offline workflow and stronger local customization.',
        audiencePriceSensitivity: 'high',
        recurringCostEvidence: 'All paid processing and storage run locally without hosted services.',
      },
      userApproval: {
        status: 'approved',
        decisionRef: 'pricing-decision-2026-08-05',
        approvedAt: '2026-08-05T04:00:00Z',
        approvedPrices: {
          usd: { monthly: 2.99, yearly: 29.99, lifetime: 49.99, launchLifetime: 29.99 },
          cny: { monthly: 8.8, yearly: 68, lifetime: 98, launchLifetime: 68 },
        },
      },
    },
    regionalPolicy: {
      baseMethod: 'provider-equalization',
      manualOverridesNeedEvidence: true,
      preservePlanRelationships: true,
    },
    launchOffer: {
      campaignId: 'launch-2026',
      startsAt: '2026-09-01T00:00:00Z',
      endsAt: '2026-12-01T00:00:00Z',
      maxCalendarMonths: 3,
      displayAbsoluteDeadline: true,
      evergreenCountdown: false,
    },
    paywall: {
      highlightsLifetime: true,
      defaultsToLifetime: true,
      yearlyIsGenuineAndPurchasable: true,
      callsLifetimeOneTimePurchase: true,
      showsNormalAndOfferPrice: true,
      showsYearlyTotalAndRenewal: true,
      showsOfferEndDate: true,
      showsRestoreAndManagePaths: true,
      warnsLifetimeDoesNotCancelActiveSubscription: true,
    },
    entitlement: {
      stableId: 'pro',
      lifetimeUnlocksCompleteLocalFeatureSet: true,
    },
    measurement: {
      activationEvent: 'first-export-completed',
      d90CoreValueEvent: 'export-completed',
      primaryKpis: [
        'activated_lifetime_buyers_per_1000_qualified_paywall_views',
        'd90_core_value_retention_lifetime',
        'd90_net_proceeds_per_activated_user',
      ],
    },
    providers: {
      apple: { enabled: true, accountRef: 'apple-main', readbackRequired: true },
      stripe: { enabled: false, readbackRequired: true },
    },
  };
}

assert.equal(auditPricingPolicy(validPolicy()).status, 'pass');

const templatePolicy = JSON.parse(await fs.readFile(
  path.join(root, 'templates/commerce/pricing-policy.template.json'),
  'utf8',
));
assert.deepEqual(templatePolicy.referencePreset.prices.usd, {
  monthly: 2.99,
  yearly: 29.99,
  lifetime: 49.99,
  launchLifetime: 29.99,
});
assert.ok([98, 128].includes(templatePolicy.prices.cny.lifetime));
assert.equal(templatePolicy.referencePreset.purpose, 'starting-reference-not-a-mandatory-price');
assert.equal(templatePolicy.pricingDecision.userApproval.status, 'pending');
assert.equal(templatePolicy.launchOffer.maxCalendarMonths, 3);
assert.equal(templatePolicy.launchOffer.displayAbsoluteDeadline, true);

const [commerceIndex, appleWorkflow, webWorkflow, revenueCatQa] = await Promise.all([
  fs.readFile(path.join(root, 'templates/commerce/README.md'), 'utf8'),
  fs.readFile(path.join(root, 'workflows/apple-app-store-launch.md'), 'utf8'),
  fs.readFile(path.join(root, 'workflows/web-payment-integration.md'), 'utf8'),
  fs.readFile(path.join(root, 'templates/commerce/revenuecat-store-qa.md'), 'utf8'),
]);
assert.match(commerceIndex, /local-app-pricing-policy\.md/);
assert.match(commerceIndex, /stripe-catalog-operations\.md/);
assert.match(appleWorkflow, /commerce\s+pricing audit/);
assert.match(webWorkflow, /commerce\s+pricing audit/);
assert.match(revenueCatQa, /lifetime\s+is a non-consumable/);

const valueProfile = validPolicy();
valueProfile.strategy.chinaProfile = 'value-128';
valueProfile.prices.cny.lifetime = 128;
valueProfile.pricingDecision.userApproval.approvedPrices.cny.lifetime = 128;
assert.equal(auditPricingPolicy(valueProfile).status, 'pass');

const lowerProposal = validPolicy();
lowerProposal.strategy.chinaProfile = 'custom';
lowerProposal.pricingDecision.adjustmentFromReference = 'down';
lowerProposal.prices.usd = { monthly: 1.99, yearly: 17.99, lifetime: 39.99, launchLifetime: 17.99 };
lowerProposal.prices.cny = { monthly: 6, yearly: 38, lifetime: 78, launchLifetime: 38 };
lowerProposal.pricingDecision.userApproval.approvedPrices = structuredClone(lowerProposal.prices);
assert.equal(auditPricingPolicy(lowerProposal).status, 'pass');

const higherProposal = validPolicy();
higherProposal.strategy.chinaProfile = 'custom';
higherProposal.pricingDecision.adjustmentFromReference = 'up';
higherProposal.pricingDecision.recommendationRationale = 'Current competitor and workflow evidence supports a modest premium without abandoning the paid-reach objective.';
higherProposal.prices.usd = { monthly: 3.99, yearly: 34.99, lifetime: 59.99, launchLifetime: 34.99 };
higherProposal.prices.cny = { monthly: 12, yearly: 78, lifetime: 148, launchLifetime: 78 };
higherProposal.pricingDecision.userApproval.approvedPrices = structuredClone(higherProposal.prices);
assert.equal(auditPricingPolicy(higherProposal).status, 'pass');

const cloudProduct = validPolicy();
cloudProduct.scope.productArchetype = 'cloud';
assert.ok(auditPricingPolicy(cloudProduct).findings.some((item) => item.code === 'ineligible_product_archetype'));

const longOffer = validPolicy();
longOffer.launchOffer.endsAt = '2026-12-02T00:00:00Z';
assert.ok(auditPricingPolicy(longOffer).findings.some((item) => item.code === 'offer_exceeds_three_months'));

const hiddenDeadline = validPolicy();
hiddenDeadline.paywall.showsOfferEndDate = false;
assert.ok(auditPricingPolicy(hiddenDeadline).findings.some((item) => item.code === 'missing_paywall_disclosure'));

const missingResearch = validPolicy();
missingResearch.pricingDecision.competitorResearch.alternatives = [];
assert.ok(auditPricingPolicy(missingResearch).findings.some((item) => item.code === 'missing_competitor_research'));

const pendingApproval = validPolicy();
pendingApproval.pricingDecision.userApproval.status = 'pending';
assert.ok(auditPricingPolicy(pendingApproval).findings.some((item) => item.code === 'pricing_user_approval_required'));

const changedAfterApproval = validPolicy();
changedAfterApproval.prices.usd.lifetime = 59.99;
assert.ok(auditPricingPolicy(changedAfterApproval).findings.some((item) => item.code === 'approved_price_mismatch'));

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pricing-'));
try {
  await fs.writeFile(path.join(tempRoot, 'policy.json'), `${JSON.stringify(validPolicy(), null, 2)}\n`);
  const result = await runCommercePricingCommand('audit', { repo: tempRoot, policy: 'policy.json' });
  assert.equal(result.status, 'pass');
  await assert.rejects(
    () => runCommercePricingCommand('audit', { repo: tempRoot, policy: '../outside.json' }),
    /must stay inside/,
  );
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}

console.log('commerce pricing self-test passed');
