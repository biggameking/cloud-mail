import crypto from 'node:crypto';
import path from 'node:path';
import { currentDeviceId } from './device-registry.mjs';
import { normalizeRel, nowIso } from './fs-actions.mjs';
import { catalogDigestForSkills } from './skills-observations.mjs';

export const TRUST_STATES = new Set(['trusted', 'review', 'blocked']);
export const PROVENANCE_KINDS = new Set(['local', 'linked-local', 'git', 'marketplace', 'unknown']);
const SOURCE_KINDS = new Set(['directory', 'symlink']);

export function newSourceId() {
  return `skills-${crypto.randomUUID()}`;
}

function defaultProvenance(skill) {
  return {
    kind: skill.sourceKind === 'symlink' ? 'linked-local' : 'unknown',
    locator: '',
    ref: '',
  };
}

function defaultTrust(reason = 'not yet reviewed') {
  return {
    status: 'review',
    reason,
    reviewedAt: '',
    reviewedBy: '',
  };
}

export function validateManifest(value, filePath) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('root must be an object');
  if (value.schemaVersion !== 1) throw new Error('schemaVersion must be 1');
  if (typeof value.sourceId !== 'string' || !value.sourceId) throw new Error('sourceId must be a non-empty string');
  if (!Number.isInteger(value.revision) || value.revision < 1) throw new Error('revision must be a positive integer');
  if (!/^sha256:[a-f0-9]{64}$/.test(String(value.catalogDigest || ''))) {
    throw new Error('catalogDigest must be a SHA-256 digest');
  }
  if (!Array.isArray(value.skills)) throw new Error('skills must be an array');
  const keys = new Set();
  for (const skill of value.skills) {
    if (!skill?.skillId || !skill.relativePath || !skill.digest) throw new Error('every skill requires skillId, relativePath, and digest');
    const key = `${skill.skillId}\0${skill.relativePath}`;
    if (keys.has(key)) throw new Error(`duplicate skill entry: ${skill.skillId} (${skill.relativePath})`);
    keys.add(key);
    if (!TRUST_STATES.has(skill.trust?.status)) throw new Error(`invalid trust status for ${skill.skillId}`);
    if (!PROVENANCE_KINDS.has(skill.provenance?.kind)) throw new Error(`invalid provenance kind for ${skill.skillId}`);
    if (skill.sourceKind !== undefined && !SOURCE_KINDS.has(skill.sourceKind)) {
      throw new Error(`invalid source kind for ${skill.skillId}`);
    }
    if (['git', 'marketplace'].includes(skill.provenance.kind) && !skill.provenance.locator) {
      throw new Error(`missing provenance locator for ${skill.skillId}`);
    }
  }
  return { ...value, path: normalizeRel(filePath) };
}

export function manifestEntryKey(skill) {
  return `${skill.skillId}\0${skill.relativePath}`;
}
export function duplicateSnapshotSkillIds(skills) {
  const counts = new Map();
  for (const skill of skills) counts.set(skill.skillId, (counts.get(skill.skillId) || 0) + 1);
  return [...counts.entries()].filter(([, count]) => count > 1).map(([skillId]) => skillId).sort();
}
function sameSealedSkill(current, previous, sealedSourceKind) {
  return Boolean(previous)
    && current.skillId === previous.skillId
    && current.name === previous.name
    && current.relativePath === previous.relativePath
    && current.digest === previous.digest
    && current.skillMdDigest === previous.skillMdDigest
    && current.fileCount === previous.fileCount
    && current.sourceKind === sealedSourceKind;
}
export function nextSkillEntry(skill, previous) {
  const contentUnchanged = previous?.digest === skill.digest
    && previous?.skillMdDigest === skill.skillMdDigest
    && (!previous?.sourceKind || previous.sourceKind === skill.sourceKind);
  return {
    skillId: skill.skillId,
    name: skill.name,
    relativePath: skill.relativePath,
    digest: skill.digest,
    skillMdDigest: skill.skillMdDigest,
    fileCount: skill.fileCount,
    sourceKind: skill.sourceKind,
    provenance: previous?.provenance || defaultProvenance(skill),
    trust: contentUnchanged
      ? previous.trust
      : defaultTrust(previous ? 'content changed since previous seal' : 'not yet reviewed'),
  };
}

