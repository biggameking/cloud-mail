import { createHash } from 'node:crypto';

const STAGES = ['compatibility', 'session', 'candidate'];
const TEST_STATUSES = new Set(['passed', 'failed', 'blocked', 'not-applicable']);
const BOOTSTRAP_STATUSES = new Set([
  'passed',
  'not-applicable',
  'awaiting-user-presence',
  'blocked',
]);

export function auditPhysicalDeviceReceipt(receipt, options = {}) {
  const stage = String(options.stage || 'candidate');
  if (!STAGES.includes(stage)) {
    throw new Error(`--stage must be one of: ${STAGES.join(', ')}`);
  }
  const receiptRef = String(options.receiptRef || '');
  const errors = [];
  const warnings = [];
  const addError = (code, message) => errors.push({ code, message });
  const candidate = object(receipt?.candidate);
  const product = object(receipt?.product);
  const device = object(receipt?.device);
  const support = object(receipt?.support);
  const session = object(receipt?.session);

  if (receipt?.schemaVersion !== 1) addError('SCHEMA_VERSION', 'schemaVersion must be 1');
  if (receipt?.recordType !== 'ios-physical-device-test-receipt') {
    addError('RECORD_TYPE', 'recordType must be ios-physical-device-test-receipt');
  }
  requireText(receipt?.sessionId, 'sessionId', addError);
  requireText(candidate.platform, 'candidate.platform', addError);
  requireText(product.deploymentTarget, 'product.deploymentTarget', addError);
  requireText(device.logicalRef, 'device.logicalRef', addError);
  requireText(device.model, 'device.model', addError);
  requireText(device.deviceClass, 'device.deviceClass', addError);
  requireText(device.osVersion, 'device.osVersion', addError);
  rejectSensitiveDeviceIdentity(device, addError);

  const requiredClasses = Array.isArray(product.requiredDeviceClasses)
    ? product.requiredDeviceClasses.map((value) => String(value).toLowerCase())
    : [];
  if (!requiredClasses.length) {
    addError('DEVICE_CLASS_POLICY', 'product.requiredDeviceClasses must be a non-empty array');
  } else if (
    device.deviceClass
    && !requiredClasses.includes(String(device.deviceClass).toLowerCase())
  ) {
    addError(
      'DEVICE_CLASS_UNSUPPORTED',
      `device class ${device.deviceClass} is outside product.requiredDeviceClasses`,
    );
  }
  compareMinimum(
    device.osVersion,
    product.deploymentTarget,
    'PRODUCT_DEPLOYMENT_TARGET',
    'device OS is below the product deployment target',
    addError,
  );
  const lane = String(session.lane || '');
  if (!['xctest', 'development-manual', 'testflight-mirroring', 'testflight-manual'].includes(lane)) {
    addError('SESSION_LANE', 'session.lane must be xctest, development-manual, testflight-mirroring or testflight-manual');
  }
  if (lane !== 'testflight-manual') validateSupportRecord(support.toolchain, 'support.toolchain', addError);
  if (['xctest', 'development-manual'].includes(lane)) {
    compareMinimum(
      device.osVersion,
      support.toolchain?.minimumDeviceOs,
      'TOOLCHAIN_DEVICE_OS',
      'device OS is below the recorded Xcode on-device support floor',
      addError,
    );
  }
  if (['testflight-mirroring', 'testflight-manual'].includes(lane)) {
    validateSupportRecord(support.testFlight, 'support.testFlight', addError);
    compareMinimum(
      device.osVersion,
      support.testFlight?.minimumDeviceOs,
      'TESTFLIGHT_DEVICE_OS',
      'device OS is below the recorded TestFlight requirement',
      addError,
    );
  }
  if (lane === 'testflight-mirroring') {
    validateSupportRecord(support.mirroring, 'support.mirroring', addError);
    compareMinimum(
      device.osVersion,
      support.mirroring?.minimumDeviceOs,
      'MIRRORING_DEVICE_OS',
      'device OS is below the recorded iPhone Mirroring requirement',
      addError,
    );
  }

  if (stageAtLeast(stage, 'session')) {
    validateSession(session, lane, addError);
    if (receipt.development !== undefined) validateDevelopment(receipt, session, addError);
  }
  if (stageAtLeast(stage, 'candidate')) {
    validateCandidate(receipt, candidate, session, addError);
  }

  const waiting = Object.values(object(session.bootstrap))
    .some((entry) => object(entry).status === 'awaiting-user-presence');
  if (waiting) {
    warnings.push({
      code: 'AWAITING_USER_PRESENCE',
      message: 'One-time device bootstrap still requires the user; do not loop or retry unattended.',
    });
  }
  const ok = errors.length === 0;
  return {
    schemaVersion: 1,
    command: 'apple physical-device audit',
    stage,
    proofScope: stage === 'candidate' ? 'distributed-candidate'
      : stage === 'compatibility' ? 'device-compatibility'
        : receipt.development !== undefined ? 'development-runtime' : 'session-readiness',
    status: ok ? 'passed' : 'blocked',
    ok,
    blockingKind: waiting ? 'awaiting-user-presence' : errors.length ? 'evidence' : null,
    receiptFingerprint: fingerprint(receipt),
    errors,
    warnings,
    consumers: ok && stage === 'candidate'
      ? physicalDeviceConsumers(receipt, receiptRef)
      : null,
  };
}

