import crypto from 'node:crypto';
import net from 'node:net';
import { assertNoKnownSecrets } from '../retrospective-privacy.mjs';

const AXES = Object.freeze({
  color: /^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i,
  'font-family': /^(?:serif|sans-serif|monospace|system-ui|cursive|fantasy)$/,
  'font-size': /^\d{1,3}(?:\.\d{1,3})?(?:px|rem|em)$/,
  'font-weight': /^(?:[1-9]00|normal|bold)$/,
  spacing: /^\d{1,4}(?:\.\d{1,3})?(?:px|rem|em)$/,
  radius: /^\d{1,4}(?:\.\d{1,3})?(?:px|rem|em|%)$/,
  'border-width': /^\d{1,3}(?:\.\d{1,3})?(?:px|rem|em)$/,
  'shadow-count': /^\d{1,2}$/,
  'breakpoint-width': /^\d{2,5}px$/,
  'transition-duration': /^\d{1,5}(?:\.\d{1,3})?(?:ms|s)$/,
  'contrast-ratio': /^(?:\d|1\d|20)(?:\.\d{1,3})?$|^21(?:\.0{1,3})?$/,
});
const STATES = ['complete', 'partial', 'failed', 'blocked'];
const HASH = /^sha256:[a-f0-9]{64}$/;
const SENSITIVE_KEY = /^(?:authorization|cookie|set-cookie|headers?|api[_-]?key|access[_-]?token|refresh[_-]?token|token|password|passwd|secret|client[_-]?secret|private[_-]?key|connection[_-]?string|database[_-]?url|dsn)$/i;
export const REFERENCE_OBSERVATION_LIMITS = Object.freeze({
  network: false, authentication: false, screenshots: false, interaction: false,
  remoteBrowser: false, externalModel: false, internalDiscovery: false,
  productWrites: false, preferenceWrites: false, authorityPromotion: false,
});

