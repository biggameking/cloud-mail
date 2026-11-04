import { observedResourceWeight, sumResourceWeights } from './resource-weight.mjs';
import {
  LANES,
  MOBILE_HEAVY_LANES,
  MOBILE_UNIT_KIND_ORDER,
  classifyBuildProcesses,
} from './active-build-process-classification.mjs';

function activityProcessInput(activityOrProcesses) {
  if (Array.isArray(activityOrProcesses)) {
    return { available: true, error: '', processes: activityOrProcesses };
  }
  const activity = activityOrProcesses && typeof activityOrProcesses === 'object'
    ? activityOrProcesses
    : {};
  if (Array.isArray(activity.processes)) {
    return {
      available: activity.available !== false,
      error: String(activity.error || ''),
      processes: activity.processes,
    };
  }
  const byPid = new Map();
  for (const lane of LANES) {
    for (const entry of Array.isArray(activity[lane]?.processes) ? activity[lane].processes : []) {
      const pid = Number(entry.pid || entry.processId || 0);
      const key = pid > 0 ? `pid:${pid}` : `entry:${byPid.size}`;
      const current = byPid.get(key);
      if (!current || (Array.isArray(entry.lanes) ? entry.lanes.length : 0) > (Array.isArray(current.lanes) ? current.lanes.length : 0)) {
        byPid.set(key, entry);
      }
    }
  }
  return {
    available: activity.available !== false,
    error: String(activity.error || ''),
    processes: [...byPid.values()],
  };
}

function hasClassifiedLanes(entry) {
  return Array.isArray(entry?.lanes);
}

function classifyMobileInput(activityOrProcesses) {
  const input = activityProcessInput(activityOrProcesses);
  const processes = input.processes;
  if (processes.length === 0 || processes.every(hasClassifiedLanes)) {
    return { ...input, processes };
  }
  return {
    ...input,
    processes: classifyBuildProcesses(processes).processes,
  };
}

function mobileUnitKey(summary) {
  const avdName = String(summary.avdName || '').trim().toLowerCase();
  if (avdName) return `avd:${avdName}`;
  const serial = String(summary.serial || '').trim().toLowerCase();
  const lanes = new Set(summary.lanes || []);
  if (lanes.has('simulator') && !lanes.has('xcode')) return 'ios-simulator-runtime';
  if (serial && !lanes.has('gradle') && (lanes.has('emulator') || lanes.has('controller') || lanes.has('instrumentation'))) {
    return `serial:${serial}`;
  }
  // A root PID of 1 means the original parent was reaped or detached. It is
  // not a safe grouping key: unrelated projects can all be reparented there.
  // Prefer the exact POSIX process group whenever it is available.
  const pgid = Number(summary.pgid || 0);
  if (pgid > 1) return `pgid:${pgid}`;
  const rootPid = Number(summary.rootPid || 0);
  if (rootPid > 1) return `root:${rootPid}`;
  return `pid:${Number(summary.pid || 0)}`;
}

function mergeUnitTarget(unit, target) {
  if (!target || typeof target !== 'object') return;
  const key = JSON.stringify(target);
  if (!unit.targets.some((item) => JSON.stringify(item) === key)) unit.targets.push(target);
}

function safeTargetGroupKey(summary) {
  const pgid = Number(summary.pgid || 0);
  if (pgid > 1) return `pgid:${pgid}`;
  const rootPid = Number(summary.rootPid || 0);
  return rootPid > 1 ? `root:${rootPid}` : '';
}

function targetHintsByGroup(summaries) {
  const hints = new Map();
  for (const summary of summaries) {
    const key = safeTargetGroupKey(summary);
    if (!key || (!summary.avdName && !summary.serial)) continue;
    const current = hints.get(key) || { avdNames: new Set(), serials: new Set() };
    if (summary.avdName) current.avdNames.add(String(summary.avdName).trim().toLowerCase());
    if (summary.serial) current.serials.add(String(summary.serial).trim().toLowerCase());
    hints.set(key, current);
  }
  return hints;
}

function hintedSummary(summary, hints) {
  const key = safeTargetGroupKey(summary);
  const hint = key ? hints.get(key) : null;
  if (!hint || summary.avdName || summary.serial) return summary;
  if (hint.avdNames.size === 1 && hint.serials.size <= 1) {
    return {
      ...summary,
      avdName: hint.avdNames.size === 1 ? [...hint.avdNames][0] : undefined,
      serial: hint.serials.size === 1 ? [...hint.serials][0] : undefined,
    };
  }
  return summary;
}

