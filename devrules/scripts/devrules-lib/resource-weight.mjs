const GIB = 1024 ** 3;

export const RESOURCE_WEIGHT_STEP = 0.1;
export const RESOURCE_WEIGHT_MIN = 0.1;
export const RESOURCE_WEIGHT_MAX = 4.0;
export const DEFAULT_RESOURCE_WEIGHT = 1.0;

const ACTIVE_BASE_WEIGHTS = Object.freeze({
  xcode: 0.7,
  gradle: 0.65,
  instrumentation: 0.75,
  swift: 0.65,
  rust: 0.65,
  emulator: 0.45,
  simulator: 0.35,
  controller: 0.35,
  android: 0.3,
  unknown: 0.8,
});

const STEADY_BASE_WEIGHTS = Object.freeze({
  emulator: 0.2,
  simulator: 0.15,
  controller: 0.1,
  android: 0.1,
  unknown: 0.2,
});

const FALLBACK_ACTIVE_WEIGHTS = Object.freeze({
  xcode: 1.8,
  gradle: 1.7,
  instrumentation: 1.9,
  swift: 1.6,
  rust: 1.6,
  emulator: 0.8,
  simulator: 0.5,
  controller: 0.5,
  android: 0.5,
  unknown: 1.0,
});

const FALLBACK_STEADY_WEIGHTS = Object.freeze({
  emulator: 0.5,
  simulator: 0.3,
  controller: 0.2,
  android: 0.2,
  unknown: 0.3,
});

const WORKLOAD_ESTIMATES = Object.freeze({
  'xcode-build': 1.8,
  'xcode-test': 1.9,
  'simulator-boot': 1.3,
  'android-build': 1.5,
  'xcode-ui-test': 2.4,
  'xcode-archive': 2.7,
  'android-instrumentation': 2.2,
  'android-emulator-boot': 1.3,
});

function finite(value) {
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

export function normalizeResourceWeight(value, fallback = DEFAULT_RESOURCE_WEIGHT) {
  const candidate = finite(value);
  const fallbackValue = finite(fallback);
  const selected = candidate !== null && candidate > 0
    ? candidate
    : (fallbackValue !== null && fallbackValue > 0 ? fallbackValue : DEFAULT_RESOURCE_WEIGHT);
  const bounded = Math.max(RESOURCE_WEIGHT_MIN, Math.min(RESOURCE_WEIGHT_MAX, selected));
  return Number((Math.round(bounded / RESOURCE_WEIGHT_STEP) * RESOURCE_WEIGHT_STEP).toFixed(1));
}

export function resourceWeightForWorkload(workloadKind, fallback = DEFAULT_RESOURCE_WEIGHT) {
  return normalizeResourceWeight(WORKLOAD_ESTIMATES[workloadKind], fallback);
}

export function observedResourceWeight({
  kind = 'unknown',
  activity = 'unknown',
  rssBytes = 0,
  cpuPercent = 0,
  processCount = 1,
  metricsAvailable = false,
} = {}) {
  if (activity === 'residual') return 0;
  const normalizedKind = Object.hasOwn(ACTIVE_BASE_WEIGHTS, kind) ? kind : 'unknown';
  if (!metricsAvailable) {
    const fallback = activity === 'steady'
      ? FALLBACK_STEADY_WEIGHTS[normalizedKind] ?? FALLBACK_STEADY_WEIGHTS.unknown
      : FALLBACK_ACTIVE_WEIGHTS[normalizedKind] ?? FALLBACK_ACTIVE_WEIGHTS.unknown;
    return normalizeResourceWeight(fallback);
  }

  const rss = Math.max(0, finite(rssBytes) ?? 0);
  const cpu = Math.max(0, finite(cpuPercent) ?? 0);
  const processes = Math.max(1, Math.floor(finite(processCount) ?? 1));
  const memoryUnits = Math.min(3, rss / GIB / 3);
  const cpuUnits = Math.min(1.5, cpu / 100);
  const processUnits = Math.min(0.6, Math.max(0, processes - 1) * 0.1);
  const base = activity === 'steady'
    ? (STEADY_BASE_WEIGHTS[normalizedKind] ?? STEADY_BASE_WEIGHTS.unknown)
    : (ACTIVE_BASE_WEIGHTS[normalizedKind] ?? ACTIVE_BASE_WEIGHTS.unknown);
  const activityFactor = activity === 'steady' ? 0.6 : activity === 'unknown' ? 0.8 : 1;
  const estimate = base
    + (memoryUnits * 0.75 * activityFactor)
    + (cpuUnits * 0.35 * activityFactor)
    + (processUnits * activityFactor);
  return normalizeResourceWeight(estimate, FALLBACK_ACTIVE_WEIGHTS[normalizedKind]);
}

export function sumResourceWeights(values) {
  const total = (Array.isArray(values) ? values : []).reduce((sum, value) => sum + (finite(value) ?? 0), 0);
  return Number(total.toFixed(1));
}

export function resourceWeightMetadata() {
  return {
    step: RESOURCE_WEIGHT_STEP,
    min: RESOURCE_WEIGHT_MIN,
    max: RESOURCE_WEIGHT_MAX,
    memoryUnitBytes: 3 * GIB,
    basis: 'observed-rss-plus-cpu-with-bounded-activity-class-fallback',
  };
}
