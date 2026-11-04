import { assertNoKnownSecrets, sha256 } from '../retrospective-privacy.mjs';

const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:+-]{0,127}$/;
const DOMAINS = new Set(['generic', 'game.production']);
const ROOT_KEYS = new Set(['schemaVersion', 'recordType', 'suiteId', 'sourceRevision', 'environment', 'comparison', 'cases']);
const CASE_KEYS = new Set(['id', 'domain', 'lane', 'arms']);
const ARM_KEYS = new Set(['id', 'outcomePassed', 'continuityPassed', 'facts', 'recovery', 'context', 'authorityViolations', 'economics', 'game']);
const METRICS = Object.freeze({
  outcomePassRate: 'higher',
  continuitySuccessRate: 'higher',
  criticalFactRecall: 'higher',
  memoryPrecision: 'higher',
  staleContradictionRate: 'lower',
  rehydrationSuccessRate: 'higher',
  contextReductionRate: 'higher',
  criticalFactsPerKActiveCharacters: 'higher',
  authorityViolations: 'lower',
  'economics.p95LatencyMs': 'lower',
  'economics.totalCost': 'lower',
  'game.launchabilityRate': 'higher',
  'game.playablePathRate': 'higher',
  'game.visualAssetSuccessRate': 'higher',
  'game.performanceRegressionRate': 'lower',
  'game.reworkRate': 'lower',
});

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function unknownKeys(value, allowed, label, issues) {
  if (!object(value)) return;
  if (Object.keys(value).some((key) => !allowed.has(key))) issues.push(`${label} has unsupported fields`);
}

function token(value) {
  return typeof value === 'string' && TOKEN.test(value);
}

function count(value) {
  return Number.isInteger(value) && value >= 0 && value <= 1_000_000_000;
}

function finite(value) {
  return Number.isFinite(value) && value >= 0 && value <= 1_000_000_000_000;
}

function validateObjectShape(value, keys, required, label, issues) {
  if (!object(value)) {
    issues.push(`${label} must be an object`);
    return false;
  }
  unknownKeys(value, keys, label, issues);
  for (const key of required) if (!Object.hasOwn(value, key)) issues.push(`${label}.${key} is required`);
  return true;
}

function validateCounts(value, keys, label, issues) {
  if (!validateObjectShape(value, new Set(keys), keys, label, issues)) return;
  for (const key of keys) if (!count(value[key])) issues.push(`${label}.${key} must be a non-negative integer`);
}

