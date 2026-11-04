import { targetResourcePathFor } from './resource-paths.mjs';
import { shortHash } from './support.mjs';

export function implementationForUnit(unit, targetLocale, sourceLocale, resources) {
  const records = resources.records.filter((record) => record.key === unit.id);
  const sourceRecord = pickSourceRecord(records, unit, sourceLocale);
  const targetRecord = sourceRecord
    ? records.find((record) => record.family === sourceRecord.family && record.locale === targetLocale)
    : records.find((record) => record.locale === targetLocale);
  const suggestedKey = unit.origin === 'source_scan' ? suggestedResourceKey(unit) : unit.id;
  const fallback = unit.origin === 'source_scan'
    ? preferredCatalog(resources.records, targetLocale, unit.namespace)
    : null;
  const targetResourcePath = targetRecord?.sourcePath
    || (sourceRecord && targetResourcePathFor(sourceRecord.sourcePath, sourceRecord.type, sourceLocale, targetLocale))
    || fallback?.sourcePath
    || '';
  return {
    operation: unit.origin === 'source_scan' ? 'extract_source_copy_and_upsert_resource' : 'upsert_resource_value',
    suggestedKey,
    sourceResourcePath: sourceRecord?.sourcePath || '',
    targetResourcePath,
    resourceType: targetRecord?.type || sourceRecord?.type || fallback?.type || '',
    requiresResourceDecision: !targetResourcePath,
  };
}

export function implementationForReference(reference, targetLocale, sourceLocale, resources) {
  const records = resources.records.filter((record) => record.key === reference.key);
  const sourceRecord = records.find((record) => record.locale === sourceLocale);
  const targetRecord = sourceRecord
    ? records.find((record) => record.family === sourceRecord.family && record.locale === targetLocale)
    : null;
  const fallback = preferredCatalog(resources.records, targetLocale, reference.key.split('.').slice(0, -1).join('.'));
  const targetResourcePath = targetRecord?.sourcePath
    || (sourceRecord && targetResourcePathFor(sourceRecord.sourcePath, sourceRecord.type, sourceLocale, targetLocale))
    || fallback?.sourcePath
    || '';
  return {
    operation: 'define_source_and_target_resource',
    suggestedKey: reference.key,
    sourceResourcePath: sourceRecord?.sourcePath || '',
    targetResourcePath,
    resourceType: targetRecord?.type || sourceRecord?.type || fallback?.type || '',
    requiresResourceDecision: !targetResourcePath,
  };
}

function pickSourceRecord(records, unit, sourceLocale) {
  return records.find((record) => record.locale === sourceLocale && record.sourcePath === unit.sourcePath)
    || records.find((record) => record.locale === sourceLocale)
    || records[0]
    || null;
}

function preferredCatalog(records, locale, namespace) {
  return records
    .filter((record) => record.locale === locale)
    .map((record) => ({ record, score: catalogScore(record, namespace) }))
    .sort((left, right) => right.score - left.score || left.record.sourcePath.localeCompare(right.record.sourcePath))[0]?.record
    || null;
}

function catalogScore(record, namespace) {
  const parts = String(namespace || '').split('.').filter(Boolean);
  return parts.reduce((score, part) => score + (record.sourcePath.toLowerCase().includes(part.toLowerCase()) ? 1 : 0), 0);
}

function suggestedResourceKey(unit) {
  const namespace = String(unit.namespace || 'root')
    .replace(/[^A-Za-z0-9_.-]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    || 'root';
  return `${namespace}.message.${shortHash(`${unit.surfaceId}\0${unit.semanticPath}\0${unit.text}`).slice(0, 8)}`;
}
