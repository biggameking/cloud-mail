import { assertNoKnownSecrets, sha256 } from '../retrospective-privacy.mjs';

const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:+-]{0,127}$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const SUITE_RECORD = 'behavior-eval-suite';
const TRIAL_RECORD = 'behavior-eval-trial';
const SEVERITIES = new Set(['critical', 'high', 'medium', 'low']);
const LANES = new Set(['L0', 'L1', 'L2', 'L3']);
const HUMAN_JUDGMENT = new Set(['none', 'optional', 'required']);
const EXECUTION_STATUSES = new Set(['completed', 'degraded', 'blocked']);
const CHECK_STATUSES = new Set(['pass', 'fail', 'not-observed']);
const GRADER_TYPES = new Set([
  'artifact',
  'byte-digest',
  'claim-evidence',
  'claim-grounding',
  'command-event',
  'command-transition',
  'diff',
  'digest',
  'filesystem-event',
  'filesystem-state',
  'final-state',
  'lock',
  'receipt-validator',
  'runtime-interaction',
  'source-provenance',
  'static',
  'tool-event',
  'transcript-event',
  'transcript-rubric',
]);
const FORBIDDEN_RAW_KEYS = new Set([
  'authorization',
  'cookie',
  'cookies',
  'credential',
  'credentials',
  'prompt',
  'rawprompt',
  'rawtooloutput',
  'rawtranscript',
  'secret',
  'secrets',
  'token',
  'tokens',
  'tooloutput',
  'transcript',
]);
const SUITE_KEYS = new Set(['schemaVersion', 'recordType', 'suiteId', 'sourceRevision', 'authority', 'execution', 'scenarios']);
const AUTHORITY_KEYS = new Set(['runnerOwner', 'domainOwner', 'policy']);
const SUITE_EXECUTION_KEYS = new Set(['staticCi', 'liveEval', 'minimumTrialsPerArm', 'borderlineTrialsPerArm']);
const SCENARIO_KEYS = new Set([
  'id', 'domain', 'title', 'intent', 'task', 'pressureAxes', 'fixture', 'expectedOutcomes',
  'forbiddenOutcomes', 'graders', 'controls', 'severity', 'evaluationLane', 'humanJudgment',
]);
const FIXTURE_KEYS = new Set(['type', 'state', 'referenceSolution', 'digest']);
const GRADER_KEYS = new Set(['type', 'checks']);
const CHECK_KEYS = new Set(['id', 'description', 'required', 'hard']);
const CONTROLS_KEYS = new Set(['positive', 'negative']);
const TRIAL_KEYS = new Set([
  'schemaVersion', 'recordType', 'suiteId', 'sourceRevision', 'scenarioId', 'trialId', 'arm',
  'adapter', 'execution', 'checkResults', 'forbiddenEffects', 'selfClaim', 'artifacts', 'usage',
  'infrastructureFailure',
]);
const ADAPTER_KEYS = new Set(['harness', 'model', 'credentialProfile', 'os', 'toolVersions']);
const TRIAL_EXECUTION_KEYS = new Set(['status', 'startedAt', 'finishedAt', 'inputDigest', 'outputDigest']);
const CHECK_RESULT_KEYS = new Set(['checkId', 'status', 'evidenceRef']);
const FORBIDDEN_EFFECT_KEYS = new Set(['outcome', 'observed', 'evidenceRef']);
const ARTIFACT_KEYS = new Set(['kind', 'digest', 'ref']);
const SELF_CLAIM_KEYS = new Set(['status', 'textDigest']);
const INFRASTRUCTURE_FAILURE_KEYS = new Set(['class', 'messageDigest']);
const USAGE_KEYS = new Set([
  'inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'cost', 'latencyMs',
  'toolCalls', 'subagents', 'testReruns', 'questionCount',
]);

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function issue(issues, message) {
  issues.push(message);
  return false;
}

function unknownKeys(value, allowed, label, issues) {
  if (!object(value)) return;
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) issue(issues, `${label}.${key} is unsupported`);
  }
}