export function physicalDeviceConsumers(receipt, receiptRef) {
  const candidate = receipt.candidate;
  const device = receipt.device;
  const evidenceId = id(`physical-device-${device.logicalRef}-${candidate.buildNumber}`);
  return {
    testFlightQa: {
      buildNumber: Number(candidate.buildNumber),
      results: receipt.tests.map((test) => ({
        testId: test.id,
        status: test.status,
        device: `${device.model} (${device.logicalRef})`,
        os: `iOS ${device.osVersion}`,
        evidence: `${receiptRef}#tests/${encodeURIComponent(test.id)}`,
        notes: test.notes || null,
      })),
      defects: receipt.defects ?? [],
      resolvedDefectIds: receipt.resolvedDefectIds ?? [],
    },
    appleLaunch: {
      deviceCheck: {
        id: evidenceId,
        status: 'passed',
        platform: String(candidate.platform).toLowerCase(),
        deviceClass: String(device.deviceClass).toLowerCase(),
        buildNumber: String(candidate.buildNumber),
        evidenceRefs: [evidenceId],
      },
      evidence: {
        id: evidenceId,
        type: 'runtime',
        purpose: 'device-runtime',
        status: 'passed',
        label: `Exact-build runtime proof on ${device.model}`,
        reference: receiptRef,
        candidateId: candidate.candidateId,
        checkedAt: receipt.session.completedAt,
        marketingVersion: candidate.marketingVersion,
        buildNumber: String(candidate.buildNumber),
        bundleId: candidate.bundleId,
        teamId: candidate.teamId,
        platform: String(candidate.platform).toLowerCase(),
        deviceClass: String(device.deviceClass).toLowerCase(),
        scope: ['runtime'],
      },
    },
    fullAudit: {
      schemaVersion: 1,
      recordType: 'full-audit-external-gate',
      gateId: 'ios-physical-device-testing',
      receiptRef,
      requiredStage: 'candidate',
      requiredStatus: 'passed',
      bindings: {
        candidateId: candidate.candidateId,
        marketingVersion: candidate.marketingVersion,
        buildNumber: String(candidate.buildNumber),
        sourceCommit: candidate.sourceCommit,
        appleBuildId: candidate.appleBuildId,
        ipaSha256: candidate.ipaSha256,
      },
    },
  };
}