export function sameCatalogEntry(current, previous) {
  return Boolean(previous)
    && current.skillId === previous.skillId
    && current.name === previous.name
    && current.relativePath === previous.relativePath
    && current.digest === previous.digest
    && current.skillMdDigest === previous.skillMdDigest
    && current.fileCount === previous.fileCount
    && (!previous.sourceKind || current.sourceKind === previous.sourceKind);
}

export function manifestPayload(value) {
  if (!value) return null;
  // path is reader metadata; all persisted fields participate in the write
  // precondition, including annotations from another concurrent owner.
  const { path: filePath, ...payload } = value;
  return payload;
}

export function sealedCatalogEntries(snapshot, previous) {
  const currentByKey = new Map(snapshot.skills.map((skill) => [manifestEntryKey(skill), skill]));
  const catalogSkills = previous.skills.map((skill) => {
    const key = manifestEntryKey(skill);
    const sourceKind = SOURCE_KINDS.has(skill.sourceKind)
      ? skill.sourceKind
      : currentByKey.get(key)?.sourceKind;
    if (!SOURCE_KINDS.has(sourceKind)) {
      throw new Error(`Sealed Skill manifest cannot reconstruct legacy source kind: ${skill.skillId}`);
    }
    return {
      skillId: skill.skillId,
      name: skill.name,
      relativePath: skill.relativePath,
      digest: skill.digest,
      skillMdDigest: skill.skillMdDigest,
      fileCount: skill.fileCount,
      sourceKind,
    };
  });
  // Older manifests may lack only the entry-file digest. Reconstruct it from
  // the live closure only when that closure still matches the sealed tree.
  if (catalogDigestForSkills(catalogSkills) !== previous.catalogDigest) {
    for (const skill of catalogSkills) {
      const current = currentByKey.get(manifestEntryKey(skill));
      if ((skill.skillMdDigest === undefined || skill.skillMdDigest === '')
        && current?.digest === skill.digest) skill.skillMdDigest = current.skillMdDigest;
    }
  }
  if (catalogDigestForSkills(catalogSkills) !== previous.catalogDigest) {
    throw new Error('Sealed Skill manifest entries do not match the sealed catalog digest');
  }
  return new Map(catalogSkills.map((skill) => [manifestEntryKey(skill), skill]));
}
export function scopedManifestPayload(snapshot, previous, selectedSkillId, options) {
  if (!previous) {
    throw new Error('Scoped Skill sealing requires an existing manifest; seal the full catalog first');
  }
  const currentMatches = snapshot.skills.filter((skill) => skill.skillId === selectedSkillId);
  if (!currentMatches.length) throw new Error(`Skill is not present in the authority catalog: ${selectedSkillId}`);
  if (currentMatches.length > 1) throw new Error(`Cannot seal duplicate authority skill id: ${selectedSkillId}`);
  const previousById = new Map();
  for (const skill of previous.skills) {
    if (previousById.has(skill.skillId)) {
      throw new Error(`Scoped Skill sealing requires unique manifest skill ids: ${skill.skillId}`);
    }
    previousById.set(skill.skillId, skill);
  }
  const sealedCatalogByKey = sealedCatalogEntries(snapshot, previous);
  const currentById = new Map(snapshot.skills.map((skill) => [skill.skillId, skill]));
  for (const skill of previous.skills) {
    if (skill.skillId === selectedSkillId) continue;
    const current = currentById.get(skill.skillId);
    if (!current || current.relativePath !== skill.relativePath) {
      throw new Error(`Scoped Skill sealing refuses unselected catalog topology drift: ${skill.skillId}`);
    }
    if (current.sourceKind !== sealedCatalogByKey.get(manifestEntryKey(skill)).sourceKind) {
      throw new Error(`Scoped Skill sealing refuses unselected source-kind drift: ${skill.skillId}`);
    }
  }
  for (const skill of snapshot.skills) {
    if (skill.skillId === selectedSkillId) continue;
    const sealed = previousById.get(skill.skillId);
    if (!sealed || sealed.relativePath !== skill.relativePath) {
      throw new Error(`Scoped Skill sealing refuses unselected catalog topology drift: ${skill.skillId}`);
    }
  }
  const selected = currentMatches[0];
  const selectedPrevious = previousById.get(selectedSkillId);
  const selectedPreviousSourceKind = selectedPrevious
    ? sealedCatalogByKey.get(manifestEntryKey(selectedPrevious)).sourceKind
    : null;
  if (sameSealedSkill(selected, selectedPrevious, selectedPreviousSourceKind)) {
    return { current: true, payload: previous, remainingDrift: previous.catalogDigest !== snapshot.catalogDigest };
  }
  const sealedCatalogSkills = snapshot.skills.map((skill) => {
    if (skill.skillId === selectedSkillId) return skill;
    return sealedCatalogByKey.get(manifestEntryKey(previousById.get(skill.skillId)));
  });
  const catalogDigest = catalogDigestForSkills(sealedCatalogSkills);
  return {
    current: false,
    remainingDrift: catalogDigest !== snapshot.catalogDigest,
    payload: {
      schemaVersion: 1,
      sourceId: previous.sourceId,
      revision: previous.revision + 1,
      sealedAt: nowIso(),
      sealedBy: options.deviceId || currentDeviceId(),
      catalogDigest,
      skills: snapshot.skills.map((skill) => {
        if (skill.skillId === selectedSkillId) return nextSkillEntry(skill, selectedPrevious);
        const sealed = previousById.get(skill.skillId);
        return { ...sealed, ...sealedCatalogByKey.get(manifestEntryKey(sealed)) };
      }),
    },
  };
}

