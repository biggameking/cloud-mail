import fs from 'node:fs';
import path from 'node:path';

export const PROJECT_SERVICE_ACCOUNT_STATUSES = Object.freeze([
  'recorded',
  'verified',
  'needs-review',
  'blocked',
  'retired',
]);

export const PROJECT_SERVICE_ACCOUNT_SOURCES = Object.freeze([
  'manual',
  'project-config',
  'provider-readback',
  'browser-readback',
  'imported',
]);

const PROVIDER_PATTERN = /^[a-z][a-z0-9-]*$/;
const ACCOUNT_REF_PATTERN = /^[a-z][a-z0-9-]*:[a-z0-9][a-z0-9._-]*$/;
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SERVICE_ACCOUNT_KEYS = new Set([
  'provider',
  'accountRef',
  'deviceId',
  'loginIdentity',
  'browser',
  'status',
  'source',
  'evidence',
  'lastVerifiedAt',
]);
const LOGIN_IDENTITY_KEYS = new Set(['email', 'username', 'label']);
const BROWSER_KEYS = new Set(['lane', 'profileRef', 'sessionRef']);
const BROWSER_LANES = new Set(['in-app-browser', 'chrome']);
const SUSPICIOUS_SECRET_PATTERN = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[A-Za-z0-9._~+/-]{12,}={0,2}\b|\b(?:postgres|postgresql):\/\/[^\s:/]+:[^\s@]+@|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b|\bsb_secret_[A-Za-z0-9_-]{8,}\b|\b(?:ghp|github_pat|sk_live|sk_test)_[A-Za-z0-9_-]{12,}\b/i;
const SAFE_ENV_FILE_NAMES = Object.freeze([
  '.env.example',
  '.env.local.example',
  '.env.sample',
  '.env.template',
]);
const SENSITIVE_ENV_NAME_PATTERN = /(?:TOKEN|KEY|SECRET|PASSWORD|PASSWD|COOKIE|PRIVATE|CREDENTIAL|AUTH)/i;
const PROJECT_SERVICE_PROVIDER_RULES = Object.freeze([
  { provider: 'supabase', markers: ['supabase', 'supabase/config.toml'], dependencies: ['@supabase/supabase-js', '@supabase/ssr', '@supabase/auth-helpers-nextjs'], dependencyPrefixes: ['@supabase/'], envPrefixes: ['SUPABASE_'] },
  { provider: 'cloudflare', markers: ['wrangler.toml', 'wrangler.json', 'wrangler.jsonc', '.wrangler'], dependencies: ['wrangler'], dependencyPrefixes: ['@cloudflare/'], envPrefixes: ['CLOUDFLARE_'] },
  { provider: 'vercel', markers: ['vercel.json', '.vercel'], dependencies: ['vercel'], dependencyPrefixes: ['@vercel/'], envPrefixes: ['VERCEL_'] },
  { provider: 'netlify', markers: ['netlify.toml', '.netlify'], dependencies: ['netlify-cli'], dependencyPrefixes: ['@netlify/'], envPrefixes: ['NETLIFY_'] },
  { provider: 'firebase', markers: ['firebase.json', '.firebaserc'], dependencies: ['firebase', 'firebase-admin', 'firebase-tools'], dependencyPrefixes: ['@firebase/'], envPrefixes: ['FIREBASE_'] },
  { provider: 'aws', markers: ['serverless.yml', 'serverless.yaml', 'samconfig.toml', 'cdk.json', '.serverless'], dependencies: ['aws-sdk', 'serverless', 'aws-cdk-lib'], dependencyPrefixes: ['@aws-sdk/', 'aws-cdk-lib'], envPrefixes: ['AWS_'] },
  { provider: 'google-cloud', markers: ['app.yaml', 'cloudbuild.yaml', '.gcloudignore'], dependencies: [], dependencyPrefixes: ['@google-cloud/'], envPrefixes: ['GOOGLE_CLOUD_', 'GCLOUD_'] },
  { provider: 'azure', markers: ['host.json', 'azure.yaml'], dependencies: [], dependencyPrefixes: ['@azure/'], envPrefixes: ['AZURE_'] },
  { provider: 'railway', markers: ['railway.json', 'railway.toml', '.railway'], dependencies: ['@railway/cli'], dependencyPrefixes: [], envPrefixes: ['RAILWAY_'] },
  { provider: 'render', markers: ['render.yaml'], dependencies: [], dependencyPrefixes: [], envPrefixes: ['RENDER_'] },
  { provider: 'fly', markers: ['fly.toml'], dependencies: [], dependencyPrefixes: [], envPrefixes: ['FLY_'] },
  { provider: 'stripe', markers: [], dependencies: ['stripe'], dependencyPrefixes: ['@stripe/'], envPrefixes: ['STRIPE_'] },
]);

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function oneLine(value) {
  const result = String(value || '').trim();
  return result && !/[\r\n]/.test(result) ? result : '';
}

