import { currentDeviceId } from './device-registry.mjs';
import { buildSkillsBundleStatus } from './skills-bundle-authority.mjs';
import {
  buildAuthoritySnapshot,
  readObservations,
  recordSkillsObservation,
  requiredDeviceIds,
} from './skills-observations.mjs';

export { buildAuthoritySnapshot, catalogDigestForSkills, recordSkillsObservation } from './skills-observations.mjs';

function observationState(observation, snapshot, now, maxAgeMs) {
  const ageMs = Math.max(0, now - Date.parse(observation.observedAt));
  if (observation.catalogDigest !== snapshot.catalogDigest) return { state: 'divergent', ageMs };
  if (ageMs > maxAgeMs) return { state: 'stale', ageMs };
  return { state: 'current', ageMs };
}

export async function buildSkillsConsistency(options = {}) {
  const [snapshot, bundleAuthority] = await Promise.all([
    buildAuthoritySnapshot(options),
    buildSkillsBundleStatus({ ...options, fetch: options.fetch === true }),
  ]);
  const records = await readObservations(snapshot.authorityRoot);
  const maxAgeDays = Number(options.maxAgeDays ?? options['max-age-days'] ?? 30);
  if (!Number.isFinite(maxAgeDays) || maxAgeDays <= 0) throw new Error('--max-age-days must be a positive number');
  const maxAgeMs = maxAgeDays * 24 * 60 * 60 * 1000;
  const now = options.now ? Date.parse(options.now) : Date.now();
  const observations = records.observations.map((observation) => ({
    ...observation,
    ...observationState(observation, snapshot, now, maxAgeMs),
  }));
  const deviceId = options.deviceId || currentDeviceId();
  const currentDeviceObservation = observations.find((observation) => observation.deviceId === deviceId);
  const requiredDevices = requiredDeviceIds(options);
  const requiredStates = requiredDevices.map((requiredDeviceId) => ({
    deviceId: requiredDeviceId,
    state: observations.find((observation) => observation.deviceId === requiredDeviceId)?.state || 'missing',
  }));
  const blockingPeerDrift = requiredStates.filter((item) => item.state !== 'current');
  const peerDivergence = observations.filter((item) => item.deviceId !== deviceId && item.state === 'divergent');
  const warnings = snapshot.routeHints.builtinOnlySkills.length ? [{
    kind: 'builtin-only-route-hints',
    skillIds: snapshot.routeHints.builtinOnlySkills,
    message: `${snapshot.routeHints.builtinOnlySkills.length} skill(s) still depend on built-in route hints; run skills route migrate before removing the fallback table`,
  }] : [];
  let status = 'pass';
  if (
    snapshot.issues.length
    || records.issues.length
    || bundleAuthority.status === 'fail'
    || currentDeviceObservation?.state === 'divergent'
    || blockingPeerDrift.length
  ) {
    status = 'fail';
  } else if (peerDivergence.length || bundleAuthority.status === 'warn') {
    status = 'degraded';
  } else if (!currentDeviceObservation || observations.some((item) => item.state === 'stale') || warnings.length) {
    status = 'warn';
  }
  return {
    schemaVersion: 1,
    checkedAt: new Date(now).toISOString(),
    deviceId,
    authorityRoot: snapshot.authorityRoot,
    catalogDigest: snapshot.catalogDigest,
    skillCount: snapshot.skillCount,
    maintainedAuthority: bundleAuthority,
    status,
    summary: {
      observations: observations.length,
      current: observations.filter((item) => item.state === 'current').length,
      divergent: observations.filter((item) => item.state === 'divergent').length,
      stale: observations.filter((item) => item.state === 'stale').length,
      currentDeviceObserved: Boolean(currentDeviceObservation),
      requiredDevices,
      blockingPeerDrift,
      routeHints: snapshot.routeHints,
    },
    observations,
    issues: [...snapshot.issues, ...records.issues, ...bundleAuthority.issues.map((issue) => ({
      ...issue,
      kind: issue.kind || 'skills-bundle-authority',
    }))],
    warnings,
  };
}

export async function commandSkillsConsistency(options, context) {
  const result = await buildSkillsConsistency(options);
  context.output(result, options, (data) => {
    console.log(`Skills consistency: ${data.status}`);
    console.log(`Catalog: ${data.catalogDigest}; skills: ${data.skillCount}`);
    console.log(`Devices: ${data.summary.observations}; divergent: ${data.summary.divergent}; stale: ${data.summary.stale}`);
    console.log(`Maintained bundle: ${data.maintainedAuthority.status} (${data.maintainedAuthority.authority.repository}; source ${data.maintainedAuthority.authority.sourceState})`);
  });
  return result;
}

export async function commandSkillsObserve(options, context) {
  const snapshot = await buildAuthoritySnapshot(options);
  const recorded = await recordSkillsObservation(snapshot, options);
  const result = {
    schemaVersion: 1,
    mode: options.apply === true ? 'applied' : 'dry-run',
    authorityRoot: snapshot.authorityRoot,
    observation: recorded.observation,
    actions: recorded.actions,
  };
  context.output(result, options, (data) => {
    console.log(`Skills observation: ${data.mode}`);
    console.log(`${data.observation.deviceId}: ${data.observation.catalogDigest}`);
  });
  return result;
}
