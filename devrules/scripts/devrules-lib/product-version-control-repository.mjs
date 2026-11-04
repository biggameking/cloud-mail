import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, EMPTY_HASH, canonical, digest, fail, requireValue, guardInput, checkRef, replay, appendEvent } from './product-version-control-state.mjs';
import { resolveRepositoryPath, atomicWrite, withDirectoryLock } from './project-lifecycle-control/safe-files.mjs';
import { assertValidTestFlightState, auditTestFlightState } from './apple-testflight-control-state.mjs';
import { runAppleAppStoreLaunchCommand } from './apple-app-store-launch-command.mjs';

async function readFile(repo, relative, optional = false) {
  const resolved = await resolveRepositoryPath(repo, relative, { file: true, mustExist: !optional });
  if (!resolved.exists) return '';
  const stat = await fs.stat(resolved.target);
  requireValue(stat.size <= 16 * 1024 * 1024, 'file-too-large');
  return fs.readFile(resolved.target, 'utf8');
}
export async function readVersions(repo) { const bytes = await readFile(repo, `${ROOT}/events.ndjson`, true); return { bytes, state: replay(bytes) }; }
export async function inspectAuthority(repo, ref) {
  checkRef(ref);
  try {
    const bytes = await readFile(repo, ref.path);
    return { ...ref, status: digest(bytes) === ref.sha256 ? 'current' : 'stale' };
  } catch { return { ...ref, status: 'unavailable' }; }
}
async function currentAuthority(repo, ref) {
  checkRef(ref);
  const bytes = await readFile(repo, ref.path);
  requireValue(digest(bytes) === ref.sha256, 'authority-not-current');
  return bytes;
}
async function checkLink(repo, link) {
  const raw = await currentAuthority(repo, link.authorityRef);
  if (!['build', 'candidate', 'release'].includes(link.kind)) return;
  const authority = JSON.parse(raw);
  if (link.kind === 'release') {
    requireValue(authority.recordType === 'apple-app-store-launch' && authority.release?.candidateId === link.candidateId && authority.release?.marketingVersion === link.marketingVersion && String(authority.release?.buildNumber) === String(link.buildNumber), 'release-identity-mismatch');
    // Execute the existing read-only audit, including real storefront readback,
    // source/material/approval freshness. A caller's "live" label grants nothing.
    const audit = await runAppleAppStoreLaunchCommand('audit', { repo, plan: link.authorityRef.path, stage: 'live' });
    requireValue(audit.audit?.stage?.ready === true, 'live-authority-not-ready');
    return { owner: 'apple-app-store-launch', liveAudit: 'ready', candidateId: link.candidateId, marketingVersion: link.marketingVersion, buildNumber: link.buildNumber };
  }
  assertValidTestFlightState(authority);
  const build = authority.builds.find(b => String(b.buildNumber) === String(link.buildNumber) && b.marketingVersion === link.marketingVersion);
  requireValue(build, 'build-identity-mismatch');
  // Read-only facts from the hash-bound owner. Never copy its notes, paths,
  // credentials or mutable approval objects into the version event ledger.
  const identifier = value => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value) ? value : null;
  const hash = value => typeof value === 'string' && /^(?:sha256:)?[a-f0-9]{64}$/.test(value) ? value : null;
  const facts = { owner: 'apple-testflight', sourceCommit: /^[a-f0-9]{40}$/.test(build.source?.commit || '') ? build.source.commit : null,
    appleBuildId: identifier(build.distribution?.appleBuildId), ipaSha256: hash(build.distribution?.ipaSha256),
    qaStatus: identifier(build.qa?.status), distributionStatus: identifier(build.distribution?.status) };
  if (link.kind === 'build') return facts;
  const candidate = authority.releaseCandidates.find(c => c.candidateId === link.candidateId);
  requireValue(candidate && String(candidate.buildNumber) === String(link.buildNumber) && candidate.releaseVersion === link.marketingVersion, 'candidate-identity-mismatch');
  const materials = [];
  for (const reference of candidate.materialRefs) {
    if (/^https?:\/\//.test(reference)) materials.push({ reference, kind: 'url-reference', sha256: digest(reference) });
    else materials.push({ reference, kind: 'repository-file', sha256: digest(await readFile(repo, reference)) });
  }
  const audit = auditTestFlightState({ ...authority, releaseCandidates: [candidate] }, () => materials, 'candidate');
  requireValue(audit.ok, 'candidate-authority-not-ready');
  return { ...facts, candidateId: candidate.candidateId, buildEvidenceFingerprint: hash(candidate.buildEvidenceFingerprint), materialFingerprint: hash(candidate.materialFingerprint), candidateAudit: 'ready' };
}
async function checkVersion(repo, version) {
  for (const ref of version.authorityRefs) await currentAuthority(repo, ref);
  for (const e of version.evidence || []) await currentAuthority(repo, e.authorityRef);
  for (const commit of Object.values(version.sourceRange)) {
    if (commit === 'unknown') continue;
    try { execFileSync('git', ['-C', repo, 'cat-file', '-e', `${commit}^{commit}`], { stdio: 'ignore' }); } catch { fail('source-commit-unavailable'); }
  }
}
async function checkEvent(repo, event, state) {
  const d = event.data;
  if (event.type === 'version.plan' || event.type === 'version.accept' || event.type === 'version.close') await checkVersion(repo, state.versions[d.id]);
  if (event.type === 'link') await checkLink(repo, d);
  if (['train.candidate', 'train.release'].includes(event.type)) {
    const link = state.links[d.linkId];
    await checkLink(repo, link);
    for (const versionId of link.versionIds) await checkVersion(repo, state.versions[versionId]);
    if (event.type === 'train.release') await checkLink(repo, state.links[state.trains[d.id].candidateLink]);
  }
  if (event.type === 'train.plan' && d.kind !== 'regular') {
    await checkLink(repo, state.links[d.baseCandidateLink]);
    await checkLink(repo, state.links[d.incidentLink]);
  }
  if (event.type === 'train.close' && d.mergeBackLink) await checkLink(repo, state.links[d.mergeBackLink]);
}
export async function mutateVersions(repo, type, input, options = {}) {
  guardInput(input);
  requireValue(input && Object.keys(input).every(k => ['data', 'actor', 'reason', 'correlationId', 'expectedHead'].includes(k)), 'event-input');
  const original = await readVersions(repo);
  const meta = { actor: input.actor, reason: input.reason, correlationId: input.correlationId, expectedHead: input.expectedHead };
  const proposal = appendEvent(original.bytes, type, input.data, meta);
  await checkEvent(repo, proposal.event, proposal.state);
  if (!options.apply) return { status: 'planned', apply: false, previousHead: original.state.head, proposedHead: proposal.state.head, event: proposal.event };
  const ledger = await resolveRepositoryPath(repo, `${ROOT}/events.ndjson`, { file: true });
  const lock = await resolveRepositoryPath(repo, `${ROOT}/.lock`);
  return withDirectoryLock(lock.target, async () => {
    // Recheck both event fence and external authority while holding our own lock.
    const fresh = await readVersions(repo);
    requireValue(fresh.state.head === original.state.head, 'stale-head');
    await checkEvent(repo, proposal.event, proposal.state);
    await resolveRepositoryPath(repo, `${ROOT}/events.ndjson`, { file: true });
    await atomicWrite(ledger.target, proposal.bytes);
    return { status: 'applied', apply: true, previousHead: original.state.head, head: proposal.state.head, event: proposal.event };
  });
}
export async function versionContext(repo, state, selectedTrain) {
  requireValue(!selectedTrain || state.trains[selectedTrain], 'unknown-train');
  const trains = Object.values(state.trains).filter(t => !selectedTrain || t.id === selectedTrain);
  const versions = Object.values(state.versions).filter(v => !selectedTrain || v.trainId === selectedTrain);
  const links = Object.values(state.links).filter(l => !selectedTrain || l.trainId === selectedTrain);
  const effectiveLinks = links.filter(l => !l.supersededBy);
  const references = [...versions.flatMap(v => [...v.authorityRefs, ...(v.evidence || []).map(e => e.authorityRef)]), ...effectiveLinks.map(l => l.authorityRef)];
  const authorities = [];
  for (const ref of [...new Map(references.map(r => [canonical(r), r])).values()]) authorities.push(await inspectAuthority(repo, ref));
  const linkReadiness = [];
  for (const l of effectiveLinks) {
    try { const facts = await checkLink(repo, l); linkReadiness.push({ id: l.id, status: 'current', ...(facts ? { facts } : {}) }); }
    catch { linkReadiness.push({ id: l.id, status: 'unavailable-or-stale' }); }
  }
  let git = { status: 'unavailable' };
  try {
    const run = args => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    // Ignore our entire event/view directory to prevent self-invalidating capsules.
    const sourceCommit = run(['log', '-1', '--format=%H', '--', '.', `:(exclude)${ROOT}`]);
    const dirty = run(['status', '--porcelain=v1', '--', '.', `:(exclude)${ROOT}`]);
    git = { status: sourceCommit ? 'current' : 'unknown', sourceCommit, dirty: Boolean(dirty), dirtyDigest: digest(dirty) };
  } catch {}
  const ready = authorities.every(r => r.status === 'current') && linkReadiness.every(r => r.status === 'current');
  return { schemaVersion: 1, recordType: 'product-version-context', initiativeId: state.initiativeId, head: state.head, trains, versions, links, authorities, linkReadiness, git, readiness: ready ? 'references-current' : 'blocked-stale-or-unavailable', knownLimits: ['Historical unknowns remain unknown.', 'Acceptance references record review evidence; they do not replace the owning quality gate.', 'Non-Apple deployment adapters are not implemented; no public-release assertion is inferred.'], nextAction: !state.initiativeId ? 'explicit-init' : !ready ? 'refresh-owning-evidence-and-append-correction' : 'continue-active-version-or-plan-next-version' };
}
export function versionTrace(state, query) {
  requireValue(typeof query === 'string' && query.length > 0, 'query-required');
  const matched = Object.values(state.links).filter(l => [l.id, l.requirementId, l.candidateId, String(l.buildNumber), l.trainId, ...l.versionIds].includes(query));
  const versionIds = new Set([...matched.flatMap(l => l.versionIds), ...Object.values(state.versions).filter(v => v.id === query || Object.values(v.scope).some(a => a.includes(query))).map(v => v.id)]);
  const versions = Object.values(state.versions).filter(v => versionIds.has(v.id));
  const links = Object.values(state.links).filter(l => matched.includes(l) || l.versionIds.some(v => versionIds.has(v)));
  return { query, versions, links, trains: Object.values(state.trains).filter(t => versions.some(v => v.trainId === t.id) || links.some(l => l.trainId === t.id)) };
}
export async function readVersionTrace(repo, state, query) {
  const trace = versionTrace(state, query);
  const evidence = [];
  for (const link of trace.links) {
    if (link.supersededBy) { evidence.push({ id: link.id, status: 'superseded', supersededBy: link.supersededBy }); continue; }
    try { const facts = await checkLink(repo, link); evidence.push({ id: link.id, status: 'current', ...(facts ? { facts } : {}) }); }
    catch { evidence.push({ id: link.id, status: 'unavailable-or-stale' }); }
  }
  return { ...trace, evidence, status: evidence.some(item => item.status === 'unavailable-or-stale') ? 'blocked' : 'pass' };
}
export function versionDiff(state, from, to) {
  const a = state.versions[from], b = state.versions[to];
  requireValue(a && b, 'unknown-version');
  const scope = Object.fromEntries(['included', 'excluded', 'deferred'].map(k => [k, { added: b.scope[k].filter(x => !a.scope[k].includes(x)), removed: a.scope[k].filter(x => !b.scope[k].includes(x)) }]));
  return { from, to, scope, source: { from: a.sourceRange, to: b.sourceRange, changed: canonical(a.sourceRange) !== canonical(b.sourceRange) }, evidenceChanged: canonical(a.evidence || []) !== canonical(b.evidence || []), unchanged: a.declarationHash === b.declarationHash };
}
export async function rebuildVersions(repo, apply = false) {
  const original = await readVersions(repo);
  requireValue(original.state.initiativeId, 'not-initialized');
  const view = { schemaVersion: 1, recordType: 'product-version-generated-view', head: original.state.head, initiativeId: original.state.initiativeId, trains: original.state.trains, versions: original.state.versions, links: original.state.links };
  if (apply) {
    const lock = await resolveRepositoryPath(repo, `${ROOT}/.lock`);
    await withDirectoryLock(lock.target, async () => {
      requireValue((await readVersions(repo)).state.head === original.state.head, 'stale-head');
      const target = await resolveRepositoryPath(repo, `${ROOT}/generated/view.json`, { file: true });
      await atomicWrite(target.target, `${canonical(view)}\n`);
    });
  }
  return { status: apply ? 'applied' : 'planned', apply, view };
}
