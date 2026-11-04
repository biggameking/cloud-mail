export function buildInventoryModules(units, resources) {
  const recordsByKey = groupBy(resources.records, (record) => record.key);
  const modules = [];
  for (const [namespace, moduleUnits] of groupBy(units, (unit) => unit.namespace || 'root')) {
    const records = moduleUnits.flatMap((unit) => recordsByKey.get(unit.id) || []);
    modules.push({
      id: namespace,
      namespace,
      unitCount: moduleUnits.length,
      resourceUnitCount: moduleUnits.filter((unit) => unit.origin === 'resource').length,
      sourceScanUnitCount: moduleUnits.filter((unit) => unit.origin === 'source_scan').length,
      resourceFiles: sortedUnique(records.map((record) => record.sourcePath)),
      sourceFiles: sortedUnique(moduleUnits.map((unit) => unit.sourcePath)),
      surfaceIds: sortedUnique(moduleUnits.map((unit) => unit.surfaceId).filter(Boolean)),
      locales: sortedUnique(records.map((record) => record.locale).filter(Boolean)),
    });
  }
  return modules.sort((left, right) => left.id.localeCompare(right.id));
}

export function resourceCapacitySummary(resources, maxKeysPerResourceFile) {
  const files = resources.files
    .map((file) => ({
      path: file.path,
      type: file.type,
      keyCount: file.keyCount,
      capacity: maxKeysPerResourceFile,
      overCapacity: file.keyCount > maxKeysPerResourceFile,
    }))
    .sort((left, right) => right.keyCount - left.keyCount || left.path.localeCompare(right.path));
  return {
    maxKeysPerResourceFile,
    largestCatalogKeys: files[0]?.keyCount || 0,
    filesOverCapacity: files.filter((file) => file.overCapacity).length,
    files,
  };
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

function sortedUnique(values) {
  return [...new Set(values)].sort();
}
