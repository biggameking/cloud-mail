import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { isExactGitWorktree } from './git-repository.mjs';
import {
  LIFECYCLE_OBSERVATION_SCHEMA_VERSION,
  normalizeLifecycleRecoveryResult,
  validLifecycleObservation,
} from './lifecycle-observation-contract.mjs';
import { runLifecycleOverview } from './lifecycle-overview.mjs';
import { stableRef } from './retrospective-privacy.mjs';
import { writePrivateJson } from './retrospective-storage.mjs';
import { withFileLock } from './safe-files.mjs';

function lifecycleObservationPaths(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(
    options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'lifecycle-observations'),
  );
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) {
    throw new Error(`unsafe lifecycle observation data root: ${dataRoot}`);
  }
  return { homeDir, dataRoot };
}

function repoRef(repo) {
  return stableRef('project', path.resolve(repo));
}

function observationPath(paths, projectRef, observationId) {
  if (!/^project-[a-f0-9]{16}$/.test(projectRef)) throw new Error('invalid project reference');
  if (!/^lifecycle-observation-[a-f0-9]{20}$/.test(observationId)) {
    throw new Error('invalid lifecycle observation id');
  }
  return path.join(paths.dataRoot, projectRef, `${observationId}.json`);
}

function automaticFrictions(overview) {
  const values = [];
  const source = Object.fromEntries((overview.dataQuality?.sources || []).map((item) => [item.id, item.status]));
  const conflictKinds = (overview.dataQuality?.conflicts || []).map(({ kind }) => kind);
  if (source['project-truth'] === 'missing') values.push('missing-project-truth');
  if (overview.currentBrief?.phase?.status !== 'known') values.push('missing-phase');
  if (overview.currentBrief?.completionBoundary?.status !== 'known') values.push('missing-completion-boundary');
  if (overview.currentBrief?.responsible?.status !== 'known') values.push('unclear-owner');
  if (conflictKinds.includes('phase')) values.push('phase-conflict');
  if (conflictKinds.includes('initiative')) values.push('initiative-ambiguity');
  return [...new Set(values)].sort();
}

function compactOverview(overview) {
  return {
    status: overview.status,
    state: overview.currentBrief?.state || 'indeterminate',
    phaseStatus: overview.currentBrief?.phase?.status || 'unknown',
    outcomeStatus: overview.currentBrief?.outcome?.status || 'unknown',
    responsibleStatus: overview.currentBrief?.responsible?.status || 'unassigned',
    completionBoundaryStatus: overview.currentBrief?.completionBoundary?.status || 'unavailable',
    sourceStatuses: (overview.dataQuality?.sources || []).map(({ id, status }) => ({ id, status })),
    conflictKinds: (overview.dataQuality?.conflicts || []).map(({ kind }) => kind).sort(),
    waitingKinds: [...new Set((overview.currentBrief?.waiting || []).map(({ kind }) => kind))].sort(),
    nextActionKinds: [...new Set((overview.currentBrief?.nextActions || []).map(({ kind }) => kind))].sort(),
    flowSignalKinds: [...new Set((overview.flowSignals || []).map(({ kind }) => kind))].sort(),
  };
}

async function ensureRepo(repo) {
  const normalized = path.resolve(String(repo || ''));
  if (!repo || !(await isExactGitWorktree(normalized))) {
    throw new Error('lifecycle observation requires --repo at an exact Git worktree root');
  }
  return normalized;
}

async function readObservation(filePath) {
  const value = JSON.parse(await fs.readFile(filePath, 'utf8'));
  if (!validLifecycleObservation(value)) throw new Error('lifecycle observation schema is invalid');
  return value;
}

