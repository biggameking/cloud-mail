import path from 'node:path';
import { validateApprovalGates } from './apple-app-store-launch-approval-gates.mjs';
import { canonicalJson, sha256 } from './apple-app-store-launch-format.mjs';
import {
  inspectEvidence,
  selectApprovalInput,
  validateBoundEvidenceRefs,
  validateProviderBackedDecisionValue,
} from './apple-app-store-launch-evidence.mjs';
import {
  inspectScreenshotAssets,
  requiredRuntimeDeviceClasses,
  validateControlPlane,
  validateFieldLimits,
  validateGeneratedPackage,
  validateLaunchReferences,
  validateProjectFacts,
} from './apple-app-store-launch-project-validation.mjs';
import { validateReleaseGates } from './apple-app-store-launch-release-gates.mjs';
import {
  inspectImage,
  inspectRepositorySnapshot,
  normalizeRelative,
  resolveRepoPath,
} from './apple-app-store-launch-repository.mjs';
import { assessLaunchPreparation } from './apple-app-store-launch-preparation.mjs';
import { validateReviewRiskReceipt } from './apple-app-store-launch-review-risk.mjs';
import { appendLaunchAssuranceIssues } from './apple-app-store-launch-assurance.mjs';
import {
  addIssue,
  arrayValue,
  CANDIDATE_PATTERN,
  collectSecretFindings,
  dateValue,
  LOCALE_PATTERN,
  objectValue,
  officialAppleUrl,
  REQUIRED_METADATA_LIMITS,
  requiredPositiveDecisionValue,
  requiredString,
  screenshotSpecificationSource,
  secureWebUrl,
  SHA256_PATTERN,
  statusIssue,
  uniqueIds,
  utf8Bytes,
  validateLogicalReference,
} from './apple-app-store-launch-validation.mjs';

const GATE_ORDER = [
  ['G0', 'control-plane'],
  ['G1', 'product-truth'],
  ['G2', 'identity-and-capabilities'],
  ['G3', 'metadata-and-localization'],
  ['G4', 'screenshots-and-assets'],
  ['G5', 'privacy-compliance-and-legal'],
  ['G6', 'monetization-pricing-and-regions'],
  ['G7', 'signed-release-candidate'],
  ['G8', 'testflight-and-runtime'],
  ['G9', 'submission-readiness'],
  ['G10', 'live-storefront'],
];

const STAGE_GATES = {
  preparation: ['G0'],
  intake: ['G0', 'G1', 'G2'],
  materials: ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6'],
  candidate: ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'],
  submission: ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9'],
  live: GATE_ORDER.map(([id]) => id),
};


function gateState(gateIssues) {
  if (gateIssues.some((issue) => issue.state === 'blocked')) return 'blocked';
  if (gateIssues.some((issue) => issue.state === 'stale')) return 'stale';
  if (gateIssues.some((issue) => issue.state === 'awaiting_decision')) return 'awaiting_decision';
  if (gateIssues.some((issue) => issue.state === 'draft')) return 'draft';
  return 'passed';
}

function stageStatus(stage, gates, preparation) {
  const required = STAGE_GATES[stage] || STAGE_GATES.materials;
  const failing = gates.filter((gate) => (
    required.includes(gate.id)
    && !['passed', 'not_applicable'].includes(gate.status)
  ));
  if (stage === 'preparation') {
    const ready = failing.length === 0 && preparation.canProceed;
    return {
      stage,
      status: ready ? preparation.status : 'blocked',
      ready,
      complete: preparation.frozen,
      requiredGates: required,
      blockingGates: failing.map((gate) => gate.id),
      preparationReasons: preparation.reasons,
    };
  }
  return {
    stage,
    status: failing.length === 0 ? 'ready' : 'blocked',
    ready: failing.length === 0,
    requiredGates: required,
    blockingGates: failing.map((gate) => gate.id),
  };
}

