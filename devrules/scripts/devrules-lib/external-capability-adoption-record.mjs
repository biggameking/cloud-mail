import crypto from 'node:crypto';
import path from 'node:path';

import {
  hostCapabilityRegistry,
  resolveHostCapabilities,
} from '../../hooks/host-capability-registry.mjs';
import {
  adoptionRecordId,
  parseCapabilityIdentity,
  validateExternalCapabilityAdoption,
} from './external-capability-adoption-contract.mjs';
import { assertNoKnownSecrets, redactRetrospectiveText } from './retrospective-privacy.mjs';

function hash(value, length = 20) {
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, length);
}

function stableId(value, fallback = 'unknown') {
  const result = String(value || '').toLowerCase().replace(/[^a-z0-9._:-]+/g, '-').replace(/^-+|-+$/g, '');
  return result || fallback;
}

function boundedLine(value, max = 480) {
  const text = redactRetrospectiveText(value, { maxChars: max }).text.replace(/[\r\n\0]+/g, ' ').trim();
  return text || null;
}

function npmSource(input) {
  const spec = String(input || '').replace(/^npm:/, '');
  const separator = spec.startsWith('@')
    ? (spec.lastIndexOf('@') > spec.indexOf('/') ? spec.lastIndexOf('@') : -1)
    : spec.lastIndexOf('@');
  const name = separator > 0 ? spec.slice(0, separator) : spec;
  const version = separator > 0 ? spec.slice(separator + 1) : '';
  if (!/^(?:@[a-z0-9._~-]+\/)?[a-z0-9._~-]+$/i.test(name)) return null;
  const pinned = /^(?:v)?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version);
  return {
    canonical: `npm:${name}${version ? `@${version}` : ''}`,
    identity: `npm:${name}`,
    type: 'npm',
    version: version || null,
    ref: null,
    pinned,
    immutable: pinned,
    integrity: null,
    contentDigest: null,
  };
}

