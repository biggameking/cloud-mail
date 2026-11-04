import fs from 'node:fs/promises';
import path from 'node:path';

const REQUIRED_KPIS = Object.freeze([
  'activated_lifetime_buyers_per_1000_qualified_paywall_views',
  'd90_core_value_retention_lifetime',
  'd90_net_proceeds_per_activated_user',
]);

const PLACEHOLDER = /^(?:replace(?:-|_with|-with)|todo|tbd)/i;

function addFinding(findings, severity, code, pathLabel, message) {
  findings.push({ severity, code, path: pathLabel, message });
}

function isResolvedText(value) {
  return typeof value === 'string' && value.trim() !== '' && !PLACEHOLDER.test(value.trim());
}

function addCalendarMonths(date, count) {
  const result = new Date(date.getTime());
  const originalDay = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + count);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(originalDay, lastDay));
  return result;
}

function validateResolvedText(findings, value, pathLabel) {
  if (!isResolvedText(value)) {
    addFinding(findings, 'error', 'unresolved_required_value', pathLabel, `${pathLabel} must be replaced with a project-owned value.`);
  }
}

function validatePositivePrice(findings, actual, pathLabel) {
  if (!Number.isFinite(actual) || actual <= 0) {
    addFinding(findings, 'error', 'invalid_price', pathLabel, `${pathLabel} must be a positive project-recommended amount.`);
  }
}

function validateResolvedList(findings, value, pathLabel) {
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => !isResolvedText(item))) {
    addFinding(findings, 'error', 'missing_research_evidence', pathLabel, `${pathLabel} must contain at least one resolved item.`);
  }
}

function approvedPricesMatch(current, approved) {
  return ['usd', 'cny'].every((currency) => ['monthly', 'yearly', 'lifetime', 'launchLifetime']
    .every((field) => current?.[currency]?.[field] === approved?.[currency]?.[field]));
}