function primaryMobileUnitKind(kinds) {
  return MOBILE_UNIT_KIND_ORDER.find((kind) => kinds.has(kind)) || 'mobile';
}

function weightKindForUnit(unit) {
  const kinds = new Set(unit.kinds || []);
  if (kinds.has('instrumentation')) return 'instrumentation';
  if (kinds.has('xcode')) return 'xcode';
  if (kinds.has('gradle')) return 'gradle';
  if (kinds.has('emulator')) return 'emulator';
  if (kinds.has('simulator')) return 'simulator';
  if (kinds.has('controller')) return 'controller';
  if (kinds.has('android')) return 'android';
  return 'unknown';
}

function activityRank(activity) {
  return activity === 'active' ? 3 : activity === 'steady' ? 2 : activity === 'unknown' ? 1 : 0;
}

function legacyProcessActivity(summary) {
  if (summary.unknownController === true) return 'unknown';
  const lanes = new Set(summary.lanes || []);
  if (lanes.has('xcode') || lanes.has('instrumentation')) return 'active';
  if (lanes.has('emulator') || lanes.has('simulator')) return 'steady';
  if (lanes.has('gradle')) return 'active';
  if (lanes.has('controller') || lanes.has('android')) return 'residual';
  return 'unknown';
}

function aggregateActivityReason(members, state) {
  const reasons = [...new Set(members
    .filter((entry) => entry.activity === state)
    .map((entry) => entry.activityReason)
    .filter(Boolean))];
  return reasons.length > 0 ? reasons.join('; ') : `unit contains ${state} process evidence`;
}

function mobileUnitWeight(unit) {
  return observedResourceWeight({
    kind: weightKindForUnit(unit),
    activity: unit.activity,
    rssBytes: unit.observedRssBytes,
    cpuPercent: unit.observedCpuPercent,
    processCount: unit.activeProcessCount,
    metricsAvailable: unit.metricsAvailable,
  });
}

/**
 * Count observed mobile-heavy work by actual process group/target. A process
 * can be active, steady, residual, or unknown; only the first three are
 * emitted as evidence and residual processes never consume active capacity.
 * Weights are quantized to tenths and derive from RSS/CPU when the platform
 * exposes metrics, with a bounded class fallback for legacy fixtures.
 */
