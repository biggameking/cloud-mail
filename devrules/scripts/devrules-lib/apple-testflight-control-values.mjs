import { createHash } from 'node:crypto';

export const DISTRIBUTION_STATUSES = new Set([
  'not-uploaded', 'processing', 'internal-testing', 'external-testing', 'expired', 'unknown',
]);
export const QA_STATUSES = new Set(['pending', 'passed', 'failed', 'blocked', 'not-run']);
export const TEST_STATUSES = new Set(['pending', 'passed', 'failed', 'blocked', 'not-applicable']);
export const DEFECT_STATUSES = new Set(['open', 'resolved', 'accepted']);
export const SEVERITIES = new Set(['S0', 'S1', 'S2', 'S3']);

export function canonicalJson(value) {
  return `${JSON.stringify(canonicalize(value), null, 2)}\n`;
}

export function fingerprint(value) {
  return createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex');
}

export function normalizeChanges(changes) {
  if (!Array.isArray(changes)) throw new Error('changes must be an array');
  return changes.map((change, index) => ({
    id: nonEmpty(change.id ?? `CHANGE-${index + 1}`, `changes[${index}].id`),
    category: nonEmpty(change.category ?? '其他', `changes[${index}].category`),
    summary: nonEmpty(change.summary, `changes[${index}].summary`),
    userVisible: change.userVisible !== false,
    paths: stringArray(change.paths ?? [], `changes[${index}].paths`),
  }));
}

export function normalizeTests(tests) {
  if (!Array.isArray(tests)) throw new Error('tests must be an array');
  return tests.map((test, index) => {
    const normalized = {
      id: nonEmpty(test.id, `tests[${index}].id`),
      title: nonEmpty(test.title, `tests[${index}].title`),
      priority: nonEmpty(test.priority ?? 'P1', `tests[${index}].priority`),
      steps: stringArray(test.steps ?? [], `tests[${index}].steps`),
      expected: nonEmpty(test.expected, `tests[${index}].expected`),
      status: test.status ?? 'pending',
      originDefect: optionalString(test.originDefect),
      device: optionalString(test.device),
      os: optionalString(test.os),
      evidence: optionalString(test.evidence),
      notes: optionalString(test.notes),
    };
    assertEnum(normalized.status, TEST_STATUSES, `test ${normalized.id}.status`);
    return normalized;
  });
}

export function normalizeDefects(defects) {
  if (!Array.isArray(defects)) throw new Error('defects must be an array');
  return defects.map((defect, index) => {
    const normalized = {
      id: nonEmpty(defect.id, `defects[${index}].id`),
      title: nonEmpty(defect.title, `defects[${index}].title`),
      severity: defect.severity ?? 'S2',
      status: defect.status ?? 'open',
      expected: optionalString(defect.expected),
      actual: optionalString(defect.actual),
      regressionRequired: defect.regressionRequired !== false,
      resolvedInBuild: defect.resolvedInBuild ?? null,
    };
    assertEnum(normalized.severity, SEVERITIES, `defect ${normalized.id}.severity`);
    assertEnum(normalized.status, DEFECT_STATUSES, `defect ${normalized.id}.status`);
    return normalized;
  });
}

export function defaultBaselineTests() {
  return [
    ...defaultSmokeTests(),
    {
      id: 'BASE-UPGRADE',
      title: '原位升级与本地数据连续性',
      priority: 'P0',
      steps: ['从上一已安装 Build 直接升级', '核对本地数据、账号状态和关键偏好'],
      expected: '升级后数据、账号状态和关键偏好不丢失。',
    },
  ];
}

export function defaultSmokeTests() {
  return [{
    id: 'SMOKE-LAUNCH',
    title: '安装、启动与核心导航冒烟',
    priority: 'P0',
    steps: ['从 TestFlight 安装或升级', '冷启动', '进入核心功能'],
    expected: '应用可启动、无崩溃，核心功能可进入。',
  }];
}

export function carryForwardTests(state, previous) {
  const tests = previous.qa.tests
    .filter((test) => ['failed', 'blocked'].includes(test.status))
    .map((test) => ({
      ...test,
      id: `RETRY-${previous.buildNumber}-${test.id}`,
      title: `回归：${test.title}`,
      status: 'pending',
      device: null,
      os: null,
      evidence: null,
      notes: null,
    }));
  for (const defect of state.builds.flatMap((build) => build.defects ?? [])) {
    if (defect.status === 'open' && defect.regressionRequired) {
      tests.push({
        id: `REG-${defect.id}`,
        title: `缺陷回归：${defect.title}`,
        priority: ['S0', 'S1'].includes(defect.severity) ? 'P0' : 'P1',
        steps: ['复现原问题', '执行修复路径', '检查相邻功能'],
        expected: defect.expected ?? '原问题不再出现，相关路径保持正常。',
        originDefect: defect.id,
      });
    }
  }
  return tests;
}

export function deriveChanges(evidence) {
  return (evidence.commits ?? []).map((commit, index) => ({
    id: `GIT-${index + 1}`,
    category: '待人工归类',
    summary: commit.summary,
    userVisible: true,
    paths: [],
  }));
}

export function deduplicateTests(tests) {
  const seen = new Set();
  return normalizeTests(tests).filter((test) => {
    if (seen.has(test.id)) return false;
    seen.add(test.id);
    return true;
  });
}

export function deriveQaStatus(tests) {
  if (tests.some((test) => test.status === 'failed')) return 'failed';
  if (tests.some((test) => test.status === 'blocked')) return 'blocked';
  if (tests.length && tests.every((test) => ['passed', 'not-applicable'].includes(test.status))) return 'passed';
  return 'pending';
}

export function requireObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value;
}

export function nonEmpty(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must be a non-empty string`);
  return value.trim();
}

export function optionalString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function positiveInteger(value, label) {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) throw new Error(`${label} must be a positive integer`);
  return number;
}

export function stringArray(value, label, required = false) {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  const result = value.map((item, index) => nonEmpty(item, `${label}[${index}]`));
  if (required && result.length === 0) throw new Error(`${label} must contain at least one item`);
  return result;
}

export function assertEnum(value, allowed, label) {
  if (!allowed.has(value)) throw new Error(`${label} must be one of: ${[...allowed].join(', ')}`);
}

export function validateSha256(value, label, optional) {
  if (optional && (value === undefined || value === null || value === '')) return;
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value)) throw new Error(`${label} must be a SHA-256 digest`);
}

export function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}
