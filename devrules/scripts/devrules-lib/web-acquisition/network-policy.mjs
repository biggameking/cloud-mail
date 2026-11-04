import dns from 'node:dns/promises';
import net from 'node:net';

import { WebAcquisitionError } from './contract.mjs';

const BLOCKED_HOST_SUFFIXES = Object.freeze(['.localhost', '.local', '.internal', '.home.arpa']);

function ipv4Number(address) {
  const parts = String(address).split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
  return parts.reduce((value, part) => ((value << 8) | Number(part)) >>> 0, 0) >>> 0;
}

function expandIpv6(address) {
  let value = String(address).toLowerCase().split('%')[0];
  const mapped = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(value);
  if (mapped) {
    const ipv4 = ipv4Number(mapped[2]);
    if (ipv4 == null) return null;
    value = `${mapped[1]}${((ipv4 >>> 16) & 0xffff).toString(16)}:${(ipv4 & 0xffff).toString(16)}`;
  }
  if (!/^[0-9a-f:]+$/.test(value) || (value.match(/::/g) || []).length > 1) return null;
  const [leftText, rightText] = value.split('::');
  const left = leftText ? leftText.split(':') : [];
  const right = rightText ? rightText.split(':') : [];
  const missing = 8 - left.length - right.length;
  if ((value.includes('::') && missing < 1) || (!value.includes('::') && missing !== 0)) return null;
  const groups = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.map((group) => Number.parseInt(group, 16));
}

function ipv6Number(address) {
  const groups = expandIpv6(address);
  if (!groups) return null;
  return groups.reduce((value, group) => (value << 16n) | BigInt(group), 0n);
}

function cidrMatch(address, cidr) {
  const [base, prefixText] = String(cidr).split('/');
  const family = net.isIP(address);
  if (!family || net.isIP(base) !== family) return false;
  const bits = family === 4 ? 32 : 128;
  const prefix = prefixText === undefined ? bits : Number(prefixText);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > bits) return false;
  const candidate = family === 4 ? BigInt(ipv4Number(address)) : ipv6Number(address);
  const origin = family === 4 ? BigInt(ipv4Number(base)) : ipv6Number(base);
  if (candidate == null || origin == null) return false;
  if (prefix === 0) return true;
  const shift = BigInt(bits - prefix);
  return (candidate >> shift) === (origin >> shift);
}

const BLOCKED_IPV4 = Object.freeze([
  ['0.0.0.0/8', 'unspecified-current-network'],
  ['10.0.0.0/8', 'private-network'],
  ['100.64.0.0/10', 'shared-address-space'],
  ['127.0.0.0/8', 'loopback'],
  ['169.254.0.0/16', 'link-local'],
  ['172.16.0.0/12', 'private-network'],
  ['192.0.0.0/24', 'ietf-protocol-reservation'],
  ['192.0.2.0/24', 'documentation-network'],
  ['192.88.99.0/24', 'deprecated-relay'],
  ['192.168.0.0/16', 'private-network'],
  ['198.18.0.0/15', 'benchmark-network'],
  ['198.51.100.0/24', 'documentation-network'],
  ['203.0.113.0/24', 'documentation-network'],
  ['224.0.0.0/4', 'multicast'],
  ['240.0.0.0/4', 'reserved-network'],
]);

const BLOCKED_IPV6 = Object.freeze([
  ['::/128', 'unspecified'],
  ['::1/128', 'loopback'],
  ['100::/64', 'discard-only'],
  ['2001:2::/48', 'benchmark-network'],
  ['2001:10::/28', 'deprecated-orchid'],
  ['2001:db8::/32', 'documentation-network'],
  ['fc00::/7', 'unique-local'],
  ['fe80::/10', 'link-local'],
  ['ff00::/8', 'multicast'],
]);

function normalizedAllowRanges(values = []) {
  return values.map((value) => {
    const text = String(value || '');
    const [address, prefixText] = text.split('/');
    const family = net.isIP(address);
    const prefix = Number(prefixText);
    if (!family || !Number.isInteger(prefix) || prefix < (family === 4 ? 24 : 64) || prefix > (family === 4 ? 32 : 128)) {
      throw new WebAcquisitionError('WEB_ALLOW_RANGE_TOO_BROAD', `web allow-range must be a narrow IPv4 /24+ or IPv6 /64+: ${text}`);
    }
    return `${address}/${prefix}`;
  });
}

