import crypto from 'node:crypto';

const GENERATION_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,159}$/;

export function newLoginGeneration() {
  return `login-${crypto.randomUUID()}`;
}

export function resolveLoginGeneration(config) {
  if (GENERATION_RE.test(config?.loginGeneration || '')) return config.loginGeneration;
  const legacyIdentity = [
    config?.accountLabel || '',
    config?.dedicatedHome || '',
    config?.provisionedBackend || '',
    config?.provisionedAt || '',
  ];
  return `legacy-${crypto.createHash('sha256').update(JSON.stringify(legacyIdentity)).digest('hex').slice(0, 32)}`;
}

export function validLoginGeneration(value) {
  return GENERATION_RE.test(value || '');
}

function result(failureClass, failureReason, loginStateEffect = 'preserve', userActionRequired = false, interactiveAuthAttempted = false) {
  return {
    failureClass,
    failureReason,
    loginStateEffect,
    userActionRequired,
    interactiveAuthAttempted,
  };
}

export function classifyAntigravityFailure({
  diagnostic = '',
  fallbackReason = 'unknown-failure',
  stage = 'unknown',
  timedOut = false,
  signal = false,
} = {}) {
  const text = `${fallbackReason}\n${diagnostic}`;

  if (/devrules-route-error:existing-login-missing|please sign in to view available models/i.test(text)) {
    return result('authentication', 'existing-login-missing', 'block-generation', true);
  }
  if (/devrules-route-error:existing-login-(?:locked|unavailable)|keyring read timeout|keychain read timeout|keychain[^\n]*locked|user interaction is not allowed/i.test(text)) {
    return result('authentication', 'existing-login-unavailable', 'recheck-silently');
  }
  if (/authorization[_ -]?url|oauth.*(?:browser|authorize|consent)|open.*browser.*(?:login|sign.?in)|interactive.*(?:login|sign.?in)/i.test(text)) {
    return result('authentication', 'interactive-login-attempted', 'block-generation', true, true);
  }
  if (/invalid_grant|invalid refresh|unauthenticated|authentication failed|credential rejected|(?:http|status)[ /:]?401\b/i.test(text)) {
    return result('authentication', 'existing-login-rejected', 'block-generation', true);
  }
  if (/RESOURCE_EXHAUSTED|individual quota reached|quota reached|rate.?limit|too many requests|(?:http|status)[ /:]?429\b/i.test(text)) {
    return result('quota', 'upstream-quota-exhausted');
  }
  if (/no healthy account|no available route|route admission|admission|queue deadline|queue timeout/i.test(text)) {
    return result('admission', 'route-admission-unavailable');
  }
  if (/capacity|resource slot|process slot|too many processes|\bEAGAIN\b/i.test(text)) {
    return result('capacity', 'local-capacity-unavailable');
  }
  if (/\blease\b|pool-busy|lock-unavailable|lock-timeout/i.test(text)) {
    return result('lease', 'route-lease-unavailable');
  }
  if (/conversation not found|session[_ -]?identity (?:missing|invalid)|session (?:missing|invalid)|invalid session|conversation[_ -]?id (?:missing|invalid|not found)/i.test(text)) {
    return result('session', 'session-state-invalid');
  }
  if (/user location is not supported|location is not supported/i.test(text)) {
    return result('provider', 'upstream-location-unsupported');
  }
  if (/\b(?:ENOTFOUND|ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH)\b|\bDNS\b|\bTLS\b|\bSSL\b|certificate|socket hang up|unexpected eof|network/i.test(text)) {
    return result('transport', 'transport-unavailable');
  }
  if (/(?:http|status)[ /:]?5\d\d\b|service unavailable|bad gateway|upstream service/i.test(text)) {
    return result('provider', 'upstream-service-unavailable');
  }
  if (/context length|request too large|payload too large|unsupported model|model not found|invalid argument|bad request|(?:http|status)[ /:]?400\b/i.test(text)) {
    return result('request', 'request-or-model-rejected');
  }
  if (/empty output|response capture|output parse|invalid response|nonce missing/i.test(text)) {
    return result('output', 'response-invalid');
  }
  if (/cleanup|killpg|process group/i.test(text)) {
    return result('cleanup', 'cleanup-failed');
  }
  if (timedOut || /timeout|timed out/i.test(text)) {
    return result('timeout', `${stage}-timeout`);
  }
  if (signal || /interrupted|terminated by signal/i.test(text)) {
    return result('orchestration', `${stage}-interrupted`);
  }
  if (/binary|wrapper|dedicated-home|config|catalog/i.test(text)) {
    return result('route', fallbackReason);
  }
  return result('unknown', fallbackReason);
}

