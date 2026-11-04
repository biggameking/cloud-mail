import fs from 'node:fs/promises';

import { atomicWriteFile } from './safe-files.mjs';
import {
  assertPrivacySafe,
  boundedText,
  canonicalize,
  canonicalJson,
  contentFingerprint,
  exactKeys,
  isoDateTime,
  resolveProjectChild,
  safeIdentifier,
} from './untrusted-intake.mjs';

export const ACQUISITION_RECEIPT_SCHEMA_VERSION = 1;

const INPUT_KEYS = [
  'schemaVersion',
  'channel',
  'provider',
  'candidateBackends',
  'activeBackend',
  'probeStatus',
  'authBoundary',
  'readOnly',
  'fallbackUsed',
  'limitations',
  'retrievedAt',
  'canonicalUrl',
  'contentHash',
  'probe',
];
const PROBE_KEYS = ['executed', 'method', 'checkedAt', 'evidenceRef'];
const CHANNELS = new Set(['github', 'twitter', 'reddit', 'v2ex', 'web', 'other']);
const PROVIDERS = new Set(['agent-reach', 'connector', 'platform-cli', 'browser', 'other']);
const PROBE_STATUSES = new Set([
  'available',
  'partial',
  'auth-required',
  'rate-limited',
  'unavailable',
  'error',
]);
const AUTH_BOUNDARIES = new Set(['public', 'existing-session', 'explicit-user-auth', 'none']);
const PROBE_METHODS = new Set(['doctor', 'api', 'connector', 'browser', 'command']);

function enumValue(value, allowed, label) {
  const text = boundedText(value, label, { min: 1, max: 80 });
  if (!allowed.has(text)) throw new Error(`${label} has unsupported value: ${text}`);
  return text;
}
function backend(value, label) {
  const text = boundedText(value, label, { min: 1, max: 100 });
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._:+-]*$/.test(text)) {
    throw new Error(`${label} must be a safe backend label`);
  }
  return text;
}

function normalizeBackends(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) {
    throw new Error('candidateBackends must contain 1-20 entries');
  }
  const result = value.map((item, index) => backend(item, `candidateBackends[${index}]`));
  if (new Set(result).size !== result.length) throw new Error('candidateBackends must be unique');
  return result;
}

function normalizeLimitations(value) {
  if (!Array.isArray(value) || value.length > 20) {
    throw new Error('limitations must contain at most 20 entries');
  }
  return [...new Set(value.map((item, index) => (
    boundedText(item, `limitations[${index}]`, { min: 3, max: 300 })
  )))].sort();
}

function normalizeProbe(value) {
  exactKeys(value, PROBE_KEYS, 'probe');
  if (typeof value.executed !== 'boolean') throw new Error('probe.executed must be boolean');
  return {
    executed: value.executed,
    method: enumValue(value.method, PROBE_METHODS, 'probe.method'),
    checkedAt: isoDateTime(value.checkedAt, 'probe.checkedAt'),
    evidenceRef: safeIdentifier(value.evidenceRef, 'probe.evidenceRef', { max: 128 }),
  };
}

function normalizeCanonicalUrl(value) {
  if (value == null) return null;
  const text = boundedText(value, 'canonicalUrl', { min: 8, max: 500 });
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    throw new Error('canonicalUrl must be a valid URL');
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
    throw new Error('canonicalUrl must use http or https');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('canonicalUrl must not contain credentials, query parameters, or fragments');
  }
  return parsed.toString();
}

function normalizeContentHash(value) {
  if (value == null) return null;
  const text = boundedText(value, 'contentHash', { min: 71, max: 71 }).toLowerCase();
  if (!/^sha256:[a-f0-9]{64}$/.test(text)) throw new Error('contentHash must use sha256:<64-hex>');
  return text;
}