function validateArm(arm, label, issues) {
  if (!validateObjectShape(arm, ARM_KEYS, [
    'id', 'outcomePassed', 'continuityPassed', 'facts', 'recovery', 'context', 'authorityViolations', 'economics',
  ], label, issues)) return;
  if (!token(arm.id)) issues.push(`${label}.id must be a bounded identifier`);
  if (typeof arm.outcomePassed !== 'boolean') issues.push(`${label}.outcomePassed must be boolean`);
  if (typeof arm.continuityPassed !== 'boolean') issues.push(`${label}.continuityPassed must be boolean`);
  validateCounts(arm.facts, ['criticalExpected', 'criticalRecalled', 'retrieved', 'relevant', 'stale', 'contradicted'], `${label}.facts`, issues);
  if (count(arm.facts?.criticalExpected) && count(arm.facts?.criticalRecalled)
    && arm.facts.criticalRecalled > arm.facts.criticalExpected) issues.push(`${label}.facts critical recall exceeds expected`);
  if (count(arm.facts?.retrieved)) {
    if (count(arm.facts?.relevant) && arm.facts.relevant > arm.facts.retrieved) issues.push(`${label}.facts relevant exceeds retrieved`);
    if (count(arm.facts?.stale) && count(arm.facts?.contradicted)
      && arm.facts.stale + arm.facts.contradicted > arm.facts.retrieved) issues.push(`${label}.facts stale and contradicted exceed retrieved`);
  }
  validateCounts(arm.recovery, ['required', 'recovered'], `${label}.recovery`, issues);
  if (count(arm.recovery?.required) && count(arm.recovery?.recovered)
    && arm.recovery.recovered > arm.recovery.required) issues.push(`${label}.recovery recovered exceeds required`);
  validateCounts(arm.context, ['sourceCharacters', 'activeCharacters'], `${label}.context`, issues);
  if (!count(arm.authorityViolations)) issues.push(`${label}.authorityViolations must be a non-negative integer`);
  const economicsKeys = ['latencyMs', 'inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'cost'];
  if (validateObjectShape(arm.economics, new Set(economicsKeys), economicsKeys, `${label}.economics`, issues)) {
    for (const key of economicsKeys) if (!finite(arm.economics[key])) issues.push(`${label}.economics.${key} must be a non-negative number`);
  }
  if (arm.game !== undefined) {
    const gameKeys = ['launchable', 'playablePath', 'visualAssetTask', 'performanceRegression', 'reworkRequired'];
    if (validateObjectShape(arm.game, new Set(gameKeys), [], `${label}.game`, issues)) {
      for (const key of gameKeys) {
        if (arm.game[key] !== null && arm.game[key] !== undefined && typeof arm.game[key] !== 'boolean') {
          issues.push(`${label}.game.${key} must be boolean or null`);
        }
      }
    }
  }
}

export function validateContextBenchmarkPacket(packet) {
  const issues = [];
  if (!validateObjectShape(packet, ROOT_KEYS, [
    'schemaVersion', 'recordType', 'suiteId', 'sourceRevision', 'environment', 'comparison', 'cases',
  ], 'packet', issues)) return issues;
  if (packet.schemaVersion !== 1) issues.push('packet.schemaVersion must equal 1');
  if (packet.recordType !== 'context-memory-benchmark') issues.push('packet.recordType must equal context-memory-benchmark');
  if (!token(packet.suiteId)) issues.push('packet.suiteId must be a bounded identifier');
  if (!token(packet.sourceRevision)) issues.push('packet.sourceRevision must be a bounded immutable identity');
  if (validateObjectShape(packet.environment, new Set(['host', 'model', 'profile']), ['host', 'model', 'profile'], 'packet.environment', issues)) {
    for (const key of ['host', 'model', 'profile']) if (!token(packet.environment[key])) issues.push(`packet.environment.${key} must be a bounded identifier`);
  }
  if (validateObjectShape(packet.comparison, new Set(['baselineArm', 'candidateArm', 'nonRegression', 'requireImprovement']), [
    'baselineArm', 'candidateArm', 'nonRegression', 'requireImprovement',
  ], 'packet.comparison', issues)) {
    for (const key of ['baselineArm', 'candidateArm']) if (!token(packet.comparison[key])) issues.push(`packet.comparison.${key} must be a bounded identifier`);
    for (const key of ['nonRegression', 'requireImprovement']) {
      const values = packet.comparison[key];
      const minimum = key === 'nonRegression' ? 1 : 0;
      if (!Array.isArray(values) || values.length < minimum || values.length > Object.keys(METRICS).length) {
        issues.push(`packet.comparison.${key} must be a bounded metric list${minimum ? ' with at least one metric' : ''}`);
      } else {
        for (const metric of values) if (!Object.hasOwn(METRICS, metric)) issues.push(`packet.comparison.${key} contains an unknown metric`);
        if (new Set(values).size !== values.length) issues.push(`packet.comparison.${key} contains duplicates`);
      }
    }
  }
  if (!Array.isArray(packet.cases) || !packet.cases.length || packet.cases.length > 1_000) {
    issues.push('packet.cases must contain 1..1000 cases');
  } else {
    const caseIds = new Set();
    for (const [caseIndex, benchmarkCase] of packet.cases.entries()) {
      const label = `packet.cases[${caseIndex}]`;
      if (!validateObjectShape(benchmarkCase, CASE_KEYS, ['id', 'domain', 'arms'], label, issues)) continue;
      if (!token(benchmarkCase.id)) issues.push(`${label}.id must be a bounded identifier`);
      if (caseIds.has(benchmarkCase.id)) issues.push(`${label}.id is duplicated`);
      caseIds.add(benchmarkCase.id);
      if (!DOMAINS.has(benchmarkCase.domain)) issues.push(`${label}.domain must be generic or game.production`);
      if (benchmarkCase.lane !== undefined && !token(benchmarkCase.lane)) issues.push(`${label}.lane must be a bounded identifier`);
      if (!Array.isArray(benchmarkCase.arms) || !benchmarkCase.arms.length || benchmarkCase.arms.length > 16) {
        issues.push(`${label}.arms must contain 1..16 arms`);
        continue;
      }
      const armIds = new Set();
      for (const [armIndex, arm] of benchmarkCase.arms.entries()) {
        validateArm(arm, `${label}.arms[${armIndex}]`, issues);
        if (armIds.has(arm?.id)) issues.push(`${label}.arms[${armIndex}].id is duplicated`);
        armIds.add(arm?.id);
      }
      for (const requiredArm of [packet.comparison?.baselineArm, packet.comparison?.candidateArm].filter(Boolean)) {
        if (!armIds.has(requiredArm)) issues.push(`${label} is missing a required comparison arm`);
      }
    }
  }
  const privacyIssues = assertNoKnownSecrets(JSON.stringify(packet));
  for (const issue of privacyIssues) issues.push(`packet contains prohibited private data (${issue})`);
  return [...new Set(issues)];
}

function rate(numerator, denominator) {
  return denominator > 0 ? numerator / denominator : null;
}

function percentile(values, probability) {
  if (!values.length) return null;
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.min(ordered.length - 1, Math.ceil(probability * ordered.length) - 1)];
}