export function safeServiceEnvironmentEvidence(fileName, variableName) {
  const file = oneLine(fileName) || '<example-env-file>';
  const name = oneLine(variableName);
  return `${file}:${SENSITIVE_ENV_NAME_PATTERN.test(name) ? '<redacted-secret-variable>' : name}`;
}

function issue(issues, field, message) {
  issues.push(`${field} ${message}`);
}

function validateAllowedKeys(value, allowed, field, issues) {
  if (!isObject(value)) return;
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) issue(issues, `${field}.${key}`, 'is not allowed; project service mappings never store secrets or credential values');
  }
}

function validateSafeText(value, field, issues) {
  if (!oneLine(value)) {
    issue(issues, field, 'must be a non-empty one-line value');
    return;
  }
  if (SUSPICIOUS_SECRET_PATTERN.test(value)) {
    issue(issues, field, 'looks like secret material; store only a non-secret identity or logical reference');
  }
}

function isSafeEvidence(value) {
  const text = oneLine(value).replace(/\\/g, '/');
  if (!text || path.posix.isAbsolute(text) || path.win32.isAbsolute(text)) return false;
  return !text.split('/').includes('..');
}

export function serviceAccountKey(entry) {
  return `${String(entry?.provider || '').trim()}:${String(entry?.deviceId || '').trim()}`;
}

export function serviceAccountLoginLabel(entry) {
  const identity = entry?.loginIdentity || {};
  return identity.email || identity.username || identity.label || entry?.accountRef || '';
}

export function serviceAccountIsUsable(entry) {
  return ['recorded', 'verified'].includes(entry?.status);
}

function syncExists(target) {
  try {
    fs.statSync(target);
    return true;
  } catch {
    return false;
  }
}

function dependencyNames(packageJson) {
  return [...new Set([
    ...Object.keys(packageJson?.dependencies || {}),
    ...Object.keys(packageJson?.devDependencies || {}),
    ...Object.keys(packageJson?.optionalDependencies || {}),
    ...Object.keys(packageJson?.peerDependencies || {}),
  ])];
}

function environmentNames(content) {
  const names = new Set();
  for (const line of String(content || '').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (match) names.add(match[1]);
  }
  return [...names];
}

