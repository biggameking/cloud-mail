import { shortHash, stableJson } from './support.mjs';

export function diffInventories(current, approved) {
  const currentUnits = current?.units || [];
  const approvedUnits = approved?.units || [];
  const currentMap = new Map(currentUnits.map((unit) => [unit.id, unit]));
  const approvedMap = new Map(approvedUnits.map((unit) => [unit.id, unit]));
  const added = [];
  const changed = [];
  const moved = [];
  const removed = [];
  const placeholderDrift = [];
  for (const unit of currentUnits) {
    const previous = approvedMap.get(unit.id);
    if (!previous) added.push(unit);
    else if (previous.fingerprint !== unit.fingerprint) changed.push({ id: unit.id, previous, current: unit });
    else if (previous.sourcePath !== unit.sourcePath || previous.surfaceId !== unit.surfaceId) moved.push({ id: unit.id, previous, current: unit });
    if (previous && stableJson(previous.placeholders || []) !== stableJson(unit.placeholders || [])) {
      placeholderDrift.push({ id: unit.id, previous: previous.placeholders || [], current: unit.placeholders || [] });
    }
  }
  for (const unit of approvedUnits) if (!currentMap.has(unit.id)) removed.push(unit);
  return {
    baseline: approved ? 'approved_inventory' : 'missing_approved_inventory',
    added,
    changed,
    moved,
    removed,
    placeholderDrift,
    risky: currentUnits.filter((unit) => unit.risk !== 'normal'),
  };
}

export function translationJob(unit, targetLocale, reason, sourceLocale, config, implementation = {}) {
  return {
    jobId: `i18n-${shortHash(`${unit.id}\0${targetLocale}\0${reason}\0${unit.fingerprint}`)}`,
    sourceUnitId: unit.id,
    sourceFingerprint: unit.fingerprint,
    sourceLocale,
    targetLocale,
    reason,
    namespace: unit.namespace,
    surfaceId: unit.surfaceId,
    sourcePath: unit.sourcePath,
    text: unit.text,
    risk: unit.risk,
    placeholders: unit.placeholders,
    richTextTags: unit.richTextTags,
    pluralCategories: unit.pluralCategories,
    links: unit.links,
    operation: implementation.operation || (
      unit.origin === 'source_scan' ? 'extract_source_copy_and_upsert_resource' : 'upsert_resource_value'
    ),
    suggestedKey: implementation.suggestedKey || unit.id,
    sourceResourcePath: implementation.sourceResourcePath || '',
    targetResourcePath: implementation.targetResourcePath || '',
    resourceType: implementation.resourceType || '',
    requiresResourceDecision: implementation.requiresResourceDecision === true,
    requiresSourceImplementation: unit.origin === 'source_scan',
    requiresHumanReview: config.reviewRiskKinds.includes(unit.risk),
  };
}

export function summarizeDiff(diff) {
  return {
    added: diff.added.length,
    changed: diff.changed.length,
    moved: diff.moved.length,
    removed: diff.removed.length,
    placeholderDrift: diff.placeholderDrift.length,
    riskyCurrentUnits: diff.risky.length,
  };
}

export function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}
