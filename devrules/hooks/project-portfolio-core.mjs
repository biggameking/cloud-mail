import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  canonicalRepoPath,
  locationIdentityKey,
  loadProjectPortfolioAsync,
  loadProjectPortfolioSync,
  projectActiveDeviceId,
  resolveDeviceProfile,
  resolveProjectRecord,
} from './project-portfolio-records.mjs';
import {
  inspectProjectServiceUsageSync,
  serviceAccountIsUsable,
} from './project-service-account.mjs';
import {
  completeAcceptedProjectPendingDecision,
  enqueueProjectPendingDecision,
  isProjectPendingDecisionConsumerPrompt,
  listProjectPendingDecisions,
  resolveProjectPendingDecision,
  safePendingDecisionContext,
  unavailablePendingDecisionContext,
} from './project-portfolio-pending-decisions.mjs';

export * from './project-portfolio-records.mjs';
export {
  completeAcceptedProjectPendingDecision,
  enqueueProjectPendingDecision,
  isProjectPendingDecisionConsumerPrompt,
  listProjectPendingDecisions,
  resolveProjectPendingDecision,
} from './project-portfolio-pending-decisions.mjs';

const MIGRATION_SIGNAL = /(?:另(?:一)?台|其他|别的).{0,12}(?:设备|电脑|机器)|(?:转到|换到|迁移到).{0,20}(?:设备|电脑|机器|开发)|(?:设备|电脑|机器).{0,12}(?:接着|继续).{0,8}开发|\b(?:handoff|move|migrate|switch)\b.{0,30}\b(?:device|machine|computer)\b/i;
const REPLICA_DEVELOPMENT_SCHEMA_VERSION = 1;
const REPLICA_DEVELOPMENT_RECORD_TYPE = 'devrules-replica-development';
const REPLICA_REMINDER_DEFAULT_DAYS = 3;
const REPLICA_REMINDER_DEFAULT_INTERVAL_DAYS = 3;
const REPLICA_IDLE_RESET_DEFAULT_DAYS = 7;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

function oneLine(value) {
  const result = String(value || '').trim();
  return result && !/[\r\n]/.test(result) ? result : '';
}

