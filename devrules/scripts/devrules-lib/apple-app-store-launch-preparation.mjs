import { arrayValue, objectValue } from './apple-app-store-launch-validation.mjs';

export const SAFE_LATE_CHANGE_CLASSES = [
  'bug-fix',
  'visual-polish',
  'copy-adjustment',
  'performance',
  'localization-correction',
  'accessibility-fix',
];

export const PREPARATION_CHANGE_CLASSES = [
  ...SAFE_LATE_CHANGE_CLASSES,
  'feature-scope',
  'brand-system',
  'account-model',
  'data-privacy',
  'capability-entitlement',
  'monetization',
  'device-support',
  'legal-position',
];

export const PREPARATION_IMPACT_AREAS = [
  'product-positioning',
  'metadata',
  'localization',
  'screenshots',
  'privacy-compliance',
  'legal',
  'monetization',
  'identity-capabilities',
  'binary',
  'runtime',
  'review',
  'storefront',
];

const WORK_ITEMS = [
  {
    id: 'market-and-positioning',
    dependency: 'stable',
    label: 'Audience, jobs-to-be-done, positioning, category, and ASO research',
    areas: ['product-positioning', 'metadata'],
  },
  {
    id: 'localization-system',
    dependency: 'stable',
    label: 'Locale scope, terminology, native-review ownership, and copy templates',
    areas: ['localization', 'metadata'],
  },
  {
    id: 'screenshot-production-system',
    dependency: 'stable',
    label: 'Screenshot narrative, fixture plan, capture matrix, and composition templates',
    areas: ['screenshots'],
  },
  {
    id: 'legal-and-rights-inventory',
    dependency: 'stable',
    label: 'Legal/support ownership, public URL plan, and asset-license inventory',
    areas: ['legal', 'privacy-compliance'],
  },
  {
    id: 'localized-metadata-drafts',
    dependency: 'baseline-sensitive',
    label: 'Localized name, subtitle, description, keywords, and promotional copy',
    areas: ['metadata', 'localization'],
  },
  {
    id: 'claim-evidence-draft',
    dependency: 'baseline-sensitive',
    label: 'Claim-to-evidence matrix against the moving product baseline',
    areas: ['product-positioning', 'metadata', 'screenshots', 'runtime'],
  },
  {
    id: 'screenshot-copy-and-shot-list',
    dependency: 'baseline-sensitive',
    label: 'Localized screenshot copy, scene selection, and deterministic shot list',
    areas: ['screenshots', 'localization', 'metadata'],
  },
  {
    id: 'privacy-review-and-commerce-drafts',
    dependency: 'baseline-sensitive',
    label: 'Draft privacy, compliance, review, pricing, trial, and region answers',
    areas: ['privacy-compliance', 'legal', 'review', 'monetization'],
  },
  {
    id: 'exact-build-screenshots',
    dependency: 'candidate-bound',
    label: 'Raw runtime screenshots and final composites from the exact review build',
    areas: ['screenshots', 'binary', 'runtime'],
  },
  {
    id: 'binary-and-compliance-reconciliation',
    dependency: 'candidate-bound',
    label: 'Signed archive, entitlements, privacy manifests, SDKs, export, and App Privacy reconciliation',
    areas: ['binary', 'identity-capabilities', 'privacy-compliance', 'legal'],
  },
  {
    id: 'testflight-and-device-proof',
    dependency: 'candidate-bound',
    label: 'Exact-build TestFlight distribution and applicable real-device checks',
    areas: ['binary', 'runtime'],
  },
  {
    id: 'submission-and-live-readback',
    dependency: 'candidate-bound',
    label: 'App Store Connect readback, review approvals, release, and live storefront proof',
    areas: ['metadata', 'screenshots', 'privacy-compliance', 'monetization', 'review', 'storefront'],
  },
];

function preparationReason(code, message, state = 'blocked') {
  return { code, state, message };
}

function currentBaseline(projectFacts, sourceInspection) {
  return {
    commit: sourceInspection?.head || '',
    marketingVersion: projectFacts?.buildSettings?.marketingVersion || '',
    buildNumber: projectFacts?.buildSettings?.buildNumber || '',
  };
}

function baselineComparison(recorded, current) {
  const fields = ['commit', 'marketingVersion', 'buildNumber'];
  const missing = fields.filter((field) => !String(recorded[field] || '').trim());
  const unavailable = fields.filter((field) => !String(current[field] || '').trim());
  const changed = fields.filter((field) => (
    recorded[field]
    && current[field]
    && String(recorded[field]) !== String(current[field])
  ));
  return {
    recorded: missing.length === 0,
    observable: unavailable.length === 0,
    matches: missing.length === 0 && unavailable.length === 0 && changed.length === 0,
    missing,
    unavailable,
    changed,
  };
}

