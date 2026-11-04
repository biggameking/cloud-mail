import { androidEmulatorProfileAllowsAvd } from './android-emulator-profile.mjs';

export function parseAndroidAvdName(output) {
  return String(output).split(/\r?\n/).map((line) => line.trim()).find((line) => line && line !== 'OK') || '';
}
export async function resolveAndroidAvdForSerial({ serial, runCapture } = {}) {
  if (!serial) throw new Error('serial is required');
  if (typeof runCapture !== 'function') throw new Error('runCapture is required');
  const result = await runCapture(['-s', serial, 'emu', 'avd', 'name']);
  if (!result.ok) return { status: 'blocked', serial, avdName: '', reason: `adb serial-to-AVD readback failed: ${result.stderr || result.stdout}` };
  const avdName = parseAndroidAvdName(result.stdout);
  return avdName
    ? { status: 'pass', serial, avdName, reason: 'exact serial-to-AVD readback passed' }
    : { status: 'blocked', serial, avdName: '', reason: 'adb serial-to-AVD readback returned no exact AVD name' };
}

export async function inspectAndroidAdbInventory({ runCapture } = {}) {
  if (typeof runCapture !== 'function') return { available: false, devices: [], reason: 'adb-capture-unavailable' };
  const result = await runCapture(['devices']);
  if (!result?.ok) return { available: false, devices: [], reason: 'adb-device-inventory-unavailable' };
  const rows = String(result.stdout || '').split(/\r?\n/)
    .map((line) => line.trim().match(/^([^\s]+)\s+(device|offline|unauthorized)$/))
    .filter(Boolean)
    .map((match) => ({ serial: match[1], state: match[2] }));
  const devices = [];
  for (const row of rows) {
    if (!row.serial.startsWith('emulator-')) {
      devices.push({ ...row, avdName: '' });
      continue;
    }
    const resolved = await resolveAndroidAvdForSerial({ serial: row.serial, runCapture });
    if (resolved.status !== 'pass') return { available: false, devices: [], reason: resolved.reason };
    devices.push({ ...row, avdName: resolved.avdName });
  }
  return { available: true, devices, reason: '' };
}

export async function auditAndroidEmulatorPackages({ profile, serial, runCapture } = {}) {
  const resolved = await resolveAndroidAvdForSerial({ serial, runCapture });
  if (resolved.status !== 'pass') return resolved;
  const policy = androidEmulatorProfileAllowsAvd(profile, resolved.avdName);
  if (!policy.allowed) return { status: 'blocked', serial, avdName: resolved.avdName, reason: policy.reason, issues: policy.issues };
  const result = await runCapture(['-s', serial, 'shell', 'pm', 'list', 'packages', '-3']);
  if (!result.ok) return { status: 'blocked', serial, avdName: resolved.avdName, reason: `third-party package readback failed: ${result.stderr || result.stdout}` };
  const installed = [...new Set(String(result.stdout).split(/\r?\n/).map((line) => line.replace(/^package:/, '').trim()).filter(Boolean))].sort();
  const allowed = new Set(profile.emulator.packageAllowlist.map((entry) => entry.packageId));
  const foreignPackages = installed.filter((packageId) => !allowed.has(packageId));
  return {
    status: foreignPackages.length ? 'blocked' : 'pass',
    serial,
    avdName: resolved.avdName,
    installedThirdPartyPackages: installed,
    allowedPackages: [...allowed].sort(),
    foreignPackages,
    reason: foreignPackages.length ? 'foreign third-party packages are installed on the project AVD' : 'third-party package set matches the project allowlist',
  };
}