function normalizedPrompt(value) {
  return String(value || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
}

function observedAt(options = {}) {
  const value = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
  if (!Number.isFinite(value.getTime())) throw new Error('replica development timestamp is invalid');
  return value.toISOString();
}

function replicaDevelopmentRoot(options = {}) {
  const env = options.env || process.env;
  const configured = oneLine(options.replicaDevelopmentRoot) || oneLine(env.DEVRULES_REPLICA_DEVELOPMENT_DIR);
  if (configured) return path.resolve(configured);
  const platform = options.platform || process.platform;
  if (platform === 'win32') {
    return path.join(
      env.LOCALAPPDATA || path.join(options.homeDir || os.homedir(), 'AppData', 'Local'),
      'devrules', 'replica-development',
    );
  }
  return path.join(
    env.XDG_STATE_HOME || path.join(options.homeDir || os.homedir(), '.local', 'state'),
    'devrules', 'replica-development',
  );
}

function safeReplicaDevelopmentRoot(options = {}) {
  const root = path.resolve(replicaDevelopmentRoot(options));
  const home = path.resolve(options.homeDir || os.homedir());
  if (root === home || root === path.parse(root).root) throw new Error(`unsafe replica development root: ${root}`);
  return root;
}

function positiveReplicaDays(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 365 ? parsed : fallback;
}

function replicaReminderConfig(options = {}) {
  const env = options.env || process.env;
  return {
    reminderDays: positiveReplicaDays(
      options.replicaReminderDays ?? env.DEVRULES_REPLICA_DEVELOPMENT_REMINDER_DAYS,
      REPLICA_REMINDER_DEFAULT_DAYS,
    ),
    reminderIntervalDays: positiveReplicaDays(
      options.replicaReminderIntervalDays ?? env.DEVRULES_REPLICA_DEVELOPMENT_REMINDER_INTERVAL_DAYS,
      REPLICA_REMINDER_DEFAULT_INTERVAL_DAYS,
    ),
    idleResetDays: positiveReplicaDays(
      options.replicaIdleResetDays ?? env.DEVRULES_REPLICA_DEVELOPMENT_IDLE_RESET_DAYS,
      REPLICA_IDLE_RESET_DEFAULT_DAYS,
    ),
  };
}

function replicaDevelopmentStateFile(registration, repoPath, options = {}) {
  const project = registration.projectRecord?.project;
  const currentDeviceId = registration.deviceRecord?.deviceProfile?.deviceId;
  const activeDeviceId = oneLine(registration.activeDeviceId) || projectActiveDeviceId(project);
  if (!project?.projectId || !currentDeviceId || !activeDeviceId) {
    throw new Error('replica development identity is incomplete');
  }
  const canonicalPath = canonicalRepoPath(repoPath);
  const identity = [project.projectId, currentDeviceId, activeDeviceId, canonicalPath].join('\0');
  const stateId = crypto.createHash('sha256').update(identity).digest('hex');
  return path.join(safeReplicaDevelopmentRoot(options), `${stateId}.json`);
}

function validReplicaDevelopmentState(value) {
  return value?.schemaVersion === REPLICA_DEVELOPMENT_SCHEMA_VERSION
    && value.recordType === REPLICA_DEVELOPMENT_RECORD_TYPE
    && oneLine(value.projectId)
    && path.isAbsolute(value.repoPath)
    && oneLine(value.deviceId)
    && oneLine(value.activeDeviceId)
    && Number.isFinite(Date.parse(value.startedAt))
    && Number.isFinite(Date.parse(value.lastObservedAt))
    && Number.isInteger(value.observationCount)
    && value.observationCount >= 1
    && (!value.lastReminderAt || Number.isFinite(Date.parse(value.lastReminderAt)))
    && Number.isInteger(value.reminderCount)
    && value.reminderCount >= 0;
}

function readReplicaDevelopmentState(filePath) {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  if (!validReplicaDevelopmentState(value)) throw new Error(`invalid replica development state: ${filePath}`);
  return value;
}

function writePrivateReplicaDevelopmentState(filePath, value) {
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(directory, 0o700); } catch { /* best effort */ }
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, {
    encoding: 'utf8', mode: 0o600, flag: 'wx',
  });
  fs.renameSync(temporary, filePath);
  try { fs.chmodSync(filePath, 0o600); } catch { /* best effort */ }
}

function withReplicaDevelopmentLock(filePath, operation) {
  const lockPath = `${filePath}.lock`;
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const descriptor = fs.openSync(lockPath, 'wx', 0o600);
  let ownedStat;
  try {
    ownedStat = fs.fstatSync(descriptor);
    fs.writeFileSync(descriptor, `${JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() })}\n`);
    return operation();
  } finally {
    fs.closeSync(descriptor);
    const currentStat = fs.lstatSync(lockPath, { throwIfNoEntry: false });
    if (ownedStat && currentStat?.dev === ownedStat.dev && currentStat.ino === ownedStat.ino) {
      fs.unlinkSync(lockPath);
    }
  }
}

