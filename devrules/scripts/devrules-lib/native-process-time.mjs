export function nativeProcessStartMs(value) {
  if (typeof value !== 'string' || !value.trim()) return NaN;
  const windows = value.match(/^\/Date\((\d+)(?:[+-]\d{4})?\)\/$/);
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value);
  const posix = /^[A-Za-z]{3} [A-Za-z]{3} \d{1,2} \d{2}:\d{2}:\d{2} \d{4}$/.test(value);
  if (!windows && !iso && !posix) return NaN;
  const result = windows ? Number(windows[1]) : Date.parse(value);
  return Number.isSafeInteger(result) && result > 0 ? result : NaN;
}