function laneItems(dependency, state, revalidationAreas) {
  return WORK_ITEMS
    .filter((item) => item.dependency === dependency)
    .map((item) => {
      const affected = item.areas.some((area) => revalidationAreas.has(area));
      const itemState = affected && dependency === 'stable' && state === 'available'
        ? 'scope_reconfirmation'
        : affected && dependency === 'baseline-sensitive' && state === 'available_with_revalidation'
          ? 'revalidate_after_change'
          : state;
      return {
        ...item,
        state: itemState,
        affected,
      };
    });
}

export function createPreparationPlan() {
  return {
    mode: 'serial',
    maturity: 'unknown',
    audit: {
      status: 'not_started',
      reference: '',
    },
    baseline: {
      commit: '',
      marketingVersion: '',
      buildNumber: '',
      capturedAt: '',
    },
    allowedLateChangeClasses: [],
    knownChanges: [],
  };
}

export function assessLaunchPreparation(plan, options = {}) {
  const preparation = objectValue(plan?.preparation);
  const mode = preparation.mode || 'serial';
  const maturity = preparation.maturity || 'unknown';
  const audit = objectValue(preparation.audit);
  const baseline = objectValue(preparation.baseline);
  const allowedLateChangeClasses = arrayValue(preparation.allowedLateChangeClasses);
  const knownChanges = arrayValue(preparation.knownChanges);
  const activeChanges = knownChanges.filter((change) => (
    ['planned', 'in_progress', 'landed'].includes(change?.status)
  ));
  const unsafeAllowed = allowedLateChangeClasses.filter(
    (changeClass) => !SAFE_LATE_CHANGE_CLASSES.includes(changeClass),
  );
  const unsafeActive = activeChanges.filter(
    (change) => !SAFE_LATE_CHANGE_CLASSES.includes(change?.class),
  );
  const undeclaredActive = activeChanges.filter(
    (change) => !allowedLateChangeClasses.includes(change?.class),
  );
  const current = currentBaseline(options.projectFacts, options.sourceInspection);
  const comparison = baselineComparison(baseline, current);
  const revalidationAreas = new Set(
    activeChanges.flatMap((change) => arrayValue(change?.impactAreas)),
  );
  if (!comparison.matches) {
    for (const item of WORK_ITEMS.filter((item) => item.dependency === 'baseline-sensitive')) {
      for (const area of item.areas) revalidationAreas.add(area);
    }
  }

  const reasons = [];
  if (mode !== 'parallel') {
    reasons.push(preparationReason(
      'PARALLEL_PREPARATION_DISABLED',
      'parallel preparation is disabled; use the normal frozen-candidate sequence',
      'inactive',
    ));
  } else {
    if (!['near-final', 'candidate-frozen'].includes(maturity)) {
      reasons.push(preparationReason(
        'PRODUCT_NOT_NEAR_FINAL',
        'parallel preparation requires maturity near-final or candidate-frozen',
      ));
    }
    if (!['in_progress', 'passed'].includes(audit.status)) {
      reasons.push(preparationReason(
        'PRODUCT_AUDIT_NOT_ACTIVE',
        'parallel preparation requires the product-wide audit to be in_progress or passed',
      ));
    }
    if (unsafeAllowed.length) {
      reasons.push(preparationReason(
        'UNSAFE_LATE_CHANGE_SCOPE',
        `allowed late changes include release-shaping classes: ${unsafeAllowed.join(', ')}`,
      ));
    }
    if (!comparison.recorded) {
      reasons.push(preparationReason(
        'MOVING_BASELINE_INCOMPLETE',
        `moving baseline is missing: ${comparison.missing.join(', ')}`,
        'refresh',
      ));
    } else if (!comparison.observable) {
      reasons.push(preparationReason(
        'CURRENT_BASELINE_UNAVAILABLE',
        `current baseline cannot be observed: ${comparison.unavailable.join(', ')}`,
        'refresh',
      ));
    } else if (!comparison.matches) {
      reasons.push(preparationReason(
        'MOVING_BASELINE_CHANGED',
        `moving baseline changed: ${comparison.changed.join(', ')}`,
        'refresh',
      ));
    }
    if (unsafeActive.length) {
      reasons.push(preparationReason(
        'STRUCTURAL_CHANGE_ACTIVE',
        `active changes require affected-scope reconfirmation: ${unsafeActive.map((item) => item.id).join(', ')}`,
        'attention',
      ));
    }
    if (undeclaredActive.length) {
      reasons.push(preparationReason(
        'LATE_CHANGE_OUTSIDE_ALLOWED_SCOPE',
        `active changes are outside the declared late-change envelope: ${undeclaredActive.map((item) => item.id).join(', ')}`,
        'attention',
      ));
    }
  }

  const blocked = reasons.some((reason) => reason.state === 'blocked');
  const refreshRequired = reasons.some((reason) => reason.state === 'refresh');
  const frozen = (
    maturity === 'candidate-frozen'
    && options.sourceInspection?.clean === true
    && options.sourceInspection?.sourceCommitMatches === true
    && plan?.release?.source?.clean === true
  );
  const canProceed = mode === 'parallel' && !blocked;
  const stableState = canProceed ? 'available' : 'paused';
  const baselineState = !canProceed
    ? 'paused'
    : refreshRequired
      ? 'refresh_required'
      : 'available_with_revalidation';
  const candidateState = frozen ? 'available' : 'waiting_for_freeze';
  const status = mode !== 'parallel'
    ? 'inactive'
    : blocked
      ? 'blocked'
      : frozen
        ? 'candidate_frozen'
        : refreshRequired
          ? 'active_refresh_required'
          : unsafeActive.length || undeclaredActive.length
            ? 'active_limited'
            : 'active';

  const lanes = [
    {
      id: 'stable',
      dependency: 'stable',
      state: stableState,
      items: laneItems('stable', stableState, revalidationAreas),
    },
    {
      id: 'baseline-sensitive',
      dependency: 'baseline-sensitive',
      state: baselineState,
      items: laneItems('baseline-sensitive', baselineState, revalidationAreas),
    },
    {
      id: 'candidate-bound',
      dependency: 'candidate-bound',
      state: candidateState,
      items: laneItems('candidate-bound', candidateState, revalidationAreas),
    },
  ];

  return {
    schemaVersion: 1,
    recordType: 'apple-app-store-launch-preparation-assessment',
    mode,
    maturity,
    status,
    canProceed,
    frozen,
    refreshRequired,
    audit: {
      status: audit.status || 'not_started',
      reference: audit.reference || '',
    },
    baseline: {
      recorded: {
        commit: baseline.commit || '',
        marketingVersion: baseline.marketingVersion || '',
        buildNumber: baseline.buildNumber || '',
        capturedAt: baseline.capturedAt || '',
      },
      current,
      matches: comparison.matches,
      changedFields: comparison.changed,
      missingFields: comparison.missing,
      unavailableFields: comparison.unavailable,
    },
    allowedLateChangeClasses,
    activeChanges,
    revalidationAreas: [...revalidationAreas].sort(),
    reasons,
    lanes,
  };
}