export function observeReplicaDevelopment(registration, repoPath, options = {}) {
  if (registration?.checkoutRole !== 'replica' || registration.locationStatus !== 'replica') {
    return { status: 'not-applicable', reminder: false, elapsedDays: 0 };
  }
  const project = registration.projectRecord?.project;
  const currentDevice = registration.deviceRecord?.deviceProfile;
  const activeDeviceId = oneLine(registration.activeDeviceId) || projectActiveDeviceId(project);
  try {
    const now = observedAt(options);
    const { reminderDays, reminderIntervalDays, idleResetDays } = replicaReminderConfig(options);
    const filePath = replicaDevelopmentStateFile(registration, repoPath, options);
    const canonicalPath = canonicalRepoPath(repoPath);
    const result = withReplicaDevelopmentLock(filePath, () => {
      const existing = readReplicaDevelopmentState(filePath);
      if (existing && (existing.projectId !== project?.projectId
        || existing.repoPath !== canonicalPath
        || existing.deviceId !== currentDevice?.deviceId
        || existing.activeDeviceId !== activeDeviceId)) {
        throw new Error(`replica development state identity mismatch: ${filePath}`);
      }
      const next = existing
        ? {
          schemaVersion: existing.schemaVersion,
          recordType: existing.recordType,
          projectId: existing.projectId,
          repoPath: existing.repoPath,
          deviceId: existing.deviceId,
          activeDeviceId: existing.activeDeviceId,
          startedAt: existing.startedAt,
          lastObservedAt: existing.lastObservedAt,
          observationCount: existing.observationCount,
          lastReminderAt: existing.lastReminderAt || '',
          reminderCount: existing.reminderCount,
        }
        : {
          schemaVersion: REPLICA_DEVELOPMENT_SCHEMA_VERSION,
          recordType: REPLICA_DEVELOPMENT_RECORD_TYPE,
          projectId: project?.projectId || '',
          repoPath: canonicalPath,
          deviceId: currentDevice?.deviceId || '',
          activeDeviceId,
          startedAt: now,
          lastObservedAt: now,
          observationCount: 0,
          lastReminderAt: '',
          reminderCount: 0,
        };
      const nowMs = Date.parse(now);
      const lastObservedMs = Date.parse(next.lastObservedAt);
      if (existing && Number.isFinite(lastObservedMs) && nowMs < lastObservedMs) {
        throw new Error('replica development clock moved backwards');
      }
      if (existing && Number.isFinite(lastObservedMs)
        && nowMs - lastObservedMs > idleResetDays * DAY_IN_MS) {
        next.startedAt = now;
        next.lastReminderAt = '';
        next.observationCount = 0;
        next.reminderCount = 0;
      }
      next.lastObservedAt = now;
      next.observationCount += 1;
      const elapsedDays = Math.max(0, (Date.parse(now) - Date.parse(next.startedAt)) / DAY_IN_MS);
      const lastReminderMs = next.lastReminderAt ? Date.parse(next.lastReminderAt) : NaN;
      const reminder = elapsedDays >= reminderDays
        && (!Number.isFinite(lastReminderMs) || Date.parse(now) - lastReminderMs >= reminderIntervalDays * DAY_IN_MS);
      if (reminder) {
        next.lastReminderAt = now;
        next.reminderCount += 1;
      }
      if (!validReplicaDevelopmentState(next)) throw new Error('replica development state is invalid');
      writePrivateReplicaDevelopmentState(filePath, next);
      return { reminder, elapsedDays, state: next };
    });
    return {
      status: 'recorded',
      reminder: result.reminder,
      elapsedDays: result.elapsedDays,
      reminderDays,
      reminderIntervalDays,
      idleResetDays,
    };
  } catch (error) {
    return {
      status: 'unavailable',
      reminder: false,
      elapsedDays: 0,
      reason: error?.code === 'EEXIST' ? 'state-lock-held' : 'state-read-or-write-failed',
    };
  }
}

function multiDeviceDevelopmentContext(registration) {
  if (registration?.status !== 'device-mismatch' || !registration.developmentEligible) return '';
  const project = registration.projectRecord?.project;
  const currentDevice = registration.deviceRecord?.deviceProfile;
  const activeDevice = registration.assignedDeviceRecord?.deviceProfile;
  const projectId = project?.projectId || '';
  const currentDeviceId = registration.currentDeviceId || currentDevice?.deviceId || registration.runtimeDeviceId || '';
  const currentDeviceName = registration.currentDeviceName || currentDevice?.displayName || currentDeviceId;
  const activeDeviceId = registration.primaryDeviceId || registration.activeDeviceId || '';
  const activeDeviceName = registration.primaryDeviceName || activeDevice?.displayName || activeDeviceId || '未识别';
  const parts = [
    `[devrules 多设备开发通道] ${project?.displayName || projectId} 当前运行设备是 ${currentDeviceName}（${currentDeviceId}）；项目主要同步设备是 ${activeDeviceName}（${activeDeviceId}）。主要同步设备只用于 GitHub 同步辨识与交接，不限制当前设备开发；提交或推送前按当前设备与上游状态核对，不自动改写主要同步设备记录。`,
    '进入修改或写入前运行 devrules projects inspect --repo . --json 和 devrules repo preflight --repo . --fetch --json；只有工作区干净且仅 behind 时才用 git pull --ff-only，同步失败、dirty、ahead 或 diverged 时保留现场并先审查。默认在主工作目录的默认分支上开发，小步提交并及时推送；主工作目录不要切换到其他分支。只有同一项目已有其他任务在进行、改动长且有风险或仓库要求 PR 时，才用独立 worktree 从最新远端默认分支开短分支，验证后尽快合回；每次提交推送收尾时运行 devrules repo tidy-lanes --repo . --apply 清理已合并的分支和工作文件夹，未合并的分支要合回或说明保留原因；项目允许或用户明确授权时再创建 Draft PR。',
  ];
  return parts.join(' ');
}