export function failureReceipt(config, failure, { stage, observedAt = new Date().toISOString() } = {}) {
  return {
    loginGeneration: resolveLoginGeneration(config),
    observedAt,
    stage,
    failureClass: failure.failureClass,
    failureReason: failure.failureReason,
    loginStateEffect: failure.loginStateEffect,
    userActionRequired: failure.userActionRequired,
    interactiveAuthAttempted: failure.interactiveAuthAttempted,
  };
}

export function silentCheckReceipt(config, target, observedAt = new Date().toISOString()) {
  return {
    loginGeneration: resolveLoginGeneration(config),
    observedAt,
    result: 'passed',
    provider: target.provider,
    model: target.model,
    effort: target.effort,
    interactiveAuthAttempted: false,
  };
}

function observedMillis(value) {
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? parsed : -1;
}

export function currentLoginBlock(config) {
  const failure = config?.lastFailure;
  if (!failure || failure.failureClass !== 'authentication' || failure.loginStateEffect !== 'block-generation') return null;
  const generation = resolveLoginGeneration(config);
  if (failure.loginGeneration !== generation) return null;
  const success = config?.lastSilentCheck;
  if (success?.loginGeneration === generation
    && success.result === 'passed'
    && observedMillis(success.observedAt) >= observedMillis(failure.observedAt)) return null;
  return failure;
}

export function validateContinuityFields(config) {
  if (config.loginGeneration !== undefined && !validLoginGeneration(config.loginGeneration)) {
    throw new Error('invalid-login-generation');
  }
  for (const [field, value] of [['lastFailure', config.lastFailure], ['lastSilentCheck', config.lastSilentCheck]]) {
    if (value === undefined) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`invalid-${field}`);
    if (!validLoginGeneration(value.loginGeneration) || !Number.isFinite(Date.parse(value.observedAt || ''))) {
      throw new Error(`invalid-${field}`);
    }
  }
  if (config.lastFailure !== undefined) {
    if (!['authentication', 'route', 'admission', 'capacity', 'lease', 'session', 'transport', 'provider', 'quota', 'request', 'timeout', 'output', 'cleanup', 'orchestration', 'unknown'].includes(config.lastFailure.failureClass)) {
      throw new Error('invalid-lastFailure-class');
    }
    if (!['block-generation', 'recheck-silently', 'preserve'].includes(config.lastFailure.loginStateEffect)) {
      throw new Error('invalid-lastFailure-effect');
    }
    if (typeof config.lastFailure.failureReason !== 'string'
      || typeof config.lastFailure.stage !== 'string'
      || typeof config.lastFailure.userActionRequired !== 'boolean'
      || typeof config.lastFailure.interactiveAuthAttempted !== 'boolean') {
      throw new Error('invalid-lastFailure');
    }
  }
  if (config.lastSilentCheck !== undefined) {
    if (config.lastSilentCheck.result !== 'passed'
      || config.lastSilentCheck.interactiveAuthAttempted !== false
      || typeof config.lastSilentCheck.provider !== 'string'
      || typeof config.lastSilentCheck.model !== 'string'
      || typeof config.lastSilentCheck.effort !== 'string') {
      throw new Error('invalid-lastSilentCheck');
    }
  }
}

export function posixDedicatedLoginGuard({ required }) {
  if (!required) return [];
  return [
    'if [ -x /usr/bin/security ] && [ ! -f "$agy_keychain" ]; then',
    "  printf '%s\\n' 'devrules-route-error:existing-login-missing' >&2",
    '  exit 78',
    'fi',
  ];
}