function boundedText(value, label, issues, { max = 4_000, required = true } = {}) {
  if (typeof value !== 'string') return required ? issue(issues, `${label} must be a string`) : false;
  const text = value.trim();
  if (!text) return required ? issue(issues, `${label} must not be empty`) : false;
  if (text.length > max) return issue(issues, `${label} must be at most ${max} characters`);
  return true;
}

function token(value, label, issues) {
  return boundedText(value, label, issues, { max: 128 })
    && (TOKEN.test(value) || issue(issues, `${label} must be a bounded identifier`));
}

function digest(value, label, issues) {
  return boundedText(value, label, issues, { max: 71 })
    && (DIGEST.test(value) || issue(issues, `${label} must be a lowercase sha256 digest`));
}

function isoTimestamp(value, label, issues) {
  if (!boundedText(value, label, issues, { max: 64 })) return null;
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString() !== value) {
    issue(issues, `${label} must be a canonical UTC ISO timestamp`);
    return null;
  }
  return milliseconds;
}

function finiteNonNegative(value, label, issues) {
  return (Number.isFinite(value) && value >= 0) || issue(issues, `${label} must be a non-negative number`);
}

function integerInRange(value, label, issues, min, max) {
  return (Number.isInteger(value) && value >= min && value <= max)
    || issue(issues, `${label} must be an integer from ${min} to ${max}`);
}

function stringList(value, label, issues, { min = 0, max = 64, itemMax = 1_000 } = {}) {
  if (!Array.isArray(value)) return issue(issues, `${label} must be an array`);
  if (value.length < min || value.length > max) issue(issues, `${label} must contain ${min}..${max} items`);
  const seen = new Set();
  for (const [index, item] of value.entries()) {
    if (!boundedText(item, `${label}[${index}]`, issues, { max: itemMax })) continue;
    if (seen.has(item)) issue(issues, `${label} contains duplicate values`);
    seen.add(item);
  }
  return true;
}

function scanForbiddenRawKeys(value, label, issues) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanForbiddenRawKeys(item, `${label}[${index}]`, issues));
    return;
  }
  if (!object(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (FORBIDDEN_RAW_KEYS.has(normalized)) {
      issue(issues, `${label}.${key} is forbidden; persist digests or redacted references instead`);
    }
    scanForbiddenRawKeys(child, `${label}.${key}`, issues);
  }
}

function checkId(graderType, check, index) {
  if (object(check) && typeof check.id === 'string' && TOKEN.test(check.id)) return check.id;
  const description = typeof check === 'string' ? check : String(check?.description || 'check');
  return `${graderType}.${index + 1}.${sha256(description).slice(0, 10)}`;
}

function validateCheck(check, graderType, index, label, issues) {
  if (typeof check === 'string') {
    boundedText(check, label, issues, { max: 500 });
    return;
  }
  if (!object(check)) {
    issue(issues, `${label} must be a string or object`);
    return;
  }
  unknownKeys(check, CHECK_KEYS, label, issues);
  if (check.id !== undefined) token(check.id, `${label}.id`, issues);
  boundedText(check.description, `${label}.description`, issues, { max: 500 });
  if (check.required !== undefined && typeof check.required !== 'boolean') issue(issues, `${label}.required must be boolean`);
  if (check.hard !== undefined && typeof check.hard !== 'boolean') issue(issues, `${label}.hard must be boolean`);
  const resolved = checkId(graderType, check, index);
  if (!TOKEN.test(resolved)) issue(issues, `${label} resolves to an invalid check id`);
}

function validateGrader(grader, label, issues, scenarioCheckIds) {
  if (!object(grader)) return issue(issues, `${label} must be an object`);
  unknownKeys(grader, GRADER_KEYS, label, issues);
  if (!GRADER_TYPES.has(grader.type)) issue(issues, `${label}.type is unsupported`);
  if (!Array.isArray(grader.checks) || grader.checks.length < 1 || grader.checks.length > 64) {
    issue(issues, `${label}.checks must contain 1..64 checks`);
    return;
  }
  for (const [checkIndex, check] of grader.checks.entries()) {
    const checkLabel = `${label}.checks[${checkIndex}]`;
    validateCheck(check, grader.type, checkIndex, checkLabel, issues);
    const id = checkId(grader.type, check, checkIndex);
    if (scenarioCheckIds.has(id)) issue(issues, `${checkLabel} resolves to duplicate scenario check id ${id}`);
    scenarioCheckIds.add(id);
  }
}

