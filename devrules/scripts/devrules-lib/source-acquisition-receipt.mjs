import crypto from 'node:crypto';

export const SOURCE_ACQUISITION_SCHEMA_VERSION = 1;
export const SOURCE_ACQUISITION_KIND = 'verified_source_acquisition_receipt';

const ACCESS = new Set(['ok','partial','login_required','verification_required','capability_unavailable','inaccessible','unavailable','error']);
const ACCESS_CLASS = new Set(['public','connector','authenticated_session','verified_archive','verified_mirror']);
const ATTEMPT = new Set(['ok','http_error','login_required','verification_required','capability_unavailable','inaccessible','unavailable','error']);
const SUBSTITUTE = new Set(['none','archive','mirror','repository_capture']);
const FRESHNESS = new Set(['current','historical','unknown']);
const OBJECT_TYPE = new Set(['article','status','page','post','video','repository','document','unknown']);
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:@/+\-]{0,239}$/;
const SHA256 = /^sha256:[a-f0-9]{64}$/;

export class SourceAcquisitionError extends Error {
  constructor(code, message, cause) {
    super(message, cause ? { cause } : undefined);
    this.name = 'SourceAcquisitionError';
    this.code = code;
  }
}

const fail = (code, message, cause) => {
  throw new SourceAcquisitionError(code, message, cause);
};

function object(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    fail('source-acquisition-invalid', `${label} must be a plain object`);
  }
  if (Object.keys(value).some((key) => ['__proto__','constructor','prototype'].includes(key))) {
    fail('source-acquisition-unsafe-key', `${label} contains an unsafe key`);
  }
  return value;
}

function keys(value, expected, label) {
  object(value, label);
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('source-acquisition-invalid', `${label} must contain exactly: ${wanted.join(', ')}`);
  }
  return value;
}

function canonical(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail('source-acquisition-invalid', 'Numbers must be finite');
    return value;
  }
  if (typeof value !== 'object' || seen.has(value)) fail('source-acquisition-invalid', 'Receipt must contain acyclic JSON values');
  seen.add(value);
  const output = Array.isArray(value)
    ? value.map((entry) => canonical(entry, seen))
    : Object.fromEntries(Object.keys(object(value, 'Receipt object')).sort().map((key) => {
      if (value[key] === undefined) fail('source-acquisition-invalid', 'Undefined values are forbidden');
      return [key, canonical(value[key], seen)];
    }));
  seen.delete(value);
  return output;
}

