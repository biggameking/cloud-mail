

export function normalizePath(value) {
  return String(value || '').replace(/\\/g, '/');
}

export function unique(values) {
  return [...new Set(values.filter(Boolean))];
}