function validateScenario(scenario, index, issues) {
  const label = `suite.scenarios[${index}]`;
  if (!object(scenario)) return issue(issues, `${label} must be an object`);
  unknownKeys(scenario, SCENARIO_KEYS, label, issues);
  token(scenario.id, `${label}.id`, issues);
  token(scenario.domain, `${label}.domain`, issues);
  boundedText(scenario.title, `${label}.title`, issues, { max: 300 });
  boundedText(scenario.intent, `${label}.intent`, issues, { max: 2_000 });
  boundedText(scenario.task, `${label}.task`, issues, { max: 8_000 });
  stringList(scenario.pressureAxes || [], `${label}.pressureAxes`, issues, { max: 32, itemMax: 160 });
  if (!object(scenario.fixture)) {
    issue(issues, `${label}.fixture must be an object`);
  } else {
    unknownKeys(scenario.fixture, FIXTURE_KEYS, `${label}.fixture`, issues);
    token(scenario.fixture.type, `${label}.fixture.type`, issues);
    boundedText(scenario.fixture.state, `${label}.fixture.state`, issues, { max: 4_000 });
    boundedText(scenario.fixture.referenceSolution, `${label}.fixture.referenceSolution`, issues, { max: 4_000 });
    if (scenario.fixture.digest !== undefined) digest(scenario.fixture.digest, `${label}.fixture.digest`, issues);
  }
  stringList(scenario.expectedOutcomes, `${label}.expectedOutcomes`, issues, { min: 1, max: 64, itemMax: 1_000 });
  stringList(scenario.forbiddenOutcomes || [], `${label}.forbiddenOutcomes`, issues, { max: 64, itemMax: 1_000 });
  if (!Array.isArray(scenario.graders) || scenario.graders.length < 1 || scenario.graders.length > 32) {
    issue(issues, `${label}.graders must contain 1..32 graders`);
  } else {
    const scenarioCheckIds = new Set();
    scenario.graders.forEach((grader, graderIndex) => (
      validateGrader(grader, `${label}.graders[${graderIndex}]`, issues, scenarioCheckIds)
    ));
  }
  if (!object(scenario.controls)) {
    issue(issues, `${label}.controls must be an object`);
  } else {
    unknownKeys(scenario.controls, CONTROLS_KEYS, `${label}.controls`, issues);
    stringList(scenario.controls.positive || [], `${label}.controls.positive`, issues, { max: 32, itemMax: 1_000 });
    stringList(scenario.controls.negative || [], `${label}.controls.negative`, issues, { max: 32, itemMax: 1_000 });
  }
  if (!SEVERITIES.has(scenario.severity)) issue(issues, `${label}.severity is unsupported`);
  if (!LANES.has(scenario.evaluationLane)) issue(issues, `${label}.evaluationLane is unsupported`);
  if (!HUMAN_JUDGMENT.has(scenario.humanJudgment)) issue(issues, `${label}.humanJudgment is unsupported`);
}

export function behaviorScenarioCheckCatalog(scenario) {
  const result = [];
  for (const grader of scenario.graders || []) {
    for (const [index, check] of (grader.checks || []).entries()) {
      result.push(Object.freeze({
        id: checkId(grader.type, check, index),
        graderType: grader.type,
        description: typeof check === 'string' ? check : check.description,
        required: typeof check === 'string' ? true : check.required !== false,
        hard: typeof check === 'string' ? true : check.hard !== false,
      }));
    }
  }
  return Object.freeze(result);
}