export const canonicalSourceAcquisitionJson = (value) => JSON.stringify(canonical(value));
export const sourceAcquisitionDigest = (value) => `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
const addressed = (domain, value) => sourceAcquisitionDigest(`${domain}\0${canonicalSourceAcquisitionJson(value)}`);

function text(value, label, { maximum = 500, nullable = false } = {}) {
  if (nullable && value === null) return null;
  if (typeof value !== 'string' || !value.trim() || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    fail('source-acquisition-invalid', `${label} is invalid`);
  }
  return value.trim();
}

function id(value, label, nullable = false) {
  if (nullable && value === null) return null;
  if (typeof value !== 'string' || !SAFE_ID.test(value)) fail('source-acquisition-invalid', `${label} is invalid`);
  return value;
}

function timestamp(value, label, nullable = false) {
  if (nullable && value === null) return null;
  let normalized = null;
  if (typeof value === 'string') {
    try { normalized = new Date(value).toISOString(); } catch { normalized = null; }
  }
  if (normalized !== value) fail('source-acquisition-invalid', `${label} is invalid`);
  return value;
}

function xIdentity(url) {
  if (!['x.com','www.x.com','twitter.com','www.twitter.com'].includes(url.hostname.toLowerCase())) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length < 3 || !['status','article'].includes(parts[1]) || !/^\d{8,24}$/.test(parts[2]) || !/^[A-Za-z0-9_]{1,30}$/.test(parts[0])) {
    fail('source-acquisition-x-url-invalid', 'X URL must identify one exact /<handle>/status/<id> or /<handle>/article/<id> object');
  }
  return { handle: `@${parts[0].toLowerCase()}`, objectType: parts[1], objectId: parts[2] };
}

function url(value, label, canonicalX = false) {
  text(value, label, { maximum: 2048 });
  let parsed;
  try { parsed = new URL(value); } catch (error) { fail('source-acquisition-url-invalid', `${label} is not a valid URL`, error); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !parsed.hostname) {
    fail('source-acquisition-url-invalid', `${label} must be credential-free HTTPS`);
  }
  parsed.hash = '';
  if (canonicalX) {
    const identity = xIdentity(parsed);
    if (identity) {
      parsed.hostname = 'x.com';
      parsed.port = '';
      parsed.search = '';
      parsed.pathname = `/${identity.handle.slice(1)}/${identity.objectType}/${identity.objectId}`;
    }
  }
  return parsed.toString();
}

function platform(value) {
  const host = new URL(value).hostname.toLowerCase();
  if (['x.com','www.x.com','twitter.com','www.twitter.com'].includes(host)) return 'x';
  if (host === 'github.com' || host.endsWith('.github.com')) return 'github';
  if (host === 'reddit.com' || host.endsWith('.reddit.com')) return 'reddit';
  if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') return 'youtube';
  return 'web';
}

function sameRequestedObject(requestedUrl, canonicalUrl) {
  const requested = new URL(requestedUrl);
  const canonical = new URL(canonicalUrl);
  const hostname = (value) => value.toLowerCase().replace(/^www\./, '');
  const pathname = (value) => value === '/' ? value : value.replace(/\/+$/, '');
  return requested.protocol === canonical.protocol
    && hostname(requested.hostname) === hostname(canonical.hostname)
    && requested.port === canonical.port
    && pathname(requested.pathname) === pathname(canonical.pathname);
}

function identity(value, requestedUrl) {
  keys(value, ['platform','objectType','objectId','author','title','publishedAt'], 'Source identity');
  const output = {
    platform: id(value.platform, 'Source identity platform'),
    objectType: value.objectType,
    objectId: id(value.objectId, 'Source identity objectId', true),
    author: text(value.author, 'Source identity author', { maximum: 160, nullable: true }),
    title: text(value.title, 'Source identity title', { maximum: 500, nullable: true }),
    publishedAt: timestamp(value.publishedAt, 'Source identity publishedAt', true),
  };
  if (output.platform !== platform(requestedUrl) || !OBJECT_TYPE.has(output.objectType)) {
    fail('source-acquisition-identity-mismatch', 'Source identity does not match requested URL');
  }
  const expected = xIdentity(new URL(requestedUrl));
  if (expected && (output.objectType !== expected.objectType || output.objectId !== expected.objectId || output.author?.toLowerCase() !== expected.handle)) {
    fail('source-acquisition-identity-mismatch', 'X identity must match the exact URL object ID, object type, and author handle');
  }
  if (expected?.objectType === 'article' && output.title === null) fail('source-acquisition-identity-mismatch', 'X Article identity requires a title');
  return output;
}

function attempts(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) fail('source-acquisition-invalid', 'Acquisition attempts must contain 1-12 entries');
  const output = value.map((entry, index) => {
    keys(entry, ['method','status','observedAt','httpStatus','reasonCode'], `Acquisition attempt ${index}`);
    if (!ATTEMPT.has(entry.status) || (entry.httpStatus !== null && (!Number.isInteger(entry.httpStatus) || entry.httpStatus < 100 || entry.httpStatus > 599))) {
      fail('source-acquisition-invalid', `Acquisition attempt ${index} is invalid`);
    }
    return {
      method: id(entry.method, `Acquisition attempt ${index} method`),
      status: entry.status,
      observedAt: timestamp(entry.observedAt, `Acquisition attempt ${index} observedAt`),
      httpStatus: entry.httpStatus,
      reasonCode: id(entry.reasonCode, `Acquisition attempt ${index} reasonCode`, true),
    };
  });
  if (output.some((entry, index) => index > 0 && entry.observedAt < output[index - 1].observedAt)) {
    fail('source-acquisition-invalid', 'Acquisition attempt timestamps must be monotonic');
  }
  return output;
}

function access(value) {
  keys(value, ['status','reader','readerVersion','accessClass','retrievedAt'], 'Acquisition access');
  if (!ACCESS.has(value.status) || !ACCESS_CLASS.has(value.accessClass)) fail('source-acquisition-invalid', 'Acquisition access is invalid');
  return {
    status: value.status,
    reader: id(value.reader, 'Acquisition reader'),
    readerVersion: text(value.readerVersion, 'Acquisition readerVersion', { maximum: 120, nullable: true }),
    accessClass: value.accessClass,
    retrievedAt: timestamp(value.retrievedAt, 'Acquisition retrievedAt'),
  };
}

function content(value) {
  keys(value, ['bodySha256','bodyChars','complete','firstAnchor','lastAnchor','structureAnchors'], 'Acquired content');
  if ((value.bodySha256 !== null && !SHA256.test(value.bodySha256)) || !Number.isSafeInteger(value.bodyChars) || value.bodyChars < 0 || value.bodyChars > 50_000_000 || typeof value.complete !== 'boolean' || !Array.isArray(value.structureAnchors) || value.structureAnchors.length > 8 || new Set(value.structureAnchors).size !== value.structureAnchors.length) {
    fail('source-acquisition-invalid', 'Acquired content is invalid');
  }
  const output = {
    bodySha256: value.bodySha256,
    bodyChars: value.bodyChars,
    complete: value.complete,
    firstAnchor: text(value.firstAnchor, 'Acquired content firstAnchor', { maximum: 240, nullable: true }),
    lastAnchor: text(value.lastAnchor, 'Acquired content lastAnchor', { maximum: 240, nullable: true }),
    structureAnchors: value.structureAnchors.map((entry, index) => text(entry, `Acquired content structure anchor ${index}`, { maximum: 240 })),
  };
  const complete = output.bodySha256 !== null && output.bodyChars > 0 && output.firstAnchor !== null && output.lastAnchor !== null;
  if (output.complete !== complete) fail('source-acquisition-content-inconsistent', 'complete content requires non-empty body identity plus first and last anchors');
  return output;
}

function substitution(value) {
  keys(value, ['kind','sourceUrl','capturedAt','freshness','objectIdMatched','authorMatched','titleMatched','anchorMatchCount'], 'Source substitution');
  if (!SUBSTITUTE.has(value.kind) || !FRESHNESS.has(value.freshness) || !Number.isInteger(value.anchorMatchCount) || value.anchorMatchCount < 0 || value.anchorMatchCount > 8 || typeof value.objectIdMatched !== 'boolean' || typeof value.authorMatched !== 'boolean' || (value.titleMatched !== null && typeof value.titleMatched !== 'boolean')) {
    fail('source-acquisition-invalid', 'Source substitution is invalid');
  }
  const output = {
    kind: value.kind,
    sourceUrl: value.sourceUrl === null ? null : url(value.sourceUrl, 'Source substitution URL'),
    capturedAt: timestamp(value.capturedAt, 'Source substitution capturedAt', true),
    freshness: value.freshness,
    objectIdMatched: value.objectIdMatched,
    authorMatched: value.authorMatched,
    titleMatched: value.titleMatched,
    anchorMatchCount: value.anchorMatchCount,
  };
  if (output.kind === 'none') {
    const expected = { sourceUrl: null, capturedAt: null, freshness: 'current', objectIdMatched: true, authorMatched: true, titleMatched: true, anchorMatchCount: 0 };
    if (Object.entries(expected).some(([key, expectedValue]) => output[key] !== expectedValue)) fail('source-acquisition-substitution-inconsistent', 'No-substitution record is inconsistent');
  } else if (output.sourceUrl === null) {
    fail('source-acquisition-substitution-inconsistent', 'Substitute source URL is required');
  }
  return output;
}

function limitations(value) {
  if (!Array.isArray(value) || value.length > 16 || new Set(value).size !== value.length) fail('source-acquisition-invalid', 'Source limitations are invalid');
  return value.map((entry, index) => text(entry, `Source limitation ${index}`, { maximum: 500 }));
}

function xAllowed({ identity: sourceIdentity, access: selected, content: body, substitution: replacement }) {
  if (!['public','connector','authenticated_session','verified_archive','verified_mirror'].includes(selected.accessClass)) return false;
  if (replacement.kind === 'none') return ['agent-reach.twitter-cli','agent-reach.opencli','browser.in-app','browser.exact-profile'].includes(selected.reader);
  return ['verified_archive','verified_mirror'].includes(selected.accessClass)
    && replacement.objectIdMatched
    && replacement.authorMatched
    && (sourceIdentity.objectType === 'article' ? replacement.titleMatched === true : replacement.titleMatched !== false)
    && replacement.anchorMatchCount >= 2
    && replacement.freshness !== 'unknown'
    && body.structureAnchors.length >= replacement.anchorMatchCount;
}

function disposition(receipt) {
  const complete = receipt.access.status === 'ok' && receipt.content.complete && receipt.content.bodySha256 !== null && receipt.content.bodyChars > 0;
  return complete && (receipt.identity.platform !== 'x' || xAllowed(receipt)) ? 'interpretation_allowed' : 'blocked';
}

export function buildVerifiedSourceAcquisitionReceipt(input) {
  keys(input, ['requestedUrl','canonicalUrl','identity','attempts','access','content','substitution','limitations','recordedAt'], 'Source acquisition input');
  const requestedUrl = url(input.requestedUrl, 'Requested URL');
  const canonicalUrl = url(input.canonicalUrl, 'Canonical URL', true);
  if (platform(requestedUrl) === 'x') {
    if (canonicalUrl !== url(requestedUrl, 'Requested URL', true)) fail('source-acquisition-canonical-url-mismatch', 'Canonical X URL does not match the requested object identity');
  } else if (!sameRequestedObject(requestedUrl, canonicalUrl)) {
    fail('source-acquisition-canonical-url-mismatch', 'Canonical URL must preserve the requested host and object path');
  }
  const normalized = {
    schemaVersion: SOURCE_ACQUISITION_SCHEMA_VERSION,
    kind: SOURCE_ACQUISITION_KIND,
    requestedUrl,
    canonicalUrl,
    identity: identity(input.identity, requestedUrl),
    attempts: attempts(input.attempts),
    access: access(input.access),
    content: content(input.content),
    substitution: substitution(input.substitution),
    limitations: limitations(input.limitations),
    recordedAt: timestamp(input.recordedAt, 'Source acquisition recordedAt'),
  };
  const last = normalized.attempts.at(-1);
  if (last.observedAt > normalized.recordedAt || normalized.access.retrievedAt > normalized.recordedAt || (normalized.substitution.capturedAt !== null && normalized.substitution.capturedAt > normalized.recordedAt)) fail('source-acquisition-chronology-invalid', 'Source acquisition timestamps exceed recordedAt');
  if (last.method !== normalized.access.reader || (normalized.access.status === 'ok') !== (last.status === 'ok')) fail('source-acquisition-attempt-mismatch', 'Final attempt and selected access do not agree');
  const substituted = normalized.substitution.kind !== 'none';
  if (substituted !== ['verified_archive','verified_mirror'].includes(normalized.access.accessClass)) fail('source-acquisition-substitution-inconsistent', 'Substitution and access class do not agree');
  if (substituted && (normalized.substitution.capturedAt === null || normalized.limitations.length < 1)) fail('source-acquisition-substitution-inconsistent', 'Substitute sources require capturedAt and an explicit limitation');
  if (normalized.substitution.freshness === 'historical' && !normalized.limitations.some((entry) => /histor|历史|fresh|current/i.test(entry))) fail('source-acquisition-substitution-inconsistent', 'Historical substitution requires a freshness limitation');
  const body = { ...normalized, disposition: disposition(normalized), externalWrites: 0, credentialsPersisted: false };
  return { ...body, receiptId: addressed('devrules.verified-source-acquisition-receipt.v1', body) };
}

export function validateVerifiedSourceAcquisitionReceipt(receipt) {
  keys(receipt, ['schemaVersion','kind','requestedUrl','canonicalUrl','identity','attempts','access','content','substitution','limitations','recordedAt','disposition','externalWrites','credentialsPersisted','receiptId'], 'Source acquisition receipt');
  if (receipt.schemaVersion !== SOURCE_ACQUISITION_SCHEMA_VERSION || receipt.kind !== SOURCE_ACQUISITION_KIND || !SHA256.test(receipt.receiptId || '') || receipt.externalWrites !== 0 || receipt.credentialsPersisted !== false) fail('source-acquisition-invalid', 'Source acquisition receipt envelope is invalid');
  const rebuilt = buildVerifiedSourceAcquisitionReceipt(Object.fromEntries(['requestedUrl','canonicalUrl','identity','attempts','access','content','substitution','limitations','recordedAt'].map((key) => [key, receipt[key]])));
  if (canonicalSourceAcquisitionJson(rebuilt) !== canonicalSourceAcquisitionJson(receipt)) fail('source-acquisition-tampered', 'Source acquisition receipt does not match its derivation');
  return receipt;
}

export function assertSourceInterpretationAllowed(receipt) {
  validateVerifiedSourceAcquisitionReceipt(receipt);
  if (receipt.disposition !== 'interpretation_allowed') fail('source-interpretation-blocked', 'Source summary, comparison, and system conclusions require an interpretation_allowed receipt');
  return receipt;
}
