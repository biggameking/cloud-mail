import fs from 'node:fs/promises';

import { classifyMissionText, missionSignalHash } from './mission-runner.mjs';
import { appendResidentLog, readResidentLog, updateResidentState } from './store.mjs';

export const REFLECTION_INTERVAL_HOURS = 24;
const STALE_LOCK_MS = 30 * 60_000;
const NO_PROGRESS_HOLD_MS = 24 * 3600_000;

export function reflectionDue(state, now = new Date(), intervalHours = REFLECTION_INTERVAL_HOURS) {
  const at = Date.parse(state?.reflection?.at || '');
  if (!Number.isFinite(at)) return true;
  return new Date(now).getTime() - at >= intervalHours * 3600_000;
}

// The daily introspection: read the resident's own records, reconcile anything
// that drifted, hold repositories that only spin, and leave a short note. It
// repairs what it can and never needs the owner for that; only a problem it
// cannot repair becomes an escalation.
export async function runResidentReflection({ paths, state, now = new Date(), apply = true } = {}) {
  const findings = [];
  const actions = [];
  const today = new Date(now).toISOString().slice(0, 10);

  // 0. A lock file left behind by a killed process blocks every later write, so
  //    it is cleared before anything else runs. Anything older than the longest
  //    possible tick is safe to drop.
  const lockPath = `${paths.statePath}.lock`;
  try {
    const stat = await fs.stat(lockPath);
    if (new Date(now).getTime() - stat.mtimeMs > STALE_LOCK_MS) {
      findings.push('发现过期的状态锁（进程被杀时留下）');
      if (apply) {
        await fs.rm(lockPath, { force: true });
        actions.push('clear-stale-lock');
      }
    }
  } catch {
    // No lock is the normal case.
  }

  const logs = await readResidentLog(paths, { limit: 2000 }).catch(() => []);

  // 1. Mission counters can fall behind the log (a crash mid-write, an older
  //    build). The log is the ground truth for what actually ran.
  const runsToday = new Map();
  for (const row of logs) {
    if (row.action !== 'mission' || !row.repo || !String(row.ts || '').startsWith(today)) continue;
    const entry = runsToday.get(row.repo) || { count: 0, last: null };
    entry.count += 1;
    entry.last = row;
    runsToday.set(row.repo, entry);
  }
  const drifted = [];
  for (const [repo, info] of runsToday) {
    const entry = state.missions?.[repo] || {};
    const stateAt = Date.parse(entry.lastRunAt || '');
    if (!Number.isFinite(stateAt) || stateAt < Date.parse(info.last.ts) - 60_000) {
      drifted.push({ repo, runs: info.count, last: info.last });
    }
  }
  if (drifted.length > 0) {
    findings.push(`运行台账落后于日志：${drifted.map((item) => item.repo).join(', ')}`);
    if (apply) {
      await updateResidentState(paths, (fresh) => {
        for (const item of drifted) {
          fresh.missions[item.repo] = {
            ...(fresh.missions[item.repo] || {}),
            day: today,
            runs: item.runs,
            lastRunAt: item.last.ts,
            lastStatus: item.last.status,
            lastSummary: String(item.last.summary || '').slice(0, 1000),
          };
        }
      }, { now });
      actions.push('reconcile-runs');
    }
  }

  // 2. A repository whose last report says nothing could be advanced is put on a
  //    hold so the lane stops repeating the same conclusion.
  const spinners = [];
  for (const [repo, entry] of Object.entries(state.missions || {})) {
    const summary = entry.lastSummary || '';
    if (!summary || entry.lastOutcome === 'no-progress') continue;
    if (!classifyMissionText(summary).noProgress) continue;
    spinners.push(repo);
  }
  if (spinners.length > 0) {
    findings.push(`空转仓库（报告无可推进项）：${spinners.join(', ')}`);
    if (apply) {
      await updateResidentState(paths, (fresh) => {
        for (const repo of spinners) {
          const entry = fresh.missions[repo] || {};
          fresh.missions[repo] = {
            ...entry,
            lastOutcome: 'no-progress',
            holdUntil: new Date(new Date(now).getTime() + NO_PROGRESS_HOLD_MS).toISOString(),
          };
        }
      }, { now });
      actions.push('hold-no-progress');
    }
  }

  const note = {
    at: new Date(now).toISOString(),
    findings,
    actions,
    runsToday: runsToday.size,
  };
  if (apply) {
    await updateResidentState(paths, (fresh) => {
      fresh.reflection = note;
    }, { now });
    await appendResidentLog(paths, {
      action: 'reflection',
      status: findings.length === 0 ? 'clean' : 'repaired',
      findings: findings.join(' | ').slice(0, 500),
      actions: actions.join(','),
    });
  }
  return { command: 'reflect', applied: apply, ...note };
}
