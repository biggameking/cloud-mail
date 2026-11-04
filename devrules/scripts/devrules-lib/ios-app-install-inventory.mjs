import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const BUNDLE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z0-9][A-Za-z0-9-]*)+$/;

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}
function validBundleId(value) {
  return nonEmptyString(value) && BUNDLE_ID_RE.test(value.trim());
}

function firstString(record, keys) {
  for (const key of keys) {
    if (nonEmptyString(record?.[key])) return String(record[key]).trim();
  }
  return '';
}

function appMetadataValue(record, keys) {
  const direct = firstString(record, keys);
  if (direct) return direct;
  for (const key of ['appInfo', 'applicationInfo', 'bundle', 'info']) {
    const nested = firstString(record?.[key], keys);
    if (nested) return nested;
  }
  return '';
}

function bundleIdentifierFromRecord(record) {
  if (typeof record === 'string' && validBundleId(record)) return record.trim();
  if (!record || typeof record !== 'object') return '';
  const direct = firstString(record, [
    'bundleIdentifier',
    'bundleID',
    'bundleIdentifierString',
    'CFBundleIdentifier',
  ]);
  if (validBundleId(direct)) return direct;
  for (const key of ['appInfo', 'applicationInfo', 'bundle', 'info']) {
    const nested = bundleIdentifierFromRecord(record[key]);
    if (nested) return nested;
  }
  return '';
}

function applicationTypeFromRecord(record) {
  return firstString(record, ['ApplicationType', 'applicationType', 'appType']);
}

function appRecord(bundleId, value, source) {
  return {
    bundleId,
    applicationType: applicationTypeFromRecord(value),
    path: firstString(value, ['Path', 'path', 'applicationPath']),
    marketingVersion: appMetadataValue(value, ['version', 'CFBundleShortVersionString', 'shortVersion', 'marketingVersion']),
    buildNumber: appMetadataValue(value, ['bundleVersion', 'CFBundleVersion', 'buildNumber', 'build']),
    source,
  };
}

function collectionAtKnownPath(payload) {
  const candidates = [
    ['result.apps', payload?.result?.apps],
    ['result.installedApps', payload?.result?.installedApps],
    ['result.applicationRecords', payload?.result?.applicationRecords],
    ['info.apps', payload?.info?.apps],
    ['info.installedApps', payload?.info?.installedApps],
    ['info.applicationRecords', payload?.info?.applicationRecords],
    ['apps', payload?.apps],
    ['installedApps', payload?.installedApps],
    ['applicationRecords', payload?.applicationRecords],
  ];
  return candidates.find(([, value]) => Array.isArray(value) || (value && typeof value === 'object')) || null;
}

function normalizeCollection(collection, source) {
  if (Array.isArray(collection)) {
    return collection
      .map((entry) => {
        const bundleId = bundleIdentifierFromRecord(entry);
        return bundleId ? appRecord(bundleId, entry, source) : null;
      })
      .filter(Boolean);
  }
  if (!collection || typeof collection !== 'object') return [];
  return Object.entries(collection).flatMap(([key, value]) => {
    const bundleId = validBundleId(key) ? key : bundleIdentifierFromRecord(value);
    return bundleId ? [appRecord(bundleId, value, source)] : [];
  });
}

function filterUserApps(apps) {
  return apps.filter((app) => !app.applicationType || !/^(?:system|default|built-in)$/i.test(app.applicationType));
}

export function normalizeInstalledApps(payload, source = 'unknown') {
  const known = collectionAtKnownPath(payload);
  const collection = known ? known[1] : payload;
  return filterUserApps(normalizeCollection(collection, known?.[0] || source));
}

async function readSimulatorApps(stdout, runCapture, checkedRun, parseJson, block) {
  const direct = String(stdout || '').trim();
  if (direct.startsWith('{') || direct.startsWith('[')) {
    try {
      return JSON.parse(direct);
    } catch {
      // simctl may emit an OpenStep plist that also begins with "{".
    }
  }

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-simctl-apps-'));
  const plistPath = path.join(tempDir, 'apps.plist');
  try {
    await fs.writeFile(plistPath, String(stdout || ''), 'utf8');
    const converted = await checkedRun(
      runCapture,
      'plutil',
      ['-convert', 'json', '-o', '-', plistPath],
      'plutil conversion of simctl listapps output',
    );
    return parseJson(converted.stdout, 'plutil conversion of simctl listapps output');
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

export async function listInstalledApps({ destination, udid, runCapture, checkedRun, parseJson, block }) {
  if (destination === 'simulator') {
    const result = await checkedRun(runCapture, 'xcrun', ['simctl', 'listapps', udid], 'simctl listapps');
    const payload = await readSimulatorApps(result.stdout, runCapture, checkedRun, parseJson, block);
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      const known = collectionAtKnownPath(payload);
      if (!known && Object.keys(payload).some((key) => !validBundleId(key))) {
        block('simctl listapps returned an unsupported app inventory shape');
      }
    }
    return normalizeInstalledApps(payload, 'simctl');
  }

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-devicectl-apps-'));
  const outputPath = path.join(tempDir, 'apps.json');
  try {
    await checkedRun(
      runCapture,
      'xcrun',
      [
        'devicectl', 'device', 'info', 'apps',
        '--device', udid,
        '--no-include-default-apps',
        '--json-output', outputPath,
      ],
      'devicectl device info apps',
    );
    let content;
    try {
      content = await fs.readFile(outputPath, 'utf8');
    } catch (error) {
      block(`devicectl device info apps JSON output could not be read: ${error.message || error}`);
    }
    const payload = parseJson(content, 'devicectl device info apps JSON output');
    const known = collectionAtKnownPath(payload);
    if (!known) block('devicectl device info apps returned no recognizable app collection');
    const apps = normalizeInstalledApps(payload, 'devicectl');
    if ((Array.isArray(known[1]) ? known[1].length : Object.keys(known[1]).length) > 0 && apps.length === 0) {
      block('devicectl device info apps returned an unsupported app record shape');
    }
    return apps;
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

export async function readAppMetadata(appPath, runCapture, checkedRun, block, { includeBuildIdentity = false } = {}) {
  if (!nonEmptyString(appPath)) block('--app is required');
  const resolvedPath = path.resolve(appPath);
  const stat = await fs.stat(resolvedPath).catch(() => null);
  if (!stat?.isDirectory() || !resolvedPath.endsWith('.app')) block(`--app must point to an existing .app directory: ${resolvedPath}`);
  const infoPath = path.join(resolvedPath, 'Info.plist');
  const infoStat = await fs.stat(infoPath).catch(() => null);
  if (!infoStat?.isFile()) block(`App bundle is missing Info.plist: ${resolvedPath}`);
  const result = await checkedRun(
    runCapture,
    'plutil',
    ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', infoPath],
    'plutil CFBundleIdentifier inspection',
  );
  const appBundleId = String(result.stdout || '').trim();
  if (!validBundleId(appBundleId)) block(`App Info.plist has no valid CFBundleIdentifier: ${resolvedPath}`);
  if (!includeBuildIdentity) return { appPath: resolvedPath, bundleId: appBundleId };

  const buildResult = await checkedRun(
    runCapture,
    'plutil',
    ['-extract', 'CFBundleVersion', 'raw', '-o', '-', infoPath],
    'plutil CFBundleVersion inspection',
  );
  const buildNumber = String(buildResult.stdout || '').trim();
  if (!nonEmptyString(buildNumber)) block(`App Info.plist has no valid CFBundleVersion: ${resolvedPath}`);
  return { appPath: resolvedPath, bundleId: appBundleId, buildNumber };
}
