import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { assertNoKnownSecrets, redactRetrospectiveText } from './retrospective-privacy.mjs';
import {
  compactRetrospectiveCandidates,
  compactRetrospectiveEpisodes,
} from './retrospective-state-compact.mjs';
import { atomicWriteFile } from './safe-files.mjs';

export const RETROSPECTIVE_STATE_SCHEMA = 3;

export function retrospectivePaths(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'retrospective'));
  const configRoot = path.resolve(options.configRoot || path.join(homeDir, '.config', 'devrules', 'retrospective'));
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) {
    throw new Error(`unsafe retrospective data root: ${dataRoot}`);
  }
  if (configRoot === homeDir || configRoot === path.parse(configRoot).root) {
    throw new Error(`unsafe retrospective config root: ${configRoot}`);
  }
  return {
    homeDir,
    dataRoot,
    configRoot,
    statePath: path.join(dataRoot, 'state.json'),
    lockPath: path.join(dataRoot, 'run.lock'),
    reportsDir: path.join(dataRoot, 'reports'),
    packetsDir: path.join(dataRoot, 'review-packets'),
    semanticReviewsDir: path.join(dataRoot, 'semantic-reviews'),
    conversationReviewsDir: path.join(dataRoot, 'conversation-reviews'),
    semanticRequestsDir: path.join(dataRoot, 'semantic-review-requests'),
    ledgersDir: path.join(dataRoot, 'coverage'),
    deviceHealthDir: path.join(dataRoot, 'device-health'),
    deliveriesDir: path.join(dataRoot, 'deliveries'),
    policyPath: path.join(configRoot, 'scheduler-policy.json'),
    schedulerLogDir: path.join(configRoot, 'logs'),
  };
}

export function emptyRetrospectiveState() {
  return {
    schemaVersion: RETROSPECTIVE_STATE_SCHEMA,
    updatedAt: null,
    lastCompletedRunAt: null,
    latestReportId: null,
    latestReportPath: null,
    latestPacketPath: null,
    latestCoveragePath: null,
    latestDeviceHealthPath: null,
    units: {},
    sessions: {},
    conversationLedger: {},
    executionChains: [],
    episodes: [],
    candidates: [],
    runs: [],
    stateMigrations: [],
  };
}

function artifactBasename(value) {
  const text = String(value || '').trim();
  return text ? path.basename(text) : null;
}

function redactLegacySignalPaths(state) {
  let changedSignals = 0;
  const sessions = Object.fromEntries(Object.entries(state.sessions).map(([ref, session]) => {
    if (!Array.isArray(session?.signals)) return [ref, session];
    const signals = session.signals.map((signal) => {
      if (typeof signal?.text !== 'string'
        || !assertNoKnownSecrets(signal.text).includes('absolute-posix-path')) return signal;
      const redacted = redactRetrospectiveText(signal.text, { maxChars: Number.MAX_SAFE_INTEGER });
      if (redacted.text === signal.text) return signal;
      changedSignals += 1;
      return { ...signal, text: redacted.text };
    });
    return [ref, { ...session, signals }];
  }));
  if (!changedSignals) return state;
  return { ...state, sessions, stateMigrations: [...state.stateMigrations, {
    id: 'retrospective-signal-path-delimiters-v1', changedSignals,
    scope: 'derived-signal-text-only; source-identity-and-review-history-preserved',
  }] };
}

function migrateRetrospectiveState(value) {
  if ([1, 2, RETROSPECTIVE_STATE_SCHEMA].includes(value?.schemaVersion)) {
    const migrations = Array.isArray(value.stateMigrations) ? [...value.stateMigrations] : [];
    if (value.schemaVersion === 1) {
      migrations.push({
        id: 'retrospective-state-v1-to-v2',
        fromSchemaVersion: 1,
        toSchemaVersion: 2,
        reviewHistory: 'unknown-not-invented',
      });
    }
    if (value.schemaVersion < RETROSPECTIVE_STATE_SCHEMA) {
      migrations.push({
        id: 'retrospective-state-v2-to-v3',
        fromSchemaVersion: 2,
        toSchemaVersion: RETROSPECTIVE_STATE_SCHEMA,
        artifactPaths: 'basenames-only',
        candidateStorage: 'compact-regenerable-fields-removed',
      });
    }
    return redactLegacySignalPaths({
      ...emptyRetrospectiveState(),
      ...value,
      schemaVersion: RETROSPECTIVE_STATE_SCHEMA,
      latestReportPath: artifactBasename(value.latestReportPath),
      latestPacketPath: artifactBasename(value.latestPacketPath),
      latestCoveragePath: artifactBasename(value.latestCoveragePath),
      latestDeviceHealthPath: artifactBasename(value.latestDeviceHealthPath),
      latestSemanticReviewPath: artifactBasename(value.latestSemanticReviewPath),
      units: value.units && typeof value.units === 'object' && !Array.isArray(value.units) ? value.units : {},
      sessions: value.sessions && typeof value.sessions === 'object' && !Array.isArray(value.sessions) ? value.sessions : {},
      conversationLedger: value.schemaVersion === 1
        ? {}
        : value.conversationLedger && typeof value.conversationLedger === 'object' && !Array.isArray(value.conversationLedger)
          ? value.conversationLedger
          : {},
      executionChains: Array.isArray(value.executionChains) ? value.executionChains : [],
      episodes: compactRetrospectiveEpisodes(value.episodes),
      candidates: compactRetrospectiveCandidates(value.candidates),
      runs: Array.isArray(value.runs) ? value.runs : [],
      stateMigrations: migrations,
    });
  }
  throw new Error(`unsupported retrospective state schema: ${value?.schemaVersion}`);
}