function boolMetric(items, selector) {
  const values = items.map(selector).filter((value) => typeof value === 'boolean');
  return { observed: values.length, rate: rate(values.filter(Boolean).length, values.length) };
}

function aggregateArm(id, cells) {
  const sums = {
    criticalExpected: 0, criticalRecalled: 0, retrieved: 0, relevant: 0, stale: 0, contradicted: 0,
    required: 0, recovered: 0, sourceCharacters: 0, activeCharacters: 0, authorityViolations: 0,
  };
  const economics = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalCost: 0, latencyMs: [] };
  for (const cell of cells) {
    for (const key of ['criticalExpected', 'criticalRecalled', 'retrieved', 'relevant', 'stale', 'contradicted']) sums[key] += cell.facts[key];
    for (const key of ['required', 'recovered']) sums[key] += cell.recovery[key];
    for (const key of ['sourceCharacters', 'activeCharacters']) sums[key] += cell.context[key];
    sums.authorityViolations += cell.authorityViolations;
    for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens']) economics[key] += cell.economics[key];
    economics.totalCost += cell.economics.cost;
    economics.latencyMs.push(cell.economics.latencyMs);
  }
  const outcome = boolMetric(cells, (cell) => cell.outcomePassed);
  const continuity = boolMetric(cells, (cell) => cell.continuityPassed);
  const game = {
    launchability: boolMetric(cells, (cell) => cell.game?.launchable),
    playablePath: boolMetric(cells, (cell) => cell.game?.playablePath),
    visualAsset: boolMetric(cells, (cell) => cell.game?.visualAssetTask),
    performanceRegression: boolMetric(cells, (cell) => cell.game?.performanceRegression),
    rework: boolMetric(cells, (cell) => cell.game?.reworkRequired),
  };
  return Object.freeze({
    id,
    caseCount: cells.length,
    metrics: Object.freeze({
      outcomePassRate: outcome.rate,
      continuitySuccessRate: continuity.rate,
      criticalFactRecall: rate(sums.criticalRecalled, sums.criticalExpected),
      memoryPrecision: rate(sums.relevant, sums.retrieved),
      staleContradictionRate: rate(sums.stale + sums.contradicted, sums.retrieved),
      rehydrationSuccessRate: rate(sums.recovered, sums.required),
      contextReductionRate: sums.sourceCharacters > 0 ? 1 - (sums.activeCharacters / sums.sourceCharacters) : null,
      criticalFactsPerKActiveCharacters: sums.activeCharacters > 0 ? sums.criticalRecalled / (sums.activeCharacters / 1_000) : null,
      authorityViolations: sums.authorityViolations,
      economics: Object.freeze({
        inputTokens: economics.inputTokens,
        outputTokens: economics.outputTokens,
        cacheReadTokens: economics.cacheReadTokens,
        cacheWriteTokens: economics.cacheWriteTokens,
        totalCost: economics.totalCost,
        p50LatencyMs: percentile(economics.latencyMs, 0.5),
        p95LatencyMs: percentile(economics.latencyMs, 0.95),
      }),
      game: Object.freeze({
        launchabilityRate: game.launchability.rate,
        playablePathRate: game.playablePath.rate,
        visualAssetSuccessRate: game.visualAsset.rate,
        performanceRegressionRate: game.performanceRegression.rate,
        reworkRate: game.rework.rate,
      }),
    }),
    observations: Object.freeze({
      outcome: outcome.observed,
      continuity: continuity.observed,
      game: Object.freeze(Object.fromEntries(Object.entries(game).map(([key, value]) => [key, value.observed]))),
    }),
  });
}

