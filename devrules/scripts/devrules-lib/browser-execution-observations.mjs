import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { isExactGitWorktree } from './git-repository.mjs';
import { stableRef } from './retrospective-privacy.mjs';
import { writePrivateJson } from './retrospective-storage.mjs';

export const BROWSER_EXECUTION_OBSERVATION_SCHEMA_VERSION = 1;

const ROUTE_CLASSES = new Set([
  'external-source',
  'product-verification',
  'provider-console',
  'other',
]);
const LANES = new Set(['in-app-browser', 'exact-profile-chrome']);
const OUTCOMES = new Set(['succeeded', 'blocked', 'failed', 'cancelled']);
const FALLBACK_CLASSES = new Set([
  'none',
  'capability-gap',
  'exact-session',
  'route-failure',
  'network-failure',
]);
const SIGNALS = new Set([
  'challenge',
  'login-required',
  'session-downgrade',
  'user-presence',
  'page-stagnation',
  'repeated-action',
  'route-failure',
  'network-failure',
  'ownership-conflict',
  'capability-gap',
  'caller-identity',
  'refresh-loop',
  'storage-failure',
  'version-mismatch',
  'app-crash',
  'persistent-modal',
  'unchanged-transition',
  'other',
]);
const GUARD_PHASES = new Set(['before-transition', 'after-transition', 'recovery']);
const LANDMARK_STATES = new Set(['authenticated-target', 'unauthenticated-shell', 'unknown']);
const TRANSITION_ACTIONS = new Set([
  'navigation',
  'reload',
  'login',
  'reauthentication',
  'dismissal',
  'relaunch',
  'storage-recovery',
  'other',
]);
const STOP_GUARD_SIGNALS = new Set([
  'session-downgrade',
  'refresh-loop',
  'storage-failure',
  'version-mismatch',
  'app-crash',
  'persistent-modal',
  'unchanged-transition',
  'ownership-conflict',
]);
const USER_PRESENCE_GUARD_SIGNALS = new Set(['user-presence', 'challenge', 'login-required']);
const INSPECT_GUARD_SIGNALS = new Set([
  'repeated-action',
  'route-failure',
  'network-failure',
  'capability-gap',
  'caller-identity',
  'page-stagnation',
]);
const GUARD_INPUT_KEYS = new Set(['phase', 'lane', 'baselineState', 'currentState', 'signals']);
const PREFLIGHT_INPUT_KEYS = new Set([
  'action',
  'lane',
  'baselineState',
  'currentState',
  'signals',
  'repeatCount',
  'stateChangedSinceLastRead',
]);
const VERIFICATION_OUTCOMES = new Set(['passed', 'partial', 'not-run']);
const CLEANUP_OUTCOMES = new Set(['complete', 'handoff-preserved', 'blocked', 'unknown']);
const INPUT_KEYS = new Set([
  'observedAt',
  'parentObservationId',
  'routeClass',
  'lanes',
  'outcome',
  'durationMs',
  'stepCount',
  'navigationCount',
  'retryCount',
  'stallSignalCount',
  'fallbackClass',
  'signals',
  'verificationOutcome',
  'cleanupOutcome',
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function requiredEnum(input, key, allowed) {
  const value = String(input[key] || '');
  if (!allowed.has(value)) throw new Error(`${key} must use: ${[...allowed].join(', ')}`);
  return value;
}

export function count(input, key) {
  const value = Number(input[key]);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${key} must be a non-negative safe integer`);
  }
  return value;
}

function normalizeLanes(input) {
  if (!Array.isArray(input.lanes) || input.lanes.length < 1 || input.lanes.length > 2) {
    throw new Error('lanes must contain the one or two browser lanes used by the flow');
  }
  const lanes = input.lanes.map((value) => String(value));
  if (lanes.some((value) => !LANES.has(value))) {
    throw new Error(`lanes must use: ${[...LANES].join(', ')}`);
  }
  if (lanes[0] !== 'in-app-browser') {
    throw new Error('browser observations must begin with the in-app browser lane');
  }
  if (lanes.length === 2 && lanes[1] !== 'exact-profile-chrome') {
    throw new Error('the only allowed second lane is exact-profile-chrome');
  }
  return lanes;
}

export function normalizeBrowserExecutionObservationInput(input = {}) {
  if (!isObject(input)) throw new Error('browser observation input must be one JSON object');
  const unknown = Object.keys(input).filter((key) => !INPUT_KEYS.has(key));
  if (unknown.length) throw new Error(`browser observation input has unsupported fields: ${unknown.join(', ')}`);
  const observedAt = String(input.observedAt || '');
  if (!Number.isFinite(Date.parse(observedAt))) throw new Error('observedAt must be ISO-compatible');
  const parentObservationId = String(input.parentObservationId || '');
  if (parentObservationId && !/^lifecycle-observation-[a-f0-9]{20}$/.test(parentObservationId)) {
    throw new Error('parentObservationId must be empty or a lifecycle observation id');
  }
  const lanes = normalizeLanes(input);
  const fallbackClass = requiredEnum(input, 'fallbackClass', FALLBACK_CLASSES);
  if ((lanes.length === 1) !== (fallbackClass === 'none')) {
    throw new Error('fallbackClass must be none for one lane and non-none when exact-profile-chrome was used');
  }
  if (!Array.isArray(input.signals)) throw new Error('signals must be an array');
  const signals = [...new Set(input.signals.map(String))].sort();
  if (signals.some((value) => !SIGNALS.has(value))) {
    throw new Error(`signals must use: ${[...SIGNALS].join(', ')}`);
  }
  return {
    observedAt,
    parentObservationId,
    routeClass: requiredEnum(input, 'routeClass', ROUTE_CLASSES),
    lanes,
    outcome: requiredEnum(input, 'outcome', OUTCOMES),
    durationMs: count(input, 'durationMs'),
    stepCount: count(input, 'stepCount'),
    navigationCount: count(input, 'navigationCount'),
    retryCount: count(input, 'retryCount'),
    stallSignalCount: count(input, 'stallSignalCount'),
    fallbackClass,
    signals,
    verificationOutcome: requiredEnum(input, 'verificationOutcome', VERIFICATION_OUTCOMES),
    cleanupOutcome: requiredEnum(input, 'cleanupOutcome', CLEANUP_OUTCOMES),
  };
}

export function normalizeBrowserTransitionGuardInput(input = {}) {
  if (!isObject(input)) throw new Error('browser transition guard input must be one JSON object');
  const unknown = Object.keys(input).filter((key) => !GUARD_INPUT_KEYS.has(key));
  if (unknown.length) throw new Error(`browser transition guard input has unsupported fields: ${unknown.join(', ')}`);
  if (!Array.isArray(input.signals)) throw new Error('signals must be an array');
  const signals = [...new Set(input.signals.map(String))].sort();
  if (signals.some((value) => !SIGNALS.has(value))) {
    throw new Error(`signals must use: ${[...SIGNALS].join(', ')}`);
  }
  return {
    phase: requiredEnum(input, 'phase', GUARD_PHASES),
    lane: requiredEnum(input, 'lane', LANES),
    baselineState: requiredEnum(input, 'baselineState', LANDMARK_STATES),
    currentState: requiredEnum(input, 'currentState', LANDMARK_STATES),
    signals,
  };
}

export function normalizeBrowserTransitionPreflightInput(input = {}) {
  if (!isObject(input)) throw new Error('browser transition preflight input must be one JSON object');
  const unknown = Object.keys(input).filter((key) => !PREFLIGHT_INPUT_KEYS.has(key));
  if (unknown.length) throw new Error(`browser transition preflight input has unsupported fields: ${unknown.join(', ')}`);
  if (!Array.isArray(input.signals)) throw new Error('signals must be an array');
  const signals = [...new Set(input.signals.map(String))].sort();
  if (signals.some((value) => !SIGNALS.has(value))) {
    throw new Error(`signals must use: ${[...SIGNALS].join(', ')}`);
  }
  if (typeof input.stateChangedSinceLastRead !== 'boolean') {
    throw new Error('stateChangedSinceLastRead must be a boolean');
  }
  return {
    action: requiredEnum(input, 'action', TRANSITION_ACTIONS),
    lane: requiredEnum(input, 'lane', LANES),
    baselineState: requiredEnum(input, 'baselineState', LANDMARK_STATES),
    currentState: requiredEnum(input, 'currentState', LANDMARK_STATES),
    signals,
    repeatCount: count(input, 'repeatCount'),
    stateChangedSinceLastRead: input.stateChangedSinceLastRead,
  };
}

function guardDecision(input) {
  const signalSet = new Set(input.signals);
  const downgrade = input.phase !== 'before-transition'
    && input.baselineState === 'authenticated-target'
    && input.currentState === 'unauthenticated-shell';
  const stopSignal = [...STOP_GUARD_SIGNALS].find((signal) => signalSet.has(signal));
  if (downgrade || stopSignal) {
    return {
      recommendedAction: 'stop-preserve',
      reasonCode: downgrade ? 'session-downgrade' : stopSignal,
      recoveryMode: 'await-changed-state',
      retryDisposition: 'blocked-until-changed-state',
      changedStateRequired: true,
      nextStep: 'Stop reloads, login retries, and the current transition; preserve the task-owned surface and bounded evidence. Resume only after one fresh read proves the provider/runtime state changed.',
    };
  }
  const presenceSignal = [...USER_PRESENCE_GUARD_SIGNALS].find((signal) => signalSet.has(signal));
  if (presenceSignal) {
    return {
      recommendedAction: 'awaiting-user-presence',
      reasonCode: presenceSignal,
      recoveryMode: 'same-lane-user-presence',
      retryDisposition: 'blocked-until-user-presence',
      changedStateRequired: true,
      nextStep: 'Keep the same lane and wait for one deliberate user-presence step; never request pasted credentials. Re-read the account/target landmark once before resuming.',
    };
  }
  const inspectSignal = [...INSPECT_GUARD_SIGNALS].find((signal) => signalSet.has(signal));
  if (inspectSignal || (input.phase !== 'before-transition' && input.currentState === 'unauthenticated-shell')) {
    return {
      recommendedAction: 'pause-and-inspect',
      reasonCode: inspectSignal || 'unauthenticated-state-unproven',
      recoveryMode: 'one-bounded-readback',
      retryDisposition: 'one-bounded-readback',
      changedStateRequired: false,
      nextStep: inspectSignal === 'caller-identity'
        ? 'Preserve the lane authorized by browser-execution-lane.md and perform one bounded target readback. ChatGPT stays on its verified paired Chrome profile, never the in-app browser or another profile. Ask once for an exact managed browser/tab binding only if the remaining operation truly needs tab enumeration or managed debugging; do not reinstall the extension, restart the app, or retry unchanged.'
        : 'Pause this transition and perform one bounded readback before retrying or considering another lane.',
    };
  }
  return {
    recommendedAction: 'continue',
    reasonCode: 'no-actionable-signal',
    recoveryMode: 'normal-transition',
    retryDisposition: 'single-transition',
    changedStateRequired: false,
    nextStep: 'Proceed with one transition and take a fresh visible landmark read if the provider shell may be replaced.',
  };
}

function preflightDecision(input) {
  const existingDecision = guardDecision({
    phase: 'before-transition',
    lane: input.lane,
    currentState: input.currentState,
    signals: input.signals,
  });
  if (existingDecision.recommendedAction !== 'continue') return existingDecision;
  if (input.repeatCount > 0 && !input.stateChangedSinceLastRead) {
    return {
      recommendedAction: 'stop-preserve',
      reasonCode: 'unchanged-retry',
      recoveryMode: 'await-changed-state',
      retryDisposition: 'blocked-until-changed-state',
      changedStateRequired: true,
      nextStep: `Do not repeat the ${input.action} transition. Preserve the task-owned surface and take one fresh landmark read; resume only after it proves a changed provider/runtime state.`,
    };
  }
  if (input.repeatCount > 0 && input.stateChangedSinceLastRead) {
    return {
      recommendedAction: 'continue',
      reasonCode: 'changed-state-retry',
      recoveryMode: 'normal-transition',
      retryDisposition: 'single-transition-after-change',
      changedStateRequired: false,
      nextStep: `One changed-state retry is allowed for ${input.action}; perform exactly one transition and take a fresh visible landmark read afterward.`,
    };
  }
  return {
    ...existingDecision,
    nextStep: `Perform one ${input.action} transition and take a fresh visible landmark read if the provider shell may be replaced.`,
  };
}

export async function guardBrowserExecutionTransition(input, options = {}) {
  const repo = await exactRepo(options.repo);
  const normalized = normalizeBrowserTransitionGuardInput(input);
  const decision = guardDecision(normalized);
  return {
    schemaVersion: 1,
    command: 'browser observation guard',
    status: 'advisory',
    repoRef: projectRef(repo),
    guard: {
      ...decision,
      automaticAction: 'none',
      evidenceSignals: normalized.signals,
    },
    input: normalized,
    interpretation: 'advisory transition guidance only; it does not terminate processes, clear storage, switch browsers, authorize fallback, or set a universal retry quota',
  };
}

export async function preflightBrowserExecutionTransition(input, options = {}) {
  const repo = await exactRepo(options.repo);
  const normalized = normalizeBrowserTransitionPreflightInput(input);
  const decision = preflightDecision(normalized);
  return {
    schemaVersion: 1,
    command: 'browser observation preflight',
    status: 'advisory',
    repoRef: projectRef(repo),
    guard: {
      ...decision,
      automaticAction: 'none',
      evidenceSignals: normalized.signals,
    },
    input: normalized,
    interpretation: 'advisory preflight only; it does not terminate processes, clear storage, switch browsers, authorize fallback, or impose a universal retry quota',
  };
}

function paths(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(
    options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'browser-execution-observations'),
  );
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) {
    throw new Error(`unsafe browser observation data root: ${dataRoot}`);
  }
  return { dataRoot };
}

async function exactRepo(repo) {
  const value = path.resolve(String(repo || ''));
  if (!repo || !(await isExactGitWorktree(value))) {
    throw new Error('browser observation requires --repo at an exact Git worktree root');
  }
  return value;
}

function projectRef(repo) {
  return stableRef('project', repo);
}

function observationId(value) {
  return stableRef('browser-observation', JSON.stringify(value), 20);
}

function validObservation(value) {
  if (!isObject(value)
    || value.schemaVersion !== BROWSER_EXECUTION_OBSERVATION_SCHEMA_VERSION
    || value.recordType !== 'devrules-browser-execution-observation'
    || !/^browser-observation-[a-f0-9]{20}$/.test(value.observationId || '')
    || !/^project-[a-f0-9]{16}$/.test(value.repoRef || '')
    || !(/^\d+\.\d+\.\d+$/.test(value.devrulesVersion || '') || value.devrulesVersion === 'unknown')) return false;
  try {
    const { schemaVersion: _schema, recordType: _type, observationId: _id, repoRef: _repo, devrulesVersion: _version, ...input } = value;
    return JSON.stringify(normalizeBrowserExecutionObservationInput(input)) === JSON.stringify(input);
  } catch {
    return false;
  }
}

export async function recordBrowserExecutionObservation(input, options = {}) {
  const repo = await exactRepo(options.repo);
  const normalized = normalizeBrowserExecutionObservationInput(input);
  const base = {
    schemaVersion: BROWSER_EXECUTION_OBSERVATION_SCHEMA_VERSION,
    recordType: 'devrules-browser-execution-observation',
    observationId: '',
    repoRef: projectRef(repo),
    devrulesVersion: String(options.devrulesVersion || 'unknown'),
    ...normalized,
  };
  base.observationId = observationId({ ...base, observationId: undefined });
  if (!validObservation(base)) throw new Error('generated browser execution observation is invalid');
  const target = path.join(paths(options).dataRoot, base.repoRef, `${base.observationId}.json`);
  let current = null;
  try {
    current = JSON.parse(await fs.readFile(target, 'utf8'));
    if (!validObservation(current)) throw new Error('stored browser execution observation is invalid');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  if (current && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error(`browser observation identity collision: ${base.observationId}`);
  }
  if (!current && options.apply === true) await writePrivateJson(target, base);
  return {
    command: 'browser observation record',
    status: current ? 'current' : options.apply === true ? 'recorded' : 'dry-run',
    applied: options.apply === true && !current,
    observation: current || base,
  };
}

async function readObservations(options, repoRef) {
  const directory = path.join(paths(options).dataRoot, repoRef);
  let entries = [];
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const values = [];
  for (const entry of entries.filter((item) => item.isFile() && !item.isSymbolicLink() && item.name.endsWith('.json'))) {
    const value = JSON.parse(await fs.readFile(path.join(directory, entry.name), 'utf8'));
    if (!validObservation(value)) throw new Error(`invalid browser observation: ${entry.name}`);
    values.push(value);
  }
  return values.sort((left, right) => left.observedAt.localeCompare(right.observedAt));
}

function counts(values) {
  return values.reduce((result, value) => ({ ...result, [value]: (result[value] || 0) + 1 }), {});
}

function percentile(values, level) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil((level / 100) * sorted.length) - 1];
}

function aggregate(values) {
  const durations = values.map(({ durationMs }) => durationMs);
  const total = (key) => values.reduce((sum, value) => sum + value[key], 0);
  return {
    count: values.length,
    durationMs: { p50: percentile(durations, 50), p90: percentile(durations, 90) },
    retryCount: total('retryCount'),
    stallSignalCount: total('stallSignalCount'),
    fallbackRate: values.length
      ? Number(((values.filter(({ lanes }) => lanes.length > 1).length / values.length) * 100).toFixed(1))
      : null,
    outcomes: counts(values.map(({ outcome }) => outcome)),
    finalLanes: counts(values.map(({ lanes }) => lanes.at(-1))),
    fallbackClasses: counts(values.map(({ fallbackClass }) => fallbackClass)),
    signals: counts(values.flatMap(({ signals }) => signals)),
    verificationOutcomes: counts(values.map(({ verificationOutcome }) => verificationOutcome)),
    cleanupOutcomes: counts(values.map(({ cleanupOutcome }) => cleanupOutcome)),
  };
}

export async function summarizeBrowserExecutionObservations(options = {}) {
  const repo = await exactRepo(options.repo);
  const repoRef = projectRef(repo);
  const observations = await readObservations(options, repoRef);
  const versions = [...new Set(observations.map(({ devrulesVersion }) => devrulesVersion))].sort();
  return {
    schemaVersion: 1,
    command: 'browser observation summary',
    status: 'report',
    repoRef,
    period: {
      from: observations[0]?.observedAt || '',
      to: observations.at(-1)?.observedAt || '',
    },
    overall: aggregate(observations),
    byVersion: Object.fromEntries(versions.map((version) => [
      version,
      aggregate(observations.filter(({ devrulesVersion }) => devrulesVersion === version)),
    ])),
    interpretation: 'descriptive private evidence only; counts and version differences do not prove causation or authorize fallback, retry, or termination',
  };
}
