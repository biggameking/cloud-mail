import fs from 'node:fs/promises';
import path from 'node:path';

const PRODUCT_NAME_MIN = 2;
const PRODUCT_NAME_MAX = 30;
const PRODUCT_DESCRIPTION_MAX = 45;
const GROUP_NAME_PROJECT_MAX = 30;
const PLACEHOLDER = /^(?:replace(?:-|_with|-with)|todo|tbd)/i;
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f]/u;
const MARKUP = /[<>]/u;
const PRICE_CLAIM = /[$€£¥₹₩]|\b(?:usd|cny|rmb|eur|jpy|krw|gbp)\b/iu;
const OFFER_CLAIM = /(?:free\s+trial|introductory|discount|免费|免費|试用|試用|优惠|優惠|折扣|無料|トライアル|割引|무료|체험|할인|prueba\s+gratis|descuento|oferta|essai\s+gratuit|réduction|offre|prova\s+gratuita|sconto|offerta)/iu;
const PRODUCT_KINDS = new Set(['auto-renewable-subscription', 'non-consumable']);
const REVIEW_STATES = new Set(['pending', 'approved']);
const PROVIDER_STATES = new Set([
  'missing',
  'saved',
  'prepare_for_submission',
  'waiting_for_review',
  'in_review',
  'approved',
  'rejected',
]);
const SUBMISSION_PROVIDER_STATES = new Set([
  'saved',
  'prepare_for_submission',
  'waiting_for_review',
  'in_review',
  'approved',
]);

