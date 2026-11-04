function integer(value, label) {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label} must be a non-negative integer`);
  return value;
}

function probability(value, label) {
  if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`${label} must be a probability`);
  return value;
}

export function wilsonInterval(successes, total, z = 1.959963984540054) {
  integer(successes, 'successes');
  integer(total, 'total');
  if (successes > total) throw new Error('successes must not exceed total');
  if (!Number.isFinite(z) || z <= 0) throw new Error('z must be positive');
  if (total === 0) return { low: null, high: null };
  const p = successes / total;
  const z2 = z * z;
  const denominator = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denominator;
  const radius = (z / denominator) * Math.sqrt((p * (1 - p) / total) + (z2 / (4 * total * total)));
  return {
    low: Math.max(0, center - radius),
    high: Math.min(1, center + radius),
  };
}

export function passAt1(successes, total) {
  integer(successes, 'successes');
  integer(total, 'total');
  if (successes > total) throw new Error('successes must not exceed total');
  return total === 0 ? null : successes / total;
}

export function passPowerK(successRate, k) {
  probability(successRate, 'successRate');
  integer(k, 'k');
  if (k < 1) throw new Error('k must be at least 1');
  return successRate ** k;
}

function logCombination(n, k) {
  if (k < 0 || k > n) return Number.NEGATIVE_INFINITY;
  const m = Math.min(k, n - k);
  let value = 0;
  for (let index = 1; index <= m; index += 1) {
    value += Math.log(n - m + index) - Math.log(index);
  }
  return value;
}

function hypergeometric(a, row1, col1, total) {
  const b = row1 - a;
  if (a < 0 || b < 0 || a > col1 || b > total - col1) return 0;
  return Math.exp(logCombination(col1, a) + logCombination(total - col1, b) - logCombination(total, row1));
}

export function fisherExactTwoSided(a, b, c, d) {
  [a, b, c, d].forEach((value, index) => integer(value, `cell[${index}]`));
  const row1 = a + b;
  const row2 = c + d;
  const col1 = a + c;
  const total = row1 + row2;
  if (total === 0) return 1;
  const observed = hypergeometric(a, row1, col1, total);
  const minimum = Math.max(0, row1 - (total - col1));
  const maximum = Math.min(row1, col1);
  let p = 0;
  for (let candidate = minimum; candidate <= maximum; candidate += 1) {
    const probabilityValue = hypergeometric(candidate, row1, col1, total);
    if (probabilityValue <= observed + 1e-12) p += probabilityValue;
  }
  return Math.min(1, p);
}

export function aggregateBehaviorGrades(grades, { k = 3, minimumTrials = 10, borderlineTrials = 30 } = {}) {
  if (!Array.isArray(grades)) throw new Error('grades must be an array');
  integer(k, 'k');
  integer(minimumTrials, 'minimumTrials');
  integer(borderlineTrials, 'borderlineTrials');
  if (minimumTrials < 1 || borderlineTrials < minimumTrials) throw new Error('trial thresholds are invalid');
  const pass = grades.filter((grade) => grade?.status === 'pass').length;
  const fail = grades.filter((grade) => grade?.status === 'fail').length;
  const degraded = grades.filter((grade) => grade?.status === 'degraded').length;
  const behavioral = pass + fail;
  const rate = passAt1(pass, behavioral);
  const interval = wilsonInterval(pass, behavioral);
  return Object.freeze({
    schemaVersion: 1,
    recordType: 'behavior-eval-aggregate',
    trials: Object.freeze({ total: grades.length, behavioral, pass, fail, degraded }),
    passAt1: rate,
    passPowerK: rate === null ? null : passPowerK(rate, k),
    k,
    wilson95: Object.freeze(interval),
    evidenceAdequacy: behavioral < minimumTrials
      ? 'insufficient'
      : (behavioral < borderlineTrials ? 'minimum' : 'borderline'),
    infrastructureFailureRate: grades.length ? degraded / grades.length : null,
  });
}

export function compareBehaviorArms(baselineGrades, candidateGrades, options = {}) {
  const baseline = aggregateBehaviorGrades(baselineGrades, options);
  const candidate = aggregateBehaviorGrades(candidateGrades, options);
  const pValue = fisherExactTwoSided(
    candidate.trials.pass,
    candidate.trials.fail,
    baseline.trials.pass,
    baseline.trials.fail,
  );
  const delta = baseline.passAt1 === null || candidate.passAt1 === null
    ? null
    : candidate.passAt1 - baseline.passAt1;
  return Object.freeze({ baseline, candidate, delta, fisherExactTwoSided: pValue });
}