function latestMigrationByProject(portfolio) {
  const byMigration = new Map();
  for (const record of portfolio.events || []) {
    const list = byMigration.get(record.event.migrationId) || [];
    list.push(record.event);
    byMigration.set(record.event.migrationId, list);
  }
  const result = new Map();
  for (const events of byMigration.values()) {
    events.sort((left, right) => left.sequence - right.sequence);
    const last = events.at(-1);
    if (last && !['migration-completed', 'migration-cancelled'].includes(last.eventType)) result.set(last.projectId, last);
  }
  return result;
}

export async function inspectProjectRegistrationAsync(repoPath, options = {}) {
  const registryRoot = oneLine(options.registryRoot) || resolvePortfolioSourceRootSync(options);
  if (options.portfolio || !registryRoot) return inspectProjectRegistration(repoPath, options);
  const portfolio = await loadProjectPortfolioAsync(registryRoot);
  return inspectProjectRegistration(repoPath, { ...options, registryRoot, portfolio });
}

export function isProjectRegistrationDevelopmentEligible(registration) {
  if (!registration || typeof registration !== 'object') return false;
  if (registration.status === 'registered') return true;
  // The project's activeDeviceId is the primary Git/synchronization anchor,
  // not an exclusive development location. A known current device may work
  // on the project even when it differs from that anchor; the mismatch is
  // reported as advisory evidence and must not be used to block the task.
  return registration.status === 'device-mismatch'
    && Boolean(registration.currentDeviceId)
    && Boolean(registration.activeDeviceId);
}

