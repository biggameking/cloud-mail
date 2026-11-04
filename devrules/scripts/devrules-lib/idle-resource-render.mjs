import {
  isTaskArtifactCommand,
  renderTaskArtifactCommandText,
} from './idle-resource-artifact-commands.mjs';
import {
  isManagedProcessCommand,
  renderManagedProcessCommandText,
} from './idle-resource-process-commands.mjs';
import { renderSimulatorLeaseResult } from './simulator-lease-render.mjs';
import { renderExecutionLaneResult } from './execution-lane-render.mjs';
import { renderProjectPriorityResult } from './project-priority-registry.mjs';

export function renderIdleResourceResult(result, { formatBytes } = {}) {
  if (typeof formatBytes !== 'function') throw new Error('idle resource renderer requires formatBytes');
  if (result.command === 'process-capacity') {
    if (!result.supported) return `Process-slot capacity: UNSUPPORTED (${result.platform})`;
    if (!result.available) {
      return `Process-slot capacity: BLOCKED (${result.reason}${result.errorCode ? `; code=${result.errorCode}` : ''})`;
    }
    return [
      `Process-slot capacity: ${result.startAllowed ? 'AVAILABLE' : 'BLOCKED'} (${result.reason})`,
      `User: ${result.userProcessCount}/${result.userLimit} (remaining=${result.userRemaining}, reserve=${result.userReserve})`,
      `Global: ${result.totalProcessCount}/${result.globalLimit} (remaining=${result.globalRemaining}, reserve=${result.globalReserve})`,
    ].join('\n');
  }
  if (isManagedProcessCommand(result.command)) return renderManagedProcessCommandText(result);
  if (isTaskArtifactCommand(result.command)) return renderTaskArtifactCommandText(result);
  if (String(result.command || '').startsWith('lease-')) return renderSimulatorLeaseResult(result);
  if (String(result.command || '').startsWith('priority-')) return renderProjectPriorityResult(result);
  if (String(result.command || '').startsWith('lane-')) return renderExecutionLaneResult(result);
  if (result.command === 'heavy-run') {
    const lines = [
      `Heavy run: ${(result.status || 'unknown').toUpperCase()}`,
      `Started: ${result.started ? 'yes' : 'no'}`,
      `Exit code: ${Number.isInteger(result.exitCode) ? result.exitCode : 'unknown'}`,
      `Resource weight: ${Number.isFinite(Number(result.resourceWeight)) ? Number(result.resourceWeight).toFixed(1) : 'unknown'}`,
    ];
    if (!result.started && result.claim) {
      const claim = result.claim;
      const admission = claim.resourceCapacity;
      if (claim.reason) lines.push(`Claim reason: ${claim.reason}`);
      if (admission?.reason && admission.reason !== claim.reason) {
        lines.push(`Device admission: ${admission.reason}`);
      }
      const limitingSignals = [...new Set((admission?.limitingSignals || []).filter(Boolean))];
      if (limitingSignals.length > 0) lines.push(`Limiting signals: ${limitingSignals.join(', ')}`);
    }
    if (result.signal) lines.push(`Signal: ${result.signal}`);
    if (result.error) lines.push(`Error: ${result.error}`);
    for (const hint of result.hints || []) lines.push(`Hint: ${hint}`);
    if (result.release?.outcome) lines.push(`Lane release: ${result.release.outcome}`);
    else if (result.release?.status) lines.push(`Lane release: ${result.release.status}`);
    return lines.join('\n');
  }
  if (result.command === 'host-companion-audit') {
    const lines = [
      `Host companion audit: ${(result.status || 'report').toUpperCase()}`,
      `Available: ${result.available !== false ? 'yes' : 'no'}`,
      `Possible orphan companions (report-only): ${result.findings?.keepaliveOrphans ?? 0}`,
      `Duplicate command families (report-only): ${result.findings?.duplicateFamilies ?? 0}`,
    ];
    if (result.error) lines.push(`Error: ${result.error}`);
    for (const report of (result.duplicateReports || []).slice(0, 10)) {
      lines.push(`- DUPLICATE x${report.count} (oldest ${report.oldestAgeMinutes}m, limit ${report.limit}): ${report.command}`);
    }
    if ((result.duplicateReports || []).length > 10) lines.push(`... ${(result.duplicateReports || []).length - 10} more duplicate families`);
    for (const item of (result.results || []).slice(0, 40)) {
      const mark = item.applied === true ? 'APPLY' : (result.applied ? (item.deferred ? 'SKIP' : 'FAIL') : 'PLAN');
      lines.push(`- [${mark}] pid=${item.pid} age=${item.ageMinutes}m: ${item.reason || ''}${item.detail ? ` (${item.detail})` : ''}`);
    }
    if (result.guidance) lines.push(result.guidance);
    return lines.join('\n');
  }
  if (['install-agent', 'ensure-agent', 'uninstall-agent', 'agent-status'].includes(result.command)) {
    const lines = [
      `Idle resource agent: ${(result.status || (result.healthy ? 'pass' : 'missing')).toUpperCase()}`,
      `Scheduler: ${result.scheduler || 'unknown'}`,
      `Installed: ${result.installed ? 'yes' : 'no'}`,
      `Registered: ${result.registered || result.loaded ? 'yes' : 'no'}`,
      `Configuration current: ${result.configurationCurrent ? 'yes' : 'no'}`,
      `Recent successful run: ${result.executionFresh ? 'yes' : 'no'} (${result.freshnessSource || 'unknown'})`,
    ];
    if (result.lastSuccessAt) lines.push(`Last success: ${result.lastSuccessAt}`);
    if (result.taskName) lines.push(`Task: ${result.taskName}`);
    if (result.plist) lines.push(`Plist: ${result.plist}`);
    if (result.wrapper) lines.push(`Wrapper: ${result.wrapper}`);
    if (result.reason) lines.push(result.reason);
    if (result.registrationDetail) lines.push(`Registration: ${result.registrationDetail}`);
    for (const action of result.actions || []) {
      lines.push(`- ${action.kind}: ${action.path || action.label || ''}`);
    }
    return lines.join('\n');
  }
  const lines = [
    `Idle resource ${result.command}: ${(result.status || 'report').toUpperCase()}`,
    `Platform: ${result.platform}`,
    `Agent: ${result.agentHealthy ? `healthy (${result.agentScheduler})` : `fallback-required (${result.agentScheduler || 'unknown'})`}`,
    `Roots: ${result.roots.join(', ')}`,
  ];
  if (result.memory) {
    const pressureSamples = result.memory.samples?.length > 0 ? result.memory.samples.join('%, ') + '%' : 'unavailable';
    lines.push(`Memory pressure: ${result.memory.pressure ? 'CONFIRMED' : 'not confirmed'} (${result.memory.reason}; samples=${pressureSamples}; host-free=${result.memory.hostFreePercent}%)`);
  }
  if (result.processSlots) {
    if (!result.processSlots.supported) lines.push(`Process-slot admission: unsupported on ${result.processSlots.platform}`);
    else if (!result.processSlots.available) {
      lines.push(`Process-slot admission: BLOCKED (${result.processSlots.reason}${result.processSlots.errorCode ? `; code=${result.processSlots.errorCode}` : ''})`);
    } else {
      lines.push(
        `Process slots: ${result.processSlots.startAllowed ? 'available' : 'BLOCKED'}; user=${result.processSlots.userProcessCount}/${result.processSlots.userLimit} (remaining=${result.processSlots.userRemaining}, reserve=${result.processSlots.userReserve}); global=${result.processSlots.totalProcessCount}/${result.processSlots.globalLimit} (remaining=${result.processSlots.globalRemaining}, reserve=${result.processSlots.globalReserve})`,
      );
    }
  }
  if (result.buildActivity) {
    const active = ['rust', 'swift', 'gradle', 'xcode', 'simulator', 'web', 'tests']
      .filter((lane) => result.buildActivity[lane]?.active)
      .map((lane) => `${lane}=${result.buildActivity[lane].count}`);
    if (!result.buildActivity.available) lines.push('Build process inventory unavailable: artifact cleanup deferred');
    else if (active.length > 0) lines.push(`Active build lanes: ${active.join(', ')} (matching cleanup deferred)`);
  }
  if (result.simulators?.available) {
    lines.push(`Simulators booted: ${result.simulators.booted.length} / shutdown-available: ${result.simulators.shutdown} / unavailable: ${result.simulators.unavailable}`);
    for (const device of result.simulators.booted) lines.push(`  - BOOT ${device.name} (${device.udid}) lease=${device.leaseState || 'UNKNOWN'}`);
    if (result.simulators.competingOwners > 0) lines.push(`Competing sim/xcode owners: ${result.simulators.competingOwners}`);
    if (result.simulators.unresolvedOwners > 0) lines.push(`Unresolved simulator owners: ${result.simulators.unresolvedOwners} (automatic shutdown blocked)`);
    if (!result.simulators.ownerInventoryAvailable) lines.push('Simulator owner inventory unavailable: automatic shutdown blocked');
    if (!result.simulators.appIdleGraceSatisfied && result.simulators.appIdleReason) {
      lines.push(`Simulator.app preservation: ${result.simulators.appIdleReason}`);
    }
  } else if (result.platform === 'darwin') {
    lines.push('Simulators: unavailable (set DEVELOPER_DIR / install Xcode CLT tools)');
  }
  if (result.hostCompanion) {
    lines.push(`Host companions: proven-orphans=${result.hostCompanion.findings?.keepaliveOrphans ?? 0}, duplicate-families=${result.hostCompanion.findings?.duplicateFamilies ?? 0}`);
    if (result.hostCompanion.available === false) lines.push(`Host companion inventory unavailable: ${result.hostCompanion.error || 'unknown'} (audit deferred)`);
    for (const report of (result.hostCompanion.duplicateReports || []).slice(0, 5)) {
      lines.push(`  - DUPLICATE x${report.count} (oldest ${report.oldestAgeMinutes}m, limit ${report.limit}): ${report.command}`);
    }
  }
  if (result.findings) {
    lines.push(
      `Findings: derivedData=${result.findings.derivedData || 0}, coreSimulatorCaches=${result.findings.coreSimulatorCaches || 0}, rustTargets=${result.findings.rustTargets || 0}, swiftBuilds=${result.findings.swiftBuilds || 0}, gradleBuilds=${result.findings.gradleBuilds || 0}, webBuilds=${result.findings.webBuilds || 0}, frontendCaches=${result.findings.frontendCaches || 0}, managedProcesses=${result.findings.managedProcessActions || 0}, taskArtifacts=${result.findings.taskArtifactActions || 0}, hostCompanionOrphans=${result.findings.hostCompanionOrphans || 0}, hostCompanionDuplicateFamilies=${result.findings.hostCompanionDuplicateFamilies || 0}, actions=${result.findings.plannedActions || 0}`,
    );
  }
  for (const check of result.deferredChecks || []) lines.push(`Audit deferred: ${check.owner}: ${check.reason}`);
  lines.push(`Reclaimable (file deletes): ${formatBytes(result.bytesReclaimable || 0)}`);
  const list = result.results || result.actions || [];
  for (const action of list.slice(0, 40)) {
    const mark = action.applied === true ? 'APPLY' : (result.applied ? 'FAIL' : 'PLAN');
    lines.push(`- [${mark}] ${action.kind}: ${action.reason || action.path || action.udid || ''}`);
  }
  if (list.length > 40) lines.push(`... ${list.length - 40} more`);
  if (result.coordinationRequest) {
    lines.push(`Release request candidate: ${result.coordinationRequest.projectId}/${result.coordinationRequest.taskId} ${result.coordinationRequest.udid}`);
    lines.push(result.coordinationRequest.authority);
  }
  if (result.guidance) lines.push(result.guidance);
  if (result.command === 'plan' || result.command === 'pressure' || (result.command === 'apply' && !result.applied)) {
    if (!result.applied) lines.push('Dry-run only; pass --apply to mutate.');
  }
  return lines.join('\n');
}
