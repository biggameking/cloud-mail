#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { observeExecutionResourceCapacity, readExecutionResourceProfile } from './devrules-lib/execution-resource-profile.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'execution-resource-profile-selftest-'));
const filePath = path.join(root, 'profile.json');
const base = {
  filePath, lane: 'ios-heavy', platform: 'darwin', baselineCapacity: 6, upperCapacity: 12,
  occupiedUnits: 6, memoryFreePercent: 45, warningPercent: 15, resourceSignalsHealthy: true,
  sampleIntervalMinutes: 10, healthySamplesToIncrease: 3, pressureSamplesToDecrease: 2,
  increaseCooldownMinutes: 30, decreaseCooldownMinutes: 1, headroomMarginPercent: 15,
};
try {
  let result = await observeExecutionResourceCapacity({ ...base, now: new Date('2026-08-13T00:00:00Z') });
  assert.equal(result.lane.learnedCapacity, 6, 'cold start must retain the hardware baseline');
  result = await observeExecutionResourceCapacity({ ...base, now: new Date('2026-08-13T00:10:00Z') });
  result = await observeExecutionResourceCapacity({ ...base, now: new Date('2026-08-13T00:20:00Z') });
  assert.equal(result.lane.learnedCapacity, 7, 'sustained saturated headroom should raise one unit');
  assert.equal(result.adjustment.direction, 'up');

  result = await observeExecutionResourceCapacity({ ...base, occupiedUnits: 7, now: new Date('2026-08-13T00:21:00Z') });
  assert.equal(result.sampled, false, 'dense admission calls must not count as independent evidence');
  for (const observedAt of ['2026-08-13T00:50:00Z', '2026-08-13T01:00:00Z', '2026-08-13T01:10:00Z']) {
    result = await observeExecutionResourceCapacity({
      ...base, occupiedUnits: 6, requestedUnits: 2, now: new Date(observedAt),
    });
  }
  assert.equal(result.lane.learnedCapacity, 8, 'a weight-two task blocked by one-unit fragmentation must remain valid saturation evidence');
  for (const observedAt of ['2026-08-13T01:40:00Z', '2026-08-13T01:50:00Z', '2026-08-13T02:00:00Z']) {
    result = await observeExecutionResourceCapacity({
      ...base, occupiedUnits: 6, requestedUnits: 3, now: new Date(observedAt),
    });
  }
  assert.equal(result.lane.learnedCapacity, 9, 'sustained real demand with headroom may learn to the measured soft upper bound');

  for (const observedAt of ['2026-08-13T02:30:00Z', '2026-08-13T02:40:00Z', '2026-08-13T02:50:00Z']) {
    result = await observeExecutionResourceCapacity({
      ...base, occupiedUnits: 9, requestedUnits: 2, now: new Date(observedAt),
    });
  }
  assert.equal(result.lane.learnedCapacity, 10, 'a proven healthy 24 GiB device may continue beyond nine without a fixed six-unit ceiling');

  result = await observeExecutionResourceCapacity({ ...base, occupiedUnits: 10, pressure: true, resourceSignalsHealthy: false, now: new Date('2026-08-13T03:00:00Z') });
  result = await observeExecutionResourceCapacity({ ...base, occupiedUnits: 10, pressure: true, resourceSignalsHealthy: false, now: new Date('2026-08-13T03:10:00Z') });
  assert.equal(result.lane.learnedCapacity, 9, 'repeated pressure should back off faster than growth');
  assert.equal(result.adjustment.direction, 'down');

  result = await observeExecutionResourceCapacity({
    ...base, resourceSignalsHealthy: false, pressure: false, now: new Date('2026-08-13T03:20:00Z'),
  });
  assert.equal(result.lane.learnedCapacity, 9, 'incomplete inventory evidence must not masquerade as device pressure');
  assert.equal(result.lane.history.at(-1).classification, 'inconclusive');

  const windows = path.join(root, 'windows.json');
  result = await observeExecutionResourceCapacity({ ...base, filePath: windows, platform: 'win32', baselineCapacity: 4, upperCapacity: 8, occupiedUnits: 4, now: new Date('2026-08-13T04:00:00Z') });
  assert.equal(result.lane.platform, 'win32');
  assert.equal(result.lane.learnedCapacity, 4, 'each device/platform begins from its own measured baseline');
  const loaded = await readExecutionResourceProfile(filePath, { lane: 'ios-heavy', platform: 'darwin', baselineCapacity: 6, upperCapacity: 12 });
  assert.equal(loaded.profile.schemaVersion, 1);
  assert.ok(loaded.lane.history.length <= 96);
  if (process.platform !== 'win32') assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);
  process.stdout.write('execution resource profile selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