function addFinding(findings, severity, code, pathLabel, message) {
  findings.push({ severity, code, path: pathLabel, message });
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isResolvedText(value) {
  return typeof value === 'string' && value.trim() !== '' && !PLACEHOLDER.test(value.trim());
}

function uniqueStrings(values) {
  return Array.isArray(values)
    && values.length > 0
    && values.every((value) => isResolvedText(value))
    && new Set(values).size === values.length;
}

function sameSet(left, right) {
  return left.length === right.length && left.every((value) => right.includes(value));
}

function validateDisplayText(findings, value, pathLabel, { min = 1, max }) {
  if (!isResolvedText(value)) {
    addFinding(findings, 'error', 'missing_localized_text', pathLabel, `${pathLabel} must contain resolved localized text.`);
    return;
  }
  if (value !== value.trim()) {
    addFinding(findings, 'error', 'localized_text_whitespace', pathLabel, `${pathLabel} must not contain leading or trailing whitespace.`);
  }
  if (value.length < min || value.length > max) {
    addFinding(findings, 'error', 'localized_text_limit', pathLabel, `${pathLabel} must contain ${min}-${max} characters; found ${value.length}.`);
  }
  if (CONTROL_CHARACTER.test(value)) {
    addFinding(findings, 'error', 'localized_text_control_character', pathLabel, `${pathLabel} must not contain control characters.`);
  }
  if (MARKUP.test(value)) {
    addFinding(findings, 'error', 'localized_text_markup', pathLabel, `${pathLabel} must not contain markup.`);
  }
}

function validateApproval(findings, value, pathLabel, stage) {
  if (!REVIEW_STATES.has(value)) {
    addFinding(findings, 'error', 'invalid_approval_state', pathLabel, `${pathLabel} must be pending or approved.`);
  } else if (stage === 'submission' && value !== 'approved') {
    addFinding(findings, 'blocker', 'approval_pending', pathLabel, `${pathLabel} must be approved before provider assembly or submission.`);
  }
}

function validateProviderState(findings, value, pathLabel, stage) {
  if (!PROVIDER_STATES.has(value)) {
    addFinding(findings, 'error', 'invalid_provider_state', pathLabel, `${pathLabel} uses an unsupported provider state.`);
  } else if (stage === 'submission' && !SUBMISSION_PROVIDER_STATES.has(value)) {
    addFinding(findings, 'blocker', 'provider_localization_missing', pathLabel, `${pathLabel} must be saved and read back before submission.`);
  }
}

function validateNoVolatileCommerceClaim(findings, value, pathLabel, allowed) {
  if (allowed || typeof value !== 'string') return;
  if (PRICE_CLAIM.test(value)) {
    addFinding(findings, 'error', 'hardcoded_price_claim', pathLabel, `${pathLabel} must not hard-code a price or currency; App Store storefront data is authoritative.`);
  }
  if (OFFER_CLAIM.test(value)) {
    addFinding(findings, 'error', 'hardcoded_offer_claim', pathLabel, `${pathLabel} must not hard-code a trial, discount, or introductory offer.`);
  }
}

function validateExactDeclaredLimits(findings, limits) {
  const expected = {
    productDisplayNameMinCharacters: PRODUCT_NAME_MIN,
    productDisplayNameMaxCharacters: PRODUCT_NAME_MAX,
    productDescriptionMaxCharacters: PRODUCT_DESCRIPTION_MAX,
    subscriptionGroupProjectMaxCharacters: GROUP_NAME_PROJECT_MAX,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (limits?.[key] !== value) {
      addFinding(findings, 'error', 'field_limit_mismatch', `fieldLimits.${key}`, `fieldLimits.${key} must be ${value}.`);
    }
  }
}

export function auditCommerceLocalizationBundle(bundle, { stage = 'submission' } = {}) {
  const findings = [];
  if (!['draft', 'submission'].includes(stage)) {
    return {
      schemaVersion: 1,
      stage,
      status: 'blocked',
      findings: [{ severity: 'error', code: 'invalid_stage', path: 'stage', message: 'stage must be draft or submission.' }],
      summary: { errors: 1, blockers: 0, warnings: 0 },
    };
  }
  if (!isObject(bundle)) {
    return {
      schemaVersion: 1,
      stage,
      status: 'blocked',
      findings: [{ severity: 'error', code: 'invalid_bundle', path: '$', message: 'Commerce localization bundle must be a JSON object.' }],
      summary: { errors: 1, blockers: 0, warnings: 0 },
    };
  }

  if (bundle.schemaVersion !== 1) {
    addFinding(findings, 'error', 'unsupported_schema', 'schemaVersion', 'schemaVersion must be 1.');
  }
  if (!isResolvedText(bundle.catalogId)) {
    addFinding(findings, 'error', 'missing_catalog_id', 'catalogId', 'catalogId must be a resolved project-owned identifier.');
  }
  if (bundle.platform !== 'app-store-connect') {
    addFinding(findings, 'error', 'invalid_platform', 'platform', 'platform must be app-store-connect.');
  }
  if (!isResolvedText(bundle.candidateId)) {
    addFinding(findings, 'error', 'missing_candidate_id', 'candidateId', 'candidateId must bind the draft to a release candidate.');
  }

  const releaseLocales = bundle.releaseLocales || [];
  if (!uniqueStrings(releaseLocales)) {
    addFinding(findings, 'error', 'invalid_release_locales', 'releaseLocales', 'releaseLocales must be a non-empty list of unique resolved locale identifiers.');
  }
  if (bundle.policy?.coverage !== 'all-release-locales') {
    addFinding(findings, 'error', 'invalid_coverage_policy', 'policy.coverage', 'coverage must be all-release-locales for this bundle type.');
  }
  if (bundle.policy?.nativeReviewRequired !== true || bundle.policy?.ownerApprovalRequired !== true) {
    addFinding(findings, 'error', 'approval_gate_disabled', 'policy', 'Native review and owner approval must both remain required.');
  }
  if (bundle.policy?.dynamicPriceOrOfferCopyAllowed !== false) {
    addFinding(findings, 'error', 'volatile_copy_enabled', 'policy.dynamicPriceOrOfferCopyAllowed', 'Dynamic price and offer copy must remain provider-owned, not localization text.');
  }
  validateExactDeclaredLimits(findings, bundle.fieldLimits);

  const products = Array.isArray(bundle.products) ? bundle.products : [];
  const hasSubscription = products.some((product) => product?.kind === 'auto-renewable-subscription');
  if (hasSubscription && (!isObject(bundle.subscriptionGroup) || !isResolvedText(bundle.subscriptionGroup.referenceName))) {
    addFinding(findings, 'error', 'missing_subscription_group', 'subscriptionGroup.referenceName', 'A resolved subscription group reference name is required.');
  }

  if (products.length === 0) {
    addFinding(findings, 'error', 'missing_products', 'products', 'At least one commerce product is required.');
  }
  const productKeys = products.map((product) => product?.key);
  const productIds = products.map((product) => product?.productId);
  if (!uniqueStrings(productKeys)) {
    addFinding(findings, 'error', 'invalid_product_keys', 'products', 'Every product needs a unique resolved key.');
  }
  if (!uniqueStrings(productIds)) {
    addFinding(findings, 'error', 'invalid_product_ids', 'products', 'Every product needs a unique resolved productId.');
  }
  products.forEach((product, index) => {
    const base = `products[${index}]`;
    if (!PRODUCT_KINDS.has(product?.kind)) {
      addFinding(findings, 'error', 'invalid_product_kind', `${base}.kind`, `${base}.kind must be auto-renewable-subscription or non-consumable.`);
    }
    if (!isResolvedText(product?.entitlementId)) {
      addFinding(findings, 'error', 'missing_entitlement_id', `${base}.entitlementId`, `${base}.entitlementId must be resolved.`);
    }
    if (product?.displayNameIncludesPurchaseCadence !== true) {
      addFinding(findings, 'error', 'purchase_cadence_policy_missing', `${base}.displayNameIncludesPurchaseCadence`, `${base} must require every localized display name to distinguish its billing duration or one-time purchase cadence.`);
    }
    if (product?.kind === 'auto-renewable-subscription') {
      if (!Number.isInteger(product.targetGroupLevel) || product.targetGroupLevel < 1) {
        addFinding(findings, 'error', 'invalid_group_level', `${base}.targetGroupLevel`, `${base}.targetGroupLevel must be a positive integer.`);
      }
      if (!isResolvedText(product.duration)) {
        addFinding(findings, 'error', 'missing_subscription_duration', `${base}.duration`, `${base}.duration must be resolved.`);
      }
    }
  });

  const sameLevelIds = bundle.policy?.sameLevelSubscriptionProductIds;
  if (!Array.isArray(sameLevelIds)
    || sameLevelIds.some((value) => !isResolvedText(value))
    || new Set(sameLevelIds).size !== sameLevelIds.length
    || sameLevelIds.length === 1) {
    addFinding(findings, 'error', 'invalid_same_level_set', 'policy.sameLevelSubscriptionProductIds', 'Declare either no same-level set or at least two unique subscription product IDs that grant the same entitlement.');
  } else if (sameLevelIds.length > 0) {
    const sameLevelProducts = products.filter((product) => sameLevelIds.includes(product.productId));
    if (sameLevelProducts.length !== sameLevelIds.length || sameLevelProducts.some((product) => product.kind !== 'auto-renewable-subscription')) {
      addFinding(findings, 'error', 'same_level_product_missing', 'policy.sameLevelSubscriptionProductIds', 'Every same-level product ID must reference an auto-renewable subscription in products.');
    } else if (new Set(sameLevelProducts.map((product) => product.targetGroupLevel)).size !== 1) {
      addFinding(findings, 'error', 'same_entitlement_level_mismatch', 'products', 'Subscriptions that grant the same entitlement must use the same targetGroupLevel.');
    }
  }

  const localizations = Array.isArray(bundle.localizations) ? bundle.localizations : [];
  const localizationLocales = localizations.map((localization) => localization?.locale);
  if (!uniqueStrings(localizationLocales) || !sameSet(releaseLocales, localizationLocales)) {
    addFinding(findings, 'error', 'locale_coverage_mismatch', 'localizations', 'Localizations must cover every release locale exactly once with no extras.');
  }

  const allowVolatileCopy = bundle.policy?.dynamicPriceOrOfferCopyAllowed === true;
  localizations.forEach((localization, index) => {
    const base = `localizations[${index}]`;
    validateApproval(findings, localization?.nativeReview, `${base}.nativeReview`, stage);
    validateApproval(findings, localization?.ownerApproval, `${base}.ownerApproval`, stage);

    if (hasSubscription) {
      const groupName = localization?.subscriptionGroup?.displayName;
      validateDisplayText(findings, groupName, `${base}.subscriptionGroup.displayName`, {
        min: PRODUCT_NAME_MIN,
        max: GROUP_NAME_PROJECT_MAX,
      });
      if (localization?.subscriptionGroup?.appNameDisplayOption !== 'use-app-name') {
        addFinding(findings, 'error', 'invalid_app_name_display_option', `${base}.subscriptionGroup.appNameDisplayOption`, 'appNameDisplayOption must be use-app-name unless a separately approved custom-app-name policy is added.');
      }
    }

    if (!isObject(localization?.products)) {
      addFinding(findings, 'error', 'missing_localized_products', `${base}.products`, `${base}.products must contain every declared product key.`);
    } else {
      const localizedKeys = Object.keys(localization.products);
      if (!sameSet(productKeys, localizedKeys)) {
        addFinding(findings, 'error', 'localized_product_coverage_mismatch', `${base}.products`, `${base}.products must cover every declared product exactly once.`);
      }
      for (const productKey of productKeys) {
        const localized = localization.products[productKey];
        const productBase = `${base}.products.${productKey}`;
        validateDisplayText(findings, localized?.displayName, `${productBase}.displayName`, {
          min: PRODUCT_NAME_MIN,
          max: PRODUCT_NAME_MAX,
        });
        validateDisplayText(findings, localized?.description, `${productBase}.description`, {
          min: 1,
          max: PRODUCT_DESCRIPTION_MAX,
        });
        validateNoVolatileCommerceClaim(findings, localized?.displayName, `${productBase}.displayName`, allowVolatileCopy);
        validateNoVolatileCommerceClaim(findings, localized?.description, `${productBase}.description`, allowVolatileCopy);
      }
    }

    if (!isObject(localization?.providerReadback)) {
      addFinding(findings, 'error', 'missing_provider_readback_map', `${base}.providerReadback`, `${base}.providerReadback must cover the subscription group and every product.`);
    } else {
      const expectedProviderKeys = [...(hasSubscription ? ['subscriptionGroup'] : []), ...productKeys];
      const actualProviderKeys = Object.keys(localization.providerReadback);
      if (!sameSet(expectedProviderKeys, actualProviderKeys)) {
        addFinding(findings, 'error', 'provider_readback_coverage_mismatch', `${base}.providerReadback`, `${base}.providerReadback must cover the subscription group and every product exactly once.`);
      }
      for (const providerKey of expectedProviderKeys) {
        validateProviderState(findings, localization.providerReadback[providerKey], `${base}.providerReadback.${providerKey}`, stage);
      }
    }
  });

  const providerBaselineDate = new Date(bundle.providerBaseline?.checkedAt);
  if (bundle.providerBaseline?.noWrite !== true
    || !Number.isFinite(providerBaselineDate.getTime())
    || !isResolvedText(bundle.providerBaseline?.evidenceRef)) {
    addFinding(findings, 'error', 'invalid_provider_baseline', 'providerBaseline', 'providerBaseline must record a dated no-write observation.');
  }
  if (stage === 'submission') {
    const providerReadbackDate = new Date(bundle.providerReadback?.checkedAt);
    if (bundle.providerReadback?.status !== 'passed'
      || !isResolvedText(bundle.providerReadback?.evidenceRef)
      || !Number.isFinite(providerReadbackDate.getTime())) {
      addFinding(findings, 'blocker', 'terminal_provider_readback_missing', 'providerReadback', 'A passing terminal provider readback with an evidence reference is required before submission.');
    }
    const providerMutationDate = new Date(bundle.providerMutation?.appliedAt);
    if (bundle.providerMutation?.status !== 'applied'
      || !isResolvedText(bundle.providerMutation?.authorizationRef)
      || !Number.isFinite(providerMutationDate.getTime())) {
      addFinding(findings, 'blocker', 'provider_authorization_missing', 'providerMutation', 'Provider localization changes must be separately authorized and applied before submission.');
    }
  }

  const errors = findings.filter((finding) => finding.severity === 'error').length;
  const blockers = findings.filter((finding) => finding.severity === 'blocker').length;
  const warnings = findings.filter((finding) => finding.severity === 'warning').length;
  return {
    schemaVersion: 1,
    stage,
    status: errors === 0 && blockers === 0 ? 'pass' : 'blocked',
    summary: {
      errors,
      blockers,
      warnings,
      localeCount: releaseLocales.length,
      productCount: products.length,
      localizedSurfaceCount: localizations.length * (products.length + 1),
    },
    findings,
  };
}

function resolveBundlePath(repo, requested) {
  if (!requested) throw new Error('commerce localization audit requires --bundle <path>');
  const target = path.resolve(repo, String(requested));
  const relative = path.relative(repo, target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('commerce localization bundle must stay inside --repo');
  }
  return target;
}

export async function runCommerceLocalizationCommand(action, options = {}) {
  if (action !== 'audit') throw new Error(`unknown commerce localization action: ${action}`);
  const repo = path.resolve(String(options.repo || process.cwd()));
  const bundlePath = resolveBundlePath(repo, options.bundle);
  const bundle = JSON.parse(await fs.readFile(bundlePath, 'utf8'));
  const stage = String(options.stage || 'submission');
  return {
    command: 'commerce localization audit',
    repo,
    bundlePath: path.relative(repo, bundlePath),
    ...auditCommerceLocalizationBundle(bundle, { stage }),
  };
}

export function renderCommerceLocalizationResult(result) {
  const lines = [
    `Commerce localization audit (${result.stage}): ${result.status.toUpperCase()}`,
    `Bundle: ${result.bundlePath}`,
    `Locales: ${result.summary?.localeCount || 0}; products: ${result.summary?.productCount || 0}; localized surfaces: ${result.summary?.localizedSurfaceCount || 0}`,
    `Errors: ${result.summary?.errors || 0}; blockers: ${result.summary?.blockers || 0}; warnings: ${result.summary?.warnings || 0}`,
  ];
  for (const finding of result.findings || []) {
    lines.push(`- ${finding.severity.toUpperCase()} ${finding.code} ${finding.path}: ${finding.message}`);
  }
  return lines.join('\n');
}

export function commerceLocalizationCommandFailed(result) {
  return result.status !== 'pass';
}