export async function startLifecycleObservation(options = {}) {
  const repo = await ensureRepo(options.repo);
  const paths = lifecycleObservationPaths(options);
  const startedAt = String(options.startedAt || new Date().toISOString());
  if (!Number.isFinite(Date.parse(startedAt))) throw new Error('startedAt must be ISO-compatible');
  const before = options.monotonicNow ? options.monotonicNow() : Date.now();
  const overview = options.overview || await runLifecycleOverview({
    repo,
    initiativeId: options.initiativeId,
    threadState: options.threadState,
    handoffState: options.handoffState,
  });
  const after = options.monotonicNow ? options.monotonicNow() : Date.now();
  const compact = compactOverview(overview);
  const observationId = stableRef('lifecycle-observation', JSON.stringify({
    repoRef: repoRef(repo),
    startedAt,
    devrulesVersion: String(options.devrulesVersion || 'unknown'),
    overview: compact,
  }), 20);
  const observation = {
    schemaVersion: LIFECYCLE_OBSERVATION_SCHEMA_VERSION,
    recordType: 'devrules-lifecycle-observation',
    observationId,
    repoRef: repoRef(repo),
    devrulesVersion: String(options.devrulesVersion || 'unknown'),
    startedAt,
    finishedAt: '',
    overviewDurationMs: Math.max(0, Math.round(after - before)),
    overview: compact,
    automaticFrictions: automaticFrictions(overview),
    recovery: null,
  };
  if (!validLifecycleObservation(observation)) throw new Error('generated lifecycle observation is invalid');
  const target = observationPath(paths, observation.repoRef, observationId);
  let current = null;
  try {
    current = await readObservation(target);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  if (current && JSON.stringify(current) !== JSON.stringify(observation)) {
    throw new Error(`lifecycle observation identity collision: ${observationId}`);
  }
  if (!current && options.apply === true) await writePrivateJson(target, observation);
  return {
    command: 'lifecycle observation start',
    status: current ? 'current' : options.apply === true ? 'recorded' : 'dry-run',
    applied: options.apply === true && !current,
    observation,
  };
}

export async function finishLifecycleObservation(options = {}) {
  const repo = await ensureRepo(options.repo);
  const paths = lifecycleObservationPaths(options);
  const projectRef = repoRef(repo);
  const target = observationPath(paths, projectRef, String(options.observationId || ''));
  const recovery = normalizeLifecycleRecoveryResult(options.input);
  const finishedAt = String(options.finishedAt || new Date().toISOString());
  if (!Number.isFinite(Date.parse(finishedAt))) throw new Error('finishedAt must be ISO-compatible');
  const planFinish = async () => {
    const current = await readObservation(target);
    if (current.repoRef !== projectRef) throw new Error('lifecycle observation belongs to another repository');
    if (current.recovery) {
      const { durationMs: _durationMs, ...currentResult } = current.recovery;
      if (JSON.stringify(currentResult) !== JSON.stringify(recovery)) {
        throw new Error('completed lifecycle observation is immutable');
      }
      return { command: 'lifecycle observation finish', status: 'current', applied: false, observation: current };
    }
    const durationMs = Date.parse(finishedAt) - Date.parse(current.startedAt);
    if (durationMs < 0) throw new Error('finishedAt cannot precede startedAt');
    const completed = { ...current, finishedAt, recovery: { ...recovery, durationMs } };
    if (!validLifecycleObservation(completed)) throw new Error('completed lifecycle observation is invalid');
    if (options.apply === true) await writePrivateJson(target, completed);
    return {
      command: 'lifecycle observation finish',
      status: options.apply === true ? 'recorded' : 'dry-run',
      applied: options.apply === true,
      observation: completed,
    };
  };
  return options.apply === true
    ? withFileLock(`${target}.lock`, planFinish)
    : planFinish();
}

async function listObservations(paths, projectRef) {
  const directory = path.join(paths.dataRoot, projectRef);
  let entries = [];
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const observations = [];
  for (const entry of entries.filter((item) => item.isFile() && !item.isSymbolicLink() && item.name.endsWith('.json'))) {
    observations.push(await readObservation(path.join(directory, entry.name)));
  }
  return observations.sort((left, right) => left.startedAt.localeCompare(right.startedAt));
}

function counts(values) {
  return values.reduce((result, value) => ({ ...result, [value]: (result[value] || 0) + 1 }), {});
}

function percentile(values, percentileValue) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil((percentileValue / 100) * sorted.length) - 1];
}

function aggregate(observations) {
  const completed = observations.filter(({ recovery }) => recovery);
  const durations = completed.map(({ recovery }) => recovery.durationMs);
  const materials = completed.map(({ recovery }) => recovery.materialCount);
  const nextActions = completed.map(({ recovery }) => recovery.nextActionOutcome);
  const applicableNextActions = nextActions.filter((value) => value !== 'not-applicable');
  return {
    started: observations.length,
    completed: completed.length,
    open: observations.length - completed.length,
    recoveryDurationMs: {
      average: durations.length ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length) : null,
      p50: percentile(durations, 50),
      p90: percentile(durations, 90),
    },
    materialCount: {
      average: materials.length ? Number((materials.reduce((sum, value) => sum + value, 0) / materials.length).toFixed(2)) : null,
      p50: percentile(materials, 50),
      p90: percentile(materials, 90),
    },
    clarificationCount: completed.reduce((sum, { recovery }) => sum + recovery.clarificationCount, 0),
    repeatedQuestionCount: completed.reduce((sum, { recovery }) => sum + recovery.repeatedQuestionCount, 0),
    recoveryOutcomes: counts(completed.map(({ recovery }) => recovery.recoveryOutcome)),
    nextActionOutcomes: counts(nextActions),
    nextActionFollowRate: applicableNextActions.length
      ? Number(((applicableNextActions.filter((value) => value === 'followed').length / applicableNextActions.length) * 100).toFixed(1))
      : null,
    continuationOutcomes: counts(completed.map(({ recovery }) => recovery.continuationOutcome)),
    automaticFrictions: counts(observations.flatMap(({ automaticFrictions: values }) => values)),
    observedFrictions: counts(completed.flatMap(({ recovery }) => recovery.observedFrictions)),
  };
}

export async function summarizeLifecycleObservations(options = {}) {
  const repo = await ensureRepo(options.repo);
  const observations = await listObservations(lifecycleObservationPaths(options), repoRef(repo));
  const versions = [...new Set(observations.map(({ devrulesVersion }) => devrulesVersion))].sort();
  return {
    schemaVersion: 1,
    command: 'lifecycle observation summary',
    status: 'report',
    repoRef: repoRef(repo),
    period: {
      from: observations[0]?.startedAt || '',
      to: observations.at(-1)?.startedAt || '',
    },
    overall: aggregate(observations),
    byVersion: Object.fromEntries(versions.map((version) => [
      version,
      aggregate(observations.filter(({ devrulesVersion }) => devrulesVersion === version)),
    ])),
    interpretation: 'descriptive evidence only; version differences do not prove causation or authorize automatic workflow changes',
  };
}
