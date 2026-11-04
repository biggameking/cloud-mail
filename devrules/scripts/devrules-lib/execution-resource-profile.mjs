import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

import { atomicWriteFile, withFileLock } from './safe-files.mjs';
import { normalizeResourceWeight } from './resource-weight.mjs';

const SCHEMA_VERSION = 1;
const HISTORY_LIMIT = 96;

export function defaultExecutionResourceProfileFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'execution-resource-profile.json');
}

function emptyProfile() {
  return { schemaVersion: SCHEMA_VERSION, updatedAt: '', lanes: {} };
}

function finite(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function integer(value, fallback, minimum = 0) {
  const parsed = finite(value, NaN);
  return Number.isInteger(parsed) && parsed >= minimum ? parsed : fallback;
}

function iso(value) {
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : '';
}

function normalizeLane(value = {}, bounds = {}) {
  const baselineCapacity = integer(bounds.baselineCapacity, 1, 1);
  const upperCapacity = Math.max(baselineCapacity, integer(bounds.upperCapacity, baselineCapacity, 1));
  return {
    platform: String(value.platform || bounds.platform || process.platform),
    baselineCapacity,
    upperCapacity,
    learnedCapacity: Math.max(1, Math.min(upperCapacity, integer(value.learnedCapacity, baselineCapacity, 1))),
    healthySaturationSamples: integer(value.healthySaturationSamples, 0),
    pressureSamples: integer(value.pressureSamples, 0),
    observationCount: integer(value.observationCount, 0),
    lastObservationAt: iso(value.lastObservationAt),
    lastAdjustmentAt: iso(value.lastAdjustmentAt),
    lastAdjustmentReason: String(value.lastAdjustmentReason || ''),
    history: Array.isArray(value.history) ? value.history.slice(-HISTORY_LIMIT) : [],
  };
}

export async function readExecutionResourceProfile(filePath, bounds = {}) {
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (parsed?.schemaVersion !== SCHEMA_VERSION || !parsed.lanes || typeof parsed.lanes !== 'object') {
      throw new Error('execution resource profile schema is invalid');
    }
    const storedLane = parsed.lanes[bounds.lane];
    const platformCompatible = !storedLane?.platform || storedLane.platform === bounds.platform;
    return { available: true, profile: parsed, lane: normalizeLane(platformCompatible ? storedLane : {}, bounds), error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') return { available: false, profile: emptyProfile(), lane: normalizeLane({}, bounds), error: '' };
    return { available: false, profile: emptyProfile(), lane: normalizeLane({}, bounds), error: error.message || String(error) };
  }
}

export async function observeExecutionResourceCapacity({
  filePath,
  lane = 'ios-heavy',
  platform = process.platform,
  baselineCapacity,
  upperCapacity,
  occupiedUnits = 0,
  requestedUnits = 1,
  demandObserved = true,
  memoryFreePercent = 0,
  warningPercent = 15,
  pressure = false,
  resourceSignalsHealthy = true,
  now = new Date(),
  sampleIntervalMinutes = 10,
  healthySamplesToIncrease = 6,
  pressureSamplesToDecrease = 2,
  increaseCooldownMinutes = 360,
  decreaseCooldownMinutes = 15,
  headroomMarginPercent = 15,
} = {}) {
  const bounds = { lane, platform, baselineCapacity, upperCapacity };
  return withFileLock(`${filePath}.lock`, async () => {
    const loaded = await readExecutionResourceProfile(filePath, bounds);
    const profile = loaded.profile;
    const current = loaded.lane;
    const observedAt = now.toISOString();
    const lastObservedMs = Date.parse(current.lastObservationAt || '');
    const sampleDue = !Number.isFinite(lastObservedMs)
      || now.getTime() - lastObservedMs >= sampleIntervalMinutes * 60_000;
    if (!sampleDue) return { profile, lane: current, changed: false, sampled: false, adjustment: null };

    const freePercent = Math.max(0, Math.min(100, finite(memoryFreePercent)));
    const occupied = Number(Math.max(0, finite(occupiedUnits)).toFixed(1));
    const requested = normalizeResourceWeight(requestedUnits, 1);
    const signalsConclusive = resourceSignalsHealthy === true || pressure === true;
    const pressureObserved = pressure === true;
    const saturatedHealthy = signalsConclusive
      && !pressureObserved
      && demandObserved === true
      && (occupied >= current.learnedCapacity || occupied + requested > current.learnedCapacity)
      && freePercent >= warningPercent + headroomMarginPercent;
    let healthySamples = saturatedHealthy
      ? current.healthySaturationSamples + 1
      : (signalsConclusive && (demandObserved === true || pressureObserved) ? 0 : current.healthySaturationSamples);
    let pressureSamples = pressureObserved
      ? current.pressureSamples + 1
      : (signalsConclusive ? 0 : current.pressureSamples);
    let learnedCapacity = current.learnedCapacity;
    let adjustment = null;
    const lastAdjustedMs = Date.parse(current.lastAdjustmentAt || '');
    const sinceAdjustmentMs = Number.isFinite(lastAdjustedMs) ? now.getTime() - lastAdjustedMs : Number.POSITIVE_INFINITY;
    if (pressureSamples >= pressureSamplesToDecrease
      && learnedCapacity > 1
      && sinceAdjustmentMs >= decreaseCooldownMinutes * 60_000) {
      learnedCapacity -= 1;
      pressureSamples = 0;
      healthySamples = 0;
      adjustment = { direction: 'down', from: current.learnedCapacity, to: learnedCapacity, reason: 'repeated-resource-pressure' };
    } else if (healthySamples >= healthySamplesToIncrease
      && learnedCapacity < current.upperCapacity
      && sinceAdjustmentMs >= increaseCooldownMinutes * 60_000) {
      learnedCapacity += 1;
      healthySamples = 0;
      pressureSamples = 0;
      adjustment = { direction: 'up', from: current.learnedCapacity, to: learnedCapacity, reason: 'sustained-saturated-headroom' };
    }
    const observation = {
      at: observedAt,
      occupiedUnits: occupied,
      requestedUnits: requested,
      learnedCapacity: current.learnedCapacity,
      memoryFreePercent: freePercent,
      classification: !signalsConclusive
        ? 'inconclusive'
        : (pressureObserved
        ? 'pressure'
        : (saturatedHealthy ? 'saturated-healthy' : (demandObserved ? 'healthy-unsaturated' : 'healthy-no-demand'))),
      adjustment,
    };
    const nextLane = {
      ...current,
      learnedCapacity,
      healthySaturationSamples: healthySamples,
      pressureSamples,
      observationCount: current.observationCount + 1,
      lastObservationAt: observedAt,
      lastAdjustmentAt: adjustment ? observedAt : current.lastAdjustmentAt,
      lastAdjustmentReason: adjustment?.reason || current.lastAdjustmentReason,
      history: [...current.history, observation].slice(-HISTORY_LIMIT),
    };
    const next = { ...profile, schemaVersion: SCHEMA_VERSION, updatedAt: observedAt, lanes: { ...profile.lanes, [lane]: nextLane } };
    await atomicWriteFile(filePath, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    return { profile: next, lane: nextLane, changed: true, sampled: true, adjustment };
  }, { waitMs: 250 });
}
