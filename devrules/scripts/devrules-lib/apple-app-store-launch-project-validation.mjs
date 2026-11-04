import fs from 'node:fs/promises';
import path from 'node:path';

import {
  inspectImage,
  resolveRepoPath,
} from './apple-app-store-launch-repository.mjs';
import {
  addIssue,
  arrayValue,
  characters,
  objectValue,
  requiredString,
  utf8Bytes,
} from './apple-app-store-launch-validation.mjs';

export function validateProjectFacts(plan, projectFacts, issues) {
  if (!projectFacts) {
    addIssue(issues, 'G0', 'PROJECT_FACTS_REQUIRED', 'project facts must be scanned before release audit');
    return;
  }
  const discovery = objectValue(projectFacts.discovery);
  if (
    discovery.adapter !== 'xcodegen-project-yml-v1'
    || discovery.confidence !== 'high'
    || discovery.truncated === true
    || arrayValue(discovery.readErrors).length
  ) {
    addIssue(
      issues,
      'G0',
      'PROJECT_FACT_ADAPTER_UNSUPPORTED',
      'project facts require an unambiguous XcodeGen project.yml target scan; unsupported or partial scans cannot establish readiness',
    );
  }
  const expectedTarget = plan.release?.source?.target;
  if (expectedTarget && discovery.target !== expectedTarget) {
    addIssue(
      issues,
      'G0',
      'PROJECT_TARGET_MISMATCH',
      `project facts target ${discovery.target || 'missing'} does not match release target ${expectedTarget}`,
      'stale',
    );
  }
  const settings = projectFacts.buildSettings || {};
  const scannedPlatform = String(settings.platform || '').toLowerCase();
  const releasePlatforms = arrayValue(plan.release?.platforms)
    .map((item) => String(item).toLowerCase());
  if (!scannedPlatform) {
    addIssue(
      issues,
      'G2',
      'PROJECT_PLATFORM_UNKNOWN',
      'project scanner could not establish the target platform',
    );
  } else if (!releasePlatforms.includes(scannedPlatform)) {
    addIssue(
      issues,
      'G2',
      'PROJECT_PLATFORM_MISMATCH',
      `project target platform ${scannedPlatform} is not declared in release.platforms`,
      'stale',
    );
  }
  for (const [field, expected, actual] of [
    ['marketingVersion', plan.release?.marketingVersion, settings.marketingVersion],
    ['buildNumber', plan.release?.buildNumber, settings.buildNumber],
  ]) {
    if (!actual) {
      addIssue(issues, 'G0', 'PROJECT_RELEASE_UNKNOWN', `project scanner could not establish ${field}`);
    } else if (expected !== actual) {
      addIssue(
        issues,
        'G0',
        'PROJECT_RELEASE_MISMATCH',
        `release.${field} ${expected || 'missing'} does not match project ${actual}`,
        'stale',
      );
    }
  }
  for (const [field, expected, actual] of [
    ['bundleId', plan.release?.identity?.bundleId, settings.bundleId],
    ['teamId', plan.release?.identity?.teamId, settings.teamId],
  ]) {
    if (!actual) {
      addIssue(issues, 'G2', 'PROJECT_IDENTITY_UNKNOWN', `project scanner could not establish ${field}`);
    } else if (expected !== actual) {
      addIssue(
        issues,
        'G2',
        'PROJECT_IDENTITY_MISMATCH',
        `release.identity.${field} ${expected || 'missing'} does not match project ${actual}`,
        'stale',
      );
    }
  }
}

export function requiredRuntimeDeviceClasses(projectFacts) {
  const family = String(projectFacts?.buildSettings?.targetedDeviceFamily || '');
  const values = new Set(family.split(',').map((item) => item.trim()));
  const classes = [];
  if (values.has('1')) classes.push('iphone');
  if (values.has('2')) classes.push('ipad');
  return classes;
}

export function validateControlPlane(plan, observed, issues) {
  const declared = objectValue(plan.controlPlane);
  const declaredTemplate = objectValue(declared.template);
  const actual = objectValue(observed);
  const actualTemplate = objectValue(actual.template);
  if (!Object.keys(actual).length) {
    addIssue(
      issues,
      'G0',
      'CONTROL_PLANE_UNVERIFIED',
      'release audit requires an observed executing validator identity and authority',
    );
    return;
  }
  if (
    actualTemplate.status !== 'verified'
    || actualTemplate.authoritative !== true
    || !actualTemplate.id
  ) {
    addIssue(
      issues,
      'G0',
      'TEMPLATE_AUTHORITY_UNVERIFIED',
      'the executing devrules template is not a clean authoritative published release',
    );
  }
  if (declaredTemplate.id !== actualTemplate.id) {
    addIssue(
      issues,
      'G0',
      'TEMPLATE_IDENTITY_MISMATCH',
      'controlPlane.template.id does not match the executing template owner',
    );
  }
  // Project synchronization is maintenance evidence, retained in audit.controlPlane.
  // The executing validator's authority is checked above; candidate facts and
  // evidence are checked by their own gates, regardless of synchronization state.
}