function safeProjectDependencyNames(root) {
  try {
    return dependencyNames(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')));
  } catch {
    return [];
  }
}

function safeProjectEnvironmentNames(root) {
  const results = [];
  for (const fileName of SAFE_ENV_FILE_NAMES) {
    const filePath = path.join(root, fileName);
    if (!syncExists(filePath)) continue;
    try {
      results.push({ fileName, names: environmentNames(fs.readFileSync(filePath, 'utf8')) });
    } catch {
      // Prompt enrichment is best-effort; no environment value is retained.
    }
  }
  return results;
}

function matchesDependency(name, rule) {
  return rule.dependencies.includes(name)
    || rule.dependencyPrefixes.some((prefix) => name === prefix || name.startsWith(prefix));
}

/**
 * Bounded current-project detection for prompt hooks. It reads only marker
 * existence, package dependency names, and variable names in example env
 * files. It never reads .env/.env.local/.dev.vars or returns their values.
 */
export function inspectProjectServiceUsageSync(rootPath) {
  const rawRoot = String(rootPath || '').trim();
  const root = rawRoot ? path.resolve(rawRoot) : '';
  if (!root || !syncExists(root)) {
    return { status: 'unavailable', providers: [], warnings: [] };
  }
  const packageNames = safeProjectDependencyNames(root);
  const environmentFiles = safeProjectEnvironmentNames(root);
  const providers = new Map();
  const addEvidence = (provider, evidence) => {
    const current = providers.get(provider) || { provider, evidence: [] };
    const key = `${evidence.kind}:${evidence.value}`;
    if (!current.evidence.some((item) => `${item.kind}:${item.value}` === key)) current.evidence.push(evidence);
    providers.set(provider, current);
  };
  for (const rule of PROJECT_SERVICE_PROVIDER_RULES) {
    for (const marker of rule.markers) {
      if (syncExists(path.join(root, marker))) addEvidence(rule.provider, { kind: 'marker', value: marker });
    }
    for (const dependency of packageNames) {
      if (matchesDependency(dependency, rule)) addEvidence(rule.provider, { kind: 'dependency', value: dependency });
    }
    for (const { fileName, names } of environmentFiles) {
      for (const name of names) {
        if (rule.envPrefixes.some((prefix) => name.startsWith(prefix))) {
          addEvidence(rule.provider, { kind: 'environment-name', value: safeServiceEnvironmentEvidence(fileName, name) });
        }
      }
    }
  }
  return {
    status: 'pass',
    providers: [...providers.values()]
      .map((entry) => ({
        ...entry,
        evidence: entry.evidence.sort((left, right) => `${left.kind}:${left.value}`.localeCompare(`${right.kind}:${right.value}`)),
      }))
      .sort((left, right) => left.provider.localeCompare(right.provider)),
    warnings: [],
  };
}

export function normalizeProjectServiceAccount(input = {}) {
  const provider = oneLine(input.provider).toLocaleLowerCase('en-US');
  const accountRef = oneLine(input.accountRef);
  const deviceId = oneLine(input.deviceId);
  const loginInput = isObject(input.loginIdentity) ? input.loginIdentity : {};
  const loginIdentity = Object.fromEntries(
    ['email', 'username', 'label']
      .map((key) => [key, oneLine(loginInput[key])])
      .filter(([, value]) => value),
  );
  const browserInput = isObject(input.browser) ? input.browser : null;
  const browser = browserInput
    ? Object.fromEntries(
      ['lane', 'profileRef', 'sessionRef']
        .map((key) => [key, oneLine(browserInput[key])])
        .filter(([, value]) => value),
    )
    : null;
  const evidence = [...new Set((Array.isArray(input.evidence) ? input.evidence : [])
    .map((value) => oneLine(value).replace(/\\/g, '/'))
    .filter(Boolean))].sort((left, right) => left.localeCompare(right));
  return {
    provider,
    accountRef,
    deviceId,
    loginIdentity,
    ...(browser && Object.keys(browser).length ? { browser } : {}),
    status: oneLine(input.status) || 'recorded',
    source: oneLine(input.source) || 'manual',
    ...(evidence.length ? { evidence } : {}),
    ...(oneLine(input.lastVerifiedAt) ? { lastVerifiedAt: oneLine(input.lastVerifiedAt) } : {}),
  };
}

export function validateProjectServiceAccounts(project, prefix, issues) {
  if (project.serviceAccounts === undefined) return;
  if (!Array.isArray(project.serviceAccounts)) {
    issue(issues, `${prefix} serviceAccounts`, 'must be an array');
    return;
  }
  const keys = new Set();
  for (const [index, rawEntry] of project.serviceAccounts.entries()) {
    const field = `${prefix} serviceAccounts[${index}]`;
    if (!isObject(rawEntry)) {
      issue(issues, field, 'must be an object');
      continue;
    }
    validateAllowedKeys(rawEntry, SERVICE_ACCOUNT_KEYS, field, issues);
    const provider = oneLine(rawEntry.provider).toLocaleLowerCase('en-US');
    const accountRef = oneLine(rawEntry.accountRef);
    const deviceId = oneLine(rawEntry.deviceId);
    if (!PROVIDER_PATTERN.test(provider)) issue(issues, `${field}.provider`, 'must be a lowercase provider ID');
    if (!ACCOUNT_REF_PATTERN.test(accountRef)) issue(issues, `${field}.accountRef`, 'must use provider:stable-alias');
    if (accountRef && provider && accountRef.split(':')[0] !== provider) {
      issue(issues, `${field}.accountRef`, 'must use the same provider prefix');
    }
    if (!ID_PATTERN.test(deviceId)) issue(issues, `${field}.deviceId`, 'must be a stable device ID');
    const key = serviceAccountKey({ provider, deviceId });
    if (keys.has(key)) issue(issues, field, 'duplicates another provider/device mapping');
    keys.add(key);

    const identity = rawEntry.loginIdentity;
    if (!isObject(identity)) {
      issue(issues, `${field}.loginIdentity`, 'must contain a non-secret email, username, or label');
    } else {
      validateAllowedKeys(identity, LOGIN_IDENTITY_KEYS, `${field}.loginIdentity`, issues);
      const identityValues = ['email', 'username', 'label'].map((keyName) => oneLine(identity[keyName])).filter(Boolean);
      if (!identityValues.length) issue(issues, `${field}.loginIdentity`, 'must contain email, username, or label');
      for (const keyName of ['email', 'username', 'label']) {
        if (identity[keyName] !== undefined) validateSafeText(identity[keyName], `${field}.loginIdentity.${keyName}`, issues);
      }
      if (oneLine(identity.email) && !EMAIL_PATTERN.test(oneLine(identity.email))) {
        issue(issues, `${field}.loginIdentity.email`, 'must be an email address; use label for non-email accounts');
      }
    }

    if (rawEntry.browser !== undefined) {
      if (!isObject(rawEntry.browser)) {
        issue(issues, `${field}.browser`, 'must be an object');
      } else {
        validateAllowedKeys(rawEntry.browser, BROWSER_KEYS, `${field}.browser`, issues);
        const lane = oneLine(rawEntry.browser.lane);
        if (!BROWSER_LANES.has(lane)) issue(issues, `${field}.browser.lane`, 'must be in-app-browser or chrome');
        validateSafeText(rawEntry.browser.sessionRef, `${field}.browser.sessionRef`, issues);
        if (lane === 'chrome') validateSafeText(rawEntry.browser.profileRef, `${field}.browser.profileRef`, issues);
        for (const keyName of ['profileRef', 'sessionRef']) {
          if (rawEntry.browser[keyName] !== undefined && !oneLine(rawEntry.browser[keyName])) {
            issue(issues, `${field}.browser.${keyName}`, 'must be one line');
          }
        }
      }
    }

    if (!PROJECT_SERVICE_ACCOUNT_STATUSES.includes(rawEntry.status)) {
      issue(issues, `${field}.status`, `must be one of: ${PROJECT_SERVICE_ACCOUNT_STATUSES.join(', ')}`);
    }
    if (!PROJECT_SERVICE_ACCOUNT_SOURCES.includes(rawEntry.source)) {
      issue(issues, `${field}.source`, `must be one of: ${PROJECT_SERVICE_ACCOUNT_SOURCES.join(', ')}`);
    }
    if (rawEntry.status === 'verified' && !oneLine(rawEntry.lastVerifiedAt)) {
      issue(issues, `${field}.lastVerifiedAt`, 'is required for verified mappings');
    }
    if (rawEntry.lastVerifiedAt !== undefined && !oneLine(rawEntry.lastVerifiedAt)) {
      issue(issues, `${field}.lastVerifiedAt`, 'must be ISO-8601');
    } else if (rawEntry.lastVerifiedAt !== undefined && !Number.isFinite(Date.parse(rawEntry.lastVerifiedAt))) {
      issue(issues, `${field}.lastVerifiedAt`, 'must be ISO-8601');
    }
    if (rawEntry.evidence !== undefined) {
      if (!Array.isArray(rawEntry.evidence)) {
        issue(issues, `${field}.evidence`, 'must be an array of safe relative references');
      } else {
        const evidence = rawEntry.evidence.map((value) => oneLine(value).replace(/\\/g, '/'));
        if (new Set(evidence).size !== evidence.length) issue(issues, `${field}.evidence`, 'must contain unique references');
        evidence.forEach((value, evidenceIndex) => {
          if (!isSafeEvidence(value)) issue(issues, `${field}.evidence[${evidenceIndex}]`, 'must be a relative non-secret reference');
          else if (SUSPICIOUS_SECRET_PATTERN.test(value)) issue(issues, `${field}.evidence[${evidenceIndex}]`, 'must not contain secret material');
        });
      }
    }
  }
}