export function auditSkillsManifestSnapshot(snapshot, loaded) {
  const manifest = loaded.manifest;
  const issues = [...snapshot.issues];
  for (const skillId of duplicateSnapshotSkillIds(snapshot.skills)) {
    issues.push({
      kind: 'authority-duplicate-skill-id',
      skillId,
      message: 'multiple authority directories declare the same skill id',
    });
  }
  if (loaded.issue) issues.push(loaded.issue);
  if (!manifest) {
    issues.push({
      kind: 'manifest-missing',
      path: normalizeRel(manifestPath(snapshot.authorityRoot)),
      message: 'authority catalog has not been sealed',
    });
  } else if (manifest.catalogDigest !== snapshot.catalogDigest) {
    issues.push({
      kind: 'manifest-drift',
      path: manifest.path,
      message: 'sealed catalog digest does not match current authority content',
      expected: manifest.catalogDigest,
      actual: snapshot.catalogDigest,
    });
  }
  if (manifest) {
    try {
      sealedCatalogEntries(snapshot, manifest);
    } catch (error) {
      issues.push({ kind: 'manifest-drift', path: manifest.path, message: error.message });
    }
  }
  const trusted = manifest?.skills.filter((skill) => skill.trust.status === 'trusted').length || 0;
  const review = manifest?.skills.filter((skill) => skill.trust.status === 'review').length || 0;
  const blocked = manifest?.skills.filter((skill) => skill.trust.status === 'blocked').length || 0;
  const provenance = Object.fromEntries([...PROVENANCE_KINDS].sort().map((kind) => [
    kind,
    manifest?.skills.filter((skill) => skill.provenance.kind === kind).length || 0,
  ]));
  for (const skill of manifest?.skills || []) {
    if (skill.trust.status === 'trusted' && skill.provenance.kind === 'unknown') {
      issues.push({
        kind: 'trusted-with-unknown-provenance',
        path: skill.relativePath,
        skillId: skill.skillId,
        message: 'trusted skills require an explicit provenance classification',
      });
    }
  }
  let status = 'pass';
  if (issues.length || blocked) status = 'fail';
  else if (!manifest || review) status = 'warn';
  return {
    schemaVersion: 1,
    checkedAt: nowIso(),
    status,
    authorityRoot: snapshot.authorityRoot,
    catalogDigest: snapshot.catalogDigest,
    skillCount: snapshot.skillCount,
    manifest: manifest ? {
      path: manifest.path,
      sourceId: manifest.sourceId,
      revision: manifest.revision,
      sealedAt: manifest.sealedAt,
      sealedBy: manifest.sealedBy,
      catalogDigest: manifest.catalogDigest,
    } : null,
    summary: {
      trusted,
      review,
      blocked,
      provenance,
      issues: issues.length,
    },
    issues,
  };
}

const MANIFEST_RELATIVE_PATH = path.join('.devrules', 'manifest.json');

export function manifestPath(authorityRoot) {
  return path.join(authorityRoot, MANIFEST_RELATIVE_PATH);
}