export async function auditAppleLaunchPlan(plan, options = {}) {
  plan = objectValue(plan);
  const repo = path.resolve(options.repo || process.cwd());
  const stage = options.stage || 'materials';
  if (!Object.hasOwn(STAGE_GATES, stage)) throw new Error(`unknown Apple launch audit stage: ${stage}`);
  const issues = [];
  const asOfDate = options.today || new Date().toISOString().slice(0, 10);

  if (plan?.schemaVersion !== 1 || plan?.recordType !== 'apple-app-store-launch') {
    addIssue(issues, 'G0', 'SCHEMA_IDENTITY', 'plan must use schemaVersion 1 and recordType apple-app-store-launch');
  }
  requiredString(plan?.project?.id, issues, 'G0', 'PROJECT_ID', 'project.id', 'project.id');
  requiredString(plan?.project?.displayName, issues, 'G0', 'PROJECT_NAME', 'project.displayName', 'project.displayName');
  const candidateId = plan?.release?.candidateId || '';
  if (!CANDIDATE_PATTERN.test(candidateId)) {
    addIssue(issues, 'G0', 'CANDIDATE_ID', 'release.candidateId must be a stable lowercase path-safe id');
  }
  requiredString(plan?.release?.marketingVersion, issues, 'G0', 'MARKETING_VERSION', 'release.marketingVersion');
  requiredString(plan?.release?.buildNumber, issues, 'G0', 'BUILD_NUMBER', 'release.buildNumber');

  for (const finding of collectSecretFindings(plan)) {
    addIssue(issues, 'G0', 'SECRET_MATERIAL', finding.reason, 'blocked', finding.path);
  }

  validateControlPlane(plan, options.controlPlane, issues);
  validateGeneratedPackage(options.generatedPackage, issues);

  const planPath = normalizeRelative(options.planPath || '');
  const generatedPrefix = normalizeRelative(options.generatedPrefix || (
    candidateId ? `docs/app-store/releases/${candidateId}/generated` : ''
  ));
  const auditReference = normalizeRelative(plan.preparation?.audit?.reference || '');
  const auditEvidencePrefix = (
    auditReference.startsWith('docs/audit/')
    && !auditReference.split('/').includes('..')
    && path.posix.extname(auditReference) === '.md'
  )
    ? path.posix.dirname(auditReference)
    : '';
  const sourceInspection = await inspectRepositorySnapshot(repo, {
    planPath,
    generatedPrefix,
    sourceArtifactPrefix: candidateId ? `docs/app-store/releases/${candidateId}` : '',
    sourceEvidencePrefixes: auditEvidencePrefix ? [auditEvidencePrefix] : [],
    sourceCommit: plan.release?.source?.commit,
  });
  validateProjectFacts(plan, options.projectFacts, issues);
  if (!sourceInspection.available) {
    addIssue(issues, 'G0', 'GIT_UNAVAILABLE', `Git snapshot unavailable: ${sourceInspection.reason}`);
  } else {
    if (sourceInspection.sourceCommitMatches !== true) {
      addIssue(
        issues,
        'G7',
        'SOURCE_COMMIT_MISMATCH',
        'release source commit is not an ancestor whose later changes are limited to this launch candidate package and its declared audit evidence',
        'stale',
      );
    }
    if (!sourceInspection.clean || plan.release?.source?.clean !== true) {
      const onlySourceInsensitiveDirtiness = (
        sourceInspection.clean === false
        && sourceInspection.sourceCommitMatches === true
        && sourceInspection.sourceSensitiveDirtyCount === 0
        && sourceInspection.sourceInsensitiveDirtyCount > 0
      );
      const message = onlySourceInsensitiveDirtiness
        ? `release candidate source matches, but the working tree is not a clean frozen snapshot (${sourceInspection.sourceInsensitiveDirtyCount} source-insensitive parallel paths); audit the exact task-owned candidate from a clean isolated snapshot without absorbing, cleaning, or committing parallel work`
        : `release candidate is not a clean frozen source snapshot (${sourceInspection.dirtyCount} paths; ${sourceInspection.sourceSensitiveDirtyCount || 0} source-sensitive, ${sourceInspection.sourceInsensitiveDirtyCount || 0} source-insensitive)`;
      addIssue(issues, 'G7', 'SOURCE_NOT_FROZEN', message);
    }
  }
  for (const field of ['target', 'scheme', 'configuration', 'xcodeVersion', 'sdk']) {
    requiredString(plan.release?.source?.[field], issues, 'G7', 'SOURCE_TOOLCHAIN', `release.source.${field}`);
  }
  if (!arrayValue(plan.release?.platforms).length) {
    addIssue(issues, 'G2', 'PLATFORM_MISSING', 'release.platforms needs at least one explicit Apple platform');
  }

  const policy = plan?.policySnapshot || {};
  const policyCheckedAt = dateValue(policy.checkedAt);
  const policyValidUntil = dateValue(policy.validUntil);
  if (!Number.isFinite(policyCheckedAt) || !Number.isFinite(policyValidUntil)) {
    addIssue(issues, 'G0', 'POLICY_DATES', 'policy snapshot needs checkedAt and validUntil dates');
  } else {
    if (policyCheckedAt > dateValue(asOfDate)) {
      addIssue(issues, 'G0', 'POLICY_FUTURE', 'policy snapshot checkedAt cannot be in the future');
    }
    if (policyValidUntil < policyCheckedAt) {
      addIssue(issues, 'G0', 'POLICY_VALIDITY_ORDER', 'policy snapshot validUntil cannot precede checkedAt');
    }
    if (policyValidUntil < dateValue(asOfDate)) {
      addIssue(issues, 'G0', 'POLICY_STALE', `Apple policy snapshot expired on ${policy.validUntil}`, 'stale');
    }
  }
  const policySources = arrayValue(policy.sources);
  uniqueIds(policySources, issues, 'G0', 'policy sources');
  const supportedLocaleShortcodes = arrayValue(policy.supportedLocaleShortcodes);
  if (!policySources.length || policySources.some((source) => !officialAppleUrl(source.url))) {
    addIssue(issues, 'G0', 'POLICY_SOURCE', 'policy snapshot must cite current official developer.apple.com sources');
  }
  if (!supportedLocaleShortcodes.length) {
    addIssue(issues, 'G0', 'SUPPORTED_LOCALES_MISSING', 'policy snapshot needs current App Store Connect locale shortcodes');
  }
  validateReviewRiskReceipt(plan, stage, options.reviewRisk, asOfDate, issues);
  appendLaunchAssuranceIssues(options.assurance, stage, issues);
  const fieldLimits = objectValue(policy.fieldLimits);
  for (const field of REQUIRED_METADATA_LIMITS) {
    const limit = objectValue(fieldLimits[field]);
    if (
      !Object.keys(limit).length
      || !['characters', 'utf8-bytes'].includes(limit.unit)
      || !Number.isFinite(limit.max)
    ) {
      addIssue(
        issues,
        'G3',
        'FIELD_LIMITS_MISSING',
        `policySnapshot.fieldLimits.${field} must contain a current unit and maximum`,
      );
    }
  }

  const evidenceInspection = await inspectEvidence(repo, plan, issues);
  const decisionIds = uniqueIds(plan.decisions || [], issues, 'G1', 'decisions');
  const decisionById = new Map(arrayValue(plan.decisions).map((item) => [item.id, item]));
  const claimIds = uniqueIds(plan.product?.claims || [], issues, 'G1', 'claims');
  const evidenceIds = evidenceInspection.ids;
  const evidenceById = new Map(arrayValue(plan.evidence).map((item) => [item.id, item]));
  requiredString(plan.product?.positioning?.canonicalEntitySentence, issues, 'G1', 'POSITIONING_ENTITY', 'canonical entity sentence');
  requiredString(plan.product?.positioning?.promise, issues, 'G1', 'POSITIONING_PROMISE', 'product promise');
  if (!arrayValue(plan.product?.audiences).length) addIssue(issues, 'G1', 'AUDIENCE_MISSING', 'at least one target audience is required');
  if (!arrayValue(plan.product?.claims).length) {
    addIssue(issues, 'G1', 'PRODUCT_CLAIMS_MISSING', 'at least one shipped, evidence-bound product claim is required');
  }

  for (const claim of arrayValue(plan.product?.claims)) {
    if (claim.status !== 'shipped' && claim.usedInListing === true) {
      addIssue(issues, 'G1', 'UNSHIPPED_CLAIM', `listing claim ${claim.id} is ${claim.status || 'unknown'}`);
    }
    if (!arrayValue(claim.evidenceRefs).length) addIssue(issues, 'G1', 'CLAIM_WITHOUT_EVIDENCE', `claim ${claim.id} needs evidence`);
    validateBoundEvidenceRefs({
      refs: claim.evidenceRefs,
      evidenceById,
      issues,
      gate: 'G1',
      label: `claim ${claim.id}`,
      candidateId,
      allowedTypes: [
        'code',
        'document',
        'runtime',
        'binary',
        'metadata',
        'capability',
        'asset',
        'screenshot',
      ],
    });
    validateBoundEvidenceRefs({
      refs: claim.verificationRefs,
      evidenceById,
      issues,
      gate: 'G1',
      label: `claim ${claim.id} verification`,
      candidateId,
      allowedTypes: ['code', 'document', 'runtime', 'binary'],
    });
  }
  for (const decision of arrayValue(plan.decisions)) {
    statusIssue(issues, decision.gate || 'G1', decision, `decision ${decision.id}`);
  }

  const identity = plan.release?.identity || {};
  const providerEvidenceIdentity = {
    marketingVersion: plan.release?.marketingVersion,
    buildNumber: plan.release?.buildNumber,
    bundleId: identity.bundleId,
    teamId: identity.teamId,
    appStoreConnectAppId: identity.appStoreConnectAppId,
  };
  for (const field of ['bundleId', 'teamId', 'appStoreConnectAppId', 'appleBindingRef', 'sku']) {
    requiredString(identity[field], issues, 'G2', 'IDENTITY_REQUIRED', `release.identity.${field}`);
  }
  await validateLaunchReferences(repo, plan, issues);
  if (!arrayValue(plan.release?.capabilities).length) {
    addIssue(
      issues,
      'G2',
      'CAPABILITY_INVENTORY_MISSING',
      'release.capabilities needs at least one explicit capability or a confirmed none entry',
    );
  }
  for (const capability of arrayValue(plan.release?.capabilities)) {
    statusIssue(issues, 'G2', capability, `capability ${capability.id || capability.name || 'unknown'}`);
    validateBoundEvidenceRefs({
      refs: capability.evidenceRefs,
      evidenceById,
      issues,
      gate: 'G2',
      label: `capability ${capability.id || capability.name || 'unknown'}`,
      candidateId,
      allowedTypes: ['capability', 'identity', 'code', 'provider-readback'],
      expectedPurposes: ['capability-inventory'],
    });
  }

  const locales = arrayValue(plan.release?.locales);
  const localizationIds = new Set();
  if (!locales.length) addIssue(issues, 'G3', 'RELEASE_LOCALES_MISSING', 'release.locales needs at least one App Store Connect locale');
  if (!arrayValue(plan.listing?.localizations).length) {
    addIssue(issues, 'G3', 'LOCALIZATIONS_MISSING', 'listing.localizations needs at least one complete localization');
  }
  requiredString(plan.listing?.primaryCategory, issues, 'G3', 'PRIMARY_CATEGORY', 'listing.primaryCategory');
  validateProviderBackedDecisionValue({
    decision: plan.listing?.copyright,
    evidenceById,
    issues,
    gate: 'G3',
    label: 'listing.copyright',
    candidateId,
    expectedPurpose: 'copyright-readback',
    requiredScope: 'copyright',
    expectedIdentity: providerEvidenceIdentity,
    currentDate: asOfDate,
  });
  for (const [index, locale] of arrayValue(plan.listing?.localizations).entries()) {
    if (!locale.locale || !LOCALE_PATTERN.test(locale.locale)) {
      addIssue(issues, 'G3', 'INVALID_LOCALE', `listing localization ${index} needs a path-safe locale identifier`);
    } else if (locale.locale.toLowerCase() === 'app-level') {
      addIssue(issues, 'G3', 'RESERVED_LOCALE', 'app-level is reserved for generated app metadata');
    } else if (localizationIds.has(locale.locale.toLowerCase())) {
      addIssue(issues, 'G3', 'DUPLICATE_LOCALE', `listing localization ${locale.locale} is duplicated`);
    }
    localizationIds.add(String(locale.locale || '').toLowerCase());
    if (!supportedLocaleShortcodes.includes(locale.locale)) {
      addIssue(issues, 'G3', 'UNSUPPORTED_STOREFRONT_LOCALE', `${locale.locale || index} is not in the current App Store Connect locale snapshot`);
    }
    statusIssue(issues, 'G3', locale, `localization ${locale.locale || index}`);
    statusIssue(issues, 'G3', { status: locale.nativeReview }, `localization ${locale.locale || index} native review`);
    for (const field of ['supportUrl', 'privacyPolicyUrl']) {
      const value = locale[field];
      if (!requiredString(value, issues, 'G3', 'LOCALIZED_URL_REQUIRED', `${locale.locale}.${field}`)) continue;
      if (!secureWebUrl(value)) {
        addIssue(issues, 'G3', 'LOCALIZED_URL_INVALID', `${locale.locale}.${field} must be an HTTPS URL`, 'blocked');
      }
    }
  }
  for (const locale of locales) {
    if (!localizationIds.has(String(locale).toLowerCase())) addIssue(issues, 'G3', 'LOCALE_MISSING', `release locale ${locale} has no metadata`);
    if (!supportedLocaleShortcodes.includes(locale)) {
      addIssue(issues, 'G3', 'UNSUPPORTED_RELEASE_LOCALE', `release locale ${locale} is not in the current App Store Connect locale snapshot`);
    }
  }
  validateFieldLimits(plan, issues);
  const reviewNotesLimit = policy.fieldLimits?.reviewNotes;
  if (reviewNotesLimit && utf8Bytes(plan.review?.notes) > reviewNotesLimit.max) {
    addIssue(
      issues,
      'G9',
      'REVIEW_NOTES_TOO_LONG',
      `review notes are ${utf8Bytes(plan.review?.notes)} utf8-bytes; maximum is ${reviewNotesLimit.max}`,
    );
  }

  const assetInspections = await inspectScreenshotAssets(repo, plan, issues);
  const screenshotClaimIds = new Set();
  const screenshotSets = arrayValue(plan.screenshots?.deviceSets);
  const policySourceById = new Map(policySources.map((source) => [source.id, source]));
  const screenshotRequirementKeys = new Set();
  if (!arrayValue(policy.requiredScreenshotSets).length) {
    addIssue(
      issues,
      'G4',
      'SCREENSHOT_REQUIREMENTS_MISSING',
      'policySnapshot.requiredScreenshotSets needs at least one current required device/locale set',
    );
  }
  if (!screenshotSets.length) {
    addIssue(issues, 'G4', 'SCREENSHOT_MATRIX_MISSING', 'screenshots.deviceSets needs at least one release-bound set');
  }
  for (const set of screenshotSets) {
    statusIssue(
      issues,
      'G4',
      { status: set.nativeReview },
      `screenshot set ${set.id || `${set.deviceClass}/${set.locale}`} native review`,
    );
    const dimensionPolicy = arrayValue(policy.requiredScreenshotSets).find((requiredSet) => (
      requiredSet.deviceClass === set.deviceClass && requiredSet.locale === set.locale
    ));
    if (arrayValue(set.assets).length && !arrayValue(dimensionPolicy?.allowedDimensions).length) {
      addIssue(
        issues,
        'G4',
        'SCREENSHOT_DIMENSION_POLICY_MISSING',
        `${set.id || 'screenshot set'} needs current policySnapshot allowedDimensions before assets can pass`,
      );
    }
    for (const claimId of arrayValue(set.claimIds)) {
      screenshotClaimIds.add(claimId);
      if (!claimIds.has(claimId)) addIssue(issues, 'G4', 'SCREENSHOT_CLAIM_REF', `${set.id} references missing claim ${claimId}`);
    }
  }
  for (const requiredSet of arrayValue(policy.requiredScreenshotSets)) {
    const requirementKey = `${requiredSet.deviceClass}/${requiredSet.locale}`;
    if (screenshotRequirementKeys.has(requirementKey)) {
      addIssue(issues, 'G4', 'DUPLICATE_SCREENSHOT_REQUIREMENT', `policy screenshot requirement is duplicated: ${requirementKey}`);
    }
    screenshotRequirementKeys.add(requirementKey);
    const allowedDimensions = arrayValue(requiredSet.allowedDimensions);
    if (!allowedDimensions.length) {
      addIssue(
        issues,
        'G4',
        'SCREENSHOT_DIMENSION_POLICY_MISSING',
        `${requirementKey} needs current allowedDimensions in policySnapshot`,
      );
    }
    for (const dimension of allowedDimensions) {
      const match = /^([1-9]\d*)x([1-9]\d*)$/.exec(dimension);
      if (!match || Number(match[1]) < 320 || Number(match[2]) < 320) {
        addIssue(
          issues,
          'G4',
          'SCREENSHOT_DIMENSION_POLICY_INVALID',
          `${requirementKey} has implausible screenshot dimension ${dimension}`,
        );
      }
    }
    const dimensionSource = policySourceById.get(requiredSet.sourceId);
    if (!requiredSet.sourceId || !screenshotSpecificationSource(dimensionSource)) {
      addIssue(
        issues,
        'G4',
        'SCREENSHOT_DIMENSION_SOURCE',
        `${requirementKey} must reference the official Apple screenshot specifications source`,
      );
    }
    const found = screenshotSets.find((set) => (
      set.deviceClass === requiredSet.deviceClass && set.locale === requiredSet.locale
    ));
    if (!found || !arrayValue(found.assets).length) {
      addIssue(issues, 'G4', 'SCREENSHOT_SET_MISSING', `required screenshot set missing: ${requiredSet.deviceClass}/${requiredSet.locale}`);
    }
  }
  const screenshotCoveragePolicy = plan.screenshots?.coveragePolicy || {};
  if (screenshotCoveragePolicy.requireEveryReleaseLocale === true) {
    const requiredDeviceClasses = arrayValue(screenshotCoveragePolicy.requiredDeviceClasses);
    if (!requiredDeviceClasses.length) {
      addIssue(
        issues,
        'G4',
        'SCREENSHOT_RELEASE_LOCALE_DEVICE_CLASSES_REQUIRED',
        'screenshots.coveragePolicy requires at least one device class when every release locale is required',
      );
    }
    for (const locale of locales) {
      for (const deviceClass of requiredDeviceClasses) {
        const requirementKey = `${deviceClass}/${locale}`;
        if (!screenshotRequirementKeys.has(requirementKey)) {
          addIssue(
            issues,
            'G4',
            'SCREENSHOT_RELEASE_LOCALE_POLICY_MISSING',
            `release-localized screenshot policy missing: ${requirementKey}`,
          );
          continue;
        }
        const found = screenshotSets.find((set) => (
          set.deviceClass === deviceClass && set.locale === locale
        ));
        if (!found || !arrayValue(found.assets).length) {
          addIssue(
            issues,
            'G4',
            'SCREENSHOT_RELEASE_LOCALE_SET_MISSING',
            `release-localized screenshot set missing: ${requirementKey}`,
          );
        }
      }
    }
  }

  validateReleaseGates({
    plan,
    options,
    issues,
    evidenceById,
    evidenceIds,
    decisionById,
    decisionIds,
    candidateId,
    identity,
    asOfDate,
  });
  const {
    approvalFingerprint,
    releaseActionFingerprint,
  } = validateApprovalGates({
    plan,
    options,
    issues,
    evidenceById,
    candidateId,
    asOfDate,
    providerEvidenceIdentity,
    sourceInspection,
    assetInspections,
  });
  const preparation = assessLaunchPreparation(plan, {
    projectFacts: options.projectFacts,
    sourceInspection,
  });
  const gates = GATE_ORDER.map(([id, name]) => {
    const gateIssues = issues.filter((issue) => issue.gate === id);
    return { id, name, status: gateState(gateIssues), issueCount: gateIssues.length };
  });
  const stageResult = stageStatus(stage, gates, preparation);
  return {
    schemaVersion: 1,
    recordType: 'apple-app-store-launch-audit',
    project: plan.project || {},
    release: {
      candidateId,
      marketingVersion: plan.release?.marketingVersion || '',
      buildNumber: plan.release?.buildNumber || '',
    },
    asOfDate,
    stage: stageResult,
    releaseFingerprint: approvalFingerprint,
    releaseActionFingerprint,
    sourceInspection,
    controlPlane: options.controlPlane || null,
    generatedPackage: options.generatedPackage || null,
    reviewRisk: options.reviewRisk || null,
    assurance: options.assurance || null,
    projectFacts: options.projectFacts || null,
    preparation,
    evidenceInspections: evidenceInspection.inspections,
    assetInspections,
    gates,
    issues,
  };
}

export { buildLaunchArtifacts } from './apple-app-store-launch-artifacts.mjs';
export { canonicalJson, GATE_ORDER, sha256, STAGE_GATES };
export { createAppleLaunchPlan } from './apple-app-store-launch-plan.mjs';
export { inspectImage, inspectRepositorySnapshot, resolveRepoPath };
