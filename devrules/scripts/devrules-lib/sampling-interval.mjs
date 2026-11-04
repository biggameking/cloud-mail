// Node timers above this range are reduced to 1ms, invalidating sustained sampling.
export const MAX_SAMPLING_INTERVAL_MS = 2 ** 31 - 1;

export function validateSamplingIntervalMs(value, { minimum = 0, label = 'sampleIntervalMs' } = {}) {
  if (!Number.isFinite(value) || value < minimum || value > MAX_SAMPLING_INTERVAL_MS) {
    throw new Error(`${label} must be >= ${minimum} and <= ${MAX_SAMPLING_INTERVAL_MS} milliseconds`);
  }
  return value;
}
