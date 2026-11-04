import fs from 'node:fs/promises';
import path from 'node:path';
import { currentDeviceId } from './device-registry.mjs';
import {
  normalizeRel,
  nowIso,
  writeText,
} from './fs-actions.mjs';
import {
  buildAuthoritySnapshot,
  recordSkillsObservation,
} from './skills-observations.mjs';
import { withFileLock } from './safe-files.mjs';
import {
  auditSkillsManifestSnapshot,
  manifestPath,
  TRUST_STATES,
  PROVENANCE_KINDS,
  newSourceId,
  validateManifest,
  manifestEntryKey,
  duplicateSnapshotSkillIds,
  nextSkillEntry,
  sameCatalogEntry,
  manifestPayload,
  sealedCatalogEntries,
  scopedManifestPayload,
} from './skills-manifest-contract.mjs';



export async function readSkillsManifest(authorityRoot, options = {}) {
  const filePath = manifestPath(authorityRoot);
  try {
    return {
      manifest: validateManifest(JSON.parse(await fs.readFile(filePath, 'utf8')), filePath),
      issue: null,
    };
  } catch (error) {
    if (error.code === 'ENOENT') return { manifest: null, issue: null };
    if (options.optional) {
      return {
        manifest: null,
        issue: { kind: 'invalid-manifest', path: normalizeRel(filePath), message: error.message },
      };
    }
    throw new Error(`Invalid skills manifest ${filePath}: ${error.message}`);
  }
}

async function writeSkillsManifest(snapshot, previous, payload, options, actions, reason, observe = false) {
  const target = manifestPath(snapshot.authorityRoot);
  const write = async () => {
    await writeText(target, `${JSON.stringify(payload, null, 2)}\n`, options.apply === true, actions, reason);
    if (!observe) return { observation: null, actions: [] };
    const observed = options.apply === true ? await buildAuthoritySnapshot(options) : snapshot;
    if (observed.catalogDigest !== snapshot.catalogDigest || observed.issues.length) {
      throw new Error('authority catalog changed while the Skill manifest was being written; observation was not recorded');
    }
    return recordSkillsObservation(observed, options);
  };
  if (options.apply !== true) return write();
  const lockPath = path.join(snapshot.authorityRoot, '.devrules', 'maintained-manifest.lock');
  return withFileLock(lockPath, async () => {
    const freshSnapshot = await buildAuthoritySnapshot(options);
    if (freshSnapshot.catalogDigest !== snapshot.catalogDigest || freshSnapshot.issues.length) {
      throw new Error('authority catalog changed during Skill manifest mutation; no manifest bytes were overwritten');
    }
    const freshLoaded = await readSkillsManifest(snapshot.authorityRoot);
    if (JSON.stringify(manifestPayload(freshLoaded.manifest)) !== JSON.stringify(manifestPayload(previous))) {
      throw new Error('sealed manifest changed during Skill manifest mutation; no concurrent state was overwritten');
    }
    return write();
  });
}

function blockedMaintainedManifest(snapshot, reason, additions = {}) {
  return {
    schemaVersion: 1,
    status: 'blocked',
    mode: 'blocked',
    authorityRoot: snapshot.authorityRoot,
    catalogDigest: snapshot.catalogDigest,
    actions: [],
    reason,
    ...additions,
  };
}

/**
 * Reconcile only the catalog bytes proven to come from the verified maintained
 * Skill bundle. Any addition, deletion, or content change outside that bounded
 * set blocks the operation. This is the release-activation path's protection
 * against cloud-drive/external-sync writers that can bypass Git entirely.
 */