export function countMobileHeavyProcessUnits(activityOrProcesses = []) {
  const input = classifyMobileInput(activityOrProcesses);
  const summaries = input.processes.filter((entry) => {
    const lanes = new Set(Array.isArray(entry?.lanes) ? entry.lanes : []);
    if (['xcode', 'gradle', 'simulator', 'emulator', 'instrumentation'].some((lane) => lanes.has(lane))) return true;
    if (entry.unknownController === true) return true;
    if (!lanes.has('controller')) return false;
    if (entry.serial || entry.avdName) return entry.controllerKind !== 'adb';
    return Boolean(entry.controllerKind && entry.controllerKind !== 'adb');
  }).map((entry) => entry.activity
    ? entry
    : {
      ...entry,
      activity: legacyProcessActivity(entry),
      activityReason: 'legacy classified process input lacks lifecycle metrics',
      activityEvidence: ['legacy-lane-input'],
      metricsAvailable: false,
    });
  const unitsByKey = new Map();
  const targetHints = targetHintsByGroup(summaries);
  for (const originalSummary of summaries) {
    const summary = hintedSummary(originalSummary, targetHints);
    const key = mobileUnitKey(summary);
    const lanes = new Set(summary.lanes || []);
    let unit = unitsByKey.get(key);
    if (!unit) {
      unit = {
        key,
        kind: primaryMobileUnitKind(lanes),
        kinds: [],
        pids: [],
        rootPids: [],
        processNames: [],
        targets: [],
        members: [],
        activity: 'residual',
        occupancyEvidence: false,
        unknownController: false,
        observedRssBytes: 0,
        observedCpuPercent: 0,
        activeProcessCount: 0,
        metricsAvailable: false,
      };
      unitsByKey.set(key, unit);
    }
    unit.members.push(summary);
    for (const kind of lanes) {
      if (MOBILE_HEAVY_LANES.has(kind) && !unit.kinds.includes(kind)) unit.kinds.push(kind);
    }
    const pid = Number(summary.pid || 0);
    const rootPid = Number(summary.rootPid || 0);
    if (pid > 0 && !unit.pids.includes(pid)) unit.pids.push(pid);
    if (rootPid > 0 && !unit.rootPids.includes(rootPid)) unit.rootPids.push(rootPid);
    if (summary.name && !unit.processNames.includes(summary.name)) unit.processNames.push(summary.name);
    if (summary.avdName && !unit.avdName) unit.avdName = summary.avdName;
    if (summary.serial && !unit.serial) unit.serial = summary.serial;
    mergeUnitTarget(unit, summary.target);
    unit.occupancyEvidence ||= summary.occupancyEvidence === true || summary.unknownController === true;
    unit.unknownController ||= summary.unknownController === true;
    if (activityRank(summary.activity) > activityRank(unit.activity)) unit.activity = summary.activity;
    if (summary.activity !== 'residual') {
      unit.observedRssBytes += Number(summary.rssBytes || 0);
      unit.observedCpuPercent += Number(summary.cpuPercent || 0);
      unit.activeProcessCount += 1;
      unit.metricsAvailable ||= summary.metricsAvailable === true;
    }
    unit.kind = primaryMobileUnitKind(new Set(unit.kinds));
  }

  const units = [];
  const residualProcesses = [];
  for (const unit of unitsByKey.values()) {
    const members = unit.members;
    const activeMembers = members.filter((entry) => entry.activity !== 'residual');
    if (activeMembers.length === 0) {
      residualProcesses.push(...members.map((entry) => ({
        pid: entry.pid,
        name: entry.name,
        lanes: entry.lanes,
        activity: 'residual',
        activityReason: entry.activityReason,
        activityEvidence: entry.activityEvidence,
        ...(entry.rssBytes !== undefined ? { rssBytes: entry.rssBytes } : {}),
      })));
      continue;
    }
    const projected = {
      ...unit,
      kinds: [...unit.kinds].sort(),
      pids: [...unit.pids].sort((a, b) => a - b),
      rootPids: [...unit.rootPids].sort((a, b) => a - b),
      processNames: [...unit.processNames].sort(),
      targets: [...unit.targets].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      activityReason: aggregateActivityReason(members, unit.activity),
      activityEvidence: [...new Set(members.flatMap((entry) => entry.activityEvidence || []))].sort(),
      residualPids: members.filter((entry) => entry.activity === 'residual').map((entry) => entry.pid).filter((pid) => pid > 0),
      residualProcessCount: members.filter((entry) => entry.activity === 'residual').length,
    };
    delete projected.members;
    projected.resourceWeight = mobileUnitWeight(projected);
    units.push(projected);
  }
  const unknownControllers = input.processes.filter((entry) => entry.unknownController === true);
  const unknownActivityProcesses = summaries.filter((entry) => entry.activity === 'unknown');
  const targetEvidence = input.processes.filter((entry) => entry.serial || entry.avdName);
  const byKind = Object.fromEntries([...MOBILE_HEAVY_LANES].map((kind) => [
    kind,
    units.filter((unit) => unit.kinds.includes(kind)).length,
  ]));
  const observedHeavyCount = sumResourceWeights(units.map((unit) => unit.resourceWeight));
  const safety = {
    inventoryAvailable: input.available,
    occupancyEvidence: units.length > 0,
    activeUnitCount: units.length,
    residualProcessCount: residualProcesses.length,
    unknownActivityCount: unknownActivityProcesses.length,
    unknownControllerCount: unknownControllers.length,
    unresolvedControllerCount: input.processes.filter((entry) => (
      entry.lanes?.includes('controller') && !entry.serial && !entry.avdName
    )).length,
    exactTargetEvidenceCount: targetEvidence.length,
    duplicateProcessCount: Math.max(0, summaries.length - units.length - residualProcesses.length),
    blockedByUnknownController: unknownControllers.length > 0,
    blockedByUnknownActivity: unknownActivityProcesses.length > 0,
    safeToStartAnother: input.available && unknownControllers.length === 0 && unknownActivityProcesses.length === 0,
    byKind,
  };
  return {
    available: input.available,
    error: input.error,
    count: observedHeavyCount,
    observedHeavyCount,
    units,
    residualProcesses,
    safety,
    safetySummary: safety,
  };
}

// Numeric alias for callers that only need the old count-style value.
export function mobileHeavyProcessUnitCount(activityOrProcesses = []) {
  return countMobileHeavyProcessUnits(activityOrProcesses).count;
}