export function renderLaunchPreparationMarkdown(assessment) {
  const rows = assessment.lanes.flatMap((lane) => lane.items.map((item) => (
    `| ${lane.id} | ${item.state} | ${item.affected ? 'yes' : 'no'} | ${item.label} |`
  )));
  const reasons = assessment.reasons.length
    ? assessment.reasons.map((reason) => `- ${reason.state}: \`${reason.code}\` — ${reason.message}`).join('\n')
    : '- None';
  const changes = assessment.activeChanges.length
    ? assessment.activeChanges.map((change) => (
      `- ${change.id}: ${change.class} / ${change.status} / ${(change.impactAreas || []).join(', ') || 'no declared impact'}`
    )).join('\n')
    : '- None';
  return `# Parallel Launch Preparation

- Mode: \`${assessment.mode}\`
- Product maturity: \`${assessment.maturity}\`
- Preparation status: \`${assessment.status}\`
- Product audit: \`${assessment.audit.status}\`
- Moving baseline matches current source: **${assessment.baseline.matches ? 'yes' : 'no'}**
- Exact release candidate frozen: **${assessment.frozen ? 'yes' : 'no'}**
- Work may continue: **${assessment.canProceed ? 'yes' : 'no'}**

## Work lanes

| Dependency | State | Revalidation impact | Work item |
| --- | --- | --- | --- |
${rows.join('\n')}

## Active late changes

${changes}

## Refresh and scope findings

${reasons}

## Boundary

- Stable work may start before a final build exists.
- Baseline-sensitive work is draft evidence. Refresh it after every relevant source, copy, policy, product, or configuration change.
- Candidate-bound work must use the exact frozen source, build, binary, runtime capture, provider readback, and approval fingerprint.
- Parallel preparation never authorizes upload, App Store Connect writes, review submission, or release.
`;
}
