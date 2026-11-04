import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { activeOperatorCheck } from './directive.mjs';
import { currentGoalEvidenceCount } from '../goal/evidence-gate.mjs';
import { replayGoalFromSessionJsonl, branchEntriesFromSessionJsonl } from '../goal/replay.mjs';

const MAX_SESSION_BYTES = 128 * 1024 * 1024;

function headerFromSessionText(text) {
  const newline = text.indexOf('\n');
  const first = newline >= 0 ? text.slice(0, newline) : text;
  try {
    const header = JSON.parse(first);
    if (header?.type === 'session' && typeof header.id === 'string') return header;
  } catch {
    // A partially written or foreign first line is handled as unknown identity.
  }
  return null;
}

function executionStatus(state) {
  if (state.corrupt) return 'corrupt';
  if (!state.goal) return 'none';
  if (state.goal.status !== 'active') return state.goal.status;
  if (state.waiting) return 'waiting';
  if (state.managedRun && ['running', 'cancelling'].includes(state.managedRun.status)) return 'managed-run';
  return 'active';
}

function repoLocationFromCwd(cwd) {
  if (!cwd || !path.isAbsolute(cwd)) return { repoKey: '', inRepo: false };
  let current = path.resolve(cwd);
  for (let depth = 0; depth < 32; depth += 1) {
    try {
      // Synchronous existence check keeps discovery bounded; a `.git` file or
      // directory marks the repository root for policy lookup.
      if (existsSync(path.join(current, '.git'))) return { repoKey: path.basename(current), inRepo: true };
    } catch {
      break;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  // Not inside a repository: the key names the working directory itself (for
  // example the home directory), and `inRepo` lets policy tell the two apart.
  return { repoKey: path.basename(path.resolve(cwd)), inRepo: false };
}

function repoKeyFromCwd(cwd) {
  return repoLocationFromCwd(cwd).repoKey;
}

export function deriveRepoKey(cwd) {
  return repoKeyFromCwd(cwd);
}

function lastUserTimestamp(text) {
  let last = '';
  for (const line of text.split('\n')) {
    if (!line.includes('"role":"user"')) continue;
    try {
      const entry = JSON.parse(line);
      if (entry?.type === 'message' && entry?.message?.role === 'user' && Number.isFinite(Date.parse(entry.timestamp))) {
        if (!last || Date.parse(entry.timestamp) > Date.parse(last)) last = entry.timestamp;
      }
    } catch {
      // A malformed line cannot own the user-intent timestamp.
    }
  }
  return last;
}

export async function discoverSession(sessionFile) {
  let resolved = path.resolve(sessionFile);
  let stat;
  try {
    resolved = await fs.realpath(resolved);
    stat = await fs.stat(resolved);
  } catch {
    return { sessionFile: resolved, readable: false, reason: 'unreadable' };
  }
  if (!stat.isFile() || stat.size > MAX_SESSION_BYTES) {
    return { sessionFile: resolved, readable: false, reason: 'unreadable' };
  }
  const text = await fs.readFile(resolved, 'utf8');
  const header = headerFromSessionText(text);
  let goalState = null;
  try {
    goalState = replayGoalFromSessionJsonl(text).state;
  } catch {
    goalState = null;
  }
  if (!goalState) {
    return { sessionFile: resolved, readable: true, sessionId: header?.id || '', cwd: header?.cwd || '', corrupt: true, goalStatus: 'corrupt' };
  }
  const status = executionStatus(goalState);
  const location = repoLocationFromCwd(header?.cwd || '');
  const branch = branchEntriesFromSessionJsonl(text);
  const user = branch.findLast((e) => e.type === 'message' && e.message?.role === 'user');
  const assistant = branch.findLast((e) => e.type === 'message' && e.message?.role === 'assistant');
  const activeCheck = activeOperatorCheck(branch);
  return {
    sessionFile: resolved,
    readable: true,
    sessionId: header?.id || '',
    cwd: header?.cwd || '',
    repoKey: location.repoKey,
    inRepo: location.inRepo,
    mtimeMs: stat.mtimeMs,
    sizeBytes: stat.size,
    corrupt: Boolean(goalState.corrupt),
    goalStatus: status,
    goalId: goalState.goal?.id || '',
    goalObjective: goalState.goal?.objective || '',
    goalUpdatedAt: goalState.goal?.updatedAt || 0,
    waitingDeadlineAt: goalState.waiting?.deadlineAt || 0,
    lastUserAt: user?.timestamp || lastUserTimestamp(text),
    lastUserEntryId: user?.id || '',
    lastAssistantEntryId: assistant?.id || '',
    operatorCheckPending: Boolean(activeCheck && (!assistant || branch.indexOf(assistant) < branch.indexOf(activeCheck.check) || assistant.message.stopReason === 'toolUse')),
    evidenceCount: goalState.goal ? currentGoalEvidenceCount(goalState) : 0,
    criteriaCount: goalState.goal?.acceptanceCriteria?.length || 0,
  };
}

export async function discoverSessions({ sessionsRoot, maxFiles = 200 } = {}) {
  if (!sessionsRoot) throw new Error('sessionsRoot is required');
  let projectDirs = [];
  try {
    projectDirs = await fs.readdir(sessionsRoot, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const candidates = [];
  for (const entry of projectDirs) {
    if (!entry.isDirectory()) continue;
    const projectDir = path.join(sessionsRoot, entry.name);
    let files = [];
    try {
      files = await fs.readdir(projectDir);
    } catch {
      continue;
    }
    for (const name of files) {
      if (name.endsWith('.jsonl')) candidates.push(path.join(projectDir, name));
    }
  }
  const stats = await Promise.all(candidates.map(async (filePath) => {
    try {
      return { filePath, mtimeMs: (await fs.stat(filePath)).mtimeMs };
    } catch {
      return { filePath, mtimeMs: 0 };
    }
  }));
  stats.sort((left, right) => right.mtimeMs - left.mtimeMs);
  const sessions = [];
  for (const candidate of stats.slice(0, Math.max(1, maxFiles))) {
    sessions.push(await discoverSession(candidate.filePath));
  }
  return sessions;
}