function gitSource(input) {
  const text = String(input || '');
  if (!(text.startsWith('git:') || /^(?:https?|ssh):\/\//i.test(text))) return null;
  const hashIndex = text.lastIndexOf('#');
  const canonical = text;
  const raw = hashIndex >= 0 ? text.slice(0, hashIndex) : text;
  const ref = hashIndex >= 0 ? text.slice(hashIndex + 1) : '';
  if (!ref && !raw) return null;
  const identity = `git:${hash(raw.replace(/^git:/, '').replace(/\.git$/i, '').toLowerCase())}`;
  return {
    canonical,
    identity,
    type: 'git',
    version: null,
    ref: ref || null,
    pinned: Boolean(ref),
    immutable: /^[0-9a-f]{40}$/i.test(ref),
    integrity: null,
    contentDigest: null,
  };
}

function registrySource(input, type) {
  const prefix = `${type}:`;
  if (!String(input).startsWith(prefix)) return null;
  const spec = String(input).slice(prefix.length);
  const separator = spec.lastIndexOf('@');
  const id = separator > 0 ? spec.slice(0, separator) : spec;
  const version = separator > 0 ? spec.slice(separator + 1) : '';
  if (!stableId(id, '')) return null;
  return {
    canonical: `${prefix}${id}${version ? `@${version}` : ''}`,
    identity: `${prefix}${id}`,
    type,
    version: version || null,
    ref: null,
    pinned: Boolean(version),
    immutable: Boolean(version),
    integrity: null,
    contentDigest: null,
  };
}

function localSource(input, repo) {
  const resolved = path.resolve(repo, String(input || ''));
  const relative = path.relative(repo, resolved).split(path.sep).join('/');
  const inside = relative && relative !== '..' && !relative.startsWith('../') && !path.isAbsolute(relative);
  return inside
    ? {
        canonical: `local:repo:${relative}`,
        identity: `local:repo:${relative}`,
        type: 'local',
        version: null,
        ref: null,
        pinned: false,
        immutable: false,
        integrity: null,
        contentDigest: null,
      }
    : {
        canonical: `local:opaque:${hash(resolved)}`,
        identity: `local:opaque:${hash(resolved)}`,
        type: 'local',
        version: null,
        ref: null,
        pinned: false,
        immutable: false,
        integrity: null,
        contentDigest: null,
      };
}

export function normalizeExternalCapabilitySource(input, repo, options = {}) {
  const value = String(input || '').trim();
  if (!value || /[\r\n\0]/.test(value)) throw new Error('external capability source must be one non-empty line');
  if (/\?/.test(value) || /(?:https?|ssh):\/\/[^/\s]*@/i.test(value)) {
    throw new Error('external capability source may not contain URL query or embedded credentials');
  }
  const parsed = options.piParsed
    ? sourceFromPi(options.piParsed, repo)
    : npmSource(value)
      || gitSource(value)
      || registrySource(value, 'connector')
      || registrySource(value, 'registry')
      || (/^(?:\.{0,2}[/\\]|[/\\])/.test(value) ? localSource(value, repo) : null)
      || {
        canonical: `opaque:${stableId(value)}`,
        identity: `opaque:${hash(value)}`,
        type: 'opaque',
        version: null,
        ref: null,
        pinned: false,
        immutable: false,
        integrity: null,
        contentDigest: null,
      };
  if (options.inspection) {
    parsed.version = options.inspection.version || parsed.version;
    parsed.integrity = options.inspection.integrity || null;
    parsed.contentDigest = options.inspection.manifestDigest
      ? `sha256:${String(options.inspection.manifestDigest).replace(/^sha256:/, '')}`
      : null;
  }
  return parsed;
}

function sourceFromPi(parsed, repo) {
  if (parsed.type !== 'local') {
    return {
      canonical: parsed.canonical,
      identity: parsed.identity,
      type: parsed.type,
      version: parsed.version || null,
      ref: parsed.ref || null,
      pinned: Boolean(parsed.pinned),
      immutable: Boolean(parsed.immutableRef),
      integrity: null,
      contentDigest: null,
    };
  }
  return localSource(parsed.canonical, repo);
}

function resourceRecords(resources = {}) {
  const values = [];
  for (const [kind, entries] of Object.entries(resources || {})) {
    for (const [index, entry] of (Array.isArray(entries) ? entries : []).entries()) {
      const label = typeof entry === 'string' ? path.basename(entry) : `${kind}-${index + 1}`;
      values.push({
        kind: stableId(kind),
        id: stableId(label, `${stableId(kind)}-${hash(JSON.stringify(entry), 10)}`),
        owner: 'source',
      });
    }
  }
  return values.sort((left, right) => `${left.kind}:${left.id}`.localeCompare(`${right.kind}:${right.id}`));
}

function capabilityRecords(host, capabilityInputs, reason, expectedUseCases = []) {
  const registry = hostCapabilityRegistry();
  const blockers = [];
  const records = [];
  const seen = new Set();
  for (const input of capabilityInputs) {
    const identity = parseCapabilityIdentity(input);
    const definition = registry.capabilities[identity.id];
    if (!definition || definition.version !== identity.version) {
      blockers.push({ code: 'unknown-capability', capability: `${identity.id}@${identity.version}` });
      continue;
    }
    const key = `${identity.id}@${identity.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let current = null;
    try {
      current = resolveHostCapabilities(host, [identity], { minimumEvidenceLevel: 'E1' }).capabilities[0];
    } catch {
      current = null;
    }
    const alternative = current && ['native', 'devrules-adapter'].includes(current.mode)
      ? [`${current.mode}:${current.adapter.id}@${current.adapter.version}`]
      : [];
    records.push({
      id: identity.id,
      version: identity.version,
      expectedUseCases: [...new Set(expectedUseCases.map((value) => boundedLine(value, 150)).filter(Boolean))].slice(0, 12),
      nativeAlternatives: alternative,
      rationale: boundedLine(reason) || 'External dependency rationale requires review.',
    });
  }
  if (!capabilityInputs.length) blockers.push({ code: 'capability-declaration-required' });
  if (!String(reason || '').trim()) blockers.push({ code: 'dependency-rationale-required' });
  return { records, blockers };
}

function provenance(inspection, now, actor) {
  const source = inspection?.provenance || {};
  const publisher = boundedLine(source.publisher, 180);
  const repository = boundedLine(source.repository, 500);
  return {
    publisher: publisher && !assertNoKnownSecrets(publisher).length ? publisher : null,
    repository: repository && !/[?]/.test(repository) && !assertNoKnownSecrets(repository).length ? repository : null,
    license: boundedLine(inspection?.license, 120),
    retrievedAt: source.status === 'observed' ? now : null,
    reviewedAt: now,
    reviewedBy: stableId(actor, 'project-requester'),
  };
}

export function buildExternalCapabilityAdoptionRecord(options) {
  const now = String(options.now || new Date().toISOString());
  const host = stableId(options.host, 'generic');
  const kind = stableId(options.kind, 'agent-plugin');
  const source = normalizeExternalCapabilitySource(options.source, options.repo, {
    piParsed: options.piParsed,
    inspection: options.inspection,
  });
  const mapped = capabilityRecords(host, options.capabilities || [], options.reason, options.expectedUseCases || []);
  const record = {
    id: adoptionRecordId(host, kind, source.identity),
    host,
    kind,
    source,
    scope: 'project',
    projectRef: options.projectRef,
    provenance: provenance(options.inspection, now, options.decisionActor),
    capabilities: mapped.records,
    resources: resourceRecords(options.inspection?.resources),
    authority: {
      installer: stableId(options.installer, 'external-adapter'),
      decisionActor: stableId(options.decisionActor, 'project-requester'),
      maxSideEffect: options.maxSideEffect || 'full-system',
      projectTrustRequired: options.projectTrustRequired !== false,
      globalMutationProhibited: true,
    },
    privacy: {
      credentialsOwner: 'package-defined',
      dataEgress: 'package-defined',
      cookieAuth: 'unknown',
      cachePolicy: 'package-defined',
      logPolicy: 'structural-only',
      sensitiveInputs: 'package-defined',
    },
    lifecycle: {
      state: options.lifecycleState || 'proposed',
      proposedAt: now,
      reviewedAt: now,
      installedAt: ['installed', 'observing', 'retained'].includes(options.lifecycleState) ? now : null,
      updatedAt: now,
      retiredAt: null,
      supersededBy: null,
    },
    observation: {
      structuralStatus: options.structuralStatus || 'planned',
      aggregate: null,
      reviewedCases: [],
      failures: [],
      limitations: options.inspection?.provenance?.status === 'observed' ? [] : ['provenance-incomplete'],
      lastObservedAt: options.structuralStatus === 'current' ? now : null,
    },
    evolution: {
      candidateId: null,
      existingOwner: null,
      disposition: 'experiment',
      promotionRef: null,
      monitoringRefs: [],
    },
  };
  const issues = mapped.blockers.length ? [] : validateExternalCapabilityAdoption(record);
  const blockers = [
    ...mapped.blockers.map((item) => ({ ...item, message: item.code.replaceAll('-', ' ') })),
    ...issues.map((message) => ({ code: 'adoption-record-invalid', message })),
  ];
  if (source.type !== 'local' && !source.pinned) {
    blockers.push({ code: 'unpinned-remote-source', message: 'Remote external capability sources must be pinned.' });
  }
  const warnings = [];
  if (source.type === 'local') warnings.push({ code: 'local-source-mutable', message: 'Local source identity is privacy-safe but mutable.' });
  if (!record.provenance.license) warnings.push({ code: 'license-unknown', message: 'License remains unknown.' });
  return { status: blockers.length ? 'blocked' : 'planned', record, blockers, warnings };
}
