import { createHash } from 'node:crypto';
import { collectSecretFindings } from './apple-app-store-launch-validation.mjs';

export const ROOT = 'docs/product-versions';
export const EMPTY_HASH = '0'.repeat(64);
export const canonical = (v) => JSON.stringify(v, (_, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x);
export const digest = (v) => createHash('sha256').update(v).digest('hex');
export const fail = (code) => { throw new Error(`product-version:${code}`); };
export const requireValue = (ok, code) => { if (!ok) fail(code); };
const id = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(v);
const text = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 4000;
const sha = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const ids = (v) => Array.isArray(v) && v.every(id) && new Set(v).size === v.length;
const keys = (v, allowed) => requireValue(v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every(k => allowed.includes(k)), 'unknown-field');
export function guardInput(v) {
  let count = 0;
  const walk = (x, depth = 0) => {
    requireValue(depth < 20 && ++count < 20000, 'input-boundary');
    if (x && typeof x === 'object') {
      requireValue(Array.isArray(x) || Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null, 'input-boundary');
      for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(x))) {
        requireValue(!d.get && !d.set && !['__proto__', 'constructor', 'prototype'].includes(k), 'input-boundary');
        walk(d.value, depth + 1);
      }
    } else requireValue(x === null || ['string', 'number', 'boolean'].includes(typeof x), 'input-boundary');
  };
  walk(v);
  requireValue(Buffer.byteLength(canonical(v)) <= 512 * 1024 && !collectSecretFindings(v).length && !/(?:gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]{15,})/.test(canonical(v)), 'sensitive-or-large-input');
}
export function checkRef(ref) {
  keys(ref, ['path', 'sha256']);
  requireValue(text(ref.path) && !ref.path.startsWith('/') && !ref.path.includes('\\') && ref.path.split('/').every(x => x && x !== '.' && x !== '..') && !ref.path.startsWith(`${ROOT}/`) && sha(ref.sha256), 'authority-reference');
}
function refs(v) { requireValue(Array.isArray(v), 'authority-references'); v.forEach(checkRef); }
function entity(state, table, entityId) { const result = state[table][entityId]; requireValue(result, 'unknown-entity'); return result; }
const OPEN = ['planned', 'active', 'candidate'];
export function reduceEvent(state, event) {
  const d = event.data;
  const type = event.type;
  if (type === 'init') {
    keys(d, ['initiativeId']);
    requireValue(!state.initiativeId && id(d.initiativeId), 'already-initialized-or-invalid-initiative');
    state.initiativeId = d.initiativeId;
    return;
  }
  requireValue(state.initiativeId, 'not-initialized');
  if (type === 'train.plan') {
    keys(d, ['id', 'marketingVersion', 'kind', 'baseCandidateLink', 'incidentLink']);
    requireValue(id(d.id) && !state.trains[d.id] && /^\d+\.\d+\.\d+$/.test(d.marketingVersion) && ['regular', 'hotfix', 'review-fix'].includes(d.kind), 'train-declaration');
    if (d.kind !== 'regular') {
      const base = entity(state, 'links', d.baseCandidateLink);
      requireValue((d.kind === 'hotfix' ? base.kind === 'release' : ['candidate', 'release'].includes(base.kind)) && base.candidateId, 'fix-requires-exact-base');
      const incident = entity(state, 'links', d.incidentLink);
      requireValue(incident.kind === 'incident', 'fix-requires-incident');
    }
    state.trains[d.id] = { ...d, status: 'planned' };
  } else if (type === 'version.plan') {
    keys(d, ['id', 'trainId', 'phaseId', 'objective', 'scope', 'criteria', 'sourceRange', 'authorityRefs']);
    const train = entity(state, 'trains', d.trainId);
    requireValue(OPEN.includes(train.status) && id(d.id) && !state.versions[d.id] && id(d.phaseId) && text(d.objective), 'version-declaration');
    const publicHistory = Object.values(state.trains).some(t => t.releaseLink);
    requireValue(!publicHistory || d.id.startsWith(`${train.marketingVersion}-dev.`), 'post-launch-version');
    requireValue(/^0\.\d+\.\d+$/.test(d.id) || (d.id.startsWith(`${train.marketingVersion}-dev.`) && /^\d+\.\d+\.\d+-dev\.[1-9]\d*$/.test(d.id)), 'development-version');
    keys(d.scope, ['included', 'excluded', 'deferred']);
    const all = ['included', 'excluded', 'deferred'].flatMap(k => { requireValue(ids(d.scope[k]), 'scope'); return d.scope[k]; });
    requireValue(new Set(all).size === all.length && d.scope.included.length > 0 && ids(d.criteria) && d.criteria.length > 0, 'scope-or-criteria');
    keys(d.sourceRange, ['from', 'to']);
    requireValue([d.sourceRange.from, d.sourceRange.to].every(x => x === 'unknown' || /^[a-f0-9]{40}$/.test(x)), 'source-range');
    refs(d.authorityRefs);
    state.versions[d.id] = { ...d, declarationHash: digest(canonical(d)), status: 'planned' };
  } else if (type === 'link') {
    keys(d, ['id', 'kind', 'trainId', 'versionIds', 'authorityRef', 'buildNumber', 'marketingVersion', 'candidateId', 'requirementId', 'relatedLinkId', 'replacementLinkId', 'mergeBackTrainId', 'note']);
    requireValue(id(d.id) && !state.links[d.id] && ['build', 'candidate', 'release', 'requirement', 'incident', 'feedback', 'correction'].includes(d.kind) && ids(d.versionIds), 'link-declaration');
    const train = entity(state, 'trains', d.trainId);
    requireValue(d.kind === 'correction' || OPEN.includes(train.status) || train.status === 'released', 'closed-train');
    d.versionIds.forEach(x => requireValue(entity(state, 'versions', x).trainId === d.trainId, 'cross-train-version'));
    checkRef(d.authorityRef);
    if (['build', 'candidate', 'release'].includes(d.kind)) requireValue(/^\d+$/.test(String(d.buildNumber)) && d.marketingVersion === train.marketingVersion && d.versionIds.length > 0, 'build-identity');
    if (['candidate', 'release'].includes(d.kind)) requireValue(id(d.candidateId), 'candidate-identity');
    if (d.kind === 'requirement') requireValue(id(d.requirementId) && d.versionIds.some(v => Object.values(state.versions[v].scope).some(a => a.includes(d.requirementId))), 'requirement-identity');
    if (d.kind === 'correction') {
      const previous = entity(state, 'links', d.relatedLinkId);
      requireValue(previous.trainId === d.trainId && text(d.note), 'correction-note');
      if (d.replacementLinkId) {
        const replacement = entity(state, 'links', d.replacementLinkId);
        requireValue(replacement.kind === previous.kind && replacement.trainId === previous.trainId && replacement.id !== previous.id && canonical(replacement.versionIds) === canonical(previous.versionIds), 'correction-replacement');
        previous.supersededBy = replacement.id;
      }
    }
    if (d.mergeBackTrainId) entity(state, 'trains', d.mergeBackTrainId);
    state.links[d.id] = { ...d, versionIds: [...d.versionIds] };
  } else if (type.startsWith('version.')) {
    keys(d, ['id', 'evidence', 'mergeBackLink']);
    const version = entity(state, 'versions', d.id);
    const action = type.slice(8);
    const train = entity(state, 'trains', version.trainId);
    if (action === 'activate') {
      requireValue(version.status === 'planned' && train.status === 'active' && !Object.values(state.versions).some(v => v.trainId === version.trainId && v.status === 'active'), 'single-active-version');
      version.status = 'active';
    } else if (action === 'accept') {
      requireValue(version.status === 'active' && Array.isArray(d.evidence) && d.evidence.length === version.criteria.length, 'acceptance-evidence');
      const criteria = new Set();
      for (const e of d.evidence) { keys(e, ['criterionId', 'authorityRef']); requireValue(version.criteria.includes(e.criterionId) && !criteria.has(e.criterionId), 'acceptance-criterion'); criteria.add(e.criterionId); checkRef(e.authorityRef); }
      version.status = 'accepted'; version.evidence = d.evidence;
    } else if (action === 'close') { requireValue(version.status === 'accepted', 'unaccepted-version'); version.status = 'closed'; }
    else fail('unknown-action');
  } else if (type.startsWith('train.')) {
    keys(d, ['id', 'linkId', 'mergeBackLink']);
    const train = entity(state, 'trains', d.id);
    const action = type.slice(6);
    if (action === 'activate') { requireValue(train.status === 'planned', 'train-transition'); train.status = 'active'; }
    else if (action === 'candidate' || action === 'release') {
      requireValue(action === 'candidate' ? ['active', 'candidate'].includes(train.status) : train.status === 'candidate', 'train-transition');
      const link = entity(state, 'links', d.linkId);
      requireValue(link.trainId === d.id && link.kind === (action === 'candidate' ? 'candidate' : 'release') && link.versionIds.every(v => ['accepted', 'closed'].includes(state.versions[v].status)), 'unaccepted-or-wrong-candidate');
      if (action === 'release') requireValue(link.candidateId === state.links[train.candidateLink].candidateId && link.buildNumber === state.links[train.candidateLink].buildNumber, 'release-candidate-mismatch');
      train[action === 'candidate' ? 'candidateLink' : 'releaseLink'] = d.linkId;
      train.status = action === 'candidate' ? 'candidate' : 'released';
    } else if (action === 'close') {
      requireValue(train.status === 'released' && !Object.values(state.versions).some(v => v.trainId === d.id && !['accepted', 'closed'].includes(v.status)), 'train-not-complete');
      if (train.kind !== 'regular') {
        const back = entity(state, 'links', d.mergeBackLink);
        requireValue(back.kind === 'correction' && back.trainId === d.id && back.mergeBackTrainId && back.mergeBackTrainId !== d.id, 'fix-merge-back-required');
      }
      train.status = 'closed';
    } else if (action === 'cancel') { requireValue(OPEN.includes(train.status), 'train-transition'); train.status = 'cancelled'; }
    else fail('unknown-action');
  } else fail('unknown-action');
}
export function replay(bytes) {
  requireValue(Buffer.byteLength(bytes) <= 16 * 1024 * 1024 && (!bytes || bytes.endsWith('\n')), 'ledger-boundary');
  const state = { schemaVersion: 1, initiativeId: null, trains: Object.create(null), versions: Object.create(null), links: Object.create(null), events: [], head: EMPTY_HASH };
  for (const line of bytes.split('\n').filter(Boolean)) {
    const event = JSON.parse(line); guardInput(event);
    keys(event, ['schemaVersion', 'sequence', 'type', 'data', 'actor', 'at', 'reason', 'correlationId', 'previousHash', 'hash']);
    const { hash, ...body } = event;
    requireValue(event.schemaVersion === 1 && event.sequence === state.events.length + 1 && body.previousHash === state.head && hash === digest(canonical(body)) && id(event.actor) && id(event.correlationId) && text(event.reason) && new Date(event.at).toISOString() === event.at, 'event-integrity');
    reduceEvent(state, event); state.events.push(event); state.head = hash;
  }
  return state;
}
export function appendEvent(bytes, type, data, meta) {
  guardInput({ type, data, meta });
  const state = replay(bytes);
  requireValue(meta.expectedHead === state.head, 'stale-head');
  const body = { schemaVersion: 1, sequence: state.events.length + 1, type, data, actor: meta.actor, at: meta.at || new Date().toISOString(), reason: meta.reason, correlationId: meta.correlationId, previousHash: state.head };
  const event = { ...body, hash: digest(canonical(body)) };
  const next = `${bytes}${canonical(event)}\n`;
  return { bytes: next, state: replay(next), event };
}
