// Synthetic registry fixtures, threshold offsets and privacy/read-only assertions.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { dashboardThresholds } from './devrules-lib/dashboard-snapshot.mjs';
import { bridgeFingerprint, deliveryIdentity } from './devrules-lib/agent-bridge-contract.mjs';

export const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
export const NOW = new Date('2026-08-12T01:00:00.000Z');
export const iso = (offsetSeconds) => new Date(NOW.getTime() + offsetSeconds * 1000).toISOString();
const GIT_SHA = 'a'.repeat(40);
const HANDLE_HASH = 'b'.repeat(64);
export const FULL_ATTEMPT_KEY = 'alpha-key-full-1234567890ab';

export async function writeFile(root, relativePath, content, mode) {
  const filePath = path.join(root, relativePath);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, mode === undefined ? undefined : { mode });
  if (mode !== undefined) await fs.chmod(filePath, mode);
}

export async function writeJson(root, relativePath, value, mode) {
  await writeFile(root, relativePath, `${JSON.stringify(value, null, 2)}\n`, mode);
}

export async function readRepoThresholds() {
  const config = JSON.parse(await fs.readFile(path.join(REPO_ROOT, 'config.json'), 'utf8'));
  return dashboardThresholds({ available: true, value: config });
}

export function staleOffset(minutes) {
  return (minutes + 5) * 60;
}

export function priority(score, { lifecycle = 'development', source = 'manual' } = {}) {
  const band = score === 10 ? 'critical' : score === 9 ? 'high' : lifecycle === 'launched' ? 'launched' : 'standard';
  const bandRank = score === 10 ? 40 : score === 9 ? 30 : lifecycle === 'launched' ? 20 : 10;
  return { score, baseScore: Math.min(score, 8), manualScore: score >= 9 ? score : null, source, lifecycle, launched: lifecycle === 'launched', band, bandRank, activityStatus: 'active', active: true, recentSubstantiveInteraction: true, lastInteractionAt: iso(-600), evaluatedAt: iso(-60) };
}

export function laneEntry({ projectId, taskId, attemptKey, state, sequence, priorityValue = null, extras = {} }) {
  return {
    lane: 'ios-heavy',
    projectId,
    taskId,
    attemptKey,
    state,
    sequence,
    requestedAt: iso(-7200),
    activatedAt: state === 'active' ? iso(-3600) : '',
    readyAt: state === 'ready' ? iso(-120) : '',
    lastHeartbeatAt: state === 'active' ? iso(-30) : '',
    ...(priorityValue ? { priority: priorityValue } : {}),
    ...extras,
  };
}

export function terminal(lane, projectId, taskId, attemptKey, outcome, finishedOffsetSeconds) {
  return { lane, projectId, taskId, attemptKey, outcome, finishedAt: iso(finishedOffsetSeconds) };
}

export function threadLane({ id, theme, state, activeWorkItemId = '', bridgeAgentId = '' }) {
  return {
    id,
    theme,
    host: 'codex',
    threadId: `thread-${id}`,
    modelRole: 'implementer',
    hostCapabilities: { create: true, resume: true, send: true, wait: true, inspect: true, interrupt: true },
    modelBinding: { provider: 'openai', model: 'fixture-model', effort: 'high', observedAt: iso(-60), fallbackPolicy: 'explicit-only' },
    ...(bridgeAgentId ? { bridgeAgentId } : {}),
    worktree: '',
    state,
    activeWorkItemId,
  };
}

export function workItem({ id, laneId, sequence, state, queuedAt = iso(-600) }) {
  return {
    id,
    laneId,
    sequence,
    state,
    goal: 'fixture goal',
    inScope: [],
    nonGoals: [],
    ownedPaths: [],
    forbiddenPaths: [],
    dependencies: [],
    doneCriteria: [],
    verification: [],
    anchorRevision: GIT_SHA,
    planRevision: GIT_SHA,
    baseSha: GIT_SHA,
    maxEffect: 'local-read',
    queuedAt,
    receipts: [],
  };
}

export function initiative({ lanes, workItems }) {
  return {
    id: 'initiative-x',
    repo: '/tmp/fixture-repo',
    main: { threadId: 'main-thread', host: 'codex', coreResponsibilities: ['fixture responsibility'] },
    maxExecutors: Math.max(2, lanes.length),
    anchorRevision: GIT_SHA,
    planRevision: GIT_SHA,
    nextSequence: 100,
    lanes,
    workItems,
    history: [],
  };
}

export function bridgeAgent(id) {
  return {
    id,
    surface: 'cursor',
    semanticRole: 'bounded-executor',
    repo: '/tmp/fixture-repo',
    worktree: '/tmp/fixture-repo/wt',
    baseSha: GIT_SHA,
    threadRef: 'thread-1',
    handleHash: HANDLE_HASH,
    capabilities: { pull: true, push: false, acknowledge: true, report: true, heartbeat: true },
    state: 'active',
    registeredAt: iso(-3600),
    lastHeartbeatAt: iso(-60),
    leaseExpiresAt: iso(3600),
  };
}

