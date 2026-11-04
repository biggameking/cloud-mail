import path from 'node:path';

function removeAction(item, kind, reason, idleDays, formatBytes) {
  return {
    kind,
    path: item.path,
    project: item.project,
    bytes: item.bytes,
    idleDays: item.idleDays,
    ...(item.gitTracked === undefined ? {} : {
      gitTracked: item.gitTracked,
      gitCheckAvailable: item.gitCheckAvailable,
    }),
    observedIdentity: item.observedIdentity,
    reason: reason(item, idleDays, formatBytes),
  };
}

export function buildArtifactActions({
  derived = [],
  coreSimulatorCaches = [],
  xcodeTestDevices = [],
  evidenceTasks = [],
  evidenceSnapshots = [],
  rustStaleDepBuckets = [],
  rustTargets = [],
  swiftBuilds = [],
  gradleBuilds = [],
  webBuilds = [],
  frontendCaches = [],
  managedProcesses = { actions: [] },
  idleDays,
  formatBytes,
} = {}) {
  const actions = [];
  const groups = [
    [derived, 'derivedData.remove', (item, days, format) => `DerivedData idle ${item.idleDays}d >= ${days}d (${format(item.bytes)})`],
    [coreSimulatorCaches, 'coreSimulatorCache.remove', (item, days, format) => `CoreSimulator cache idle ${item.idleDays}d >= ${days}d (${format(item.bytes)})`],
    [xcodeTestDevices, 'xcodeTestDevice.remove', (item, days, format) => `XCTest device clone idle ${item.idleDays}d >= ${days}d (${format(item.bytes)})`],
    [evidenceTasks, 'evidenceTask.remove', (item, days, format) => `Evidence task dir idle ${item.idleDays}d beyond retain policy (${format(item.bytes)})`],
    [rustTargets, 'rustTarget.remove', (item, days, format) => `Rust target idle ${item.idleDays}d >= ${days}d (${format(item.bytes)})`],
    [swiftBuilds, 'swiftBuild.remove', (item, days, format) => `SwiftPM .build idle ${item.idleDays}d >= ${days}d (${format(item.bytes)})`],
    [gradleBuilds, 'gradleBuild.remove', (item, days, format) => `Gradle build/ idle ${item.idleDays}d >= ${days}d (${format(item.bytes)})`],
    [webBuilds, 'webBuild.remove', (item, days, format) => `Web build output ${path.basename(item.path)} idle ${item.idleDays}d >= ${days}d (${format(item.bytes)})`],
    [frontendCaches, 'frontendCache.remove', (item, days, format) => `Frontend cache ${path.basename(item.path)} idle ${item.idleDays}d >= ${days}d (${format(item.bytes)})`],
  ];
  for (const [items, kind, reason] of groups) {
    for (const item of items) actions.push(removeAction(item, kind, reason, idleDays, formatBytes));
  }
  for (const item of evidenceSnapshots) {
    actions.push({
      kind: 'evidenceSnapshot.remove',
      path: item.path,
      project: item.project,
      task: item.task,
      suite: item.suite,
      version: item.version,
      keptVersion: item.keptVersion,
      bytes: item.bytes,
      idleDays: item.idleDays,
      observedIdentity: item.observedIdentity,
      reason: `Superseded suite snapshot ${item.suite}-v${item.version} (kept v${item.keptVersion}) idle ${item.idleDays}d (${formatBytes(item.bytes)})`,
    });
  }
  for (const bucket of rustStaleDepBuckets) {
    actions.push({
      kind: 'rustStaleDeps.prune',
      path: bucket.path,
      project: bucket.project,
      bytes: bucket.bytes,
      staleEntries: bucket.staleEntries,
      totalEntries: bucket.totalEntries,
      pruneDays: bucket.pruneDays,
      reason: `Rust stale deps prune: ${bucket.staleEntries}/${bucket.totalEntries} entries older than ${bucket.pruneDays}d (${formatBytes(bucket.bytes)})`,
    });
  }
  // One physical output can match more than one language marker (for example build/).
  // Conflicting observations are deferred rather than selecting an arbitrary snapshot.
  const unique = new Map();
  const conflicts = new Set();
  for (const action of actions) {
    const key = path.resolve(action.path);
    const previous = unique.get(key);
    if (previous && JSON.stringify(previous.observedIdentity) !== JSON.stringify(action.observedIdentity)) conflicts.add(key);
    if (!previous) unique.set(key, action);
  }
  return [...unique.entries()].filter(([key]) => !conflicts.has(key)).map(([, action]) => action)
    .concat(managedProcesses.actions || []);
}
