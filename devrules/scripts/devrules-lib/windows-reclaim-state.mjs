import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';
import { validateReclaimCount } from './windows-reclaim-policy.mjs';

export function defaultReclaimStateFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'windows-reclaim-state.json');
}

function emptyState() {
  return { schemaVersion: 1, consecutivePressure: 0, lastWarningAt: '', lastReclaimAt: '', terminatedPids: [] };
}

function validState(state) {
  return state?.schemaVersion === 1 && Number.isSafeInteger(state.consecutivePressure) && state.consecutivePressure >= 0
    && ['lastWarningAt', 'lastReclaimAt'].every(key => typeof state[key] === 'string'
      && (state[key] === '' || Number.isFinite(Date.parse(state[key]))))
    && Array.isArray(state.terminatedPids) && state.terminatedPids.every(pid => Number.isSafeInteger(pid) && pid > 1);
}

async function readState(filePath) {
  let stat;
  try { stat = await fs.lstat(filePath); } catch (error) {
    if (error?.code === 'ENOENT') return emptyState();
    throw error;
  }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('reclaim state must be a regular file');
  const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
  if (!validState(state)) throw new Error('reclaim state schema is invalid');
  return state;
}

export async function advanceReclaimGrace({
  readStateFile = defaultReclaimStateFile, pressureConfirmed, hasCandidates, graceSamples = 3, nowMs = Date.now(),
} = {}) {
  validateReclaimCount(graceSamples, 'graceSamples');
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs) || !Number.isFinite(new Date(nowMs).getTime())) throw new Error('invalid reclaim observation time');
  const filePath = typeof readStateFile === 'function' ? await readStateFile() : readStateFile;
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw new Error('reclaim state path must be absolute');
  return withFileLock(`${filePath}.lock`, async () => {
    const state = await readState(filePath);
    if (Date.parse(state.lastWarningAt) > nowMs) throw new Error('reclaim observation clock moved backwards');
    const confirmed = pressureConfirmed === true && hasCandidates === true;
    const consecutive = confirmed ? Math.min(state.consecutivePressure, graceSamples - 1) + 1 : 0;
    const admitted = confirmed && consecutive >= graceSamples;
    const next = { ...state, consecutivePressure: admitted ? 0 : consecutive };
    if (confirmed) next.lastWarningAt = new Date(nowMs).toISOString();
    // lastReclaimAt is historical execution data, not proof that a returned plan executed.
    if (JSON.stringify(next) !== JSON.stringify(state)) await atomicWriteFile(filePath, `${JSON.stringify(next, null, 2)}\n`);
    return { consecutive, admitted, warningOnly: confirmed && !admitted, graceSamples };
  });
}