function fail(code) { throw new Error(`Design Hub reference observation rejected: ${code}`); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function exact(value, keys) {
  if (!object(value) || Object.keys(value).length !== keys.length || keys.some((key) => !Object.hasOwn(value, key))) fail('contract-fields');
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (object(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
}
function digest(value) { return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`; }

// Scan even discarded fields before projection; failure messages never echo
// field names, source text, URLs or values. This accepts JSON data, not objects
// with custom serialization, accessors, prototypes, functions or cycles.
function inspectInput(value) {
  let nodes = 0, bytes = 0;
  const ancestors = new Set();
  function walk(item, depth) {
    if (++nodes > 20_000 || depth > 16) fail('input-budget');
    if (typeof item === 'string') {
      bytes += Buffer.byteLength(item);
      if (item.length > 16_384 || bytes > 1_048_576) fail('input-budget');
      if (assertNoKnownSecrets(item).length || /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\//i.test(item)
        || /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}\b/.test(item)
        || /\bAKIA[A-Z0-9]{16}\b/.test(item)
        || /https?:\/\/[^\s/@]+:[^\s/@]+@/i.test(item)
        || /\b(?:TOKEN|SECRET|PASSWORD|API_KEY)\s*[:=]\s*\S+/i.test(item)) fail('sensitive-input');
    } else if (item !== null && typeof item === 'object') {
      if (ancestors.has(item)) fail('cyclic-input');
      if (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null) fail('json-data-required');
      ancestors.add(item);
      for (const key of Reflect.ownKeys(item)) {
        if (typeof key !== 'string' || key.length > 256) fail('json-data-required');
        if (SENSITIVE_KEY.test(key)) fail('sensitive-input');
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (descriptor.get || descriptor.set) fail('json-data-required');
        walk(descriptor.value, depth + 1);
      }
      ancestors.delete(item);
    } else if (!['boolean', 'number'].includes(typeof item) && item !== null) fail('json-data-required');
    else if (typeof item === 'number' && !Number.isFinite(item)) fail('json-data-required');
  }
  walk(value, 0);
}
function sourceDigest(source) {
  if (!object(source) || source.access !== 'public' || source.rightsMode !== 'reference-only'
    || !/^[a-f0-9]{40}$/.test(source.revision)) fail('source-contract');
  let url;
  try { url = new URL(source.url); } catch { fail('source-url'); }
  const hostname = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')
    || net.isIP(hostname.replace(/^\[|\]$/g, '')) || !hostname.includes('.')
    || /(?:^|\.)(?:localhost|local|internal|test|invalid|onion)$/.test(hostname)
    || hostname.endsWith('.')) fail('source-url');
  // Hostname syntax is not DNS/redirect validation. There is no fetch here;
  // this digest cannot authorize a collector or prove public network reachability.
  return digest({ url: url.href, revision: source.revision, rightsMode: source.rightsMode });
}
function validFact(fact) {
  return object(fact) && Object.hasOwn(AXES, fact.axis) && typeof fact.value === 'string'
    && AXES[fact.axis].test(fact.value) && Number.isSafeInteger(fact.count) && fact.count > 0 && fact.count <= 1_000_000;
}
function validObservedAt(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}
function deriveStatus(status, collectors) {
  if (status === 'blocked' || collectors.some((item) => item.status === 'blocked')) return 'blocked';
  if (status === 'failed' || !collectors.some((item) => item.facts.length)) return 'failed';
  if (status !== 'complete' || collectors.some((item) => item.status !== 'complete' || item.droppedCount > 0 || !item.facts.length)) return 'partial';
  return 'complete';
}

export function sanitizeReferenceObservation(input) {
  inspectInput(input);
  if (!object(input) || input.schemaVersion !== 1 || !STATES.includes(input.status)
    || !validObservedAt(input.observedAt) || !Array.isArray(input.collectors)
    || input.collectors.length < 1 || input.collectors.length > 32) fail('input-contract');
  const provenance = sourceDigest(input.source);
  const ids = new Set();
  const collectors = input.collectors.map((collector) => {
    if (!object(collector) || !/^[a-z][a-z0-9-]{0,63}$/.test(collector.id)
      || ids.has(collector.id) || !STATES.includes(collector.status)
      || !Array.isArray(collector.observations) || collector.observations.length > 2048) fail('collector-contract');
    ids.add(collector.id);
    const facts = collector.observations.filter(validFact).map(({axis, value, count}) => ({axis, value, count}))
      .sort((a,b) => a.axis.localeCompare(b.axis, 'en') || a.value.localeCompare(b.value, 'en') || a.count-b.count);
    // Collector names are input identity and may contain product names.
    return { collectorRef: digest(collector.id), status: collector.status,
      facts: ['blocked','failed'].includes(collector.status) ? [] : facts,
      droppedCount: collector.observations.length - facts.length };
  }).sort((a,b) => a.collectorRef.localeCompare(b.collectorRef, 'en'));
  const observation = { schemaVersion: 1, kind: 'reference-observation',
    authority: 'non-authoritative-reference', rightsMode: 'reference-only',
    inputDigest: digest(input), sourceDigest: provenance, observedAt: input.observedAt,
    inputStatus: input.status, status: deriveStatus(input.status, collectors),
    collectors, limits: { ...REFERENCE_OBSERVATION_LIMITS } };
  return { ...observation, observationDigest: digest(observation) };
}

export function validateReferenceObservation(value) {
  inspectInput(value);
  exact(value,['schemaVersion','kind','authority','rightsMode','inputDigest','sourceDigest','observedAt','inputStatus','status','collectors','limits','observationDigest']);
  if (value.schemaVersion !== 1 || value.kind !== 'reference-observation' || value.authority !== 'non-authoritative-reference'
    || value.rightsMode !== 'reference-only' || !HASH.test(value.inputDigest) || !HASH.test(value.sourceDigest)
    || !validObservedAt(value.observedAt)
    || !STATES.includes(value.inputStatus) || !Array.isArray(value.collectors) || !value.collectors.length || value.collectors.length > 32) fail('observation-contract');
  exact(value.limits,Object.keys(REFERENCE_OBSERVATION_LIMITS));
  if (Object.values(value.limits).some((enabled) => enabled !== false)) fail('collector-disabled');
  const ids = new Set();
  for (const collector of value.collectors) {
    exact(collector,['collectorRef','status','facts','droppedCount']);
    if (!HASH.test(collector.collectorRef) || ids.has(collector.collectorRef) || !STATES.includes(collector.status)
      || !Number.isSafeInteger(collector.droppedCount) || collector.droppedCount < 0
      || !Array.isArray(collector.facts) || collector.facts.length > 2048) fail('collector-contract');
    ids.add(collector.collectorRef);
    if (['blocked','failed'].includes(collector.status) && collector.facts.length) fail('failed-collector-facts');
    for (const fact of collector.facts) { exact(fact,['axis','value','count']); if (!validFact(fact)) fail('observation-fact'); }
  }
  if (deriveStatus(value.inputStatus,value.collectors) !== value.status) fail('false-success');
  const { observationDigest, ...payload } = value;
  if (digest(payload) !== observationDigest) fail('digest-mismatch');
  return { kind:'reference-observation', status:'valid', digest:observationDigest };
}