export function auditPricingPolicy(policy) {
  const findings = [];
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    return {
      schemaVersion: 1,
      status: 'blocked',
      findings: [{ severity: 'error', code: 'invalid_policy', path: '$', message: 'Policy must be a JSON object.' }],
    };
  }

  if (policy.schemaVersion !== 1) {
    addFinding(findings, 'error', 'unsupported_schema', 'schemaVersion', 'schemaVersion must be 1.');
  }
  validateResolvedText(findings, policy.catalogId, 'catalogId');

  const scope = policy.scope || {};
  if (scope.productArchetype !== 'pure-local') {
    addFinding(findings, 'error', 'ineligible_product_archetype', 'scope.productArchetype', 'This preset applies only to pure-local products.');
  }
  if (!['none', 'negligible'].includes(scope.recurringServiceCost)) {
    addFinding(findings, 'error', 'material_recurring_cost', 'scope.recurringServiceCost', 'Recurring service cost must be none or negligible.');
  }
  if (scope.paidValueRunsOnDevice !== true) {
    addFinding(findings, 'error', 'paid_value_not_local', 'scope.paidValueRunsOnDevice', 'Paid value must run on-device.');
  }

  const strategy = policy.strategy || {};
  if (strategy.primaryConversion !== 'lifetime') {
    addFinding(findings, 'error', 'lifetime_not_primary', 'strategy.primaryConversion', 'Lifetime must be the primary conversion target.');
  }
  if (strategy.yearlyRole !== 'genuine-anchor') {
    addFinding(findings, 'error', 'invalid_yearly_role', 'strategy.yearlyRole', 'Yearly must remain a genuine purchasable anchor.');
  }
  if (!['reach-98', 'value-128', 'custom'].includes(strategy.chinaProfile)) {
    addFinding(findings, 'error', 'invalid_china_profile', 'strategy.chinaProfile', 'China reference profile must be reach-98, value-128, or custom.');
  }

  const usd = policy.prices?.usd || {};
  for (const field of ['monthly', 'yearly', 'lifetime', 'launchLifetime']) {
    validatePositivePrice(findings, usd[field], `prices.usd.${field}`);
  }

  const cny = policy.prices?.cny || {};
  for (const field of ['monthly', 'yearly', 'lifetime', 'launchLifetime']) {
    validatePositivePrice(findings, cny[field], `prices.cny.${field}`);
  }
  for (const [currency, prices] of [['usd', usd], ['cny', cny]]) {
    if (Number.isFinite(prices.monthly) && Number.isFinite(prices.yearly) && prices.yearly >= prices.monthly * 12) {
      addFinding(findings, 'warning', 'yearly_anchor_has_no_discount', `prices.${currency}.yearly`, 'Yearly is not cheaper than twelve monthly payments; explain this unusual anchor before approval.');
    }
    if (Number.isFinite(prices.launchLifetime) && Number.isFinite(prices.lifetime) && prices.launchLifetime > prices.lifetime) {
      addFinding(findings, 'error', 'invalid_launch_price', `prices.${currency}.launchLifetime`, 'Launch lifetime price must not exceed the normal lifetime price.');
    }
    if (Number.isFinite(prices.lifetime) && Number.isFinite(prices.yearly) && prices.lifetime < prices.yearly) {
      addFinding(findings, 'warning', 'lifetime_below_yearly', `prices.${currency}.lifetime`, 'Normal lifetime is below yearly; retain only with an explicit product-specific rationale.');
    }
  }

  const decision = policy.pricingDecision || {};
  if (decision.objective !== 'maximize-paid-user-reach') {
    addFinding(findings, 'error', 'invalid_pricing_objective', 'pricingDecision.objective', 'Pure-local pricing must prioritize maximizing activated paid-user reach.');
  }
  if (!['down', 'same', 'up', 'mixed'].includes(decision.adjustmentFromReference)) {
    addFinding(findings, 'error', 'missing_adjustment_direction', 'pricingDecision.adjustmentFromReference', 'Record whether the proposal moves down, stays the same, moves up, or is mixed versus the reference preset.');
  }
  validateResolvedText(findings, decision.proposalSummary, 'pricingDecision.proposalSummary');
  validateResolvedText(findings, decision.recommendationRationale, 'pricingDecision.recommendationRationale');
  validateResolvedText(findings, decision.volumeFirstRationale, 'pricingDecision.volumeFirstRationale');
  validateResolvedText(findings, decision.whyNotLower, 'pricingDecision.whyNotLower');
  validateResolvedText(findings, decision.whyNotHigher, 'pricingDecision.whyNotHigher');

  const research = decision.competitorResearch || {};
  const researchDate = new Date(research.checkedAt);
  if (!Number.isFinite(researchDate.getTime())) {
    addFinding(findings, 'error', 'invalid_competitor_research_date', 'pricingDecision.competitorResearch.checkedAt', 'Competitor research needs a current ISO date or timestamp.');
  }
  validateResolvedText(findings, research.market, 'pricingDecision.competitorResearch.market');
  if (!['low', 'medium', 'high'].includes(research.substituteDensity)) {
    addFinding(findings, 'error', 'missing_substitute_density', 'pricingDecision.competitorResearch.substituteDensity', 'Classify substitute density as low, medium, or high.');
  }
  if (!Array.isArray(research.alternatives) || research.alternatives.length === 0) {
    addFinding(findings, 'error', 'missing_competitor_research', 'pricingDecision.competitorResearch.alternatives', 'Research at least one direct competitor, substitute, or documented no-direct-competitor case.');
  } else {
    research.alternatives.forEach((alternative, index) => {
      const base = `pricingDecision.competitorResearch.alternatives[${index}]`;
      for (const field of ['name', 'pricingSummary', 'featureComparison', 'sourceRef', 'observedAt']) {
        validateResolvedText(findings, alternative?.[field], `${base}.${field}`);
      }
      if (!Number.isFinite(new Date(alternative?.observedAt).getTime())) {
        addFinding(findings, 'error', 'invalid_competitor_observation_date', `${base}.observedAt`, 'Competitor evidence needs an ISO observation date or timestamp.');
      }
    });
  }

  const assessment = decision.productAssessment || {};
  validateResolvedList(findings, assessment.coreFunctions, 'pricingDecision.productAssessment.coreFunctions');
  validateResolvedText(findings, assessment.differentiation, 'pricingDecision.productAssessment.differentiation');
  validateResolvedText(findings, assessment.recurringCostEvidence, 'pricingDecision.productAssessment.recurringCostEvidence');
  if (!['low', 'medium', 'high'].includes(assessment.audiencePriceSensitivity)) {
    addFinding(findings, 'error', 'missing_price_sensitivity', 'pricingDecision.productAssessment.audiencePriceSensitivity', 'Classify audience price sensitivity as low, medium, or high.');
  }

  const approval = decision.userApproval || {};
  if (approval.status !== 'approved') {
    addFinding(findings, 'error', 'pricing_user_approval_required', 'pricingDecision.userApproval.status', 'The user must approve the concrete price proposal before provider configuration.');
  } else {
    validateResolvedText(findings, approval.decisionRef, 'pricingDecision.userApproval.decisionRef');
    const approvedAt = new Date(approval.approvedAt);
    if (!Number.isFinite(approvedAt.getTime())) {
      addFinding(findings, 'error', 'invalid_pricing_approval_date', 'pricingDecision.userApproval.approvedAt', 'Approved pricing needs an ISO approval date or timestamp.');
    } else if (Number.isFinite(researchDate.getTime()) && approvedAt < researchDate) {
      addFinding(findings, 'error', 'approval_predates_research', 'pricingDecision.userApproval.approvedAt', 'Price approval must occur after the recorded competitor research.');
    }
    if (!approvedPricesMatch(policy.prices, approval.approvedPrices)) {
      addFinding(findings, 'error', 'approved_price_mismatch', 'pricingDecision.userApproval.approvedPrices', 'Approved prices must exactly match the current proposed USD and CNY amounts.');
    }
  }

  const regionalPolicy = policy.regionalPolicy || {};
  if (regionalPolicy.baseMethod !== 'provider-equalization') {
    addFinding(findings, 'error', 'invalid_regional_base', 'regionalPolicy.baseMethod', 'Regional prices must start from provider equalization.');
  }
  if (regionalPolicy.manualOverridesNeedEvidence !== true || regionalPolicy.preservePlanRelationships !== true) {
    addFinding(findings, 'error', 'unsafe_regional_override', 'regionalPolicy', 'Manual regional overrides require evidence and must preserve plan relationships.');
  }

  const offer = policy.launchOffer || {};
  validateResolvedText(findings, offer.campaignId, 'launchOffer.campaignId');
  const startsAt = new Date(offer.startsAt);
  const endsAt = new Date(offer.endsAt);
  if (!Number.isFinite(startsAt.getTime())) {
    addFinding(findings, 'error', 'invalid_offer_start', 'launchOffer.startsAt', 'Offer start must be an ISO timestamp.');
  }
  if (!Number.isFinite(endsAt.getTime())) {
    addFinding(findings, 'error', 'invalid_offer_end', 'launchOffer.endsAt', 'Offer end must be an ISO timestamp.');
  }
  if (Number.isFinite(startsAt.getTime()) && Number.isFinite(endsAt.getTime())) {
    if (endsAt <= startsAt) {
      addFinding(findings, 'error', 'invalid_offer_window', 'launchOffer.endsAt', 'Offer end must be after its start.');
    } else if (endsAt > addCalendarMonths(startsAt, 3)) {
      addFinding(findings, 'error', 'offer_exceeds_three_months', 'launchOffer.endsAt', 'The launch lifetime offer must not exceed three calendar months.');
    }
  }
  if (offer.maxCalendarMonths !== 3) {
    addFinding(findings, 'error', 'invalid_offer_limit', 'launchOffer.maxCalendarMonths', 'maxCalendarMonths must be 3.');
  }
  if (offer.displayAbsoluteDeadline !== true) {
    addFinding(findings, 'error', 'deadline_not_displayed', 'launchOffer.displayAbsoluteDeadline', 'The paywall must display the absolute offer deadline.');
  }
  if (offer.evergreenCountdown !== false) {
    addFinding(findings, 'error', 'evergreen_countdown', 'launchOffer.evergreenCountdown', 'Evergreen or viewer-relative countdowns are not allowed.');
  }

  const paywall = policy.paywall || {};
  for (const field of [
    'highlightsLifetime',
    'defaultsToLifetime',
    'yearlyIsGenuineAndPurchasable',
    'callsLifetimeOneTimePurchase',
    'showsNormalAndOfferPrice',
    'showsYearlyTotalAndRenewal',
    'showsOfferEndDate',
    'showsRestoreAndManagePaths',
    'warnsLifetimeDoesNotCancelActiveSubscription',
  ]) {
    if (paywall[field] !== true) {
      addFinding(findings, 'error', 'missing_paywall_disclosure', `paywall.${field}`, `${field} must be true.`);
    }
  }

  validateResolvedText(findings, policy.entitlement?.stableId, 'entitlement.stableId');
  if (policy.entitlement?.lifetimeUnlocksCompleteLocalFeatureSet !== true) {
    addFinding(findings, 'error', 'incomplete_lifetime_entitlement', 'entitlement.lifetimeUnlocksCompleteLocalFeatureSet', 'Lifetime must unlock the complete promised local feature set.');
  }

  validateResolvedText(findings, policy.measurement?.activationEvent, 'measurement.activationEvent');
  validateResolvedText(findings, policy.measurement?.d90CoreValueEvent, 'measurement.d90CoreValueEvent');
  const configuredKpis = new Set(policy.measurement?.primaryKpis || []);
  for (const metric of REQUIRED_KPIS) {
    if (!configuredKpis.has(metric)) {
      addFinding(findings, 'error', 'missing_required_kpi', 'measurement.primaryKpis', `Missing required KPI: ${metric}.`);
    }
  }

  for (const provider of ['apple', 'stripe']) {
    const config = policy.providers?.[provider];
    if (!config?.enabled) continue;
    validateResolvedText(findings, config.accountRef, `providers.${provider}.accountRef`);
    if (config.readbackRequired !== true) {
      addFinding(findings, 'error', 'provider_readback_disabled', `providers.${provider}.readbackRequired`, 'Enabled providers require authoritative readback.');
    }
  }

  const errors = findings.filter((finding) => finding.severity === 'error');
  return {
    schemaVersion: 1,
    status: errors.length === 0 ? 'pass' : 'blocked',
    summary: { errors: errors.length, warnings: findings.length - errors.length },
    findings,
    derived: {
      usdNormalLifetimeToYearly: Number((usd.lifetime / usd.yearly).toFixed(2)),
      cnyNormalLifetimeToYearly: Number((cny.lifetime / cny.yearly).toFixed(2)),
      adjustmentFromReference: decision.adjustmentFromReference || null,
      userApprovalStatus: approval.status || 'missing',
      launchOfferEndsAt: Number.isFinite(endsAt.getTime()) ? endsAt.toISOString() : null,
    },
  };
}

