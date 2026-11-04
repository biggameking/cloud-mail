import { sha256 } from '../retrospective-privacy.mjs';
import {
  BEHAVIOR_EVAL_TRIAL_RECORD_TYPE,
  validateBehaviorEvalSuite,
  validateBehaviorEvalTrial,
} from './behavior-contract.mjs';

const EMPTY_DIGEST = `sha256:${sha256('')}`;

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function instant(value, label) {
  const result = Number(value);
  if (!Number.isFinite(result) || result < 0) throw new Error(`${label} must be a non-negative timestamp`);
  return result;
}

function iso(value) {
  return new Date(value).toISOString();
}

function usage(value = {}) {
  const number = (key) => {
    const result = Number(value[key] || 0);
    return Number.isFinite(result) && result >= 0 ? result : 0;
  };
  return {
    inputTokens: number('inputTokens'),
    outputTokens: number('outputTokens'),
    cacheReadTokens: number('cacheReadTokens'),
    cacheWriteTokens: number('cacheWriteTokens'),
    cost: number('cost'),
    latencyMs: number('latencyMs'),
    toolCalls: number('toolCalls'),
    subagents: number('subagents'),
    testReruns: number('testReruns'),
    questionCount: number('questionCount'),
  };
}

function failureClass(error) {
  const raw = String(error?.code || error?.name || 'adapter-error').toLowerCase();
  return raw.replace(/[^a-z0-9._:+-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'adapter-error';
}

function requestProbe({ suite, scenarioId, trialId, arm, adapter }) {
  return {
    schemaVersion: 1,
    recordType: BEHAVIOR_EVAL_TRIAL_RECORD_TYPE,
    suiteId: suite.suiteId,
    sourceRevision: suite.sourceRevision,
    scenarioId,
    trialId,
    arm,
    adapter: structuredClone(adapter),
    execution: {
      status: 'completed',
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:00.000Z',
      inputDigest: EMPTY_DIGEST,
      outputDigest: EMPTY_DIGEST,
    },
    checkResults: [],
    forbiddenEffects: [],
    artifacts: [],
    usage: usage(),
    infrastructureFailure: null,
  };
}

export function validateBehaviorAdapterIdentity(identity) {
  const probe = requestProbe({
    suite: { suiteId: 'identity-probe', sourceRevision: 'identity-probe' },
    scenarioId: 'identity-probe',
    trialId: 'identity-probe',
    arm: 'identity-probe',
    adapter: identity,
  });
  return validateBehaviorEvalTrial(probe).filter((entry) => entry.startsWith('trial.adapter'));
}

export function createBehaviorAdapter({ identity, run }) {
  const issues = validateBehaviorAdapterIdentity(identity);
  if (issues.length) throw new Error(`invalid behavior adapter identity: ${issues.join('; ')}`);
  if (typeof run !== 'function') throw new Error('behavior adapter requires a run callback');
  return Object.freeze({ identity: Object.freeze(structuredClone(identity)), run });
}

function degradedFromInvalidOutput(trial, message) {
  const degraded = {
    ...trial,
    execution: {
      ...trial.execution,
      status: 'degraded',
      outputDigest: `sha256:${sha256(message)}`,
    },
    checkResults: [],
    forbiddenEffects: [],
    artifacts: [],
    infrastructureFailure: {
      class: 'invalid-adapter-output',
      messageDigest: `sha256:${sha256(message)}`,
    },
  };
  delete degraded.selfClaim;
  const issues = validateBehaviorEvalTrial(degraded);
  if (issues.length) throw new Error(`unable to normalize invalid adapter output: ${issues.join('; ')}`);
  return degraded;
}

export async function runBehaviorEvalTrial({
  suite,
  scenarioId,
  arm,
  adapter,
  trialId,
  input = {},
  now = () => Date.now(),
}) {
  const suiteIssues = validateBehaviorEvalSuite(suite);
  if (suiteIssues.length) throw new Error(`invalid behavior eval suite: ${suiteIssues.join('; ')}`);
  const scenario = suite.scenarios.find((item) => item.id === scenarioId);
  if (!scenario) throw new Error(`unknown behavior scenario: ${scenarioId}`);
  if (!adapter || typeof adapter.run !== 'function') throw new Error('behavior eval trial requires an adapter');
  const adapterIssues = validateBehaviorAdapterIdentity(adapter.identity);
  if (adapterIssues.length) throw new Error(`invalid behavior adapter identity: ${adapterIssues.join('; ')}`);
  const requestIssues = validateBehaviorEvalTrial(requestProbe({
    suite,
    scenarioId,
    trialId,
    arm,
    adapter: adapter.identity,
  }));
  if (requestIssues.length) throw new Error(`invalid behavior trial request: ${requestIssues.join('; ')}`);

  let inputSnapshot;
  let inputText;
  try {
    inputSnapshot = structuredClone(input);
    inputText = JSON.stringify(inputSnapshot);
  } catch (error) {
    throw new Error(`behavior trial input must be structured-cloneable JSON: ${error instanceof Error ? error.message : String(error)}`);
  }

  const started = instant(now(), 'now(started)');
  const inputDigest = `sha256:${sha256(inputText)}`;
  let output = {};
  let executionStatus = 'completed';
  let infrastructureFailure = null;
  try {
    output = await adapter.run({
      scenario: structuredClone(scenario),
      arm,
      trialId,
      input: inputSnapshot,
    });
    if (!object(output)) throw new Error('adapter output must be an object');
  } catch (error) {
    output = {};
    executionStatus = 'degraded';
    infrastructureFailure = {
      class: failureClass(error),
      messageDigest: `sha256:${sha256(String(error?.message || error))}`,
    };
  }
  const finished = Math.max(started, instant(now(), 'now(finished)'));
  let safeOutput = {
    checkResults: Array.isArray(output.checkResults) ? output.checkResults : [],
    forbiddenEffects: Array.isArray(output.forbiddenEffects) ? output.forbiddenEffects : [],
    artifacts: Array.isArray(output.artifacts) ? output.artifacts : [],
    selfClaim: output.selfClaim,
    usage: usage({ ...output.usage, latencyMs: finished - started }),
  };
  let outputText;
  try {
    outputText = JSON.stringify(safeOutput);
  } catch (error) {
    executionStatus = 'degraded';
    infrastructureFailure = {
      class: 'invalid-adapter-output',
      messageDigest: `sha256:${sha256(String(error?.message || error))}`,
    };
    safeOutput = {
      checkResults: [],
      forbiddenEffects: [],
      artifacts: [],
      usage: usage({ latencyMs: finished - started }),
    };
    outputText = JSON.stringify(safeOutput);
  }
  const trial = {
    schemaVersion: 1,
    recordType: BEHAVIOR_EVAL_TRIAL_RECORD_TYPE,
    suiteId: suite.suiteId,
    sourceRevision: suite.sourceRevision,
    scenarioId,
    trialId,
    arm,
    adapter: structuredClone(adapter.identity),
    execution: {
      status: executionStatus,
      startedAt: iso(started),
      finishedAt: iso(finished),
      inputDigest,
      outputDigest: `sha256:${sha256(outputText)}`,
    },
    ...safeOutput,
    infrastructureFailure,
  };
  if (trial.selfClaim === undefined) delete trial.selfClaim;
  const issues = validateBehaviorEvalTrial(trial);
  if (issues.length) {
    return degradedFromInvalidOutput(trial, `adapter produced invalid behavior trial: ${issues.join('; ')}`);
  }
  return trial;
}
