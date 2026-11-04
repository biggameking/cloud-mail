const SECRET_KEY_PATTERN = /(?:^|_)(?:api[-_]?key|private[-_]?key|password|secret|token|jwt|p8|credential[-_]?value)(?:$|_)/i;
const PRIVATE_VALUE_PATTERN = /-----BEGIN [^-]*(?:PRIVATE KEY|CERTIFICATE)-----|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/;
const ID_PATTERN = /^[a-z0-9][a-z0-9._:-]*$/;
const REFERENCE_PATTERN = /^[a-z0-9][a-z0-9._:/#-]*$/i;
const PLACEHOLDER_PATTERNS = [
  /\[(?:[A-Z0-9]+[_-]){1,}[A-Z0-9_-]+\]/g,
  /<(?:[A-Z0-9]+[_-]){1,}[A-Z0-9_-]+>/g,
  /\{\{[^{}\n]{1,120}\}\}/g,
  /<<[^<>\n]{1,120}>>/g,
  /\$\{[^{}\n]{1,120}\}/g,
  /\b(?:EXACT|ENTER|INSERT|YOUR)_[A-Z0-9_]{2,}\b/g,
  /\b(?:TODO|TBD|TBC|FIXME|PLACEHOLDER|REPLACE[ -](?:ME|THIS)|FILL[ -]IN)\b/gi,
];

export const CANDIDATE_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;
export const LOCALE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const SHA256_PATTERN = /^[a-f0-9]{64}$/;
export const POSITIVE_EVIDENCE_STATUSES = ['passed', 'verified'];
export const REQUIRED_METADATA_LIMITS = [
  'name',
  'subtitle',
  'description',
  'keywords',
  'promotionalText',
  'reviewNotes',
];

export function collectSecretFindings(value, pointer = '$', findings = []) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectSecretFindings(item, `${pointer}[${index}]`, findings));
    return findings;
  }
  if (!value || typeof value !== 'object') {
    if (typeof value === 'string' && PRIVATE_VALUE_PATTERN.test(value)) {
      findings.push({ path: pointer, reason: 'private credential material or JWT-like value' });
    }
    return findings;
  }
  for (const [key, child] of Object.entries(value)) {
    const childPointer = `${pointer}.${key}`;
    const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/-/g, '_');
    if (
      key !== 'credentialRef'
      && SECRET_KEY_PATTERN.test(normalizedKey)
      && child != null
      && child !== ''
    ) {
      findings.push({
        path: childPointer,
        reason: 'secret-bearing keys are forbidden; store only credentialRef',
      });
    }
    collectSecretFindings(child, childPointer, findings);
  }
  return findings;
}

export function utf8Bytes(value) {
  return Buffer.byteLength(String(value || ''), 'utf8');
}

export function characters(value) {
  return Array.from(String(value || '')).length;
}

export function arrayValue(value) {
  return Array.isArray(value) ? value : [];
}