export function validateGeneratedPackage(generatedPackage, issues) {
  if (!generatedPackage?.required || generatedPackage.status === 'fresh') return;
  const state = generatedPackage.status === 'stale' ? 'stale' : 'blocked';
  addIssue(
    issues,
    'G0',
    'GENERATED_PACKAGE_NOT_FRESH',
    `generated launch package is ${generatedPackage.status || 'missing'}; render it from the current plan and project facts`,
    state,
  );
}

async function validateReferenceFile(repo, value, issues, gate, code, label) {
  if (!value) return null;
  try {
    return await resolveRepoPath(repo, value, { label, mustExist: true, file: true });
  } catch (error) {
    addIssue(issues, gate, code, error.message, 'blocked', value);
    return null;
  }
}

export async function validateLaunchReferences(repo, plan, issues) {
  const references = plan.references || {};
  for (const [field, gate, code, label] of [
    ['productSources', 'G1', 'PRODUCT_SOURCE', 'product source'],
    ['designSources', 'G4', 'DESIGN_SOURCE', 'design source'],
    ['legalSources', 'G5', 'LEGAL_SOURCE', 'legal source'],
  ]) {
    const values = Array.isArray(references[field]) ? references[field] : [];
    if (!values.length) {
      addIssue(
        issues,
        gate,
        `${code}_REQUIRED`,
        `references.${field} needs at least one repository file`,
      );
    }
    for (const [index, value] of values.entries()) {
      await validateReferenceFile(repo, value, issues, gate, code, `${label} ${index}`);
    }
  }

  const accountDecision = await validateReferenceFile(
    repo,
    references.accountDataDecision,
    issues,
    'G2',
    'ACCOUNT_DATA_DECISION_PATH',
    'account/data decision',
  );
  if (!references.accountDataDecision) {
    addIssue(
      issues,
      'G2',
      'ACCOUNT_DATA_DECISION',
      'approved account/data decision reference is required',
    );
  } else if (!accountDecision) {
    addIssue(
      issues,
      'G2',
      'ACCOUNT_DATA_DECISION',
      'account/data decision must resolve to a repository file',
    );
  }

  const inventory = await validateReferenceFile(
    repo,
    references.developerServicesInventory,
    issues,
    'G2',
    'DEVELOPER_SERVICES_INVENTORY',
    'developer services inventory',
  );
  if (!references.developerServicesInventory) {
    addIssue(
      issues,
      'G2',
      'DEVELOPER_SERVICES_INVENTORY',
      'developer services inventory reference is required',
    );
    return;
  }
  if (!inventory) return;

  const parsed = await fs.readFile(inventory.target, 'utf8').then(JSON.parse).catch(() => null);
  if (!parsed) {
    addIssue(
      issues,
      'G2',
      'APPLE_BINDING_INVALID',
      'developer services inventory is not valid JSON',
    );
    return;
  }
  const identity = plan.release?.identity || {};
  const binding = arrayValue(parsed.serviceBindings).find((item) => (
    item.bindingId === identity.appleBindingRef
    && item.provider === 'apple'
    && item.status === 'active'
  ));
  if (!binding) {
    addIssue(
      issues,
      'G2',
      'APPLE_BINDING_MISSING',
      `active Apple binding ${identity.appleBindingRef || 'missing'} was not found`,
    );
    return;
  }
  const identifiers = new Map(
    arrayValue(binding.target?.identifiers)
      .map((item) => [item.kind, String(item.value || '')]),
  );
  for (const [kind, field] of [
    ['team-id', 'teamId'],
    ['bundle-id', 'bundleId'],
    ['app-store-connect-app-id', 'appStoreConnectAppId'],
  ]) {
    if (identifiers.get(kind) !== String(identity[field] || '')) {
      addIssue(
        issues,
        'G2',
        'APPLE_BINDING_MISMATCH',
        `${kind} does not match release.identity.${field}`,
        'stale',
      );
    }
  }
}

export function validateFieldLimits(plan, issues) {
  const limits = objectValue(plan.policySnapshot?.fieldLimits);
  const localizations = arrayValue(plan.listing?.localizations);
  for (const [index, locale] of localizations.entries()) {
    for (const [field, limit] of Object.entries(limits)) {
      if (!Object.hasOwn(locale, field)) continue;
      const value = locale[field];
      const measured = limit.unit === 'utf8-bytes' ? utf8Bytes(value) : characters(value);
      if (limit.required === true && !String(value || '').trim()) {
        addIssue(
          issues,
          'G3',
          'REQUIRED_METADATA',
          `${locale.locale}.${field} is required`,
          'blocked',
          `listing.localizations[${index}].${field}`,
        );
      }
      if (Number.isFinite(limit.min) && measured < limit.min) {
        addIssue(
          issues,
          'G3',
          'METADATA_TOO_SHORT',
          `${locale.locale}.${field} is ${measured} ${limit.unit}; minimum is ${limit.min}`,
          'blocked',
        );
      }
      if (Number.isFinite(limit.max) && measured > limit.max) {
        addIssue(
          issues,
          'G3',
          'METADATA_TOO_LONG',
          `${locale.locale}.${field} is ${measured} ${limit.unit}; maximum is ${limit.max}`,
          'blocked',
        );
      }
    }
  }
}

