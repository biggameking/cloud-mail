import os from 'node:os';
import path from 'node:path';

import { inspectWindowsResourcePressure } from './windows-resource-pressure.mjs';

export function windowsMaintenancePaths(roots = [], env = process.env) {
  const androidUserHome = String(env.ANDROID_USER_HOME || '').trim();
  return [...new Set([
    ...roots,
    env.GRADLE_USER_HOME,
    env.ANDROID_SDK_ROOT,
    env.ANDROID_HOME,
    env.ANDROID_AVD_HOME,
    androidUserHome ? path.win32.join(androidUserHome, 'avd') : '',
    os.tmpdir(),
  ].map((value) => String(value || '').trim()).filter(Boolean))];
}

export async function collectWindowsMaintenancePressure({
  roots,
  args,
  platform = process.platform,
  inspect = inspectWindowsResourcePressure,
} = {}) {
  if (platform !== 'win32') return null;
  return inspect({
    paths: windowsMaintenancePaths(roots),
    sampleCount: args.memoryPressureSampleCount,
    sampleIntervalMs: args.memoryPressureSampleIntervalMs,
    explicitLagObserved: args.simulatorLagObserved,
  });
}