function validateSession(session, lane, addError) {
  const manual = ['development-manual', 'testflight-manual'].includes(lane);
  if (manual) {
    if (session.unattendedRequested !== false) addError('MANUAL_INTENT', 'manual observation must not claim unattended execution');
    if (session.macSleepPolicy !== 'not-required') addError('MANUAL_MAC_POLICY', 'manual observation does not require a running Mac');
    if (session.phoneLockPolicy !== 'user-controlled') addError('MANUAL_LOCK_POLICY', 'manual observation leaves phone lock under user control');
    if (session.mirroringAuth !== 'not-applicable') addError('MANUAL_MIRRORING', 'manual observation does not require mirroring authentication');
  } else if (session.unattendedRequested !== true) {
    addError('UNATTENDED_INTENT', 'session.unattendedRequested must be true for the unattended-ready gate');
  }
  if (!manual && session.macSleepPolicy !== 'bounded-caffeinate') {
    addError('MAC_SLEEP_POLICY', 'session.macSleepPolicy must be bounded-caffeinate');
  }
  const bootstrap = object(session.bootstrap);
  if (lane === 'development-manual') {
    requireBootstrapPassed(bootstrap, 'computerTrust', addError);
    requireBootstrapPassed(bootstrap, 'developerMode', addError);
    requireBootstrapPassed(bootstrap, 'postRebootFirstUnlock', addError);
  }
  if (lane === 'testflight-manual') requireBootstrapPassed(bootstrap, 'testFlightInstalled', addError);
  if (lane === 'xctest') {
    if (session.phoneLockPolicy !== 'unlocked-for-xctest') {
      addError('XCTEST_LOCK_POLICY', 'xctest requires phoneLockPolicy unlocked-for-xctest');
    }
    if (session.mirroringAuth !== 'not-applicable') {
      addError('XCTEST_MIRRORING', 'xctest must not use iPhone Mirroring as its control plane');
    }
    requireBootstrapPassed(bootstrap, 'computerTrust', addError);
    requireBootstrapPassed(bootstrap, 'developerMode', addError);
    requireBootstrapPassed(bootstrap, 'postRebootFirstUnlock', addError);
  }
  if (lane === 'testflight-mirroring') {
    if (session.phoneLockPolicy !== 'locked-for-mirroring') {
      addError('MIRRORING_LOCK_POLICY', 'iPhone Mirroring requires phoneLockPolicy locked-for-mirroring');
    }
    if (session.mirroringAuth !== 'authenticate-automatically') {
      addError(
        'MIRRORING_AUTH',
        'unattended mirroring requires the reviewed Authenticate Automatically setting',
      );
    }
    requireBootstrapPassed(bootstrap, 'testFlightInstalled', addError);
    requireBootstrapPassed(bootstrap, 'mirroringPaired', addError);
  }
  for (const [name, entry] of Object.entries(bootstrap)) {
    const status = object(entry).status;
    if (!BOOTSTRAP_STATUSES.has(status)) {
      addError(
        'BOOTSTRAP_STATUS',
        `session.bootstrap.${name}.status must be passed, not-applicable, awaiting-user-presence, or blocked`,
      );
    }
  }
}

function validateCandidate(receipt, candidate, session, addError) {
  if (!['testflight-mirroring', 'testflight-manual'].includes(session.lane)) {
    addError(
      'CANDIDATE_LANE',
      'candidate stage requires the exact distributed app installed from TestFlight; development lanes prove only the session stage',
    );
  }
  for (const field of [
    'candidateId',
    'marketingVersion',
    'buildNumber',
    'sourceCommit',
    'appleBuildId',
    'ipaSha256',
    'bundleId',
    'teamId',
  ]) requireText(candidate[field], `candidate.${field}`, addError);
  if (!/^[0-9a-f]{40}$/i.test(String(candidate.sourceCommit || ''))) {
    addError('SOURCE_COMMIT', 'candidate.sourceCommit must be a full 40-character Git commit');
  }
  if (!/^[0-9a-f]{64}$/i.test(String(candidate.ipaSha256 || ''))) {
    addError('IPA_SHA256', 'candidate.ipaSha256 must be a 64-character SHA-256');
  }
  if (!['testflight-internal', 'testflight-external'].includes(candidate.distribution)) {
    addError(
      'CANDIDATE_DISTRIBUTION',
      'candidate stage requires testflight-internal or testflight-external distribution',
    );
  }
  validateRuntimeResults(receipt, session, addError, 'candidate');
}

function validateDevelopment(receipt, session, addError) {
  if (!['xctest', 'development-manual'].includes(session.lane)) addError('DEVELOPMENT_LANE', 'development runtime evidence requires a development lane');
  const development = object(receipt.development);
  for (const field of ['sourceRevision', 'scheme', 'bundleId', 'marketingVersion', 'buildNumber']) {
    requireText(development[field], `development.${field}`, addError);
  }
  for (const field of ['sourceSnapshotSha256', 'appArtifactSha256']) {
    if (!/^[0-9a-f]{64}$/i.test(String(development[field] || ''))) {
      addError('DEVELOPMENT_IDENTITY', `development.${field} must identify the exact source snapshot or development artifact with SHA-256`);
    }
  }
  validateRuntimeResults(receipt, session, addError, 'development');
}