export function bridgeDelivery({ actionId, state = 'pending', createdAt = iso(-300), report = null }) {
  const delivery = {
    actionId,
    attemptKey: `delivery-key-${actionId}`,
    sequence: 1,
    initiativeId: 'initiative-x',
    laneId: 'detail-lane',
    workItemId: 'item-7',
    targetAgentId: 'helper-1',
    repo: '/tmp/fixture-repo',
    worktree: '/tmp/fixture-repo/wt',
    baseSha: GIT_SHA,
    maxEffect: 'local-read',
    ownedPaths: ['/tmp/fixture-repo/src'],
    forbiddenPaths: [],
    payload: { goal: 'secret payload that must never reach the snapshot' },
    state,
    deliveryAttempts: 1,
    createdAt,
    claimedAt: '',
    claimExpiresAt: '',
    ackedAt: '',
    reportedAt: '',
    reviewedAt: '',
    reports: report ? [report] : [],
    continuations: ['secret continuation that must never reach the snapshot'],
  };
  if (report) {
    delivery.report = report;
    delivery.reportedAt = iso(60);
    delivery.state = 'reported';
  }
  delivery.fingerprint = bridgeFingerprint(deliveryIdentity(delivery));
  return delivery;
}

export function simulatorLease({ projectId, taskId, udid, claimedOffset, heartbeatOffset, releasedOffset = null, manualReservedUntil = '' }) {
  const lease = {
    projectId,
    taskId,
    udid,
    claimedAt: iso(claimedOffset),
    lastHeartbeatAt: iso(heartbeatOffset),
    manualReservedUntil,
    releasedAt: releasedOffset === null ? '' : iso(releasedOffset),
  };
  return lease;
}

export function managedProcess({ projectId, taskId, pid, heartbeatOffset, releasedOffset = null }) {
  return {
    projectId,
    taskId,
    pid,
    processGroupId: pid + 1,
    parentPid: 1,
    name: 'fixture-build',
    commandKind: 'xcodebuild',
    claimedAt: iso(-7200),
    lastHeartbeatAt: iso(heartbeatOffset),
    releasedAt: releasedOffset === null ? '' : iso(releasedOffset),
    orphanPolicy: 'release-only',
  };
}

export function taskArtifact({ projectId, taskId, artifactId, reserveBytes, heartbeatOffset, releasedOffset = null, retentionUntil = '' }) {
  return {
    projectId,
    taskId,
    artifactId,
    path: `/tmp/fixture-repo/DerivedData/${artifactId}`,
    root: '/tmp/fixture-repo/DerivedData',
    kind: 'xcode-derived-data',
    lifecycle: 'reusable-cache',
    requiredBytes: reserveBytes * 3,
    reserveBytes,
    ownerPid: 999,
    ownerName: 'fixture-builder',
    claimedAt: iso(-7200),
    lastHeartbeatAt: iso(heartbeatOffset),
    orphanPolicy: 'release-only',
    rootIdentity: { dev: '1', ino: '2', birthtimeMs: 3 },
    releasedAt: releasedOffset === null ? '' : iso(releasedOffset),
    retentionUntil,
  };
}

function deepScan(value, onKey, onValue) {
  if (Array.isArray(value)) {
    for (const item of value) deepScan(item, onKey, onValue);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      onKey(key);
      deepScan(child, onKey, onValue);
    }
  } else if (typeof value === 'string' || typeof value === 'number') {
    onValue(value);
  }
}

export function assertSanitized(snapshot) {
  const forbiddenKeys = new Set(['payload', 'continuations', 'handleHash', 'attemptKey']);
  const foundKeys = [];
  const foundValues = [];
  deepScan(snapshot, (key) => {
    if (forbiddenKeys.has(key)) foundKeys.push(key);
  }, (value) => {
    if (typeof value === 'string') {
      if (value.includes(FULL_ATTEMPT_KEY)) foundValues.push(value.slice(0, 40));
      if (value === HANDLE_HASH) foundValues.push(value);
    }
  });
  assert.deepEqual(foundKeys, [], `sanitized snapshot must not expose ${[...forbiddenKeys].join('/')} keys`);
  assert.deepEqual(foundValues, [], 'sanitized snapshot must not expose full attempt keys or handle hashes');
  const json = JSON.stringify(snapshot);
  assert.ok(!json.includes('secret payload'), 'snapshot must not contain bridge payload content');
  assert.ok(!json.includes('secret continuation'), 'snapshot must not contain bridge continuations');
}

export async function snapshotDirFingerprint(root) {
  const files = [];
  const walk = async (directory) => {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) {
        const content = await fs.readFile(full);
        files.push(`${path.relative(root, full)}:${crypto.createHash('sha256').update(content).digest('hex')}`);
      }
    }
  };
  await walk(root);
  return files.join('\n');
}
