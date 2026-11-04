import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

function executableName(value) {
  return path.basename(String(value || '')).toLowerCase();
}

function commandExecutableName(value) {
  const command = String(value || '').trim();
  if (!command) return '';
  const quoted = command.match(/^(?:"([^"]+)"|'([^']+)'|([^\s]+))/);
  return executableName(quoted?.[1] || quoted?.[2] || quoted?.[3] || '');
}

function processExecutableNames(process) {
  const names = new Set();
  for (const value of [process?.executable, process?.name]) {
    const name = executableName(value);
    if (name) names.add(name);
  }
  for (const value of [process?.commandLine, process?.args, process?.command]) {
    const name = commandExecutableName(value);
    if (name) names.add(name);
  }
  return names;
}

function processHasExecutable(process, expected) {
  return processExecutableNames(process).has(expected);
}

function processExecutableLabel(process) {
  return [...processExecutableNames(process)][0] || 'unknown';
}

function exitEvidence(entry, reason) {
  return {
    lane: entry.lane, projectId: entry.projectId, taskId: entry.taskId, attemptKey: entry.attemptKey,
    ...(entry.attemptId ? { attemptId: entry.attemptId } : {}),
    ...(entry.dependencyDigest ? { dependencyDigest: entry.dependencyDigest } : {}),
    pid: entry.processIdentity.pid, processIdentity: { ...entry.processIdentity }, reason,
  };
}

export function matchesExitedLaneAttempt(entry, evidence) {
  return Boolean(entry.processIdentity && evidence?.processIdentity
    && ['lane', 'projectId', 'taskId', 'attemptKey', 'attemptId', 'dependencyDigest']
      .every((key) => entry[key] === evidence[key])
    && entry.processIdentity.pid === evidence.pid
    && isDeepStrictEqual(entry.processIdentity, evidence.processIdentity));
}

export function provenExitedLaneAttempts(entries, inventory) {
  if (inventory?.available !== true || !Array.isArray(inventory.processes)) return [];
  const byPid = new Map(inventory.processes.map((entry) => [Number(entry.pid || 0), entry]));
  return entries.flatMap((entry) => {
    if (entry.state !== 'active' || !entry.processIdentity) return [];
    const identity = entry.processIdentity;
    const observed = byPid.get(identity.pid);
    const expected = executableName(identity.executable);
    const controller = byPid.get(Number(identity.controllerPid || 0));
    const controllerExpected = executableName(identity.controllerExecutable);
    const liveController = Boolean(controller && controllerExpected && processHasExecutable(controller, controllerExpected));
    const processGroupId = Number(identity.processGroupId || 0);
    const liveGroup = processGroupId > 1
      ? inventory.processes.filter((process) => Number(process.pgid || process.processGroupId || 0) === processGroupId)
      : [];
    const liveExpectedGroupMember = liveGroup.some((process) => processHasExecutable(process, expected));
    if (!observed) {
      if (liveGroup.length > 0 || liveController) return [];
      return [exitEvidence(entry, 'bound heavy process PID and process group are absent from a complete process inventory')];
    }
    const actual = processExecutableLabel(observed);
    if (expected && actual && !processHasExecutable(observed, expected) && !liveExpectedGroupMember && !liveController) {
      return [exitEvidence(entry, `bound PID now belongs to ${actual}, not ${expected}`)];
    }
    return [];
  });
}
