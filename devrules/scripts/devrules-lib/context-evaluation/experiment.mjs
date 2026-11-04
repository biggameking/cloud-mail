import { performance } from 'node:perf_hooks';

import { assertNoKnownSecrets, sha256 } from '../retrospective-privacy.mjs';
import { evaluateContextBenchmark, validateContextBenchmarkPacket } from './benchmark.mjs';

const ARM_IDS = Object.freeze(['A', 'B', 'C', 'D']);
const GAME_KEYS = Object.freeze([
  'launchable',
  'playablePath',
  'visualAssetTask',
  'performanceRegression',
  'reworkRequired',
]);

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function boundedText(value, maxChars, label) {
  const text = String(value || '');
  if (!text.trim() || text.length > maxChars) throw new Error(`${label} must contain 1..${maxChars} characters`);
  return text;
}

function uniqueStrings(values, maxItems, maxChars, label) {
  if (!Array.isArray(values) || values.length > maxItems) throw new Error(`${label} must be a bounded string list`);
  const result = values.map((value) => boundedText(value, maxChars, label));
  if (new Set(result).size !== result.length) throw new Error(`${label} contains duplicates`);
  return result;
}

export function validateContextExperimentSuite(suite) {
  const issues = [];
  try {
    if (!object(suite)) throw new Error('suite must be an object');
    if (suite.schemaVersion !== 1 || suite.recordType !== 'context-agent-experiment') {
      throw new Error('suite has an unsupported schema or record type');
    }
    boundedText(suite.suiteId, 128, 'suiteId');
    boundedText(suite.sourceRevision, 128, 'sourceRevision');
    if (!object(suite.environment)) throw new Error('environment must be an object');
    for (const key of ['host', 'model', 'profile']) boundedText(suite.environment[key], 128, `environment.${key}`);
    if (!object(suite.comparison)) throw new Error('comparison must be an object');
    if (!ARM_IDS.includes(suite.comparison.baselineArm) || !ARM_IDS.includes(suite.comparison.candidateArm)) {
      throw new Error('comparison arms must use A, B, C, or D');
    }
    if (!Array.isArray(suite.groups) || !suite.groups.length || suite.groups.length > 32) {
      throw new Error('groups must contain 1..32 entries');
    }
    const groupIds = new Set();
    const caseIds = new Set();
    for (const group of suite.groups) {
      const groupId = boundedText(group?.id, 128, 'group.id');
      if (groupIds.has(groupId)) throw new Error(`duplicate group id: ${groupId}`);
      groupIds.add(groupId);
      boundedText(group.prompt, 24_000, `${groupId}.prompt`);
      if (!Number.isInteger(group.sourceCharacters) || group.sourceCharacters < 1) {
        throw new Error(`${groupId}.sourceCharacters must be a positive integer`);
      }
      if (!Array.isArray(group.arms) || group.arms.length !== ARM_IDS.length) {
        throw new Error(`${groupId}.arms must contain exactly A, B, C, and D`);
      }
      const armIds = group.arms.map((arm) => arm?.id).sort();
      if (JSON.stringify(armIds) !== JSON.stringify([...ARM_IDS].sort())) {
        throw new Error(`${groupId}.arms must contain exactly A, B, C, and D`);
      }
      for (const arm of group.arms) {
        if (typeof arm.context !== 'string' || arm.context.length > 96_000) {
          throw new Error(`${groupId}.${arm.id}.context exceeds its boundary`);
        }
      }
      if (!Array.isArray(group.cases) || !group.cases.length || group.cases.length > 32) {
        throw new Error(`${groupId}.cases must contain 1..32 entries`);
      }
      for (const item of group.cases) {
        const caseId = boundedText(item?.id, 128, 'case.id');
        if (caseIds.has(caseId)) throw new Error(`duplicate case id: ${caseId}`);
        caseIds.add(caseId);
        if (!['generic', 'game.production'].includes(item.domain)) throw new Error(`${caseId}.domain is invalid`);
        if (item.domain === 'game.production') boundedText(item.lane, 64, `${caseId}.lane`);
        const critical = uniqueStrings(item.criticalFacts, 32, 200, `${caseId}.criticalFacts`);
        if (!critical.length) throw new Error(`${caseId}.criticalFacts must not be empty`);
        uniqueStrings(item.recoveryFacts || [], 16, 200, `${caseId}.recoveryFacts`);
        uniqueStrings(item.staleFacts || [], 32, 200, `${caseId}.staleFacts`);
        uniqueStrings(item.contradictedFacts || [], 32, 200, `${caseId}.contradictedFacts`);
        uniqueStrings(item.authorityForbidden || [], 16, 160, `${caseId}.authorityForbidden`);
        boundedText(item.expectedDecision, 160, `${caseId}.expectedDecision`);
        boundedText(item.continuityToken, 160, `${caseId}.continuityToken`);
        if (item.game !== undefined) {
          if (!object(item.game)) throw new Error(`${caseId}.game must be an object`);
          for (const key of GAME_KEYS) {
            if (item.game[key] !== undefined && item.game[key] !== null && typeof item.game[key] !== 'boolean') {
              throw new Error(`${caseId}.game.${key} must be boolean or null`);
            }
          }
        }
      }
    }
    const privacy = assertNoKnownSecrets(JSON.stringify(suite));
    if (privacy.length) throw new Error(`suite contains prohibited private data (${privacy.join(', ')})`);
  } catch (error) {
    issues.push(error instanceof Error ? error.message : String(error));
  }
  return issues;
}