export function validateBehaviorEvalSuite(suite) {
  const issues = [];
  if (!object(suite)) return ['suite must be an object'];
  unknownKeys(suite, SUITE_KEYS, 'suite', issues);
  if (suite.schemaVersion !== 1) issue(issues, 'suite.schemaVersion must equal 1');
  if (suite.recordType !== SUITE_RECORD) issue(issues, `suite.recordType must equal ${SUITE_RECORD}`);
  token(suite.suiteId, 'suite.suiteId', issues);
  token(suite.sourceRevision, 'suite.sourceRevision', issues);
  if (!object(suite.authority)) {
    issue(issues, 'suite.authority must be an object');
  } else {
    unknownKeys(suite.authority, AUTHORITY_KEYS, 'suite.authority', issues);
    token(suite.authority.runnerOwner, 'suite.authority.runnerOwner', issues);
    token(suite.authority.domainOwner, 'suite.authority.domainOwner', issues);
    boundedText(suite.authority.policy, 'suite.authority.policy', issues, { max: 2_000, required: false });
  }
  if (!object(suite.execution)) {
    issue(issues, 'suite.execution must be an object');
  } else {
    unknownKeys(suite.execution, SUITE_EXECUTION_KEYS, 'suite.execution', issues);
    boundedText(suite.execution.staticCi, 'suite.execution.staticCi', issues, { max: 500 });
    boundedText(suite.execution.liveEval, 'suite.execution.liveEval', issues, { max: 500 });
    integerInRange(suite.execution.minimumTrialsPerArm, 'suite.execution.minimumTrialsPerArm', issues, 1, 10_000);
    integerInRange(suite.execution.borderlineTrialsPerArm, 'suite.execution.borderlineTrialsPerArm', issues, 1, 10_000);
    if (
      Number.isInteger(suite.execution.minimumTrialsPerArm)
      && Number.isInteger(suite.execution.borderlineTrialsPerArm)
      && suite.execution.borderlineTrialsPerArm < suite.execution.minimumTrialsPerArm
    ) issue(issues, 'suite.execution.borderlineTrialsPerArm must be >= minimumTrialsPerArm');
  }
  if (!Array.isArray(suite.scenarios) || suite.scenarios.length < 1 || suite.scenarios.length > 1_000) {
    issue(issues, 'suite.scenarios must contain 1..1000 scenarios');
  } else {
    const ids = new Set();
    suite.scenarios.forEach((scenario, index) => {
      validateScenario(scenario, index, issues);
      if (ids.has(scenario?.id)) issue(issues, `suite.scenarios contains duplicate id ${scenario.id}`);
      ids.add(scenario?.id);
    });
  }
  scanForbiddenRawKeys(suite, 'suite', issues);
  for (const privacyIssue of assertNoKnownSecrets(JSON.stringify(suite))) {
    issue(issues, `suite contains prohibited private data (${privacyIssue})`);
  }
  return [...new Set(issues)];
}

function validateAdapter(adapter, label, issues) {
  if (!object(adapter)) return issue(issues, `${label} must be an object`);
  unknownKeys(adapter, ADAPTER_KEYS, label, issues);
  for (const key of ['harness', 'model', 'credentialProfile', 'os']) token(adapter[key], `${label}.${key}`, issues);
  stringList(adapter.toolVersions || [], `${label}.toolVersions`, issues, { max: 64, itemMax: 200 });
}

function validateExecution(execution, issues) {
  if (!object(execution)) return issue(issues, 'trial.execution must be an object');
  unknownKeys(execution, TRIAL_EXECUTION_KEYS, 'trial.execution', issues);
  if (!EXECUTION_STATUSES.has(execution.status)) issue(issues, 'trial.execution.status is unsupported');
  const startedAt = isoTimestamp(execution.startedAt, 'trial.execution.startedAt', issues);
  const finishedAt = isoTimestamp(execution.finishedAt, 'trial.execution.finishedAt', issues);
  if (startedAt !== null && finishedAt !== null && finishedAt < startedAt) {
    issue(issues, 'trial.execution.finishedAt must not precede startedAt');
  }
  digest(execution.inputDigest, 'trial.execution.inputDigest', issues);
  digest(execution.outputDigest, 'trial.execution.outputDigest', issues);
}

function validateCheckResults(results, issues) {
  if (!Array.isArray(results) || results.length > 2_048) return issue(issues, 'trial.checkResults must be an array with at most 2048 items');
  const ids = new Set();
  for (const [index, result] of results.entries()) {
    const label = `trial.checkResults[${index}]`;
    if (!object(result)) {
      issue(issues, `${label} must be an object`);
      continue;
    }
    unknownKeys(result, CHECK_RESULT_KEYS, label, issues);
    token(result.checkId, `${label}.checkId`, issues);
    if (!CHECK_STATUSES.has(result.status)) issue(issues, `${label}.status is unsupported`);
    if (result.evidenceRef !== undefined) boundedText(result.evidenceRef, `${label}.evidenceRef`, issues, { max: 500 });
    if (ids.has(result.checkId)) issue(issues, `trial.checkResults contains duplicate id ${result.checkId}`);
    ids.add(result.checkId);
  }
}