function resolvePolicyPath(repo, requested) {
  if (!requested) throw new Error('commerce pricing audit requires --policy <path>');
  const target = path.resolve(repo, String(requested));
  const relative = path.relative(repo, target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('commerce pricing policy must stay inside --repo');
  }
  return target;
}

export async function runCommercePricingCommand(action, options = {}) {
  if (action !== 'audit') throw new Error(`unknown commerce pricing action: ${action}`);
  const repo = path.resolve(String(options.repo || process.cwd()));
  const policyPath = resolvePolicyPath(repo, options.policy);
  const policy = JSON.parse(await fs.readFile(policyPath, 'utf8'));
  return {
    command: 'commerce pricing audit',
    repo,
    policyPath: path.relative(repo, policyPath),
    ...auditPricingPolicy(policy),
  };
}

export function renderCommercePricingResult(result) {
  const lines = [
    `Commerce pricing audit: ${result.status.toUpperCase()}`,
    `Policy: ${result.policyPath}`,
    `Errors: ${result.summary?.errors || 0}; warnings: ${result.summary?.warnings || 0}`,
  ];
  for (const finding of result.findings || []) {
    lines.push(`- ${finding.severity.toUpperCase()} ${finding.code} ${finding.path}: ${finding.message}`);
  }
  return lines.join('\n');
}

export function commercePricingCommandFailed(result) {
  return result.status !== 'pass';
}
