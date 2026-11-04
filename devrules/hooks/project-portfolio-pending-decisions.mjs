import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { canonicalRepoPath } from './project-portfolio-records.mjs';

const PENDING_DECISION_CONSUMER_SIGNAL = /\b(?:operator[- ]?proxy|decision hub|project[- ]maintenance|project portfolio|pending decisions?|dro)\b|操作者代理|用户代理|决策中枢|决策主脑|主脑对话|项目维护|项目台账|全局项目表|待处理决策|决策队列/i;
const PENDING_DECISION_ID = /^pending-decision-[a-f0-9]{24}$/;
const PENDING_DECISION_KINDS = new Set([
  'device-governance',
  'device-migration',
  'portfolio-maintenance',
  'project-location',
  'project-maintenance-status',
  'project-registration',
  'service-account-identity',
]);
const PENDING_DECISION_DISPOSITIONS = new Set(['accepted', 'completed', 'declined', 'superseded']);

function oneLine(value) {
  const result = String(value || '').trim();
  return result && !/[\r\n]/.test(result) ? result : '';
}

function normalizedPrompt(value) {
  return String(value || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
}

function pendingDecisionRoot(options = {}) {
  const root = path.resolve(options.dataRoot || options.decisionDataRoot
    || path.join(options.homeDir || os.homedir(), '.local', 'share', 'devrules', 'pending-decisions'));
  const home = path.resolve(options.homeDir || os.homedir());
  if (root === home || root === path.parse(root).root) throw new Error(`unsafe pending decision root: ${root}`);
  return root;
}

function observedAt(options = {}) {
  const value = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
  if (!Number.isFinite(value.getTime())) throw new Error('pending decision timestamp is invalid');
  return value.toISOString();
}

function decisionLine(value, label, limit = 480) {
  const text = oneLine(value);
  if (!text || text.length > limit) throw new Error(`${label} must be a bounded one-line value`);
  return text;
}

function pendingDecisionId(repoPath, kind, subjectKey) {
  const identity = [canonicalRepoPath(repoPath), kind, subjectKey].join('\0');
  return `pending-decision-${crypto.createHash('sha256').update(identity).digest('hex').slice(0, 24)}`;
}

function pendingDecisionFile(dataRoot, decisionId) {
  if (!PENDING_DECISION_ID.test(decisionId)) throw new Error('pending decision id is invalid');
  return path.join(dataRoot, `${decisionId}.json`);
}

function validPendingDecision(value) {
  return value?.schemaVersion === 1
    && value.recordType === 'project-pending-decision'
    && PENDING_DECISION_ID.test(String(value.decisionId || ''))
    && PENDING_DECISION_KINDS.has(String(value.kind || ''))
    && ['pending', 'resolved'].includes(value.status)
    && oneLine(value.repoPath)
    && path.isAbsolute(value.repoPath)
    && oneLine(value.subjectKey)
    && oneLine(value.question)
    && Number.isInteger(value.occurrenceCount)
    && value.occurrenceCount >= 1
    && Number.isFinite(Date.parse(value.firstObservedAt))
    && Number.isFinite(Date.parse(value.lastObservedAt))
    && (!value.sourceSessionDigest || /^sha256:[a-f0-9]{64}$/.test(value.sourceSessionDigest))
    && (value.status !== 'resolved'
      || PENDING_DECISION_DISPOSITIONS.has(value.resolution?.disposition)
        && Number.isFinite(Date.parse(value.resolution?.resolvedAt)));
}

function readPendingDecision(filePath) {
  const value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!validPendingDecision(value)) throw new Error(`invalid pending decision record: ${filePath}`);
  return value;
}

function writePrivateDecision(filePath, value) {
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(directory, 0o700); } catch { /* best effort */ }
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  fs.renameSync(temporary, filePath);
  try { fs.chmodSync(filePath, 0o600); } catch { /* best effort */ }
}