function assertReceiptSemantics(receipt) {
  const activeRequired = ['available', 'partial', 'rate-limited'].includes(receipt.probeStatus);
  if (activeRequired && !receipt.activeBackend) {
    throw new Error(`${receipt.probeStatus} requires activeBackend`);
  }
  if (!activeRequired && receipt.activeBackend) {
    throw new Error(`${receipt.probeStatus} must not claim activeBackend`);
  }
  if (receipt.activeBackend && !receipt.candidateBackends.includes(receipt.activeBackend)) {
    throw new Error('activeBackend must appear in candidateBackends');
  }
  if (activeRequired && receipt.probe.executed !== true) {
    throw new Error(`${receipt.probeStatus} requires a real executed probe`);
  }
  if (!activeRequired && receipt.probe.executed === false && receipt.probeStatus === 'error') {
    throw new Error('error requires an attempted probe');
  }
  if (receipt.fallbackUsed) {
    if (!receipt.activeBackend || receipt.candidateBackends.length < 2
        || receipt.activeBackend === receipt.candidateBackends[0]) {
      throw new Error('fallbackUsed requires a non-primary activeBackend');
    }
  } else if (receipt.activeBackend && receipt.activeBackend !== receipt.candidateBackends[0]) {
    throw new Error('non-primary activeBackend must set fallbackUsed=true');
  }
  if (receipt.probeStatus !== 'available' && receipt.limitations.length === 0) {
    throw new Error(`${receipt.probeStatus} requires at least one limitation`);
  }
  if (receipt.authBoundary === 'none' && !['unavailable', 'error'].includes(receipt.probeStatus)) {
    throw new Error('authBoundary=none is valid only when no usable acquisition path exists');
  }
  if (receipt.contentHash && !receipt.canonicalUrl) {
    throw new Error('contentHash requires canonicalUrl');
  }
}

export function normalizeAcquisitionReceipt(raw) {
  exactKeys(raw, INPUT_KEYS, 'acquisition receipt input');
  if (raw.schemaVersion !== ACQUISITION_RECEIPT_SCHEMA_VERSION) {
    throw new Error(`schemaVersion must be ${ACQUISITION_RECEIPT_SCHEMA_VERSION}`);
  }
  if (raw.readOnly !== true) throw new Error('acquisition receipt must be readOnly=true');
  if (typeof raw.fallbackUsed !== 'boolean') throw new Error('fallbackUsed must be boolean');
  const normalizedInput = canonicalize({
    schemaVersion: ACQUISITION_RECEIPT_SCHEMA_VERSION,
    channel: enumValue(raw.channel, CHANNELS, 'channel'),
    provider: enumValue(raw.provider, PROVIDERS, 'provider'),
    candidateBackends: normalizeBackends(raw.candidateBackends),
    activeBackend: raw.activeBackend == null ? null : backend(raw.activeBackend, 'activeBackend'),
    probeStatus: enumValue(raw.probeStatus, PROBE_STATUSES, 'probeStatus'),
    authBoundary: enumValue(raw.authBoundary, AUTH_BOUNDARIES, 'authBoundary'),
    readOnly: true,
    fallbackUsed: raw.fallbackUsed,
    limitations: normalizeLimitations(raw.limitations),
    retrievedAt: isoDateTime(raw.retrievedAt, 'retrievedAt'),
    canonicalUrl: normalizeCanonicalUrl(raw.canonicalUrl),
    contentHash: normalizeContentHash(raw.contentHash),
    probe: normalizeProbe(raw.probe),
  });
  assertReceiptSemantics(normalizedInput);
  assertPrivacySafe(normalizedInput, 'acquisition receipt', { allowUrls: true });
  const fingerprint = contentFingerprint(normalizedInput);
  const receipt = canonicalize({
    ...normalizedInput,
    recordType: 'external-acquisition-receipt',
    receiptId: `acquisition-${fingerprint.slice(0, 20)}`,
    fingerprint: `sha256:${fingerprint}`,
  });
  assertPrivacySafe(receipt, 'acquisition receipt', { allowUrls: true });
  return receipt;
}

export async function runAcquisitionReceipt(options) {
  if (!options.repo) throw new Error('--repo <path> is required');
  if (!options.input) throw new Error('--input <repo-relative-json> is required');
  const input = await resolveProjectChild(options.repo, options.input, {
    label: 'input',
    mustExist: true,
    file: true,
  });
  const raw = JSON.parse(await fs.readFile(input.target, 'utf8'));
  const receipt = normalizeAcquisitionReceipt(raw);
  const content = canonicalJson(receipt);
  let output = null;
  if (options.output) {
    output = await resolveProjectChild(options.repo, options.output, { label: 'output' });
    if (output.normalized === input.normalized) throw new Error('output must differ from input');
    if (!output.normalized.endsWith('.json')) throw new Error('output must use a .json extension');
  }
  if (options.apply === true && !output) throw new Error('--apply requires --out <repo-relative-json>');
  let status = 'dry-run';
  if (output?.exists) {
    const current = await fs.readFile(output.target, 'utf8');
    if (current !== content) throw new Error(`output exists with different content: ${output.normalized}`);
    status = 'current';
  } else if (options.apply === true) {
    await atomicWriteFile(output.target, content);
    status = 'written';
  }
  return {
    schemaVersion: 1,
    command: 'external-acquisition-receipt',
    status,
    applied: status === 'written',
    input: input.normalized,
    output: output?.normalized ?? null,
    receipt,
  };
}