export async function reconcileMaintainedSkillsManifest(options = {}) {
  const managedSkillIds = [...new Set((options.managedSkillIds || []).map((value) => String(value).trim()).filter(Boolean))];
  const provenanceLocator = String(options.provenanceLocator || '').trim();
  const provenanceRef = String(options.provenanceRef || '').trim();
  const snapshot = await buildAuthoritySnapshot(options);
  if (!managedSkillIds.length) {
    return blockedMaintainedManifest(snapshot, 'maintained Skill reconciliation requires at least one declared Skill id');
  }
  if (!provenanceLocator || !/^[a-f0-9]{40}$/.test(provenanceRef)) {
    return blockedMaintainedManifest(snapshot, 'maintained Skill reconciliation requires a verified Git locator and immutable commit ref');
  }
  if (snapshot.issues.length) {
    return blockedMaintainedManifest(snapshot, `authority scan is not clean: ${snapshot.issues[0].message}`);
  }
  const duplicateSkillIds = duplicateSnapshotSkillIds(snapshot.skills);
  if (duplicateSkillIds.length) {
    return blockedMaintainedManifest(snapshot, `authority contains duplicate Skill ids: ${duplicateSkillIds.join(', ')}`);
  }
  const loaded = await readSkillsManifest(snapshot.authorityRoot, { optional: true });
  if (loaded.issue) return blockedMaintainedManifest(snapshot, loaded.issue.message);
  if (!loaded.manifest) {
    return {
      schemaVersion: 1,
      status: 'skipped',
      mode: 'skipped',
      authorityRoot: snapshot.authorityRoot,
      catalogDigest: snapshot.catalogDigest,
      actions: [],
      reason: 'authority catalog has not been sealed; automatic release activation will not create first-use trust state',
    };
  }

  const managed = new Set(managedSkillIds);
  const previous = loaded.manifest;
  try {
    sealedCatalogEntries(snapshot, previous);
  } catch (error) {
    return blockedMaintainedManifest(snapshot, error.message);
  }
  const previousById = new Map();
  for (const skill of previous.skills) {
    if (previousById.has(skill.skillId)) {
      return blockedMaintainedManifest(snapshot, `sealed manifest contains duplicate Skill id: ${skill.skillId}`);
    }
    previousById.set(skill.skillId, skill);
  }
  const currentById = new Map(snapshot.skills.map((skill) => [skill.skillId, skill]));
  for (const current of snapshot.skills) {
    if (managed.has(current.skillId)) continue;
    const sealed = previousById.get(current.skillId);
    if (!sameCatalogEntry(current, sealed)) {
      return blockedMaintainedManifest(
        snapshot,
        `non-maintained authority drift must be reconciled explicitly before release activation: ${current.skillId}`,
        { blockedSkillId: current.skillId, driftKind: sealed ? 'content-or-path' : 'addition' },
      );
    }
  }
  for (const sealed of previous.skills) {
    if (managed.has(sealed.skillId)) continue;
    const current = currentById.get(sealed.skillId);
    if (!sameCatalogEntry(current, sealed)) {
      return blockedMaintainedManifest(
        snapshot,
        `non-maintained authority removal or drift must be reconciled explicitly before release activation: ${sealed.skillId}`,
        { blockedSkillId: sealed.skillId, driftKind: current ? 'content-or-path' : 'removal' },
      );
    }
  }

  const previousEntries = new Map(previous.skills.map((skill) => [manifestEntryKey(skill), skill]));
  const skills = snapshot.skills.map((skill) => {
    const next = nextSkillEntry(skill, previousEntries.get(manifestEntryKey(skill)));
    if (!managed.has(skill.skillId)) return next;
    return {
      ...next,
      provenance: {
        kind: 'git',
        locator: provenanceLocator,
        ref: provenanceRef,
      },
    };
  });
  const changed = previous.catalogDigest !== snapshot.catalogDigest
    || JSON.stringify(previous.skills) !== JSON.stringify(skills);
  if (!changed) {
    return {
      schemaVersion: 1,
      status: 'pass',
      mode: 'current',
      authorityRoot: snapshot.authorityRoot,
      catalogDigest: snapshot.catalogDigest,
      revision: previous.revision,
      actions: [],
    };
  }
  const sealedAt = nowIso();
  const payload = {
    schemaVersion: 1,
    sourceId: previous.sourceId,
    revision: previous.revision + 1,
    sealedAt,
    sealedBy: options.deviceId || currentDeviceId(),
    catalogDigest: snapshot.catalogDigest,
    skills,
  };
  const target = manifestPath(snapshot.authorityRoot);
  const actions = [];
  if (options.apply !== true) {
    return {
      schemaVersion: 1,
      status: 'pass',
      mode: 'dry-run',
      authorityRoot: snapshot.authorityRoot,
      catalogDigest: snapshot.catalogDigest,
      revision: payload.revision,
      actions: [{ action: 'update', path: normalizeRel(target), reason: 'reconcile verified maintained Skill catalog only' }],
    };
  }

  const recorded = await writeSkillsManifest(
    snapshot, previous, payload, options, actions, 'reconcile verified maintained Skill catalog only', true,
  );
  actions.push(...(recorded?.actions || []));
  const verified = await buildSkillsManifestAudit(options);
  if (verified.issues.length) {
    return blockedMaintainedManifest(snapshot, `post-write manifest verification failed: ${verified.issues[0].message}`, {
      actions,
      revision: payload.revision,
    });
  }
  return {
    schemaVersion: 1,
    status: 'pass',
    mode: 'applied',
    authorityRoot: snapshot.authorityRoot,
    catalogDigest: snapshot.catalogDigest,
    revision: payload.revision,
    observation: recorded?.observation || null,
    actions,
  };
}
export async function buildSkillsManifestAudit(options = {}) {
  const snapshot = await buildAuthoritySnapshot(options);
  const loaded = await readSkillsManifest(snapshot.authorityRoot, { optional: true });
  return auditSkillsManifestSnapshot(snapshot, loaded);
}