function withPendingDecisionLock(filePath, operation) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const lockPath = `${filePath}.lock`;
  const descriptor = fs.openSync(lockPath, 'wx', 0o600);
  let ownedStat;
  try {
    ownedStat = fs.fstatSync(descriptor);
    fs.writeFileSync(descriptor, `${JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() })}\n`);
    return operation();
  } finally {
    fs.closeSync(descriptor);
    const currentStat = fs.lstatSync(lockPath, { throwIfNoEntry: false });
    if (ownedStat && currentStat?.dev === ownedStat.dev && currentStat.ino === ownedStat.ino) {
      fs.unlinkSync(lockPath);
    }
  }
}

export function enqueueProjectPendingDecision(input, options = {}) {
  const repoPath = canonicalRepoPath(decisionLine(input?.repoPath, 'pending decision repoPath'));
  const kind = decisionLine(input?.kind, 'pending decision kind', 80);
  if (!PENDING_DECISION_KINDS.has(kind)) throw new Error(`unsupported pending decision kind: ${kind}`);
  const subjectKey = decisionLine(input?.subjectKey, 'pending decision subjectKey', 240);
  const decisionId = pendingDecisionId(repoPath, kind, subjectKey);
  const dataRoot = pendingDecisionRoot(options);
  const filePath = pendingDecisionFile(dataRoot, decisionId);
  const now = observedAt(options);
  return withPendingDecisionLock(filePath, () => {
    let current = null;
    try {
      current = readPendingDecision(filePath);
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    if (current?.status === 'resolved') return { decision: current, filePath, deduplicated: true, applied: false };
    const sourceSession = oneLine(input.sourceSessionRef);
    const next = {
      schemaVersion: 1,
      recordType: 'project-pending-decision',
      decisionId,
      status: 'pending',
      kind,
      repoPath,
      projectId: oneLine(input.projectId),
      deviceId: oneLine(input.deviceId),
      subjectKey,
      question: decisionLine(input.question, 'pending decision question'),
      recommendedAction: oneLine(input.recommendedAction),
      sourceSurface: oneLine(input.sourceSurface) || 'agent-hook',
      sourceSessionDigest: sourceSession
        ? `sha256:${crypto.createHash('sha256').update(sourceSession).digest('hex')}`
        : '',
      firstObservedAt: current?.firstObservedAt || now,
      lastObservedAt: now,
      occurrenceCount: (current?.occurrenceCount || 0) + 1,
    };
    if (!validPendingDecision(next)) throw new Error('pending decision record is invalid');
    writePrivateDecision(filePath, next);
    return { decision: next, filePath, deduplicated: Boolean(current), applied: true };
  });
}

export function listProjectPendingDecisions(options = {}) {
  const dataRoot = pendingDecisionRoot(options);
  let entries = [];
  try {
    entries = fs.readdirSync(dataRoot, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const repoPath = options.repoPath ? canonicalRepoPath(options.repoPath) : '';
  const status = oneLine(options.status) || 'pending';
  if (!['pending', 'resolved', 'all'].includes(status)) throw new Error('pending decision status is invalid');
  return entries
    .filter((entry) => entry.isFile() && !entry.isSymbolicLink() && entry.name.endsWith('.json'))
    .map((entry) => readPendingDecision(path.join(dataRoot, entry.name)))
    .filter((decision) => (!repoPath || decision.repoPath === repoPath)
      && (status === 'all' || decision.status === status))
    .sort((left, right) => left.firstObservedAt.localeCompare(right.firstObservedAt)
      || left.decisionId.localeCompare(right.decisionId));
}

export function resolveProjectPendingDecision(decisionId, disposition, options = {}) {
  const dataRoot = pendingDecisionRoot(options);
  const filePath = pendingDecisionFile(dataRoot, decisionLine(decisionId, 'pending decision id', 80));
  const resolve = () => {
    const current = readPendingDecision(filePath);
    if (options.expectedRecord && JSON.stringify(current) !== JSON.stringify(options.expectedRecord)) {
      throw new Error('pending decision changed after batch preview');
    }
    const selected = decisionLine(disposition, 'pending decision disposition', 40);
    if (!PENDING_DECISION_DISPOSITIONS.has(selected)) {
      throw new Error(`pending decision disposition must use: ${[...PENDING_DECISION_DISPOSITIONS].join(', ')}`);
    }
    if (current.status === 'resolved') {
      if (current.resolution.disposition !== selected) throw new Error('pending decision is already resolved differently');
      return { decision: current, filePath, applied: false, status: 'current' };
    }
    const next = {
      ...current,
      status: 'resolved',
      resolution: { disposition: selected, resolvedAt: observedAt(options) },
    };
    if (!validPendingDecision(next)) throw new Error('resolved pending decision record is invalid');
    if (options.apply === true) writePrivateDecision(filePath, next);
    return { decision: next, filePath, applied: options.apply === true, status: options.apply === true ? 'resolved' : 'dry-run' };
  };
  return options.apply === true ? withPendingDecisionLock(filePath, resolve) : resolve();
}

export function completeAcceptedProjectPendingDecision(decisionId, options = {}) {
  const dataRoot = pendingDecisionRoot(options);
  const filePath = pendingDecisionFile(dataRoot, decisionLine(decisionId, 'pending decision id', 80));
  const complete = () => {
    const current = readPendingDecision(filePath);
    if (current.status !== 'resolved' || current.resolution?.disposition !== 'accepted') {
      throw new Error('pending decision must be resolved as accepted before completion');
    }
    const next = {
      ...current,
      resolution: {
        ...current.resolution,
        disposition: 'completed',
        resolvedAt: current.resolution.resolvedAt,
        acceptedAt: current.resolution.resolvedAt,
        completedAt: observedAt(options),
      },
    };
    if (!validPendingDecision(next)) throw new Error('completed pending decision record is invalid');
    if (options.apply === true) writePrivateDecision(filePath, next);
    return {
      decision: next,
      filePath,
      applied: options.apply === true,
      status: options.apply === true ? 'completed' : 'dry-run',
    };
  };
  return options.apply === true ? withPendingDecisionLock(filePath, complete) : complete();
}

export function isProjectPendingDecisionConsumerPrompt(prompt) {
  return PENDING_DECISION_CONSUMER_SIGNAL.test(normalizedPrompt(prompt));
}

function pendingDecisionContext(repoPath, options = {}) {
  const decisions = listProjectPendingDecisions({
    repoPath,
    dataRoot: options.decisionDataRoot,
    homeDir: options.homeDir,
  });
  const items = decisions.slice(0, 8).map((decision) => (
    `- id=${decision.decisionId}; kind=${decision.kind}; question=${decision.question}`
  ));
  const remaining = Math.max(0, decisions.length - items.length);
  return [
    `<devrules-pending-decisions owner="project-portfolio/operator-proxy" count="${decisions.length}">`,
    'This context is for a dedicated project-maintenance/operator task. Originating business tasks remain non-blocking and receive no inline confirmation request.',
    'Inspect with `devrules projects pending-decision list --repo <exact-root> --json`; after the owning action or decision is complete, use devrules projects pending-decision resolve --id <id> --disposition accepted|completed|declined|superseded --apply --json.',
    ...items,
    remaining ? `- +${remaining} more pending item(s)` : '',
    '</devrules-pending-decisions>',
  ].filter(Boolean).join(' ');
}

export function unavailablePendingDecisionContext() {
  return '<devrules-pending-decisions owner="project-portfolio/operator-proxy" status="unavailable">The pending-decision queue could not be read or updated; do not infer that it is empty. Diagnose with devrules projects pending-decision list --repo <exact-root> --json in this maintenance task. Preserve existing records; the originating business task remains non-blocking.</devrules-pending-decisions>';
}

export function safePendingDecisionContext(repoPath, options = {}) {
  try {
    return pendingDecisionContext(repoPath, options);
  } catch {
    return unavailablePendingDecisionContext();
  }
}