export function classifyWebAddress(address, options = {}) {
  const family = net.isIP(address);
  if (!family) return { allowed: false, address, family: 0, reason: 'invalid-address', allowRange: null };
  const allowRanges = normalizedAllowRanges(options.allowRanges || []);
  const allowRange = allowRanges.find((range) => cidrMatch(address, range));
  if (allowRange) return { allowed: true, address, family, reason: 'explicit-narrow-allow-range', allowRange };
  if (family === 6) {
    const groups = expandIpv6(address);
    if (groups?.slice(0, 6).every((group, index) => group === [0, 0, 0, 0, 0, 0xffff][index])) {
      const mapped = `${groups[6] >>> 8}.${groups[6] & 255}.${groups[7] >>> 8}.${groups[7] & 255}`;
      const mappedResult = classifyWebAddress(mapped, options);
      return { ...mappedResult, address, family: 6, reason: `ipv4-mapped-${mappedResult.reason}` };
    }
  }
  const blocked = (family === 4 ? BLOCKED_IPV4 : BLOCKED_IPV6).find(([range]) => cidrMatch(address, range));
  return blocked
    ? { allowed: false, address, family, reason: blocked[1], allowRange: null }
    : { allowed: true, address, family, reason: 'public-address', allowRange: null };
}

export function normalizePublicWebUrl(input) {
  let url;
  try { url = new URL(String(input || '')); }
  catch { throw new WebAcquisitionError('WEB_URL_INVALID', 'web source must be an absolute HTTP(S) URL'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new WebAcquisitionError('WEB_SCHEME_BLOCKED', `web scheme is not allowed: ${url.protocol}`);
  if (url.username || url.password) throw new WebAcquisitionError('WEB_URL_CREDENTIALS_BLOCKED', 'credentials embedded in a URL are not allowed');
  url.hash = '';
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    throw new WebAcquisitionError('WEB_HOST_BLOCKED', `local or special-use web host is blocked: ${host || '(empty)'}`);
  }
  return url;
}

async function defaultResolver(hostname) {
  return dns.lookup(hostname, { all: true, verbatim: true });
}

function addressHostname(url) {
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
}

export async function resolvePublicWebTarget(input, options = {}) {
  const url = input instanceof URL ? normalizePublicWebUrl(input.href) : normalizePublicWebUrl(input);
  const hostname = addressHostname(url);
  const literalFamily = net.isIP(hostname);
  const raw = literalFamily
    ? [{ address: hostname, family: literalFamily }]
    : await (options.resolver || defaultResolver)(hostname);
  const addresses = (Array.isArray(raw) ? raw : [raw]).map((entry) => (
    typeof entry === 'string' ? { address: entry, family: net.isIP(entry) } : entry
  ));
  if (!addresses.length) throw new WebAcquisitionError('WEB_DNS_EMPTY', `web host resolved to no addresses: ${hostname}`);
  const classified = addresses.map(({ address }) => classifyWebAddress(address, { allowRanges: options.allowRanges }));
  const blocked = classified.filter(({ allowed }) => !allowed);
  if (blocked.length) {
    throw new WebAcquisitionError('WEB_SSRF_BLOCKED', `web host resolved to a blocked address class: ${hostname}`, {
      host: hostname,
      reasons: [...new Set(blocked.map(({ reason }) => reason))],
    });
  }
  return {
    url,
    host: hostname,
    addresses: classified.map(({ address, family, reason, allowRange }) => ({ address, family, reason, allowRange })),
    selectedAddress: classified[0].address,
    selectedFamily: classified[0].family,
  };
}

export function assertHostedFetchConsent(target, options = {}) {
  if (options.allowHostedProvider !== true) {
    throw new WebAcquisitionError('WEB_HOSTED_FETCH_OPT_IN_REQUIRED', 'hosted remote fetch is disabled; an explicit target-bound opt-in is required');
  }
  const consent = options.hostedConsent;
  const host = normalizePublicWebUrl(target).hostname;
  if (!consent || consent.targetHost !== host || !Array.isArray(consent.dataTypes) || !consent.cachePolicy) {
    throw new WebAcquisitionError('WEB_HOSTED_FETCH_DISCLOSURE_REQUIRED', 'hosted fetch opt-in must bind target host, data types, and cache policy');
  }
  return { targetHost: host, dataTypes: [...consent.dataTypes], cachePolicy: String(consent.cachePolicy) };
}

export function assertBrowserCookieConsent(target, options = {}) {
  if (options.allowBrowserCookies !== true) {
    throw new WebAcquisitionError('WEB_BROWSER_COOKIE_OPT_IN_REQUIRED', 'browser-cookie access is disabled and must route through the governed browser lane');
  }
  const consent = options.browserCookieConsent;
  const host = normalizePublicWebUrl(target).hostname;
  if (!consent || consent.targetHost !== host || consent.dataType !== 'browser-cookie' || !consent.cachePolicy) {
    throw new WebAcquisitionError('WEB_BROWSER_COOKIE_DISCLOSURE_REQUIRED', 'browser-cookie opt-in must bind target host, cookie data type, and cache policy');
  }
  return { targetHost: host, dataType: 'browser-cookie', cachePolicy: String(consent.cachePolicy) };
}
