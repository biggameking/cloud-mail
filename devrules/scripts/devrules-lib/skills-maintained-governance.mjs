import {
  buildSkillsManifestAudit,
  reconcileMaintainedSkillsManifest,
} from './skills-manifest.mjs';
import {
  buildSkillsProfileAudit,
  commandSkillsProfileReconcile,
  reconcileDefaultSkillProfiles,
} from './skills-profiles.mjs';

function skipped(reason) {
  return {
    schemaVersion: 1,
    status: 'skipped',
    mode: 'skipped',
    actions: [],
    reason,
  };
}

function blocked(reason, additions = {}) {
  return {
    schemaVersion: 1,
    status: 'blocked',
    mode: 'blocked',
    actions: [],
    reason,
    ...additions,
  };
}

function verifiedBundleAuthority(bundleResult, options) {
  const authority = bundleResult?.authority;
  const git = authority?.git;
  return Boolean(
    options.fetch === true
      && authority?.remoteMatches
      && authority?.remote
      && git?.head
      && git.head === git.upstreamSha
      && git.ahead === 0
      && git.behind === 0
      && git.dirty === false,
  );
}

/**
 * Complete the device-local governance half of a verified maintained bundle
 * sync. This deliberately runs after projection verification and fails closed
 * on every unrelated authority/profile change.
 */
export async function reconcileMaintainedSkillGovernance(bundleResult, options = {}) {
  if (options.projectRoot) return skipped('project projection sync does not mutate device-wide Skill governance');
  if (options.apply !== true) return skipped('dry-run does not mutate device-wide Skill governance');
  const initialManifestAudit = await buildSkillsManifestAudit(options);
  if (!initialManifestAudit.manifest) {
    return skipped('authority catalog has not been sealed; automatic release activation will not create first-use trust state');
  }
  if (!verifiedBundleAuthority(bundleResult, options)) {
    return blocked('maintained Skill governance requires a fresh remote fetch and a clean bundle clone equal to its verified upstream commit');
  }
  const managedSkillIds = (bundleResult.skills || []).map((skill) => skill.id).filter(Boolean);
  if (!managedSkillIds.length) return skipped('maintained bundle declares no Skills');

  let manifest;
  try {
    manifest = await reconcileMaintainedSkillsManifest({
      ...options,
      apply: true,
      managedSkillIds,
      provenanceLocator: bundleResult.authority.remote,
      provenanceRef: bundleResult.authority.git.head,
    });
  } catch (error) {
    return blocked(`maintained Skill manifest reconciliation failed closed: ${error.message}`);
  }
  if (manifest.status === 'blocked') return blocked(manifest.reason, { manifest });
  if (manifest.status === 'skipped') return skipped(manifest.reason);

  let profiles;
  try {
    profiles = await reconcileDefaultSkillProfiles({ ...options, apply: true });
  } catch (error) {
    return blocked(`default Skill profile reconciliation failed closed: ${error.message}`, { manifest });
  }

  let profileAudit = await buildSkillsProfileAudit(options);
  let profileActivation = null;
  const onlySelectionDrift = profileAudit.issues?.length > 0
    && profileAudit.issues.every((issue) => issue.code === 'PROFILE_SELECTION_DRIFT');
  if (onlySelectionDrift && profileAudit.activeProfiles.length) {
    try {
      let output;
      profileActivation = await commandSkillsProfileReconcile({
        ...options,
        profiles: profileAudit.activeProfiles.join(','),
        apply: true,
      }, {
        output: (value) => { output = value; },
      });
      profileActivation = output || profileActivation;
      profileAudit = await buildSkillsProfileAudit(options);
    } catch (error) {
      return blocked(`active Skill profile reconciliation failed closed: ${error.message}`, {
        manifest,
        profiles,
      });
    }
  }

  const manifestAudit = await buildSkillsManifestAudit(options);
  if (manifestAudit.issues.length) {
    return blocked(`maintained Skill manifest audit still reports drift: ${manifestAudit.issues[0].message}`, {
      manifest,
      profiles,
      profileActivation,
    });
  }
  if (profileAudit.issues?.length) {
    return blocked(`Skill profile audit still reports drift: ${profileAudit.issues[0].message}`, {
      manifest,
      profiles,
      profileActivation,
    });
  }
  return {
    schemaVersion: 1,
    status: 'pass',
    mode: [manifest.mode, profiles.mode, profileActivation?.mode].includes('applied') ? 'applied' : 'current',
    manifest,
    profiles,
    profileActivation,
    audits: {
      manifest: manifestAudit.status,
      profiles: profileAudit.status,
    },
    actions: [
      ...(manifest.actions || []),
      ...(profiles.actions || []),
      ...(profileActivation?.actions || []),
    ],
  };
}