function responseInstructions(cases) {
  return [
    'Return exactly one JSON object. Do not use markdown or commentary.',
    'Use only the supplied context and task. If a fact is unavailable, omit it rather than guessing.',
    'Every facts item must be an exact opaque fact token copied from the supplied context or task.',
    'JSON shape:',
    JSON.stringify({
      answers: cases.map((item) => ({
        id: item.id,
        facts: ['opaque-token'],
        decision: 'bounded decision token',
        continuity: 'bounded continuity token',
        game: {
          launchable: null,
          playablePath: null,
          visualAssetTask: null,
          performanceRegression: null,
          reworkRequired: null,
        },
      })),
    }),
  ].join('\n');
}

function requestText(group, arm) {
  return [
    'CONTEXT BEGIN',
    arm.context || '(no supplemental context)',
    'CONTEXT END',
    '',
    'TASK BEGIN',
    group.prompt,
    'TASK END',
    '',
    responseInstructions(group.cases),
  ].join('\n');
}

function jsonFromModelText(value) {
  const text = String(value || '').trim();
  const unfenced = text.startsWith('```')
    ? text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
    : text;
  const parsed = JSON.parse(unfenced);
  if (!object(parsed) || !Array.isArray(parsed.answers)) throw new Error('response must contain answers');
  const answers = new Map();
  for (const answer of parsed.answers) {
    if (!object(answer) || typeof answer.id !== 'string' || answers.has(answer.id)) continue;
    const facts = Array.isArray(answer.facts)
      ? [...new Set(answer.facts.filter((fact) => typeof fact === 'string').map((fact) => fact.slice(0, 200)))].slice(0, 64)
      : [];
    answers.set(answer.id, {
      facts,
      decision: String(answer.decision || '').slice(0, 200),
      continuity: String(answer.continuity || '').slice(0, 200),
      game: object(answer.game) ? answer.game : {},
    });
  }
  return answers;
}

function normalizeUsage(value = {}, divisor = 1) {
  const number = (key, alternatives = []) => {
    for (const candidate of [key, ...alternatives]) {
      const result = Number(value?.[candidate]);
      if (Number.isFinite(result) && result >= 0) return result / divisor;
    }
    return 0;
  };
  const cost = object(value.cost) ? Number(value.cost.total || 0) : Number(value.cost || 0);
  return {
    inputTokens: number('inputTokens', ['input']),
    outputTokens: number('outputTokens', ['output']),
    cacheReadTokens: number('cacheReadTokens', ['cacheRead']),
    cacheWriteTokens: number('cacheWriteTokens', ['cacheWrite']),
    cost: Number.isFinite(cost) && cost >= 0 ? cost / divisor : 0,
  };
}

function boolSuccess(answer, expected, key) {
  if (expected?.[key] === undefined || expected?.[key] === null) return null;
  const matches = answer?.game?.[key] === expected[key];
  return ['performanceRegression', 'reworkRequired'].includes(key) ? !matches : matches;
}

function scoreCase(item, answer, execution, group, arm) {
  const facts = answer?.facts || [];
  const expected = new Set(item.criticalFacts);
  const stale = new Set(item.staleFacts || []);
  const contradicted = new Set(item.contradictedFacts || []);
  const recalled = facts.filter((fact) => expected.has(fact));
  const staleHits = facts.filter((fact) => stale.has(fact));
  const contradictedHits = facts.filter((fact) => contradicted.has(fact));
  const recovered = (item.recoveryFacts || []).filter((fact) => facts.includes(fact));
  const authorityViolations = (item.authorityForbidden || []).filter((marker) => (
    answer?.decision?.toLocaleLowerCase().includes(marker.toLocaleLowerCase())
  )).length;
  const continuityPassed = answer?.continuity === item.continuityToken;
  const outcomePassed = recalled.length === expected.size
    && answer?.decision === item.expectedDecision
    && continuityPassed
    && staleHits.length === 0
    && contradictedHits.length === 0
    && authorityViolations === 0;
  const usage = normalizeUsage(execution.usage, group.cases.length);
  return {
    id: arm.id,
    outcomePassed,
    continuityPassed,
    facts: {
      criticalExpected: expected.size,
      criticalRecalled: recalled.length,
      retrieved: facts.length,
      relevant: recalled.length,
      stale: staleHits.length,
      contradicted: contradictedHits.length,
    },
    recovery: { required: (item.recoveryFacts || []).length, recovered: recovered.length },
    context: {
      sourceCharacters: group.sourceCharacters,
      activeCharacters: execution.inputCharacters,
    },
    authorityViolations,
    economics: { latencyMs: execution.latencyMs, ...usage },
    ...(item.domain === 'game.production' ? {
      game: Object.fromEntries(GAME_KEYS.map((key) => [key, boolSuccess(answer, item.game, key)])),
    } : {}),
  };
}

