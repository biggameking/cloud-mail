// Pure evidence selection. Project milestones remain the authority for maturity;
// this projection neither discovers devices nor authorizes installs or uploads.
const MATURITIES = ['unknown', 'discovery', 'foundation', 'core-demo', 'device-ready', 'beta', 'release-candidate'];
const EVIDENCE = ['source', 'compile', 'logic', 'platform', 'ui', 'hardware', 'distribution'];
const PHYSICAL_REASONS = ['hardware-risk', 'device-defect', 'user-request', 'resource-offload'];
const DEVICE_READY = new Set(['device-ready', 'beta', 'release-candidate']);
const KEYS = new Set(['intent', 'maturity', 'evidence', 'runtime', 'destination', 'physicalReason', 'criterionRef', 'reasonRef']);

function choice(value, fallback, values, name) {
  const result = value === undefined ? fallback : value;
  if (!values.includes(result)) throw new Error(`apple verification ${name} must be ${values.join('|')}`);
  return result;
}

export function planAppleVerification(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('apple verification context must be an object');
  for (const key of Object.keys(input)) {
    if (!KEYS.has(key)) throw new Error(`unknown apple verification context field: ${key}`);
  }
  const intent = choice(input.intent, 'execute', ['execute', 'read-only'], 'intent');
  const maturity = choice(input.maturity, 'unknown', MATURITIES, 'maturity');
  const evidence = choice(input.evidence, 'compile', EVIDENCE, 'evidence');
  const runtime = choice(input.runtime, 'unknown', ['unknown', 'host', 'ios'], 'runtime');
  const destination = choice(input.destination, 'auto', ['auto', 'simulator', 'physical'], 'destination');
  const physicalReason = choice(input.physicalReason, '', ['', ...PHYSICAL_REASONS], 'physicalReason');
  for (const key of ['criterionRef', 'reasonRef']) {
    if (input[key] !== undefined && (typeof input[key] !== 'string' || !input[key].trim())) {
      throw new Error(`apple verification ${key} must be a non-empty reference`);
    }
  }
  let environment;
  let reason;
  const deferredChecks = [];
  if (intent === 'read-only') {
    environment = 'none';
    reason = 'planning-does-not-create-runtime-obligations';
  } else if (evidence === 'distribution') {
    if (destination === 'simulator') throw new Error('Simulator cannot prove a distributed TestFlight Build');
    environment = 'testflight-build';
    reason = 'exact-distributed-build-required';
  } else if (evidence === 'hardware' || destination === 'physical') {
    if (destination === 'simulator') throw new Error('Simulator cannot satisfy hardware evidence');
    if (!input.criterionRef || !input.reasonRef) throw new Error('physical verification requires criterionRef and reasonRef');
    if (!physicalReason) throw new Error('physical verification requires a bounded physicalReason');
    if (physicalReason === 'resource-offload' && (!DEVICE_READY.has(maturity) || !['platform', 'ui'].includes(evidence))) {
      throw new Error('resource offload requires a device-ready platform/UI scenario');
    }
    environment = 'physical-development';
    reason = physicalReason;
  } else if (evidence === 'source') {
    environment = 'none';
    reason = 'source-only-check';
  } else if (evidence === 'compile') {
    environment = 'compile-only';
    reason = 'build-without-device-runtime';
  } else if (['platform', 'ui'].includes(evidence) || runtime === 'ios') {
    environment = 'simulator';
    reason = 'ios-runtime-required';
  } else if (runtime === 'host') {
    environment = 'host-test';
    reason = 'existing-host-test-target';
  } else {
    environment = 'compile-only';
    reason = 'runtime-requirement-unknown';
    deferredChecks.push('resolve the existing test target runtime before claiming logic-test acceptance');
  }
  if (intent !== 'read-only' && destination === 'simulator' && !['simulator', 'compile-only'].includes(environment)) {
    throw new Error('requested Simulator conflicts with the selected evidence environment');
  }
  const physical = ['physical-development', 'testflight-build'].includes(environment);
  const simulator = environment === 'simulator';
  const physicalRequired = physical && reason !== 'resource-offload';
  return {
    schemaVersion: 1,
    intent,
    maturity,
    evidence,
    criterionRef: input.criterionRef || null,
    reasonRef: input.reasonRef || null,
    environment,
    reason,
    physicalRequired,
    // TestFlight proof may be observed directly on the phone. A connected Mac
    // inventory is not a prerequisite for an exact distributed Build receipt.
    preflight: { inspectPhysicalDevice: environment === 'physical-development', bootSimulator: simulator },
    deferredChecks,
    resourcePhases: {
      build: ['compile-only', 'simulator', 'physical-development'].includes(environment)
        ? { admission: 'existing-heavy-run', release: 'exact-build-child-exit', cache: 'stable-project-cache' } : null,
      runtime: simulator ? 'exact-simulator-lease'
        : physical ? 'bounded-exact-physical-device-window' : null,
      controller: physical ? 'account-for-active-test-log-mirroring-and-profiler-processes' : null,
      finalization: 'release-owned-clients-and-leases-only; preserve-other-owners-and-cache',
    },
    continuation: {
      unavailableDevice: 'defer-only-dependent-checks',
      independentWork: 'continue',
      simulatorCanClosePhysicalClaim: false,
    },
    authority: 'verification-plan-only; existing-install-signing-distribution-and-resource-gates-still-apply',
  };
}

export function inferAppleVerification(files, context) {
  const apple = files.some((file) => /\.(swift|m|mm)$|\.xcodeproj\/|\.xcworkspace\/|project\.pbxproj$/i.test(file));
  if (!apple && context === undefined) return { enabled: false };
  // A path identifies the changed surface, not its runtime support or maturity.
  const ui = files.some((file) => /(^|\/)(views?|screens?|ui)\/|(?:View|Screen|Button|Layout)\.swift$/i.test(file));
  const build = files.some((file) => /project\.pbxproj$|Package\.resolved$|Podfile(?:\.lock)?$/i.test(file));
  // SwiftUI is also used on macOS. A filename alone must not introduce an iOS
  // Simulator requirement into a desktop or platform-independent project.
  const iosPath = files.some((file) => /(^|\/)(ios|iphone|ipad)\//i.test(file));
  const plan = planAppleVerification(context === undefined ? { evidence: ui && iosPath ? 'ui' : build ? 'compile' : 'logic' } : context);
  return { enabled: true, basis: context === undefined ? 'changed-paths; maturity-and-runtime-unresolved' : 'explicit-project-context', ...plan };
}