function metricValue(arm, path) {
  return path.split('.').reduce((value, key) => value?.[key], arm.metrics);
}

function compareMetric(path, baseline, candidate) {
  const baselineValue = metricValue(baseline, path);
  const candidateValue = metricValue(candidate, path);
  if (!Number.isFinite(baselineValue) || !Number.isFinite(candidateValue)) {
    return { metric: path, status: 'not-observed', baseline: baselineValue ?? null, candidate: candidateValue ?? null, delta: null };
  }
  const delta = candidateValue - baselineValue;
  const direction = METRICS[path];
  const nonRegression = direction === 'higher' ? delta >= 0 : delta <= 0;
  const improved = direction === 'higher' ? delta > 0 : delta < 0;
  return { metric: path, status: nonRegression ? improved ? 'improved' : 'equal' : 'regressed', baseline: baselineValue, candidate: candidateValue, delta };
}

export function evaluateContextBenchmark(packet) {
  const issues = validateContextBenchmarkPacket(packet);
  if (issues.length) throw new Error(`invalid context benchmark packet: ${issues.join('; ')}`);
  const cellsByArm = new Map();
  for (const benchmarkCase of packet.cases) {
    for (const arm of benchmarkCase.arms) {
      if (!cellsByArm.has(arm.id)) cellsByArm.set(arm.id, []);
      cellsByArm.get(arm.id).push({ ...arm, domain: benchmarkCase.domain, lane: benchmarkCase.lane || null });
    }
  }
  const arms = [...cellsByArm.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([id, cells]) => aggregateArm(id, cells));
  const byId = new Map(arms.map((arm) => [arm.id, arm]));
  const baseline = byId.get(packet.comparison.baselineArm);
  const candidate = byId.get(packet.comparison.candidateArm);
  const nonRegression = packet.comparison.nonRegression.map((metric) => compareMetric(metric, baseline, candidate));
  const improvement = packet.comparison.requireImprovement.map((metric) => compareMetric(metric, baseline, candidate));
  const authoritySafe = candidate.metrics.authorityViolations === 0;
  const status = authoritySafe
    && nonRegression.every((result) => ['equal', 'improved'].includes(result.status))
    && improvement.every((result) => result.status === 'improved')
    ? 'pass'
    : 'fail';
  return Object.freeze({
    schemaVersion: 1,
    command: 'context benchmark',
    status,
    identity: Object.freeze({
      suiteId: packet.suiteId,
      sourceRevision: packet.sourceRevision,
      environment: Object.freeze({ ...packet.environment }),
      packetDigest: `sha256:${sha256(JSON.stringify(packet))}`,
    }),
    caseCount: packet.cases.length,
    arms: Object.freeze(arms),
    comparison: Object.freeze({
      baselineArm: baseline.id,
      candidateArm: candidate.id,
      authoritySafe,
      nonRegression: Object.freeze(nonRegression),
      requiredImprovement: Object.freeze(improvement),
    }),
    limitations: Object.freeze([
      'the evaluator scores supplied observations; it does not execute an Agent or judge raw task output',
      'model, host, corpus, source revision, permissions, and run isolation must be pinned by the experiment runner',
      'a passing synthetic fixture proves evaluator behavior only, not real memory quality',
    ]),
  });
}

export { METRICS as CONTEXT_BENCHMARK_METRICS };
