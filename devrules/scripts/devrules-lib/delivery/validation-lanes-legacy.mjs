import {
  DELIVERY_VALIDATION_LANES_CAPABILITY,
  canonicalValidationLaneValue,
  validateDeliveryValidationLanesBundle,
  validationLaneFail,
  normalizeDeferredValidationGate,
} from './validation-lanes-contract.mjs';

function classify(item) {
  const text = [item.environment, item.reason, item.owner, item.command, item.localCommand]
    .filter(Boolean).join(' ').toLowerCase();
  if (text.includes('private')) return 'private-project';
  if (/(device|simulator|ios|android|xcode)/.test(text)) return 'device-runtime';
  if (/(browser|playwright|chromium|webkit|firefox)/.test(text)) return 'browser-runtime';
  if (/(gpu|shader|webgl|metal|vulkan|cuda)/.test(text)) return 'gpu-runtime';
  if (/(signing|notarization|release|app store|play console)/.test(text)) return 'signing-release';
  if (/(github|connector|cloud|api|remote readback)/.test(text)) return 'cloud-observable';
  return 'repository-local';
}
function claims(item, lane, executed) {
  if (lane === 'cloud-observable' && executed && ['fail', 'blocked'].includes(item.result)) {
    return [
      'cloud-development', 'local-acceptance', 'merge', 'release',
      'dependent-cloud-development', 'dependent-acceptance',
    ];
  }
  if (lane === 'cloud-observable') return ['cloud-development', 'dependent-cloud-development'];
  return ['local-acceptance', 'merge', 'release', 'runtime-claim', 'dependent-acceptance'];
}
function convert(item, executed) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) validationLaneFail('legacy-entry-object-required', '$.validation');
  if (executed && !['pass', 'fail', 'blocked'].includes(item.result)) validationLaneFail('legacy-result-invalid', '$.validation');
  if (!executed && typeof item.blocking !== 'boolean') validationLaneFail('legacy-blocking-boolean-required', '$.validation');
  const lane = classify(item);
  const gate = executed ? null : normalizeDeferredValidationGate(item);
  const protects = gate?.requiredBefore === 'none' ? []
    : gate && gate.requiredBefore !== 'local-merge' ? ['release', 'runtime-claim']
      : gate ? ['local-acceptance', 'merge', 'release', 'runtime-claim', 'dependent-acceptance']
        : claims(item, lane, executed);
  const command = executed ? item.command : item.localCommand;
  if (!command) validationLaneFail('legacy-command-required', `$.validation.${item.id}`);
  return {
    id: item.id,
    lane,
    status: executed ? (item.result === 'pass' ? 'passed' : 'failed') : 'deferred',
    ...(gate || {}),
    cloudImpact: lane !== 'cloud-observable'
      && protects.some((claim) => claim.includes('cloud-development'))
      ? 'source-contract' : 'none',
    requiredEnvironment: [lane === 'cloud-observable' ? 'github-connector' : lane],
    execution: { kind: 'command', command, steps: [] },
    expectedEvidence: [executed
      ? (item.notes || `Validation ${item.id} produces reviewable evidence.`)
      : item.expected],
    evidenceRefs: executed ? [...(item.evidenceRefs || [])] : [],
    protects,
    reason: executed
      ? (item.notes || `Executed validation ${item.id} recorded ${item.result}.`)
      : item.reason,
    owner: executed ? 'delivery-owner' : item.owner,
    dependencyTags: [],
  };
}

// This evaluates recorded validation obligations only, never Git freshness or permission.
export function evaluateDeferredValidationAction(manifest, { before, target } = {}) {
  if (!['local-merge', 'stage-boundary', 'target-release', 'production-release'].includes(before)) {
    validationLaneFail('action-required', '$options.before');
  }
  if (before === 'target-release') {
    normalizeDeferredValidationGate({ blocking: false, requiredBefore: before, target });
  } else if (target !== undefined) validationLaneFail('target-only-for-target-release', '$options.target');
  const bundle = compileDeliveryValidationLanesFromManifest(manifest);
  const blockers = bundle.lanes.filter((lane) => {
    if (lane.status === 'failed') return true;
    if (lane.status !== 'deferred') return false;
    if (lane.requiredBefore === 'local-merge') return true;
    if (before === 'production-release' && lane.requiredBefore !== 'none') return true;
    if (before === 'target-release' && lane.requiredBefore === 'stage-boundary') return true;
    if (lane.requiredBefore !== before) return false;
    return before !== 'target-release' || lane.target === target;
  });
  return {
    command: 'delivery validation lanes check action',
    status: blockers.length ? 'blocked' : 'eligible', before,
    ...(target ? { target } : {}), blockingDevelopment: false,
    blockers: blockers.map((lane) => ({ id: lane.id, status: lane.status, reason: lane.reason, execution: lane.execution })),
    remainingObligations: bundle.lanes.filter((lane) => lane.status === 'deferred'),
    executionAuthorized: false,
  };
}

export function compileDeliveryValidationLanesFromManifest(manifest, options = {}) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    validationLaneFail('manifest-object-required', '$manifest');
  }
  const headCommit = manifest.source?.headCommit || options.headCommit || '';
  if (!headCommit) validationLaneFail('head-commit-required', '$manifest.source.headCommit');
  if (options.headCommit && manifest.source?.headCommit && options.headCommit !== manifest.source.headCommit) {
    validationLaneFail('legacy-head-option-mismatch', '$options.headCommit');
  }
  const executed = manifest.validation?.executed;
  const deferred = manifest.validation?.deferred;
  if (!Array.isArray(executed) || !Array.isArray(deferred)
    || executed.length + deferred.length > 1024) validationLaneFail('legacy-validation-arrays-required', '$manifest.validation');
  const bundle = {
    schemaVersion: 1,
    capability: DELIVERY_VALIDATION_LANES_CAPABILITY,
    bundleId: `${manifest.changeId || 'delivery'}-validation-lanes`.slice(0, 120),
    changeId: manifest.changeId,
    phaseId: options.phaseId || manifest.changeId,
    source: {
      baseRef: manifest.source?.baseRef,
      baseCommit: manifest.source?.baseCommit,
      headRef: manifest.source?.headRef,
      headCommit,
    },
    pullRequest: options.pullRequest || null,
    parent: options.parent || null,
    policy: {
      deferredLocalDoesNotBlockCloud: true,
      failedCloudObservableBlocksCloud: true,
      acceptanceRequiresProtectedClaimsPassed: true,
      mergeRequiresLocalAcceptance: true,
      releaseRequiresMerge: true,
      dependentAcceptanceRequiresParentMerge: true,
    },
    lanes: [...executed.map((item) => convert(item, true)), ...deferred.map((item) => convert(item, false))],
    status: 'current',
  };
  validateDeliveryValidationLanesBundle(bundle);
  return canonicalValidationLaneValue(bundle);
}
