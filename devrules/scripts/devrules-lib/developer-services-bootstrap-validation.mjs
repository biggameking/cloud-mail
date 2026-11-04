import {
  BROWSER_LANES,
  BROWSER_RESUME_POLICIES,
  DEVELOPER_SERVICES_BOOTSTRAP_STATUSES,
  DEVELOPER_SERVICES_DISCOVERY_ORDER,
} from './developer-services-contracts.mjs';

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function issue(severity, code, filePath, field, message) {
  return { severity, code, file: filePath || '', field, message };
}

function validateEnum(value, allowed, field, errors, filePath) {
  if (allowed.has(value)) return;
  errors.push(issue(
    'error',
    'INVALID_ENUM',
    filePath,
    field,
    `${field} must be one of: ${[...allowed].join(', ')}`,
  ));
}

export function validateDeveloperServiceIdentifier(identifier, options = {}) {
  const field = options.field || 'identifier';
  const filePath = options.filePath || '';
  const errors = [];
  if (!isObject(identifier)) {
    errors.push(issue('error', 'INVALID_IDENTIFIER', filePath, field, 'identifier must be an object'));
    return errors;
  }
  if (!hasText(identifier.kind)) {
    errors.push(issue('error', 'REQUIRED_TEXT', filePath, `${field}.kind`, 'identifier.kind must be a non-empty string'));
  }
  const hasValue = hasText(identifier.value);
  const hasSource = hasText(identifier.sourceRef);
  if (hasValue === hasSource) {
    errors.push(issue(
      'error',
      'IDENTIFIER_SOURCE_AMBIGUOUS',
      filePath,
      field,
      'identifier must contain exactly one of value or sourceRef',
    ));
  }
  return errors;
}

export function validateBrowserAutomationProfile(profile, options = {}) {
  if (profile?.method !== 'browser') return [];
  const field = options.field || 'automationProfile';
  const filePath = options.filePath || '';
  const errors = [];
  const browser = profile.browser;
  const runtimeMustResolve = ['configured', 'verified'].includes(profile.status);
  if (!isObject(browser)) {
    if (runtimeMustResolve) {
      errors.push(issue(
        'error',
        'BROWSER_RUNTIME_REQUIRED',
        filePath,
        `${field}.browser`,
        'configured browser profiles must record their lane, logical session, user-presence gates, and resume policy',
      ));
    }
    return errors;
  }

  const lane = hasText(browser.lane) ? browser.lane.trim() : '';
  if (!lane) {
    errors.push(issue(
      'error',
      'REQUIRED_TEXT',
      filePath,
      `${field}.browser.lane`,
      'browser.lane must be a non-empty string',
    ));
  } else {
    validateEnum(lane, BROWSER_LANES, `${field}.browser.lane`, errors, filePath);
  }
  if (!hasText(browser.sessionRef)) {
    errors.push(issue(
      'error',
      'REQUIRED_TEXT',
      filePath,
      `${field}.browser.sessionRef`,
      'browser.sessionRef must be a non-empty logical reference',
    ));
  }
  if (lane === 'chrome' && !hasText(browser.profileRef)) {
    errors.push(issue(
      'error',
      'REQUIRED_TEXT',
      filePath,
      `${field}.browser.profileRef`,
      'Chrome browser profiles must record an exact profileRef',
    ));
  }
  if (!Array.isArray(browser.humanGates) || browser.humanGates.some((gate) => !hasText(gate))) {
    errors.push(issue(
      'error',
      'BROWSER_HUMAN_GATES_INVALID',
      filePath,
      `${field}.browser.humanGates`,
      'browser.humanGates must be an array of non-empty gate names; use an empty array only when none apply',
    ));
  }
  const resumePolicy = hasText(browser.resumePolicy) ? browser.resumePolicy.trim() : '';
  if (!resumePolicy) {
    errors.push(issue(
      'error',
      'REQUIRED_TEXT',
      filePath,
      `${field}.browser.resumePolicy`,
      'browser.resumePolicy must be a non-empty string',
    ));
  } else {
    validateEnum(
      resumePolicy,
      BROWSER_RESUME_POLICIES,
      `${field}.browser.resumePolicy`,
      errors,
      filePath,
    );
  }
  return errors;
}

