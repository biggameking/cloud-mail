import crypto from 'node:crypto';
import path from 'node:path';
import { inspectHostCompanionInventory } from './host-companion-inventory.mjs';
import {
  HOST_COMPANION_TERMINATE_KIND, commandText, companionPolicyError,
  admitCompanionInventory, companionIdentity, checkOrphanCompanion,
} from './host-companion-identity.mjs';
export { HOST_COMPANION_TERMINATE_KIND, isParentBoundCompanion } from './host-companion-identity.mjs';
export { inspectHostCompanionInventory, parsePosixEtime } from './host-companion-inventory.mjs';

export async function applyHostCompanionTermination(action) {
  return {
    ...action,
    applied: false,
    deferred: true,
    detail: 'report-only: companion command heuristics do not establish process ownership; use the registered managed-process lifecycle',
  };
}

function duplicateIdentityKey(entry) {
  const text = commandText(entry);
  const first = text.split(/\s+/)[0] || '';
  const name = first.split('/').pop() || first;
  return `${name} ${text}`.replace(/\s+/g, ' ').trim();
}

export function planHostCompanionCleanup({
  inventory,
  policy,
  nowMs = Date.now(),
} = {}) {
  const policyError = companionPolicyError(policy);
  if (policyError) throw new Error(policyError);
  const orphanGraceMinutes = policy.hostCompanionOrphanGraceMinutes;
  const duplicateLimit = policy.hostCompanionDuplicateInstanceLimit;
  const duplicateWarnAgeMinutes = policy.hostCompanionDuplicateWarnAgeMinutes;
  const admission = admitCompanionInventory(inventory);
  if (!admission.safe) return {
    available: false, error: admission.detail, findings: { keepaliveOrphans: 0, duplicateFamilies: 0 },
    actions: [], duplicateReports: [],
  };
  const processes = inventory.processes;
  const byPid = admission.byPid;
  const orphanReports = [];
  for (const entry of processes) {
    const check = checkOrphanCompanion(entry, byPid, policy);
    if (!check.safe) continue;
    const ageMinutes = entry.ageSeconds / 60;
    orphanReports.push({
      kind: 'hostCompanion.orphanReport',
      pid: Number(entry.pid),
      ppid: entry.ppid,
      identity: companionIdentity(entry),
      ageMinutes: Math.round(ageMinutes),
      reason: `parent-bound supervision child with absent parent, older than ${orphanGraceMinutes}m grace`,
    });
  }
  const families = new Map();
  for (const entry of processes) {
    if (Number(entry.pid) <= 0) continue;
    const key = duplicateIdentityKey(entry);
    if (!families.has(key)) families.set(key, []);
    families.get(key).push(entry);
  }
  const duplicateReports = [];
  for (const [key, group] of families) {
    if (group.length <= duplicateLimit) continue;
    const ages = group.map((entry) => Number(entry.ageSeconds) / 60).filter(Number.isFinite);
    if (ages.length === 0) continue;
    const oldestAgeMinutes = Math.max(...ages);
    if (oldestAgeMinutes < duplicateWarnAgeMinutes) continue;
    const commandDigest = crypto.createHash('sha256').update(key).digest('hex');
    const executable = path.win32.basename(group[0].name).replace(/[\r\n\t]/g, ' ').slice(0, 80);
    duplicateReports.push({
      kind: 'hostCompanion.duplicateReport',
      command: `${executable} [${commandDigest.slice(0, 12)}]`,
      commandDigest,
      count: group.length,
      oldestAgeMinutes: Math.round(oldestAgeMinutes),
      limit: duplicateLimit,
      pids: group.slice(0, 20).map((entry) => Number(entry.pid)),
      reason: 'identical command instances exceed the configured limit; report-only because live sessions cannot be distinguished from leaks without per-instance proof',
    });
  }
  return {
    available: true,
    error: '',
    findings: { keepaliveOrphans: orphanReports.length, duplicateFamilies: duplicateReports.length },
    actions: [],
    orphanReports,
    duplicateReports,
  };
}

export async function summarizeHostCompanionProcesses({ policy } = {}) {
  const inventory = await inspectHostCompanionInventory();
  if (inventory.available !== true) {
    return { available: false, keepaliveOrphans: 0, duplicateFamilies: 0 };
  }
  const plan = planHostCompanionCleanup({ inventory, policy });
  return {
    available: true,
    keepaliveOrphans: plan.findings.keepaliveOrphans,
    duplicateFamilies: plan.findings.duplicateFamilies,
  };
}

export async function applyHostCompanionAudit(plan, {
  apply = false,
  policy,
} = {}) {
  if (!apply) {
    return {
      ...plan,
      command: 'host-companion-audit',
      applied: false,
      status: 'dry-run',
      results: (plan.actions || []).map((action) => ({ ...action, applied: false })),
      policy: hostCompanionPolicyView(policy),
      guidance: HOST_COMPANION_GUIDANCE,
    };
  }
  if (plan.available !== true) {
    return {
      ...plan,
      command: 'host-companion-audit',
      applied: false,
      status: 'blocked',
      reason: `process inventory unavailable: ${plan.error || 'unknown'}`,
      policy: hostCompanionPolicyView(policy),
      guidance: HOST_COMPANION_GUIDANCE,
    };
  }
  const policyError = companionPolicyError(policy);
  if (policyError || !Array.isArray(plan.actions)) return {
    ...plan, command: 'host-companion-audit', applied: false, status: 'blocked',
    reason: policyError || 'invalid action list', policy: hostCompanionPolicyView(policy), guidance: HOST_COMPANION_GUIDANCE,
  };
  const results = await Promise.all(plan.actions.map(applyHostCompanionTermination));
  const failed = results.filter((item) => item.applied === false && !item.deferred);
  const deferred = results.filter((item) => item.deferred);
  return {
    ...plan,
    command: 'host-companion-audit',
    applied: true,
    status: failed.length > 0 ? 'partial' : (deferred.length > 0 ? 'deferred' : 'pass'),
    results,
    policy: hostCompanionPolicyView(policy),
    guidance: HOST_COMPANION_GUIDANCE,
  };
}

function hostCompanionPolicyView(policy = {}) {
  return {
    hostCompanionOrphanGraceMinutes: policy?.hostCompanionOrphanGraceMinutes,
    hostCompanionDuplicateWarnAgeMinutes: policy?.hostCompanionDuplicateWarnAgeMinutes,
    hostCompanionDuplicateInstanceLimit: policy?.hostCompanionDuplicateInstanceLimit,
    cleanHostCompanionProcesses: policy?.cleanHostCompanionProcesses !== false,
  };
}

const HOST_COMPANION_GUIDANCE = 'Companion and duplicate command heuristics are report-only. Termination requires exact registered process identity, task authority and fresh liveness evidence through the managed-process lifecycle.';