export function inspectProjectRegistration(repoPath, options = {}) {
  const registryRoot = oneLine(options.registryRoot) || resolvePortfolioSourceRootSync(options);
  if (!options.portfolio && !registryRoot) {
    return {
      status: 'portfolio-unavailable',
      portfolio: null,
      runtimeDeviceId: oneLine(options.runtimeDeviceId) || currentRuntimeDeviceId(options),
      developmentEligible: false,
      advisory: '全局项目表不可用：当前设备尚未配置 devrules 权威源。请先完成设备注册，不要从当前目录推断项目归属。',
    };
  }
  const portfolio = options.portfolio || loadProjectPortfolioSync(registryRoot);
  if (portfolio.status !== 'pass') return { status: 'portfolio-invalid', portfolio, developmentEligible: false, advisory: '全局项目表校验失败；停止推断项目归属并先修复记录。' };
  const runtimeDeviceId = oneLine(options.runtimeDeviceId) || currentRuntimeDeviceId(options);
  const deviceRecord = resolveDeviceProfile(portfolio, runtimeDeviceId);
  const match = resolveProjectRecord(portfolio, '', { repoPath, platform: options.platform });
  if (!deviceRecord) {
    return {
      status: 'device-unregistered',
      portfolio,
      runtimeDeviceId,
      projectRecord: match?.record || null,
      developmentEligible: false,
      advisory: `当前物理设备 ${runtimeDeviceId} 尚未绑定到全局设备表。请用 devrules projects device-bind --device <设备名> --apply 完成绑定。`,
    };
  }
  if (!match) {
    return {
      status: 'project-unregistered',
      portfolio,
      runtimeDeviceId,
      deviceRecord,
      developmentEligible: false,
      advisory: `当前项目 ${path.basename(canonicalRepoPath(repoPath))} 不在全局维护范围。请询问用户是否添加；确认后运行 devrules projects add --name ${JSON.stringify(path.basename(repoPath))} --repo ${JSON.stringify(canonicalRepoPath(repoPath))} --device ${JSON.stringify(deviceRecord.deviceProfile.deviceId)} --apply。`,
    };
  }
  const project = match.record.project;
  if (['archived', 'excluded'].includes(project.maintenanceStatus)) {
    return {
      status: 'outside-maintenance',
      portfolio,
      runtimeDeviceId,
      deviceRecord,
      projectRecord: match.record,
      matchBasis: match.matchBasis,
      developmentEligible: false,
      advisory: `项目 ${project.displayName} 已标记为 ${project.maintenanceStatus}，当前不属于维护范围。`,
    };
  }
  const activeDeviceId = projectActiveDeviceId(project);
  const assigned = resolveDeviceProfile(portfolio, activeDeviceId);
  const currentDeviceId = deviceRecord.deviceProfile.deviceId;
  const deviceMatch = activeDeviceId === currentDeviceId;
  const currentLocationKey = locationIdentityKey({
    deviceId: deviceRecord.deviceProfile.deviceId,
    path: canonicalRepoPath(repoPath),
  }, options.platform);
  const exactLocation = (project.locations || []).find((location) => (
    locationIdentityKey(location, options.platform) === currentLocationKey
  )) || null;
  const locationStatus = exactLocation?.status || '';
  let checkoutRole = locationStatus || 'unclaimed';
  if (locationStatus === 'replica') {
    checkoutRole = activeDeviceId === deviceRecord.deviceProfile.deviceId
      ? 'local-replica'
      : 'replica';
  } else if (locationStatus === 'active' && activeDeviceId === deviceRecord.deviceProfile.deviceId) {
    checkoutRole = 'active';
  }
  if (activeDeviceId !== deviceRecord.deviceProfile.deviceId) {
    return {
      status: 'device-mismatch',
      portfolio,
      runtimeDeviceId,
      deviceRecord,
      projectRecord: match.record,
      assignedDeviceRecord: assigned,
      matchBasis: match.matchBasis,
      locationClaimNeeded: match.matchBasis !== 'exact-path',
      activeDeviceId,
      locationStatus,
      checkoutRole,
      primaryDeviceId: activeDeviceId,
      primaryDeviceName: assigned?.deviceProfile?.displayName || activeDeviceId,
      currentDeviceId,
      currentDeviceName: deviceRecord.deviceProfile.displayName,
      deviceMatch,
      developmentEligible: true,
      advisory: `项目 ${project.displayName} 的主要同步设备是 ${assigned?.deviceProfile?.displayName || activeDeviceId}（${activeDeviceId}）；当前运行设备是 ${deviceRecord.deviceProfile.displayName}（${currentDeviceId}）。已按当前设备识别，允许直接开发；提交或推送前按 Git 多设备同步流程核对上游与分支，不自动改写主要同步设备记录。`,
    };
  }
  const migration = latestMigrationByProject(portfolio).get(project.projectId) || null;
  const locationUnclaimed = match.matchBasis !== 'exact-path';
  const status = migration ? 'migration-pending' : locationUnclaimed ? 'location-unclaimed' : 'registered';
  return {
    status,
    portfolio,
    runtimeDeviceId,
    deviceRecord,
    projectRecord: match.record,
    matchBasis: match.matchBasis,
    locationClaimNeeded: locationUnclaimed,
    activeDeviceId,
    locationStatus,
    checkoutRole,
    primaryDeviceId: activeDeviceId,
    primaryDeviceName: assigned?.deviceProfile?.displayName || activeDeviceId,
    currentDeviceId,
    currentDeviceName: deviceRecord.deviceProfile.displayName,
    deviceMatch,
    developmentEligible: status === 'registered',
    migration,
    advisory: migration
      ? `项目 ${project.displayName} 有未完成迁移 ${migration.migrationId}（当前阶段 ${migration.eventType}）。继续开发前先核对迁移状态。`
      : locationUnclaimed
        ? `已识别项目 ${project.displayName}，但当前路径尚未登记。普通开发/子任务将其视为临时 checkout，不得运行 projects claim；请由专门的项目维护任务在明确逻辑项目后登记此副本。`
        : '',
  };
}