function validateRuntimeResults(receipt, session, addError, label) {
  if (!session.completedAt || Number.isNaN(Date.parse(session.completedAt))) {
    addError('SESSION_COMPLETED_AT', 'session.completedAt must be an ISO-8601 timestamp');
  }
  if (receipt.outcome !== 'passed') addError('OUTCOME', `${label} receipt outcome must be passed`);
  if (!Array.isArray(receipt.tests) || receipt.tests.length === 0) {
    addError('TESTS', `${label} receipt requires at least one test result`);
    return;
  }
  if (label === 'development' && !receipt.tests.some((test) => test?.status === 'passed')) {
    addError('DEVELOPMENT_NOT_OBSERVED', 'development runtime proof requires at least one passed observation');
  }
  const seen = new Set();
  for (const [index, test] of receipt.tests.entries()) {
    requireText(test?.id, `tests[${index}].id`, addError);
    if (seen.has(test?.id)) addError('DUPLICATE_TEST', `duplicate test ID: ${test?.id}`);
    seen.add(test?.id);
    if (!TEST_STATUSES.has(test?.status)) {
      addError('TEST_STATUS', `tests[${index}].status is invalid`);
    }
    if (!['passed', 'not-applicable'].includes(test?.status)) {
      addError('TEST_NOT_PASSED', `test ${test?.id || index} did not pass`);
    }
    requireText(test?.evidence, `tests[${index}].evidence`, addError);
    if (test?.status === 'not-applicable') {
      requireText(test?.notes, `tests[${index}].notes`, addError);
    }
  }
}

function validateSupportRecord(record, label, addError) {
  requireText(record?.minimumDeviceOs, `${label}.minimumDeviceOs`, addError);
  requireText(record?.source, `${label}.source`, addError);
  if (!record?.checkedAt || Number.isNaN(Date.parse(record.checkedAt))) {
    addError('SUPPORT_CHECKED_AT', `${label}.checkedAt must be an ISO-8601 timestamp`);
  }
}

function compareMinimum(actual, minimum, code, message, addError) {
  if (!actual || !minimum) return;
  const actualParts = versionParts(actual);
  const minimumParts = versionParts(minimum);
  if (!actualParts || !minimumParts) {
    addError('VERSION_FORMAT', `${actual} or ${minimum} is not a dotted numeric version`);
    return;
  }
  const length = Math.max(actualParts.length, minimumParts.length);
  for (let index = 0; index < length; index += 1) {
    const left = actualParts[index] ?? 0;
    const right = minimumParts[index] ?? 0;
    if (left > right) return;
    if (left < right) {
      addError(code, `${message}: ${actual} < ${minimum}`);
      return;
    }
  }
}

function requireBootstrapPassed(bootstrap, key, addError) {
  const status = object(bootstrap[key]).status;
  if (status !== 'passed') {
    addError(
      'BOOTSTRAP_INCOMPLETE',
      `session.bootstrap.${key}.status must be passed before this session`,
    );
  }
}

function rejectSensitiveDeviceIdentity(device, addError) {
  for (const key of ['udid', 'serialNumber', 'email', 'passcode', 'password']) {
    if (device[key] !== undefined) {
      addError(
        'SENSITIVE_DEVICE_IDENTITY',
        `device.${key} must not be stored; use device.logicalRef and pass runtime identifiers separately`,
      );
    }
  }
}

function requireText(value, label, addError) {
  if (typeof value !== 'string' || !value.trim()) {
    addError('REQUIRED_FIELD', `${label} must be a non-empty string`);
  }
}

function stageAtLeast(stage, threshold) {
  return STAGES.indexOf(stage) >= STAGES.indexOf(threshold);
}

function versionParts(value) {
  const text = String(value);
  return /^\d+(?:\.\d+)*$/.test(text) ? text.split('.').map(Number) : null;
}

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function fingerprint(value) {
  return createHash('sha256').update(JSON.stringify(sortValue(value))).digest('hex');
}

function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortValue(value[key])]));
  }
  return value;
}

function id(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
}