export async function commandSkillsManifestStatus(options, context) {
  const result = await buildSkillsManifestAudit(options);
  context.output(result, options, (data) => {
    console.log(`Skills manifest: ${data.status}`);
    console.log(`Catalog: ${data.catalogDigest}; revision: ${data.manifest?.revision || 'unsealed'}`);
    console.log(`Trust: ${data.summary.trusted} trusted, ${data.summary.review} review, ${data.summary.blocked} blocked`);
  });
  return result;
}

export async function commandSkillsManifestSeal(options, context) {
  const snapshot = await buildAuthoritySnapshot(options);
  if (snapshot.issues.length) {
    throw new Error(`Cannot seal an authority catalog with scan issues: ${snapshot.issues[0].message}`);
  }
  const duplicateSkillIds = duplicateSnapshotSkillIds(snapshot.skills);
  if (duplicateSkillIds.length) {
    throw new Error(`Cannot seal duplicate authority skill ids: ${duplicateSkillIds.join(', ')}`);
  }
  const loaded = await readSkillsManifest(snapshot.authorityRoot, { optional: true });
  if (loaded.issue) throw new Error(loaded.issue.message);
  const previous = loaded.manifest;
  if (previous) sealedCatalogEntries(snapshot, previous);
  const selectedSkillId = String(options.skill || '').trim();
  if (!selectedSkillId && previous?.catalogDigest === snapshot.catalogDigest) {
    const result = {
      schemaVersion: 1,
      mode: 'current',
      authorityRoot: snapshot.authorityRoot,
      manifest: previous,
      actions: [{ action: 'skip', path: previous.path, reason: 'catalog digest already sealed' }],
    };
    context.output(result, options, (data) => console.log(`Skills manifest: ${data.mode} (revision ${data.manifest.revision})`));
    return result;
  }
  const previousEntries = new Map((previous?.skills || []).map((skill) => [manifestEntryKey(skill), skill]));
  const scoped = selectedSkillId
    ? scopedManifestPayload(snapshot, previous, selectedSkillId, options)
    : null;
  if (scoped?.current) {
    const result = {
      schemaVersion: 1,
      mode: 'current',
      authorityRoot: snapshot.authorityRoot,
      selection: { skillId: selectedSkillId },
      remainingDrift: scoped.remainingDrift,
      manifest: previous,
      observation: null,
      actions: [{ action: 'skip', path: previous.path, reason: 'selected skill closure already sealed' }],
    };
    context.output(result, options, (data) => console.log(`Skills manifest: ${data.mode} (revision ${data.manifest.revision})`));
    return result;
  }
  const payload = scoped?.payload || {
    schemaVersion: 1,
    sourceId: previous?.sourceId || newSourceId(),
    revision: (previous?.revision || 0) + 1,
    sealedAt: nowIso(),
    sealedBy: options.deviceId || currentDeviceId(),
    catalogDigest: snapshot.catalogDigest,
    skills: snapshot.skills.map((skill) => nextSkillEntry(skill, previousEntries.get(manifestEntryKey(skill)))),
  };
  const target = manifestPath(snapshot.authorityRoot);
  const actions = [];
  const recorded = await writeSkillsManifest(
    snapshot, previous, payload, options, actions,
    'seal the current authority skill catalog', payload.catalogDigest === snapshot.catalogDigest,
  );
  actions.push(...recorded.actions);
  const result = {
    schemaVersion: 1,
    mode: options.apply === true ? 'applied' : 'dry-run',
    authorityRoot: snapshot.authorityRoot,
    selection: selectedSkillId ? { skillId: selectedSkillId } : null,
    remainingDrift: payload.catalogDigest !== snapshot.catalogDigest,
    manifest: { ...payload, path: normalizeRel(target) },
    observation: recorded.observation,
    actions,
  };
  context.output(result, options, (data) => console.log(`Skills manifest: ${data.mode} (revision ${data.manifest.revision})`));
  return result;
}