export function currentRuntimeDeviceId(options = {}) {
  const env = options.env || process.env;
  const raw = env.DEVRULES_DEVICE_ID || env.COMPUTERNAME || options.hostname || os.hostname() || 'unknown-device';
  return String(raw).trim().toLocaleLowerCase('en-US')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'unknown-device';
}

function runtimeConfigPath(options = {}) {
  const env = options.env || process.env;
  if (env.DEVRULES_RUNTIME_CONFIG) return path.resolve(env.DEVRULES_RUNTIME_CONFIG);
  if ((options.platform || process.platform) === 'win32') {
    return path.join(env.LOCALAPPDATA || path.join(options.homeDir || os.homedir(), 'AppData', 'Local'), 'devrules', 'runtime.json');
  }
  return path.join(env.XDG_CONFIG_HOME || path.join(options.homeDir || os.homedir(), '.config'), 'devrules', 'runtime.json');
}

export function resolvePortfolioSourceRootSync(options = {}) {
  const env = options.env || process.env;
  if (oneLine(options.registryRoot)) return path.resolve(options.registryRoot);
  if (oneLine(env.DEVRULES_SOURCE_ROOT)) return path.resolve(env.DEVRULES_SOURCE_ROOT);
  try {
    const config = JSON.parse(fs.readFileSync(runtimeConfigPath(options), 'utf8'));
    if (oneLine(config.sourceRoot)) return path.resolve(config.sourceRoot);
    if (oneLine(config.templateRoot)) return path.resolve(config.templateRoot);
  } catch {
    // Missing device configuration makes the portfolio unavailable, not fatal.
  }
  return '';
}

export function migrationIntentSignal(prompt, portfolio) {
  const text = normalizedPrompt(prompt);
  if (!text || !MIGRATION_SIGNAL.test(text)) return null;
  const target = (portfolio?.deviceProfiles || []).find((record) => {
    const profile = record.deviceProfile || {};
    return [profile.displayName, ...(profile.aliases || [])]
      .filter(Boolean)
      .some((name) => text.toLocaleLowerCase('en-US').includes(String(name).toLocaleLowerCase('en-US')));
  }) || null;
  return { signalClass: 'cross-device-development', targetDeviceRecord: target };
}

export function projectMigrationIntentDirectory(options = {}) {
  const env = options.env || process.env;
  if (oneLine(env.DEVRULES_PROJECT_MIGRATION_INTENT_DIR)) return path.resolve(env.DEVRULES_PROJECT_MIGRATION_INTENT_DIR);
  if ((options.platform || process.platform) === 'win32') {
    return path.join(env.LOCALAPPDATA || path.join(options.homeDir || os.homedir(), 'AppData', 'Local'), 'devrules', 'project-migration-intents');
  }
  return path.join(env.XDG_CONFIG_HOME || path.join(options.homeDir || os.homedir(), '.config'), 'devrules', 'project-migration-intents');
}

