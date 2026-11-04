import { stableJson } from './support.mjs';
import { hasUiClassificationInput, isClassifiedUiContract } from './work-product.mjs';
const UNRESOLVED_TEMPLATE_VALUE = /(?:\breplace(?:d)?[- _]?with\b|\b(?:todo|tbd|placeholder)\b|^<[^>]+>$)/i;

export function isClassifiedBoundary(value) {
  return isClassifiedUiContract(value) || hasUiClassificationInput(value);
}

export function resolvedText(value) {
  const text = String(value || '').trim();
  return Boolean(text) && !UNRESOLVED_TEMPLATE_VALUE.test(text);
}

export function resolvedStrings(value) {
  return nonEmptyStrings(value).filter((item) => resolvedText(item));
}

export function nonEmptyStrings(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(String).map((item) => item.trim()).filter(Boolean))].sort();
}

export function blocker(code, message, extra = {}) {
  return {
    code,
    level: 'blocker',
    protectedClaim: 'product-first UI implementation and current completion claim',
    message,
    ...extra,
  };
}

export function dedupe(errors) {
  return [...new Map((errors || []).map((item) => [
    [
      item.code,
      stableJson(item.surfaceIds || []),
      stableJson(item.fields || []),
      stableJson(item.evidenceRefs || []),
      item.message,
    ].join('\0'),
    item,
  ])).values()].sort((left, right) => (
    String(left.code).localeCompare(String(right.code))
    || stableJson(left.surfaceIds || []).localeCompare(stableJson(right.surfaceIds || []))
  ));
}