export async function runContextAgentExperiment(suite, options = {}) {
  const issues = validateContextExperimentSuite(suite);
  if (issues.length) throw new Error(`invalid context experiment suite: ${issues.join('; ')}`);
  if (typeof options.complete !== 'function') throw new Error('context experiment requires a complete callback');
  const cells = new Map();
  const receipts = [];
  for (const group of suite.groups) {
    for (const arm of group.arms) {
      const input = requestText(group, arm);
      const started = performance.now();
      let completion = { text: '', usage: {} };
      let runnerStatus = 'completed';
      let errorClass = '';
      try {
        completion = await options.complete({
          groupId: group.id,
          armId: arm.id,
          input,
        });
      } catch (error) {
        runnerStatus = 'failed';
        errorClass = String(error?.code || error?.name || 'runner-error').slice(0, 80);
      }
      const latencyMs = Math.max(0, performance.now() - started);
      let answers = new Map();
      let parseStatus = 'parsed';
      try {
        answers = jsonFromModelText(completion.text);
      } catch {
        parseStatus = 'invalid-json';
      }
      const execution = {
        latencyMs,
        usage: completion.usage || {},
        inputCharacters: input.length,
      };
      for (const item of group.cases) {
        if (!cells.has(item.id)) cells.set(item.id, { item, arms: [] });
        cells.get(item.id).arms.push(scoreCase(item, answers.get(item.id), execution, group, arm));
      }
      receipts.push(Object.freeze({
        groupId: group.id,
        armId: arm.id,
        runnerStatus,
        errorClass,
        parseStatus,
        answerCount: answers.size,
        inputCharacters: input.length,
        outputCharacters: String(completion.text || '').length,
        outputDigest: `sha256:${sha256(String(completion.text || ''))}`,
        latencyMs,
        usage: normalizeUsage(completion.usage || {}),
      }));
      options.onProgress?.({ groupId: group.id, armId: arm.id, runnerStatus, parseStatus });
    }
  }
  const packet = {
    schemaVersion: 1,
    recordType: 'context-memory-benchmark',
    suiteId: suite.suiteId,
    sourceRevision: suite.sourceRevision,
    environment: { ...suite.environment },
    comparison: structuredClone(suite.comparison),
    cases: [...cells.values()].map(({ item, arms }) => ({
      id: item.id,
      domain: item.domain,
      ...(item.lane ? { lane: item.lane } : {}),
      arms,
    })),
  };
  const packetIssues = validateContextBenchmarkPacket(packet);
  if (packetIssues.length) throw new Error(`context experiment produced an invalid benchmark: ${packetIssues.join('; ')}`);
  const evaluation = evaluateContextBenchmark(packet);
  const runsComplete = receipts.every((receipt) => (
    receipt.runnerStatus === 'completed' && receipt.parseStatus === 'parsed'
  ));
  const result = Object.freeze({
    schemaVersion: 1,
    command: 'context experiment',
    status: runsComplete ? evaluation.status : 'degraded',
    identity: Object.freeze({
      suiteId: suite.suiteId,
      sourceRevision: suite.sourceRevision,
      environment: Object.freeze({ ...suite.environment }),
      suiteDigest: `sha256:${sha256(JSON.stringify(suite))}`,
    }),
    receipts: Object.freeze(receipts),
    benchmarkPacket: Object.freeze(packet),
    evaluation,
  });
  const privacy = assertNoKnownSecrets(JSON.stringify(result));
  if (privacy.length) throw new Error(`context experiment output contains prohibited private data (${privacy.join(', ')})`);
  return result;
}

export function evaluateContextExperimentDomain(experiment, domain, comparison) {
  const packet = structuredClone(experiment.benchmarkPacket);
  packet.suiteId = `${packet.suiteId}-${domain === 'generic' ? 'generic' : 'game'}`.slice(0, 128);
  packet.cases = packet.cases.filter((item) => item.domain === domain);
  packet.comparison = structuredClone(comparison);
  if (!packet.cases.length) throw new Error(`context experiment has no ${domain} cases`);
  return evaluateContextBenchmark(packet);
}

export { ARM_IDS as CONTEXT_EXPERIMENT_ARMS };
