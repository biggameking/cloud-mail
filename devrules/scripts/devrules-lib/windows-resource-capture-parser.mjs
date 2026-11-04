import path from 'node:path';

const BYTES_PER_KIB = 1024;

export function finiteNumber(value) {
  if (!['number', 'string'].includes(typeof value) || (typeof value === 'string' && value.trim() === '')) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function nonNegativeNumber(value) {
  const number = finiteNumber(value);
  return number !== null && number >= 0 ? number : null;
}

function positiveNumber(value) {
  const number = finiteNumber(value);
  return number !== null && number > 0 ? number : null;
}

export function rounded(value, digits = 3) {
  const number = finiteNumber(value);
  if (number === null) return null;
  const factor = 10 ** digits;
  return Math.round(number * factor) / factor;
}

export function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value === null || value === undefined) return [];
  return [value];
}

function firstRow(value) {
  return asArray(value).find((item) => item && typeof item === 'object') || {};
}

function keyName(value) {
  return String(value || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
}

function readProperty(row, names) {
  if (!row || typeof row !== 'object') return null;
  const values = Object.entries(row);
  const requested = names.map(keyName);
  for (const wanted of requested) {
    const entry = values.find(([name]) => keyName(name) === wanted);
    if (entry && entry[1] !== null && entry[1] !== undefined
      && !(typeof entry[1] === 'string' && entry[1].trim() === '')) return entry[1];
  }
  return null;
}

function readString(row, names) {
  const value = readProperty(row, names);
  return value === null || value === undefined ? '' : String(value).trim();
}

function valueInBytes(row, byteNames, kibNames = []) {
  const bytes = nonNegativeNumber(readProperty(row, byteNames));
  if (bytes !== null) return Math.round(bytes);
  const kib = nonNegativeNumber(readProperty(row, kibNames));
  return kib === null ? null : Math.round(kib * BYTES_PER_KIB);
}

export function normalizeWindowsPath(value) {
  const raw = String(value || '').trim().replace(/^['"]|['"]$/g, '');
  if (!raw) return '';
  const replaced = raw.replaceAll('/', '\\');
  try {
    return path.win32.normalize(replaced);
  } catch {
    return replaced;
  }
}

function normalizeVolume(value) {
  const raw = String(value || '').trim().replace(/^['"]|['"]$/g, '');
  if (!raw) return '';
  const drive = raw.match(/^([a-z]):(?:\\)?$/i);
  if (drive) return `${drive[1].toUpperCase()}:`;
  return raw.replaceAll('/', '\\').replace(/[\\]+$/, '').toLowerCase();
}

function driveFromPath(value) {
  const normalized = normalizeWindowsPath(value);
  const match = normalized.match(/^([a-z]):(?:\\|$)/i);
  return match ? `${match[1].toUpperCase()}:` : '';
}

function extractQuotedValue(value, pattern) {
  const match = String(value || '').match(pattern);
  return match ? String(match[1] || '').trim() : '';
}

function associationLogical(value) {
  if (value && typeof value === 'object') {
    const direct = readString(value, ['logicalDisk', 'driveLetter', 'volume', 'deviceId', 'dependent']);
    if (direct) return normalizeVolume(direct.match(/[a-z]:/i)?.[0] || direct);
  }
  const text = String(value || '');
  return normalizeVolume(
    extractQuotedValue(text, /DeviceID\s*=\s*["']([^"']+)["']/i)
      || extractQuotedValue(text, /DriveLetter\s*=\s*["']([^"']+)["']/i)
      || text.match(/\b([a-z]:)\b/i)?.[1]
      || '',
  );
}

function associationPartition(value) {
  if (value && typeof value === 'object') {
    const directDisk = nonNegativeNumber(readProperty(value, ['diskIndex', 'diskNumber', 'physicalDiskIndex']));
    const directPartition = nonNegativeNumber(readProperty(value, ['partitionNumber', 'partitionIndex', 'index']));
    if (directDisk !== null) return { diskNumber: directDisk, partitionNumber: directPartition };
  }
  const text = String(value || '');
  const match = text.match(/Disk\s*#\s*(\d+)\s*,\s*Partition\s*#\s*(\d+)/i);
  if (match) return { diskNumber: Number(match[1]), partitionNumber: Number(match[2]) };
  const disk = text.match(/(?:DiskIndex|DiskNumber)\s*=\s*["']?(\d+)/i);
  if (disk) {
    const partition = text.match(/(?:PartitionNumber|PartitionIndex|Index)\s*=\s*["']?(\d+)/i);
    return { diskNumber: Number(disk[1]), partitionNumber: partition ? Number(partition[1]) : null };
  }
  return null;
}

function physicalDiskId(row) {
  const value = nonNegativeNumber(readProperty(row, ['index', 'diskNumber', 'number']));
  return value === null ? '' : String(Math.trunc(value));
}

function partitionKey(diskNumber, partitionNumber) {
  if (diskNumber === null || diskNumber === undefined) return '';
  return `${Math.trunc(Number(diskNumber))}:${partitionNumber === null || partitionNumber === undefined ? '*' : Math.trunc(Number(partitionNumber))}`;
}

function parseAssociation(row) {
  const logical = associationLogical(readProperty(row, ['logicalDisk', 'dependent', 'deviceId', 'volume']));
  const partition = associationPartition(readProperty(row, ['partition', 'antecedent', 'deviceId', 'name']) || row);
  return { logical, partition };
}

function parseMemory(raw) {
  const operatingSystem = firstRow(readProperty(raw, ['operatingSystem', 'os']));
  const perfMemory = firstRow(readProperty(raw, ['memory', 'perfMemory']));
  const totalBytes = valueInBytes(operatingSystem, ['totalBytes', 'totalVisibleMemoryBytes'], ['totalVisibleMemorySize'])
    ?? valueInBytes(perfMemory, ['totalBytes'], ['totalVisibleMemorySize']);
  const availableMebibytes = nonNegativeNumber(readProperty(perfMemory, ['availableMBytes']));
  const availableBytes = valueInBytes(operatingSystem, ['availableBytes', 'freeBytes', 'freePhysicalMemoryBytes'], ['freePhysicalMemory'])
    ?? valueInBytes(perfMemory, ['availableBytes', 'freeBytes'])
    ?? (availableMebibytes === null ? null : Math.round(availableMebibytes * 1024 ** 2));
  const commitBytes = valueInBytes(perfMemory, ['committedBytes', 'commitBytes']);
  const commitLimitBytes = valueInBytes(perfMemory, ['commitLimitBytes', 'commitLimit']);
  const explicitCommitPercent = finiteNumber(readProperty(perfMemory, [
    'percentCommittedBytesInUse', 'commitPercent', 'percentCommit',
  ]));
  const commitPercent = explicitCommitPercent !== null
    ? rounded(explicitCommitPercent, 2)
    : commitBytes !== null && commitLimitBytes > 0
      ? rounded((commitBytes / commitLimitBytes) * 100, 2)
      : null;
  const availablePercent = totalBytes > 0 && availableBytes !== null
    ? rounded((availableBytes / totalBytes) * 100, 2)
    : null;
  const available = totalBytes !== null
    && totalBytes > 0
    && availableBytes !== null
    && availableBytes >= 0
    && availableBytes <= totalBytes
    && commitBytes !== null
    && commitBytes >= 0
    && commitLimitBytes !== null
    && commitLimitBytes > 0
    && commitPercent !== null
    && commitPercent >= 0
    && commitPercent <= 100;
  return {
    available,
    totalBytes,
    availableBytes,
    availablePercent,
    commitBytes,
    commitLimitBytes,
    commitPercent,
    source: 'windows-cim',
  };
}

function parseMetric(row) {
  const metricName = readString(row, ['name', 'instanceName', 'volume', 'deviceId']);
  const volume = normalizeVolume(metricName.match(/[a-z]:/i)?.[0] || metricName);
  if (!volume || volume === '_total') return null;
  const activeTimePercent = rounded(nonNegativeNumber(readProperty(row, [
    'percentDiskTime', 'activeTimePercent', 'percentActiveTime',
  ])), 2);
  const queueLength = rounded(nonNegativeNumber(readProperty(row, [
    'avgDiskQueueLength', 'currentDiskQueueLength', 'queueLength', 'diskQueueLength',
  ])), 3);
  const rawLatencySeconds = nonNegativeNumber(readProperty(row, [
    'avgDiskSecPerTransfer', 'latencySeconds', 'avgLatencySeconds',
  ]));
  const latencyMs = rounded(nonNegativeNumber(readProperty(row, ['latencyMs', 'averageLatencyMs']))
    ?? (rawLatencySeconds === null ? null : rawLatencySeconds * 1000), 3);
  const throughputBytesPerSec = rounded(nonNegativeNumber(readProperty(row, [
    'diskBytesPerSec', 'bytesPerSec', 'throughputBytesPerSec',
  ])), 2);
  const iops = rounded(nonNegativeNumber(readProperty(row, [
    'diskTransfersPerSec', 'transfersPerSec', 'iops',
  ])), 2);
  return {
    volume,
    activeTimePercent,
    queueLength,
    latencyMs,
    throughputBytesPerSec,
    iops,
    metricsAvailable: activeTimePercent !== null
      && queueLength !== null
      && latencyMs !== null
      && throughputBytesPerSec !== null
      && iops !== null,
  };
}

function parseVolumes(raw) {
  const logicalRows = [
    ...asArray(readProperty(raw, ['logicalDisks', 'logicalVolumes'])),
    ...asArray(readProperty(raw, ['volumes'])),
  ];
  const byVolume = new Map();
  for (const row of logicalRows) {
    const driveText = readString(row, ['driveLetter', 'deviceId', 'name', 'volume']);
    const drive = driveText.match(/[a-z]:/i)?.[0] || '';
    const volume = normalizeVolume(drive || driveText);
    if (!volume || volume === '_total') continue;
    const rootCandidate = normalizeWindowsPath(readString(row, ['name', 'mountPoint', 'path']));
    const root = rootCandidate && (driveFromPath(rootCandidate) || rootCandidate.startsWith('\\\\'))
      ? rootCandidate
      : `${volume}\\`;
    const current = byVolume.get(volume) || { volume, roots: new Set(), physicalDiskIds: new Set() };
    current.roots.add(root);
    byVolume.set(volume, current);
  }
  const partitions = asArray(readProperty(raw, ['partitions', 'diskPartitions']));
  const partitionByKey = new Map();
  for (const row of partitions) {
    const disk = nonNegativeNumber(readProperty(row, ['diskIndex', 'diskNumber']));
    const part = nonNegativeNumber(readProperty(row, ['partitionNumber', 'index']));
    if (disk !== null && part !== null) partitionByKey.set(partitionKey(disk, part), String(Math.trunc(disk)));
  }
  for (const row of asArray(readProperty(raw, ['logicalToPartition', 'logicalDiskToPartition', 'mappings']))) {
    const { logical, partition } = parseAssociation(row);
    if (!logical || !partition || partition.diskNumber === null || partition.diskNumber === undefined) continue;
    const disk = partitionByKey.get(partitionKey(partition.diskNumber, partition.partitionNumber))
      || String(Math.trunc(partition.diskNumber));
    const current = byVolume.get(logical) || { volume: logical, roots: new Set([`${logical}\\`]), physicalDiskIds: new Set() };
    current.physicalDiskIds.add(disk);
    byVolume.set(logical, current);
  }
  const metricsByVolume = new Map();
  for (const row of asArray(readProperty(raw, ['diskMetrics', 'metrics']))) {
    const metric = parseMetric(row);
    if (metric) metricsByVolume.set(metric.volume, metric);
  }
  const physicalIds = new Set(asArray(readProperty(raw, ['physicalDisks', 'disks'])).map(physicalDiskId).filter(Boolean));
  return [...byVolume.values()].map((entry) => {
    const metric = metricsByVolume.get(entry.volume) || {
      activeTimePercent: null,
      queueLength: null,
      latencyMs: null,
      throughputBytesPerSec: null,
      iops: null,
      metricsAvailable: false,
    };
    const physicalDiskIds = [...entry.physicalDiskIds].sort((a, b) => Number(a) - Number(b));
    const mappingAvailable = physicalDiskIds.length > 0
      && physicalIds.size > 0
      && physicalDiskIds.every((id) => physicalIds.has(id));
    return {
      volume: entry.volume,
      physicalDiskIds,
      roots: [...entry.roots].sort((a, b) => b.length - a.length || a.localeCompare(b)),
      activeTimePercent: metric.activeTimePercent,
      queueLength: metric.queueLength,
      latencyMs: metric.latencyMs,
      throughputBytesPerSec: metric.throughputBytesPerSec,
      iops: metric.iops,
      metricsAvailable: metric.metricsAvailable === true,
      mappingAvailable,
      available: metric.metricsAvailable === true && mappingAvailable,
    };
  }).sort((a, b) => a.volume.localeCompare(b.volume));
}

export function mapPathToVolume(requestedPath, volumes) {
  const normalizedPath = normalizeWindowsPath(requestedPath);
  const drive = driveFromPath(normalizedPath);
  const sorted = [...volumes].sort((a, b) => {
    const aRoot = Math.max(...a.roots.map((root) => root.length), 0);
    const bRoot = Math.max(...b.roots.map((root) => root.length), 0);
    return bRoot - aRoot || a.volume.localeCompare(b.volume);
  });
  const matched = sorted.find((entry) => {
    if (drive && entry.volume === drive) return true;
    return entry.roots.some((root) => normalizedPath === root.replace(/[\\]+$/, '')
      || normalizedPath.toLowerCase().startsWith(`${root.replace(/[\\]+$/, '').toLowerCase()}\\`));
  });
  return {
    path: normalizedPath,
    volume: matched?.volume || '',
    physicalDiskIds: matched?.physicalDiskIds || [],
    mapped: Boolean(matched),
    available: Boolean(matched?.available),
  };
}

function normalizeCaptureData(raw, { paths = [] } = {}) {
  const memory = parseMemory(raw);
  const volumes = parseVolumes(raw);
  const requestedPaths = [...new Set(asArray(paths).map(normalizeWindowsPath).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  const pathVolumes = requestedPaths.map((requestedPath) => mapPathToVolume(requestedPath, volumes));
  const scopedVolumes = requestedPaths.length > 0
    ? [...new Set(pathVolumes.map((entry) => entry.volume).filter(Boolean))]
      .map((volume) => volumes.find((entry) => entry.volume === volume))
      .filter(Boolean)
    : volumes;
  const missingPathMapping = pathVolumes.some((entry) => !entry.mapped);
  const missingVolumeEvidence = scopedVolumes.length === 0 || scopedVolumes.some((entry) => !entry.available);
  const available = memory.available && !missingPathMapping && !missingVolumeEvidence;
  const limitingSignals = [];
  if (!memory.available) limitingSignals.push('memory-evidence-unavailable');
  if (missingPathMapping) limitingSignals.push('path-volume-mapping-unavailable');
  if (scopedVolumes.length === 0) limitingSignals.push('volume-evidence-unavailable');
  else if (scopedVolumes.some((entry) => !entry.mappingAvailable)) limitingSignals.push('volume-physical-mapping-unavailable');
  else if (scopedVolumes.some((entry) => !entry.metricsAvailable)) limitingSignals.push('volume-metrics-unavailable');
  return {
    available,
    startAllowed: false,
    pressure: false,
    reason: available ? 'resource-sample-healthy-or-unclassified' : limitingSignals[0] || 'resource-evidence-unavailable',
    limitingSignals,
    memory,
    volumes,
    pathVolumes,
  };
}

export function unavailableSnapshot(reason) {
  return {
    available: false,
    startAllowed: false,
    pressure: false,
    reason,
    limitingSignals: [reason],
    memory: {
      available: false,
      totalBytes: null,
      availableBytes: null,
      availablePercent: null,
      commitBytes: null,
      commitLimitBytes: null,
      commitPercent: null,
      source: 'windows-cim',
    },
    volumes: [],
    pathVolumes: [],
  };
}

/** Parse one PowerShell/CIM JSON response into a safe, normalized sample. */
export function parseWindowsResourceCapture(stdout, options = {}) {
  let raw;
  try {
    raw = typeof stdout === 'string' ? JSON.parse(stdout) : stdout;
  } catch {
    return unavailableSnapshot('resource-capture-invalid-json');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return unavailableSnapshot('resource-capture-invalid-shape');
  }
  return normalizeCaptureData(raw, options);
}