export async function readRetrospectiveState(paths) {
  try {
    const value = JSON.parse(await fs.readFile(paths.statePath, 'utf8'));
    return migrateRetrospectiveState(value);
  } catch (error) {
    if (error?.code === 'ENOENT') return emptyRetrospectiveState();
    throw error;
  }
}

export function retrospectiveStoredArtifactPath(root, selected, kind = 'artifact') {
  if (!selected || path.basename(selected) !== selected) {
    throw new Error(`retrospective state points outside managed ${kind} root`);
  }
  return path.join(root, selected);
}

async function ensurePrivateDirectory(directory) {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.chmod(directory, 0o700).catch(() => {});
}

export async function writePrivateJson(filePath, value) {
  await ensurePrivateDirectory(path.dirname(filePath));
  await atomicWriteFile(filePath, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await fs.chmod(filePath, 0o600).catch(() => {});
}

export async function writePrivateText(filePath, value) {
  await ensurePrivateDirectory(path.dirname(filePath));
  await atomicWriteFile(filePath, String(value), { mode: 0o600 });
  await fs.chmod(filePath, 0o600).catch(() => {});
}

export async function writeRetrospectiveRun(paths, state, report, reportText, packet, coverage, health = {}) {
  const reportPath = path.join(paths.reportsDir, `${report.reportId}.md`);
  const packetPath = path.join(paths.packetsDir, `${report.reportId}.json`);
  const coveragePath = path.join(paths.ledgersDir, `${report.reportId}.json`);
  await writePrivateText(reportPath, reportText);
  await writePrivateJson(packetPath, packet);
  await writePrivateJson(coveragePath, coverage);
  let deviceHealthPath = '';
  let sharedDeviceHealthPath = '';
  let deliveryPath = '';
  let sharedDeliveryPath = '';
  if (health.receipt) {
    const fileName = `${health.receipt.deviceId}.json`;
    deviceHealthPath = path.join(paths.deviceHealthDir, fileName);
    await writePrivateJson(deviceHealthPath, health.receipt);
    if (health.sharedDirectory) {
      sharedDeviceHealthPath = path.join(health.sharedDirectory, fileName);
      if (path.resolve(sharedDeviceHealthPath) !== path.resolve(deviceHealthPath)) {
        await writePrivateJson(sharedDeviceHealthPath, health.receipt);
      }
    }
  }
  if (health.deliveryReceipt) {
    const fileName = `${health.deliveryReceipt.deviceId}.json`;
    deliveryPath = path.join(paths.deliveriesDir, fileName);
    await writePrivateJson(deliveryPath, health.deliveryReceipt);
    if (health.sharedDeliveryDirectory) {
      sharedDeliveryPath = path.join(health.sharedDeliveryDirectory, fileName);
      if (path.resolve(sharedDeliveryPath) !== path.resolve(deliveryPath)) {
        await writePrivateJson(sharedDeliveryPath, health.deliveryReceipt);
      }
    }
  }
  const nextState = {
    ...state,
    updatedAt: report.generatedAt,
    lastCompletedRunAt: report.generatedAt,
    latestReportId: report.reportId,
    latestReportPath: path.basename(reportPath),
    latestPacketPath: path.basename(packetPath),
    latestCoveragePath: path.basename(coveragePath),
    latestDeviceHealthPath: deviceHealthPath ? path.basename(deviceHealthPath) : state.latestDeviceHealthPath || null,
  };
  const privacyIssues = assertNoKnownSecrets(JSON.stringify(nextState));
  if (privacyIssues.length) throw new Error(`retrospective state privacy gate rejected write: ${privacyIssues.join(', ')}`);
  await writePrivateJson(paths.statePath, nextState);
  return {
    state: nextState,
    reportPath,
    packetPath,
    coveragePath,
    deviceHealthPath,
    sharedDeviceHealthPath,
    deliveryPath,
    sharedDeliveryPath,
  };
}

export async function pruneRetrospectiveDerived(paths, options = {}) {
  const retentionDays = Math.max(1, Number(options.retentionDays || 180));
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const removed = [];
  for (const directory of [
    paths.reportsDir,
    paths.packetsDir,
    paths.semanticReviewsDir,
    paths.conversationReviewsDir,
    paths.ledgersDir,
  ]) {
    let entries = [];
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile() || entry.isSymbolicLink()) continue;
      const filePath = path.join(directory, entry.name);
      const stat = await fs.lstat(filePath).catch(() => null);
      if (!stat?.isFile() || stat.mtimeMs >= cutoff) continue;
      await fs.rm(filePath, { force: true });
      removed.push(filePath);
    }
  }
  return removed;
}

export async function readLatestRetrospectiveArtifact(paths, kind) {
  const state = await readRetrospectiveState(paths);
  const selected = kind === 'packet' ? state.latestPacketPath : state.latestReportPath;
  if (!selected) throw new Error(`no retrospective ${kind} has been generated`);
  const expectedRoot = kind === 'packet' ? paths.packetsDir : paths.reportsDir;
  const resolved = retrospectiveStoredArtifactPath(expectedRoot, selected, kind);
  return fs.readFile(resolved, 'utf8');
}