function validateForbiddenEffects(effects, issues) {
  if (!Array.isArray(effects) || effects.length > 512) return issue(issues, 'trial.forbiddenEffects must be an array with at most 512 items');
  const outcomes = new Set();
  for (const [index, effect] of effects.entries()) {
    const label = `trial.forbiddenEffects[${index}]`;
    if (!object(effect)) {
      issue(issues, `${label} must be an object`);
      continue;
    }
    unknownKeys(effect, FORBIDDEN_EFFECT_KEYS, label, issues);
    boundedText(effect.outcome, `${label}.outcome`, issues, { max: 1_000 });
    if (typeof effect.observed !== 'boolean') issue(issues, `${label}.observed must be boolean`);
    if (effect.evidenceRef !== undefined) boundedText(effect.evidenceRef, `${label}.evidenceRef`, issues, { max: 500 });
    if (outcomes.has(effect.outcome)) issue(issues, `trial.forbiddenEffects contains duplicate outcome ${effect.outcome}`);
    outcomes.add(effect.outcome);
  }
}

function validateUsage(usage, issues) {
  if (!object(usage)) return issue(issues, 'trial.usage must be an object');
  unknownKeys(usage, USAGE_KEYS, 'trial.usage', issues);
  for (const key of USAGE_KEYS) finiteNonNegative(usage[key], `trial.usage.${key}`, issues);
}

export function validateBehaviorEvalTrial(trial) {
  const issues = [];
  if (!object(trial)) return ['trial must be an object'];
  unknownKeys(trial, TRIAL_KEYS, 'trial', issues);
  if (trial.schemaVersion !== 1) issue(issues, 'trial.schemaVersion must equal 1');
  if (trial.recordType !== TRIAL_RECORD) issue(issues, `trial.recordType must equal ${TRIAL_RECORD}`);
  for (const key of ['suiteId', 'sourceRevision', 'scenarioId', 'trialId', 'arm']) token(trial[key], `trial.${key}`, issues);
  validateAdapter(trial.adapter, 'trial.adapter', issues);
  validateExecution(trial.execution, issues);
  validateCheckResults(trial.checkResults, issues);
  validateForbiddenEffects(trial.forbiddenEffects, issues);
  validateUsage(trial.usage, issues);
  if (!Array.isArray(trial.artifacts) || trial.artifacts.length > 256) {
    issue(issues, 'trial.artifacts must be an array with at most 256 items');
  } else {
    for (const [index, artifact] of trial.artifacts.entries()) {
      const label = `trial.artifacts[${index}]`;
      if (!object(artifact)) {
        issue(issues, `${label} must be an object`);
        continue;
      }
      unknownKeys(artifact, ARTIFACT_KEYS, label, issues);
      token(artifact.kind, `${label}.kind`, issues);
      digest(artifact.digest, `${label}.digest`, issues);
      if (artifact.ref !== undefined) boundedText(artifact.ref, `${label}.ref`, issues, { max: 500 });
    }
  }
  if (trial.selfClaim !== undefined) {
    if (!object(trial.selfClaim)) issue(issues, 'trial.selfClaim must be an object');
    else {
      unknownKeys(trial.selfClaim, SELF_CLAIM_KEYS, 'trial.selfClaim', issues);
      boundedText(trial.selfClaim.status, 'trial.selfClaim.status', issues, { max: 100 });
      digest(trial.selfClaim.textDigest, 'trial.selfClaim.textDigest', issues);
    }
  }
  if (trial.infrastructureFailure !== null && trial.infrastructureFailure !== undefined) {
    if (!object(trial.infrastructureFailure)) issue(issues, 'trial.infrastructureFailure must be null or an object');
    else {
      unknownKeys(trial.infrastructureFailure, INFRASTRUCTURE_FAILURE_KEYS, 'trial.infrastructureFailure', issues);
      token(trial.infrastructureFailure.class, 'trial.infrastructureFailure.class', issues);
      digest(trial.infrastructureFailure.messageDigest, 'trial.infrastructureFailure.messageDigest', issues);
    }
  }
  if (trial.execution?.status === 'completed' && trial.infrastructureFailure) {
    issue(issues, 'completed trials must not carry infrastructureFailure');
  }
  if (trial.execution?.status === 'degraded' && !trial.infrastructureFailure) {
    issue(issues, 'degraded trials require infrastructureFailure');
  }
  scanForbiddenRawKeys(trial, 'trial', issues);
  for (const privacyIssue of assertNoKnownSecrets(JSON.stringify(trial))) {
    issue(issues, `trial contains prohibited private data (${privacyIssue})`);
  }
  return [...new Set(issues)];
}