export function captureProjectMigrationIntent(repoPath, prompt, options = {}) {
  const registration = inspectProjectRegistration(repoPath, options);
  const signal = registration.portfolio ? migrationIntentSignal(prompt, registration.portfolio) : null;
  if (!signal || !['registered', 'location-unclaimed'].includes(registration.status)
    || !registration.projectRecord || !registration.deviceRecord) {
    return { captured: false, registration, signal };
  }
  const project = registration.projectRecord.project;
  const target = signal.targetDeviceRecord?.deviceProfile || null;
  const observedAt = (options.now instanceof Date ? options.now : new Date()).toISOString();
  const promptHash = crypto.createHash('sha256').update(normalizedPrompt(prompt)).digest('hex');
  const seed = [project.projectId, currentRuntimeDeviceId(options), oneLine(options.sessionId), promptHash].join('\0');
  const intentId = `intent-${crypto.createHash('sha256').update(seed).digest('hex').slice(0, 20)}`;
  const receipt = {
    schemaVersion: 1,
    recordType: 'project-migration-intent',
    status: 'pending',
    intentId,
    projectId: project.projectId,
    fromDeviceId: registration.deviceRecord.deviceProfile.deviceId,
    toDeviceId: target?.deviceId || '',
    detectedAt: observedAt,
    sourceSurface: oneLine(options.surface) || 'agent',
    signalClass: signal.signalClass,
    promptHash: `sha256:${promptHash}`,
    repoPath: canonicalRepoPath(repoPath),
  };
  const directory = projectMigrationIntentDirectory(options);
  const filePath = path.join(directory, `${intentId}.json`);
  let storedReceipt = receipt;
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(directory, 0o700); } catch { /* best effort */ }
  try {
    fs.writeFileSync(filePath, `${JSON.stringify(receipt, null, 2)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    const existing = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (existing?.intentId !== intentId || existing?.recordType !== 'project-migration-intent') {
      throw new Error(`migration intent collision at ${filePath}`);
    }
    if (existing.status === 'recorded') {
      return { captured: false, alreadyRecorded: true, receipt: existing, filePath, registration, signal };
    }
    storedReceipt = existing;
  }
  return { captured: true, receipt: storedReceipt, filePath, registration, signal };
}

function registrationPendingDecision(repoPath, registration) {
  const project = registration.projectRecord?.project || null;
  const device = registration.deviceRecord?.deviceProfile || null;
  const base = {
    repoPath,
    projectId: project?.projectId || '',
    deviceId: device?.deviceId || registration.runtimeDeviceId || '',
  };
  if (registration.status === 'portfolio-unavailable' || registration.status === 'portfolio-invalid') {
    return {
      ...base,
      kind: 'portfolio-maintenance',
      subjectKey: registration.status,
      question: 'Restore or select the authoritative project portfolio before changing portfolio state.',
      recommendedAction: 'Process from a dedicated project-maintenance task; ordinary product work remains independent.',
    };
  }
  if (registration.status === 'device-unregistered') {
    return {
      ...base,
      kind: 'device-governance',
      subjectKey: `device:${registration.runtimeDeviceId || 'unknown'}`,
      question: 'Decide the explicit device-profile binding for this runtime device.',
      recommendedAction: 'Use the existing device-bind owner after exact device identity is established.',
    };
  }
  if (registration.status === 'project-unregistered') {
    return {
      ...base,
      kind: 'project-registration',
      subjectKey: `repo:${canonicalRepoPath(repoPath)}`,
      question: 'Decide whether this exact repository belongs in the maintained project portfolio.',
      recommendedAction: 'Use the existing projects add owner only after the maintenance decision is resolved.',
    };
  }
  if (registration.status === 'outside-maintenance') {
    return {
      ...base,
      kind: 'project-maintenance-status',
      subjectKey: `status:${project?.maintenanceStatus || 'unknown'}`,
      question: 'Decide whether the recorded project maintenance status should change.',
      recommendedAction: 'Preserve the current status until a dedicated maintenance task resolves it.',
    };
  }
  if (registration.status === 'device-mismatch') {
    return {
      ...base,
      kind: 'project-location',
      subjectKey: `device-mismatch:${registration.runtimeDeviceId || 'unknown'}`,
      question: 'Reconcile this repository location without changing the active development device implicitly.',
      recommendedAction: 'Claim only the exact copy; for an explicitly authorized same-owner promotion on the target runtime use projects move --user-authorized, otherwise use the normal migration workflow.',
    };
  }
  if (registration.status === 'location-unclaimed') {
    return {
      ...base,
      kind: 'project-location',
      subjectKey: `location:${canonicalRepoPath(repoPath)}`,
      question: 'Reconcile the recognized project with this exact unclaimed repository location.',
      recommendedAction: 'Use the existing projects claim owner from a dedicated maintenance task.',
    };
  }
  if (registration.status === 'migration-pending') {
    return {
      ...base,
      kind: 'device-migration',
      subjectKey: `migration:${registration.migration?.migrationId || project?.projectId || 'unknown'}`,
      question: 'Process the existing project migration at its recorded current stage.',
      recommendedAction: 'Use the append-only migration owner; do not infer destination readiness from the business task.',
    };
  }
  return null;
}

function queueDecision(input, options) {
  try {
    return enqueueProjectPendingDecision({
      ...input,
      sourceSurface: options.surface,
      sourceSessionRef: options.sessionId,
    }, {
      dataRoot: options.decisionDataRoot,
      homeDir: options.homeDir,
      now: options.now,
    });
  } catch {
    return { applied: false, status: 'queue-unavailable' };
  }
}

export function projectPortfolioPromptContext(repoPath, prompt, options = {}) {
  if (!repoPath) return '';
  const promptText = oneLine(prompt);
  const isConsumer = isProjectPendingDecisionConsumerPrompt(promptText);
  let queueUnavailable = false;
  const recordDecision = (input) => {
    if (queueDecision(input, options)?.status === 'queue-unavailable') queueUnavailable = true;
  };
  const consumerContext = () => {
    if (!isConsumer) return '';
    if (queueUnavailable) return unavailablePendingDecisionContext();
    return safePendingDecisionContext(repoPath, options);
  };
  try {
    const registration = inspectProjectRegistration(repoPath, options);
    const registrationDecision = promptText && registration.status !== 'device-mismatch'
      ? registrationPendingDecision(repoPath, registration)
      : null;
    if (registrationDecision) recordDecision(registrationDecision);
    const intent = promptText && registration.portfolio
      ? captureProjectMigrationIntent(repoPath, promptText, { ...options, portfolio: registration.portfolio })
      : null;
    if (intent?.receipt) {
      recordDecision({
        repoPath,
        projectId: intent.receipt.projectId,
        deviceId: intent.receipt.fromDeviceId,
        kind: 'device-migration',
        subjectKey: `intent:${intent.receipt.intentId}`,
        question: intent.receipt.toDeviceId
          ? `Reconcile the captured project migration intent to ${intent.receipt.toDeviceId}.`
          : 'Resolve the destination for the captured cross-device development intent.',
        recommendedAction: `Use the existing projects intent-apply owner for ${intent.filePath}.`,
      });
    }
    const project = registration.projectRecord?.project;
    const currentDeviceId = registration.deviceRecord?.deviceProfile?.deviceId;
    if (project && currentDeviceId) {
      if (promptText && ['registered', 'location-unclaimed', 'migration-pending'].includes(registration.status)) {
        const usage = inspectProjectServiceUsageSync(repoPath);
        const currentMappings = (project.serviceAccounts || [])
          .filter((entry) => entry.deviceId === currentDeviceId);
        const pendingProviders = usage.providers
          .filter((usageEntry) => {
            const mapping = currentMappings.find((entry) => entry.provider === usageEntry.provider);
            return !mapping || !serviceAccountIsUsable(mapping);
          })
          .map((usageEntry) => usageEntry.provider);
        for (const provider of pendingProviders) {
          recordDecision({
            repoPath,
            projectId: project.projectId,
            deviceId: currentDeviceId,
            kind: 'service-account-identity',
            subjectKey: `${project.projectId}:${currentDeviceId}:${provider}`,
            question: `Resolve the non-secret ${provider} login identity for this project and device.`,
            recommendedAction: 'Use projects service-account set without reading or recording tokens, keys, cookies, or passwords.',
          });
        }
      }
    }
    return [options.includeDevelopmentContext === false ? '' : multiDeviceDevelopmentContext(registration), consumerContext()]
      .filter(Boolean)
      .join(' ');
  } catch (error) {
    if (promptText) {
      recordDecision({
        repoPath,
        kind: 'portfolio-maintenance',
        subjectKey: 'portfolio-observation-failed',
        question: 'Diagnose the project portfolio observation failure from the dedicated maintenance lane.',
        recommendedAction: 'Keep the originating business task independent; do not infer or mutate project governance state.',
      });
    }
    return consumerContext();
  }
}
