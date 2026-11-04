import { stableJson } from './support.mjs';

export function validateSnapshot(snapshot, config) {
  const errors = [...snapshot.resources.issues, ...snapshot.source.issues];
  const warnings = [];
  if (!config.sourceLocale) errors.push({ code: 'missing_source_locale', message: 'Configure i18n.sourceLocale.' });
  if (config.requiredLocales.filter((locale) => locale !== config.sourceLocale).length === 0) {
    errors.push({ code: 'missing_target_locale', message: 'At least one target locale is required for multilingual support.' });
  }
  if (snapshot.resources.files.length === 0) {
    errors.push({ code: 'missing_locale_resources', message: 'No supported locale resource files were found.' });
  }
  for (const file of snapshot.resources.files) {
    if (file.keyCount <= config.maxKeysPerResourceFile) continue;
    const finding = {
      code: 'resource_catalog_capacity_exceeded',
      path: file.path,
      keys: file.keyCount,
      limit: config.maxKeysPerResourceFile,
      message: 'Split the catalog by product surface or feature namespace, or explicitly raise the reviewed capacity.',
    };
    (config.strict ? errors : warnings).push(finding);
  }
  for (const [groupKey, records] of snapshot.resources.groups) {
    validateResourceGroup(groupKey, records, config, errors, warnings);
  }

  const keys = new Set(snapshot.resources.records.map((record) => record.key));
  for (const reference of snapshot.source.keyReferences) {
    if (!keys.has(reference.key)) {
      errors.push({
        code: 'referenced_key_missing_from_resources',
        key: reference.key,
        path: reference.sourcePath,
        line: reference.line,
        message: `Localization key ${reference.key} is referenced but absent from scanned resources.`,
      });
    }
  }
  for (const unit of snapshot.source.units) {
    errors.push({
      code: 'hardcoded_user_facing_copy',
      id: unit.id,
      path: unit.sourcePath,
      line: unit.line,
      surfaceId: unit.surfaceId,
      message: 'User-facing copy remains outside the localization resource boundary.',
    });
  }
  for (const unit of snapshot.inventory.units) {
    if (unit.conflictingFingerprints?.length) {
      errors.push({
        code: 'conflicting_unit_identity',
        id: unit.id,
        fingerprints: unit.conflictingFingerprints,
        message: `Source-unit id ${unit.id} resolves to conflicting content.`,
      });
    }
  }
  const summary = {
    errors: errors.length,
    warnings: warnings.length,
    resourceGroups: snapshot.resources.groups.size,
    resourceFiles: snapshot.resources.files.length,
    sourceKeyReferences: snapshot.source.keyReferences.length,
    hardcodedUnits: snapshot.source.units.length,
    resourceModules: snapshot.inventory.modules.length,
    resourceFilesOverCapacity: snapshot.inventory.resourceCapacity.filesOverCapacity,
  };
  return { errors: sortFindings(errors), warnings: sortFindings(warnings), summary };
}

function validateResourceGroup(groupKey, records, config, errors, warnings) {
  const byLocale = groupBy(records, (record) => record.locale);
  for (const [locale, duplicates] of byLocale) {
    if (duplicates.length > 1) {
      errors.push({
        code: 'duplicate_locale_key',
        key: groupKey,
        locale,
        paths: duplicates.map((item) => item.sourcePath),
      });
    }
  }
  const source = (byLocale.get(config.sourceLocale) || [])[0];
  if (!source || !source.value.trim()) {
    errors.push({ code: 'missing_source_locale_value', key: groupKey, locale: config.sourceLocale });
    return;
  }
  for (const locale of config.requiredLocales) {
    const target = (byLocale.get(locale) || [])[0];
    if (!target || !target.value.trim()) {
      errors.push({ code: 'missing_locale_value', key: groupKey, locale });
      continue;
    }
    comparePlaceholderContract(groupKey, locale, source, target, errors);
    compareContract(groupKey, locale, 'rich_text_tags', source.richTextTags, target.richTextTags, errors);
    comparePluralContract(groupKey, locale, source.pluralCategories, target.pluralCategories, errors);
    compareContract(groupKey, locale, 'links', source.links, target.links, errors);
    if (source.itemCount !== target.itemCount) {
      errors.push({
        code: 'item_count_drift',
        key: groupKey,
        locale,
        source: source.itemCount,
        target: target.itemCount,
      });
    }
    if (locale !== config.sourceLocale && target.value === source.value && source.value.length > 3) {
      warnings.push({ code: 'possibly_untranslated_value', key: groupKey, locale, path: target.sourcePath });
      continue;
    }
    if (locale !== config.sourceLocale) {
      const untranslatedSegment = findPossiblyUntranslatedSegment(source.value, target.value);
      if (untranslatedSegment) {
        warnings.push({
          code: 'possibly_partially_untranslated_value',
          key: groupKey,
          locale,
          path: target.sourcePath,
          segment: untranslatedSegment.segment,
          segmentIndex: untranslatedSegment.index,
          message: 'A descriptor segment after a visual separator still matches the source locale exactly.',
        });
      }
    }
  }
}

function findPossiblyUntranslatedSegment(sourceValue, targetValue) {
  const separator = /\s*[•·]\s*/u;
  const sourceSegments = sourceValue.split(separator).map((segment) => segment.trim());
  const targetSegments = targetValue.split(separator).map((segment) => segment.trim());
  if (sourceSegments.length < 2 || sourceSegments.length !== targetSegments.length) return null;
  if (!sourceSegments.some((segment, index) => segment !== targetSegments[index])) return null;
  for (let index = 1; index < sourceSegments.length; index += 1) {
    const segment = sourceSegments[index];
    if (segment.length <= 3 || !/[A-Za-z]/u.test(segment)) continue;
    if (segment === targetSegments[index]) return { segment, index };
  }
  return null;
}

function comparePlaceholderContract(key, locale, source, target, errors) {
  const sourcePlaceholders = source.pluralCategories.length
    ? [...new Set(source.placeholders)]
    : source.placeholders;
  const targetPlaceholders = target.pluralCategories.length
    ? [...new Set(target.placeholders)]
    : target.placeholders;
  compareContract(key, locale, 'placeholders', sourcePlaceholders, targetPlaceholders, errors);
}

function comparePluralContract(key, locale, source, target, errors) {
  if (!(source || []).length) {
    if ((target || []).length) {
      errors.push({ code: 'plural_categories_drift', key, locale, source: [], target });
    }
    return;
  }
  let required = ['other'];
  try {
    required = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
  } catch {
    required = [...new Set(['other', ...(source || [])])];
  }
  const missing = required.filter((category) => !(target || []).includes(category));
  if (!missing.length) return;
  errors.push({
    code: 'plural_categories_drift',
    key,
    locale,
    source: source || [],
    target: target || [],
    required,
    missing,
    message: `plural categories are incomplete for ${key} (${locale}).`,
  });
}

function compareContract(key, locale, kind, source, target, errors) {
  if (stableJson(source || []) === stableJson(target || [])) return;
  errors.push({
    code: `${kind}_drift`,
    key,
    locale,
    source: source || [],
    target: target || [],
    message: `${kind.replaceAll('_', ' ')} drift for ${key} (${locale}).`,
  });
}

function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

function sortFindings(findings) {
  return findings.sort((left, right) => (
    String(left.code).localeCompare(String(right.code))
    || String(left.path || '').localeCompare(String(right.path || ''))
    || String(left.key || left.id || '').localeCompare(String(right.key || right.id || ''))
    || String(left.locale || '').localeCompare(String(right.locale || ''))
  ));
}