export async function commandSkillsTrustSet(options, context) {
  const skillId = String(options.skill || '').trim();
  const trustStatus = String(options.status || '').trim();
  const reason = String(options.reason || '').trim();
  if (!skillId) throw new Error('skills trust set requires --skill <skill-id>');
  if (!TRUST_STATES.has(trustStatus)) throw new Error('skills trust set requires --status trusted|review|blocked');
  if (!reason) throw new Error('skills trust set requires --reason <reason>');
  const snapshot = await buildAuthoritySnapshot(options);
  const loaded = await readSkillsManifest(snapshot.authorityRoot, { optional: true });
  const audit = auditSkillsManifestSnapshot(snapshot, loaded);
  if (!audit.manifest) throw new Error('Skills manifest is not sealed; run skills manifest seal --apply first');
  if (audit.issues.some((issue) => issue.kind === 'manifest-drift')) {
    throw new Error('Skills manifest has content drift; seal the current catalog before changing trust');
  }
  const matches = loaded.manifest.skills.filter((skill) => skill.skillId === skillId);
  if (!matches.length) throw new Error(`Skill is not present in the sealed manifest: ${skillId}`);
  const reviewedAt = nowIso();
  const reviewedBy = options.deviceId || currentDeviceId();
  const skills = loaded.manifest.skills.map((skill) => (
    skill.skillId === skillId
      ? {
        ...skill,
        trust: { status: trustStatus, reason, reviewedAt, reviewedBy },
      }
      : skill
  ));
  const payload = {
    ...loaded.manifest,
    path: undefined,
    revision: loaded.manifest.revision + 1,
    sealedAt: reviewedAt,
    sealedBy: reviewedBy,
    skills,
  };
  delete payload.path;
  const actions = [];
  await writeSkillsManifest(snapshot, loaded.manifest, payload, options, actions, `set trust for ${skillId} to ${trustStatus}`);
  const result = {
    schemaVersion: 1,
    mode: options.apply === true ? 'applied' : 'dry-run',
    skillId,
    status: trustStatus,
    reason,
    revision: payload.revision,
    actions,
  };
  context.output(result, options, (data) => console.log(`Skill trust: ${data.skillId} -> ${data.status} (${data.mode})`));
  return result;
}

export async function commandSkillsProvenanceSet(options, context) {
  const skillId = String(options.skill || '').trim();
  const kind = String(options.kind || '').trim();
  const locator = String(options.locator || '').trim();
  const ref = String(options.ref || '').trim();
  if (!skillId) throw new Error('skills provenance set requires --skill <skill-id>');
  if (!PROVENANCE_KINDS.has(kind)) {
    throw new Error('skills provenance set requires --kind local|linked-local|git|marketplace|unknown');
  }
  if (['git', 'marketplace'].includes(kind) && !locator) {
    throw new Error(`skills provenance set requires --locator for ${kind} provenance`);
  }
  const snapshot = await buildAuthoritySnapshot(options);
  const loaded = await readSkillsManifest(snapshot.authorityRoot, { optional: true });
  const audit = auditSkillsManifestSnapshot(snapshot, loaded);
  if (!audit.manifest) throw new Error('Skills manifest is not sealed; run skills manifest seal --apply first');
  if (audit.issues.some((issue) => issue.kind === 'manifest-drift')) {
    throw new Error('Skills manifest has content drift; seal the current catalog before changing provenance');
  }
  const matches = loaded.manifest.skills.filter((skill) => skill.skillId === skillId);
  if (!matches.length) throw new Error(`Skill is not present in the sealed manifest: ${skillId}`);
  const updatedAt = nowIso();
  const updatedBy = options.deviceId || currentDeviceId();
  const skills = loaded.manifest.skills.map((skill) => (
    skill.skillId === skillId
      ? { ...skill, provenance: { kind, locator, ref } }
      : skill
  ));
  const payload = {
    ...loaded.manifest,
    revision: loaded.manifest.revision + 1,
    sealedAt: updatedAt,
    sealedBy: updatedBy,
    skills,
  };
  delete payload.path;
  const actions = [];
  await writeSkillsManifest(snapshot, loaded.manifest, payload, options, actions, `set provenance for ${skillId} to ${kind}`);
  const result = {
    schemaVersion: 1,
    mode: options.apply === true ? 'applied' : 'dry-run',
    skillId,
    provenance: { kind, locator, ref },
    revision: payload.revision,
    actions,
  };
  context.output(result, options, (data) => console.log(`Skill provenance: ${data.skillId} -> ${data.provenance.kind} (${data.mode})`));
  return result;
}