export async function inspectScreenshotAssets(repo, plan, issues) {
  const assets = [];
  const deviceSets = arrayValue(plan.screenshots?.deviceSets);
  const seenAssets = new Set();
  const evidenceById = new Map(
    arrayValue(plan.evidence).map((item) => [item?.id, item]),
  );
  for (const [setIndex, set] of deviceSets.entries()) {
    requiredString(
      set.id,
      issues,
      'G4',
      'SCREENSHOT_SET_ID',
      'screenshot set id',
      `screenshots.deviceSets[${setIndex}].id`,
    );
    const dimensionPolicy = arrayValue(plan.policySnapshot?.requiredScreenshotSets).find(
      (requiredSet) => (
        requiredSet.deviceClass === set.deviceClass
        && requiredSet.locale === set.locale
      ),
    );
    const allowedDimensions = arrayValue(dimensionPolicy?.allowedDimensions);
    for (const [assetIndex, asset] of arrayValue(set.assets).entries()) {
      const location = `screenshots.deviceSets[${setIndex}].assets[${assetIndex}]`;
      if (!asset.path) {
        addIssue(
          issues,
          'G4',
          'SCREENSHOT_PATH_REQUIRED',
          `${set.id} asset path is required`,
          'blocked',
          location,
        );
        continue;
      }
      if (seenAssets.has(asset.path)) {
        addIssue(
          issues,
          'G4',
          'DUPLICATE_SCREENSHOT',
          `screenshot path is repeated: ${asset.path}`,
          'blocked',
        );
      }
      seenAssets.add(asset.path);
      try {
        const resolved = await resolveRepoPath(repo, asset.path, {
          label: `${location}.path`,
          mustExist: true,
          file: true,
        });
        const inspected = await inspectImage(resolved.target);
        assets.push({ setId: set.id, path: resolved.normalized, ...inspected });
        if (!['png', 'jpeg'].includes(inspected.format)) {
          addIssue(issues, 'G4', 'SCREENSHOT_FORMAT', `${asset.path} is not PNG or JPEG`);
        }
        if (inspected.hasAlpha !== false) {
          addIssue(issues, 'G4', 'SCREENSHOT_ALPHA', `${asset.path} contains or may contain alpha`);
        }
        if (asset.sha256 && asset.sha256 !== inspected.sha256) {
          addIssue(
            issues,
            'G4',
            'SCREENSHOT_HASH_MISMATCH',
            `${asset.path} changed after approval`,
            'stale',
          );
        }
        if (allowedDimensions.length) {
          const dimension = `${inspected.width}x${inspected.height}`;
          if (!allowedDimensions.includes(dimension)) {
            addIssue(
              issues,
              'G4',
              'SCREENSHOT_DIMENSIONS',
              `${asset.path} is ${dimension}; allowed by policy: ${allowedDimensions.join(', ')}`,
            );
          }
        }
        if (asset.visualQa !== 'passed') {
          addIssue(
            issues,
            'G4',
            'SCREENSHOT_VISUAL_QA',
            `${asset.path} visual QA is ${asset.visualQa || 'missing'}`,
            'awaiting_decision',
          );
        }
        const capture = asset.capture || {};
        const exactCandidateCapture = (
          capture.kind === 'runtime'
          && capture.candidateId === plan.release?.candidateId
          && capture.buildNumber === plan.release?.buildNumber
          && capture.commit === plan.release?.source?.commit
          && Boolean(capture.device)
        );
        const reuseApproval = evidenceById.get(asset.reuseApprovalRef);
        const approvedHistoricalCapture = Boolean(
          capture.kind === 'runtime'
          && capture.candidateId
          && capture.buildNumber
          && capture.commit
          && capture.device
          && asset.reuseApprovalRef
          && reuseApproval?.type === 'approval'
          && reuseApproval?.purpose === 'store-creative-owner-decision'
          && reuseApproval?.status === 'passed'
          && reuseApproval?.candidateId === plan.release?.candidateId,
        );
        if (!exactCandidateCapture && !approvedHistoricalCapture) {
          addIssue(
            issues,
            'G4',
            'SCREENSHOT_PROVENANCE',
            `${asset.path} is neither bound to the exact runtime release candidate nor covered by a candidate-bound owner reuse approval`,
            'stale',
          );
        }
      } catch (error) {
        addIssue(
          issues,
          'G4',
          'SCREENSHOT_PATH_INVALID',
          error.message,
          'blocked',
          asset.path,
        );
      }
    }
  }
  return assets;
}