export function validateDeveloperServicesBootstrap(record, bindings, options = {}) {
  const filePath = options.filePath || '';
  const errors = [];
  const warnings = [];
  const bootstrap = record?.bootstrap;
  if (bootstrap === undefined) {
    if (bindings.length === 0) {
      warnings.push(issue(
        'warning',
        'BOOTSTRAP_STATE_MISSING',
        filePath,
        'bootstrap',
        'an inventory without bindings should record the resumable provider-discovery state',
      ));
    }
    return { errors, warnings };
  }
  if (!isObject(bootstrap)) {
    errors.push(issue('error', 'BOOTSTRAP_STATE_INVALID', filePath, 'bootstrap', 'bootstrap must be an object'));
    return { errors, warnings };
  }

  validateEnum(
    bootstrap.status,
    DEVELOPER_SERVICES_BOOTSTRAP_STATUSES,
    'bootstrap.status',
    errors,
    filePath,
  );
  if (
    !Array.isArray(bootstrap.discoveryOrder)
    || bootstrap.discoveryOrder.length !== DEVELOPER_SERVICES_DISCOVERY_ORDER.length
    || bootstrap.discoveryOrder.some((entry, index) => entry !== DEVELOPER_SERVICES_DISCOVERY_ORDER[index])
  ) {
    errors.push(issue(
      'error',
      'BOOTSTRAP_DISCOVERY_ORDER_INVALID',
      filePath,
      'bootstrap.discoveryOrder',
      `bootstrap discovery must use the fixed order: ${DEVELOPER_SERVICES_DISCOVERY_ORDER.join(' → ')}`,
    ));
  }
  const pendingProviders = Array.isArray(bootstrap.pendingProviders) ? bootstrap.pendingProviders : [];
  if (
    !Array.isArray(bootstrap.pendingProviders)
    || pendingProviders.some((provider) => !/^[a-z][a-z0-9-]*$/.test(provider))
    || new Set(pendingProviders).size !== pendingProviders.length
  ) {
    errors.push(issue(
      'error',
      'BOOTSTRAP_PENDING_PROVIDERS_INVALID',
      filePath,
      'bootstrap.pendingProviders',
      'bootstrap.pendingProviders must contain unique lowercase provider identifiers',
    ));
  }
  if (bootstrap.status === 'complete' && pendingProviders.length > 0) {
    errors.push(issue(
      'error',
      'BOOTSTRAP_COMPLETE_WITH_PENDING_PROVIDER',
      filePath,
      'bootstrap.pendingProviders',
      'a completed bootstrap cannot retain pending providers',
    ));
  }
  if (bootstrap.lastAttempt !== null && !hasText(bootstrap.lastAttempt)) {
    errors.push(issue(
      'error',
      'BOOTSTRAP_LAST_ATTEMPT_INVALID',
      filePath,
      'bootstrap.lastAttempt',
      'bootstrap.lastAttempt must be null or a non-empty non-secret evidence summary',
    ));
  }
  if (bootstrap.status !== 'complete' && !hasText(bootstrap.nextAction)) {
    errors.push(issue(
      'error',
      'BOOTSTRAP_NEXT_ACTION_REQUIRED',
      filePath,
      'bootstrap.nextAction',
      'an incomplete bootstrap must record one bounded next action',
    ));
  }
  if (bindings.some((binding) => binding?.status === 'active') && bootstrap.status !== 'complete') {
    warnings.push(issue(
      'warning',
      'BOOTSTRAP_NOT_COMPLETE',
      filePath,
      'bootstrap.status',
      'an inventory with an active binding should complete bootstrap and clear every pending provider',
    ));
  }
  return { errors, warnings };
}