export function objectValue(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

export function addIssue(issues, gate, code, message, state = 'blocked', location = '') {
  issues.push({ gate, code, state, message, ...(location ? { location } : {}) });
}

export function requiredString(value, issues, gate, code, label, location) {
  if (typeof value !== 'string' || !value.trim()) {
    addIssue(issues, gate, code, `${label} is required`, 'blocked', location);
    return false;
  }
  return true;
}

export function unresolvedPlaceholderTokens(value) {
  if (typeof value !== 'string' || !value) return [];
  const tokens = [];
  for (const pattern of PLACEHOLDER_PATTERNS) {
    pattern.lastIndex = 0;
    tokens.push(...value.matchAll(pattern));
  }
  return [...new Set(tokens.map((match) => match[0]))];
}

export function validateNoUnresolvedPlaceholders(
  value,
  issues,
  gate,
  code,
  label,
  location,
) {
  const tokens = unresolvedPlaceholderTokens(value);
  if (!tokens.length) return true;
  addIssue(
    issues,
    gate,
    code,
    `${label} contains unresolved placeholder token(s): ${tokens.join(', ')}`,
    'blocked',
    location,
  );
  return false;
}

export function uniqueIds(items, issues, gate, label) {
  const seen = new Set();
  for (const [index, item] of arrayValue(items).entries()) {
    if (!item?.id || !ID_PATTERN.test(item.id)) {
      addIssue(
        issues,
        gate,
        'INVALID_ID',
        `${label}[${index}] needs a stable lowercase id`,
        'blocked',
      );
      continue;
    }
    if (seen.has(item.id)) {
      addIssue(issues, gate, 'DUPLICATE_ID', `${label} repeats id ${item.id}`, 'blocked');
    }
    seen.add(item.id);
  }
  return seen;
}

export function statusIssue(issues, gate, value, label, location) {
  const status = value?.status || 'unknown';
  if (['confirmed', 'approved', 'passed', 'verified', 'not_applicable'].includes(status)) return;
  if (status === 'stale') {
    addIssue(issues, gate, 'STALE_EVIDENCE', `${label} is stale`, 'stale', location);
  } else if (status === 'blocked') {
    addIssue(issues, gate, 'DECLARED_BLOCKER', `${label} is blocked`, 'blocked', location);
  } else {
    addIssue(
      issues,
      gate,
      'DECISION_REQUIRED',
      `${label} is ${status}`,
      'awaiting_decision',
      location,
    );
  }
}

export function requiredPositiveDecisionValue(issues, gate, value, label, location) {
  const status = value?.status || 'unknown';
  statusIssue(issues, gate, value, label, location);
  if (status === 'not_applicable') {
    addIssue(
      issues,
      gate,
      'DECISION_VALUE_STATUS',
      `${label} cannot be not_applicable`,
      'blocked',
      location,
    );
  }
  requiredString(
    value?.value,
    issues,
    gate,
    'DECISION_VALUE_REQUIRED',
    `${label}.value`,
    location,
  );
}

export function evidenceGate(item) {
  const type = item?.type;
  const purpose = item?.purpose;
  if (purpose === 'capability-inventory') return 'G2';
  if (purpose === 'copyright-readback') return 'G3';
  if ([
    'app-privacy-assessment',
    'app-privacy-readback',
    'tracking-assessment',
    'tracking-readback',
    'encryption-assessment',
    'encryption-readback',
    'content-rights-audit',
    'age-rating-assessment',
    'age-rating-readback',
    'regional-availability-decision',
    'regional-availability-readback',
  ].includes(purpose)) return 'G5';
  if (['iap-catalog', 'iap-catalog-readback'].includes(purpose)) return 'G6';
  if (type === 'policy') return 'G0';
  if (['identity', 'capability'].includes(type)) return 'G2';
  if (type === 'metadata') return 'G3';
  if (['screenshot', 'asset'].includes(type)) return 'G4';
  if (['privacy', 'legal', 'compliance'].includes(type)) return 'G5';
  if (['monetization', 'iap'].includes(type)) return 'G6';
  if (type === 'binary') return 'G7';
  if (type === 'runtime') return 'G8';
  if (type === 'provider-readback' && purpose === 'testflight-distribution') return 'G8';
  if (type === 'provider-readback') return 'G9';
  if (type === 'approval' && purpose === 'release-approval') return 'G10';
  if (type === 'approval') return 'G9';
  if (type === 'storefront-readback') return 'G10';
  return 'G1';
}

export function officialAppleUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && (url.hostname === 'developer.apple.com' || url.hostname.endsWith('.developer.apple.com'));
  } catch {
    return false;
  }
}

export function screenshotSpecificationSource(source) {
  if (source?.kind !== 'screenshot-specifications' || !officialAppleUrl(source?.url)) {
    return false;
  }
  try {
    const url = new URL(source.url);
    return /^\/help\/app-store-connect\/reference\/app-information\/screenshot-specifications\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

export function secureWebUrl(value) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

export function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return Number.NaN;
  return Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
}

export function validateLogicalReference(value, issues, gate, code, label, required = false) {
  if (!value) {
    if (required) addIssue(issues, gate, code, `${label} is required`);
    return;
  }
  if (typeof value !== 'string' || !REFERENCE_PATTERN.test(value)) {
    addIssue(
      issues,
      gate,
      code,
      `${label} must be a logical reference, not raw contact or credential data`,
    );
  }
}
