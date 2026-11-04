import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

function stableId(value, label) {
  const text = String(value || '').trim();
  if (!/^[a-z0-9][a-z0-9._:-]{0,119}$/.test(text)) throw new Error(`${label} must be a stable id`);
  return text;
}

function relativePaths(values, label) {
  if (!Array.isArray(values) || !values.length) throw new Error(`${label} must be a non-empty array`);
  return [...new Set(values.map((value) => {
    const normalized = String(value || '').replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
    if (!normalized || path.posix.isAbsolute(normalized) || normalized.split('/').includes('..')) {
      throw new Error(`${label} must contain repository-relative paths`);
    }
    return normalized;
  }))].sort();
}

function checkoutRef(value) {
  const exact = path.resolve(String(value || ''));
  if (!path.isAbsolute(String(value || ''))) throw new Error('checkoutRoot must be absolute');
  return `checkout:sha256:${createHash('sha256').update(exact).digest('hex')}`;
}

function overlaps(left, right) {
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
}

export function planProjectParallelCoordination(input) {
  if (input?.schemaVersion !== 1 || input?.recordType !== 'project-parallel-coordination-request') {
    throw new Error('coordination input must be a schemaVersion 1 project-parallel-coordination-request');
  }
  const projectId = stableId(input.projectId, 'projectId');
  const activeDeviceId = stableId(input.activeDeviceId, 'activeDeviceId');
  if (!Array.isArray(input.lanes) || input.lanes.length < 1 || input.lanes.length > 16) {
    throw new Error('coordination input requires 1..16 lanes');
  }
  const seen = new Set();
  const lanes = input.lanes.map((lane, index) => {
    const laneId = stableId(lane?.laneId, `lanes[${index}].laneId`);
    if (seen.has(laneId)) throw new Error(`duplicate laneId: ${laneId}`);
    seen.add(laneId);
    const role = String(lane?.role || '');
    if (!['active', 'replica'].includes(role)) throw new Error(`lanes[${index}].role must be active|replica`);
    const deviceId = stableId(lane?.deviceId, `lanes[${index}].deviceId`);
    if ((role === 'active') !== (deviceId === activeDeviceId)) {
      throw new Error(`lanes[${index}] role must match the activeDeviceId`);
    }
    const online = lane?.online !== false;
    const publicationOwner = lane?.publicationOwner === true;
    if (publicationOwner && (role !== 'active' || deviceId !== activeDeviceId)) {
      throw new Error('publication owner must be the active project device lane');
    }
    const baseRevision = String(lane?.baseRevision || '');
    if (!/^[a-f0-9]{40}$/.test(baseRevision)) throw new Error(`lanes[${index}].baseRevision must be a full commit SHA`);
    return Object.freeze({
      laneId,
      deviceId,
      role,
      checkoutRef: checkoutRef(lane.checkoutRoot),
      baseRevision,
      writePaths: Object.freeze(relativePaths(lane.writePaths, `lanes[${index}].writePaths`)),
      online,
      publicationOwner,
    });
  });
  if (lanes.filter(({ publicationOwner }) => publicationOwner).length !== 1) {
    throw new Error('coordination input requires exactly one publication owner');
  }
  const conflicts = [];
  const activeLanes = lanes.filter(({ online }) => online);
  const publicationLane = lanes.find(({ publicationOwner }) => publicationOwner);
  for (let leftIndex = 0; leftIndex < activeLanes.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < activeLanes.length; rightIndex += 1) {
      if (activeLanes[leftIndex].checkoutRef === activeLanes[rightIndex].checkoutRef) {
        conflicts.push({
          kind: 'checkout-reuse',
          lanes: [activeLanes[leftIndex].laneId, activeLanes[rightIndex].laneId].sort(),
          checkoutRef: activeLanes[leftIndex].checkoutRef,
        });
      }
      for (const leftPath of activeLanes[leftIndex].writePaths) {
        for (const rightPath of activeLanes[rightIndex].writePaths) {
          if (overlaps(leftPath, rightPath)) conflicts.push({
            kind: 'write-overlap',
            lanes: [activeLanes[leftIndex].laneId, activeLanes[rightIndex].laneId].sort(),
            paths: [leftPath, rightPath].sort(),
          });
        }
      }
    }
  }
  for (const lane of activeLanes) {
    if (lane.baseRevision !== publicationLane.baseRevision) conflicts.push({
      kind: 'base-drift',
      lanes: [publicationLane.laneId, lane.laneId].sort(),
      expectedBaseRevision: publicationLane.baseRevision,
      observedBaseRevision: lane.baseRevision,
    });
  }
  const conflictKinds = [...new Set(conflicts.map(({ kind }) => kind))].sort();
  return Object.freeze({
    schemaVersion: 1,
    command: 'projects coordination plan',
    status: conflicts.length ? `blocked-${conflictKinds.join('+')}` : 'ready',
    readOnly: true,
    projectId,
    activeDeviceId,
    lanes: Object.freeze(lanes),
    conflicts: Object.freeze(conflicts),
    acceptanceLanes: Object.freeze(activeLanes.map(({ laneId }) => laneId)),
    offlineAdvisoryLanes: Object.freeze(lanes.filter(({ online }) => !online).map(({ laneId }) => laneId)),
    handoffContract: Object.freeze({
      contributor: 'isolated-commit-plus-task-delta',
      publication: 'single-active-device-owner',
      merge: 'current-main-readback-plus-overlap-check',
      release: 'publication-owner-after-all-accepted-online-lanes',
    }),
    guarantees: Object.freeze({
      allDeviceAttestationRequired: false,
      offlineDeviceBlocksCurrentWork: false,
      activeDeviceAuthorityPreserved: true,
      automaticDevicePromotion: false,
      runtimeMutation: false,
    }),
  });
}

export async function readProjectParallelCoordinationRequest(filePath) {
  const target = path.resolve(String(filePath || ''));
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) {
    throw new Error('coordination input must be a bounded regular non-symlink file');
  }
  return JSON.parse(await fs.readFile(target, 'utf8'));
}