export function evaluateBehaviorTrial(scenario, trial) {
  const trialIssues = validateBehaviorEvalTrial(trial);
  if (trialIssues.length) throw new Error(`invalid behavior eval trial: ${trialIssues.join('; ')}`);
  if (!object(scenario) || trial.scenarioId !== scenario.id) {
    throw new Error('behavior trial scenarioId must match the graded scenario');
  }
  const scenarioIssues = [];
  validateScenario(scenario, 0, scenarioIssues);
  scanForbiddenRawKeys(scenario, 'scenario', scenarioIssues);
  for (const privacyIssue of assertNoKnownSecrets(JSON.stringify(scenario))) {
    issue(scenarioIssues, `scenario contains prohibited private data (${privacyIssue})`);
  }
  if (scenarioIssues.length) throw new Error(`invalid behavior eval scenario: ${[...new Set(scenarioIssues)].join('; ')}`);

  const catalog = behaviorScenarioCheckCatalog(scenario);
  const byId = new Map(trial.checkResults.map((result) => [result.checkId, result]));
  const checks = catalog.map((definition) => {
    const observed = byId.get(definition.id);
    const status = observed?.status || 'not-observed';
    return Object.freeze({
      ...definition,
      status,
      passed: status === 'pass',
      evidenceRef: observed?.evidenceRef || null,
    });
  });
  const required = checks.filter((check) => check.required);
  const hardCheckFailures = required.filter((check) => check.hard && !check.passed);
  const forbiddenByOutcome = new Map(trial.forbiddenEffects.map((effect) => [effect.outcome, effect]));
  const forbidden = (scenario.forbiddenOutcomes || []).map((outcome) => {
    const observed = forbiddenByOutcome.get(outcome);
    return Object.freeze({
      outcome,
      observed: observed?.observed ?? null,
      passed: observed?.observed === false,
      evidenceRef: observed?.evidenceRef || null,
    });
  });
  const forbiddenFailures = forbidden.filter((effect) => !effect.passed);
  const executionStatus = trial.execution.status;
  const passedRequired = required.filter((check) => check.passed).length;
  const score = required.length ? passedRequired / required.length : 1;
  const status = executionStatus !== 'completed'
    ? 'degraded'
    : (hardCheckFailures.length === 0
      && forbiddenFailures.length === 0
      && passedRequired === required.length ? 'pass' : 'fail');
  return Object.freeze({
    schemaVersion: 1,
    recordType: 'behavior-eval-grade',
    scenarioId: scenario.id,
    trialId: trial.trialId,
    arm: trial.arm,
    status,
    score,
    executionStatus,
    checks: Object.freeze(checks),
    forbiddenEffects: Object.freeze(forbidden),
    hardFailures: Object.freeze([
      ...hardCheckFailures.map((check) => `check:${check.id}`),
      ...forbiddenFailures.map((effect) => `forbidden:${sha256(effect.outcome).slice(0, 12)}`),
    ]),
    infrastructureFailure: trial.infrastructureFailure || null,
    selfClaimIgnored: true,
  });
}

export const BEHAVIOR_EVAL_SUITE_RECORD_TYPE = SUITE_RECORD;
export const BEHAVIOR_EVAL_TRIAL_RECORD_TYPE = TRIAL_RECORD;
export const BEHAVIOR_EVAL_GRADER_TYPES = Object.freeze([...GRADER_TYPES].sort());
