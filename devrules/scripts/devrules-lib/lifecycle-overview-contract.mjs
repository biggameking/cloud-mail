export const LIFECYCLE_OVERVIEW_SCHEMA_VERSION = 1;

export const LIFECYCLE_OVERVIEW_STATES = new Set([
  'active',
  'waiting',
  'queued',
  'unknown',
  'indeterminate',
]);

export const LIFECYCLE_OVERVIEW_SOURCE_STATUSES = new Set([
  'available',
  'not-applicable',
  'missing',
  'invalid',
  'ambiguous',
  'unresolved',
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isText(value) {
  return typeof value === 'string';
}

function validSource(value) {
  return isObject(value)
    && isText(value.id)
    && LIFECYCLE_OVERVIEW_SOURCE_STATUSES.has(value.status)
    && isText(value.detail);
}

export function validLifecycleOverview(value) {
  return isObject(value)
    && value.schemaVersion === LIFECYCLE_OVERVIEW_SCHEMA_VERSION
    && value.command === 'lifecycle overview'
    && ['report', 'partial', 'indeterminate', 'fail'].includes(value.status)
    && isText(value.repo)
    && isText(value.generatedAt)
    && isObject(value.currentBrief)
    && LIFECYCLE_OVERVIEW_STATES.has(value.currentBrief.state)
    && isObject(value.currentBrief.phase)
    && Array.isArray(value.currentBrief.phase.candidates)
    && isObject(value.currentBrief.outcome)
    && isObject(value.currentBrief.responsible)
    && isObject(value.currentBrief.work)
    && Array.isArray(value.currentBrief.waiting)
    && Array.isArray(value.currentBrief.evidence)
    && Array.isArray(value.currentBrief.nextActions)
    && isObject(value.currentBrief.completionBoundary)
    && Array.isArray(value.flowSignals)
    && isObject(value.dataQuality)
    && Array.isArray(value.dataQuality.sources)
    && value.dataQuality.sources.every(validSource)
    && Array.isArray(value.dataQuality.conflicts);
}
