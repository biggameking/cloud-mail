import {
  count,
  guardBrowserExecutionTransition,
  requiredEnum,
} from './browser-execution-observations.mjs';

const LANES = new Set(['in-app-browser', 'exact-profile-chrome']);
const LANDMARK_STATES = new Set(['authenticated-target', 'unauthenticated-shell', 'unknown']);
const STORAGE_PROBE_STATES = new Set(['not-run', 'unsupported', 'healthy', 'failed', 'timeout']);
const HEALTH_INPUT_KEYS = new Set([
  'lane',
  'baselineState',
  'currentState',
  'storageProbe',
  'signals',
  'repeatCount',
  'stateChangedSinceLastRead',
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeBrowserExecutionHealthInput(input = {}) {
  if (!isObject(input)) throw new Error('browser execution health input must be one JSON object');
  const unknown = Object.keys(input).filter((key) => !HEALTH_INPUT_KEYS.has(key));
  if (unknown.length) throw new Error(`browser execution health input has unsupported fields: ${unknown.join(', ')}`);
  if (!Array.isArray(input.signals)) throw new Error('signals must be an array');
  if (input.stateChangedSinceLastRead !== undefined && typeof input.stateChangedSinceLastRead !== 'boolean') {
    throw new Error('stateChangedSinceLastRead must be a boolean');
  }
  return {
    lane: requiredEnum(input, 'lane', LANES),
    baselineState: requiredEnum(input, 'baselineState', LANDMARK_STATES),
    currentState: requiredEnum(input, 'currentState', LANDMARK_STATES),
    storageProbe: requiredEnum(input, 'storageProbe', STORAGE_PROBE_STATES),
    signals: [...new Set(input.signals.map(String))].sort(),
    repeatCount: count(input, 'repeatCount'),
    stateChangedSinceLastRead: input.stateChangedSinceLastRead === undefined
      ? false
      : input.stateChangedSinceLastRead,
  };
}

function retryDecision(input) {
  if (input.repeatCount > 0 && !input.stateChangedSinceLastRead) {
    return {
      recommendedAction: 'stop-preserve',
      reasonCode: 'unchanged-retry',
      recoveryMode: 'await-changed-state',
      retryDisposition: 'blocked-until-changed-state',
      changedStateRequired: true,
      nextStep: 'Do not enter the deep route or repeat the transition. Preserve the task-owned surface and resume only after one fresh landmark read proves a changed provider/runtime state.',
    };
  }
  if (input.repeatCount > 0 && input.stateChangedSinceLastRead) {
    return {
      recommendedAction: 'continue',
      reasonCode: 'changed-state-retry',
      recoveryMode: 'normal-transition',
      retryDisposition: 'single-transition-after-change',
      changedStateRequired: false,
      nextStep: 'One changed-state retry is allowed; perform one transition and take a fresh visible landmark read afterward.',
    };
  }
  return null;
}

function healthDecision(input, transition) {
  if (transition.guard.recommendedAction !== 'continue') return transition.guard;
  const retry = retryDecision(input);
  if (retry) return retry;
  if (input.storageProbe === 'healthy') {
    return {
      recommendedAction: 'continue',
      reasonCode: 'health-check-passed',
      recoveryMode: 'normal-transition',
      retryDisposition: 'single-transition',
      changedStateRequired: false,
      nextStep: 'The bounded storage probe passed. Enter the requested route with one transition and read back its visible landmark.',
    };
  }
  return {
    recommendedAction: 'continue',
    reasonCode: 'health-check-unavailable',
    recoveryMode: 'normal-transition',
    retryDisposition: 'single-transition',
    changedStateRequired: false,
    nextStep: 'The optional storage probe was not run or is unsupported. Continue in the current lane with one transition and use the normal visible-landmark readback; absence of a probe is not a failure.',
  };
}

export async function assessBrowserExecutionHealth(input, options = {}) {
  const normalized = normalizeBrowserExecutionHealthInput(input);
  const storageFailure = normalized.storageProbe === 'failed' || normalized.storageProbe === 'timeout';
  const signals = storageFailure && !normalized.signals.includes('storage-failure')
    ? [...normalized.signals, 'storage-failure'].sort()
    : normalized.signals;
  const transition = await guardBrowserExecutionTransition({
    phase: normalized.baselineState !== normalized.currentState ? 'after-transition' : 'before-transition',
    lane: normalized.lane,
    baselineState: normalized.baselineState,
    currentState: normalized.currentState,
    signals,
  }, options);
  const decision = healthDecision(normalized, transition);
  return {
    schemaVersion: 1,
    command: 'browser observation health',
    status: 'advisory',
    repoRef: transition.repoRef,
    guard: {
      ...decision,
      automaticAction: 'none',
      evidenceSignals: signals,
      storageProbe: normalized.storageProbe,
    },
    input: { ...normalized, signals },
    interpretation: 'advisory early health check only; it never reads browser data, terminates processes, clears storage, switches browsers, authorizes fallback, or blocks a flow when the probe is unavailable',
  };
}
