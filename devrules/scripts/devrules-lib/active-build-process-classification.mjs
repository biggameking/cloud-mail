export const LANES = [
  'rust', 'swift', 'gradle', 'xcode', 'simulator', 'web', 'tests',
  'android', 'emulator', 'controller', 'instrumentation',
];
export const MOBILE_HEAVY_LANES = new Set([
  'xcode', 'gradle', 'swift', 'rust', 'simulator', 'android', 'emulator', 'controller', 'instrumentation',
]);
export const MOBILE_UNIT_KIND_ORDER = [
  'simulator', 'emulator', 'xcode', 'gradle', 'instrumentation', 'swift', 'rust', 'controller', 'android',
];
export const ACTIVE_CPU_PERCENT_THRESHOLD = 0.5;
export const PROCESS_STARTUP_GRACE_SECONDS = 180;

export function basename(value) {
  const text = String(value || '');
  return text.split(/[\\/]/).pop() || '';
}

function rawCommandText(item) {
  return String(item.args || item.commandLine || item.command || '').trim();
}

function firstCommandToken(text) {
  const match = String(text || '').trim().match(/^(?:"([^"]*)"|'([^']*)'|(\S+))/);
  return String(match?.[1] || match?.[2] || match?.[3] || '').trim();
}

function finiteOrNull(value) {
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function parseDuration(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const dayMatch = text.match(/^(\d+)-(\d+):(\d+):(\d+(?:\.\d+)?)$/);
  if (dayMatch) {
    return Number(dayMatch[1]) * 86_400
      + Number(dayMatch[2]) * 3_600
      + Number(dayMatch[3]) * 60
      + Number(dayMatch[4]);
  }
  const parts = text.split(':').map(Number);
  if (parts.some((part) => !Number.isFinite(part))) return null;
  if (parts.length === 3) return parts[0] * 3_600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts.length === 1 ? parts[0] : null;
}

function canonicalProcessName(name, text) {
  const raw = `${name} ${text}`;
  const commandToken = firstCommandToken(text);
  const commandName = basename(commandToken).trim();
  // A managed heavy-run controller carries the pending child executable in
  // its argv (for example, a Node waiter whose arguments include
  // `xcodebuild`).  Its identity is the controller executable, not the
  // command it is waiting to spawn; otherwise liveness reconciliation can
  // park a live waiter as a falsely mismatched xcodebuild process.
  const managedHeavyRunner = (
    /(?:^|[\\/"'\s])idle-resource-maintenance\.mjs(?:\s|$)/i.test(raw)
      && /(?:^|\s)(?:artifact-run|heavy-run)(?:\s|$)/i.test(raw)
  ) || (
    /(?:^|[\\/"'\s])devrules(?:-legacy)?(?:\.mjs)?(?:\s|$)/i.test(raw)
      && /(?:^|\s)idle\s+heavy-run(?:\s|$)/i.test(raw)
  );
  if (managedHeavyRunner && commandName) return commandName;
  if (/CoreSimulatorService/i.test(raw)) return 'CoreSimulatorService';
  if (/SimAudioProcessorService/i.test(raw)) return 'SimAudioProcessorService';
  if (/SimulatorTrampoline/i.test(raw)) return 'SimulatorTrampoline';
  if (/qemu-system(?:-[a-z0-9_.-]+)?/i.test(raw)) return 'qemu-system';
  if (/GradleDaemon/i.test(raw)) return 'GradleDaemon';
  if (/flutter_tools\.snapshot|dart-sdk[\\/]bin[\\/]dart|dartvm/i.test(raw)) return 'dartvm';
  if (/(?:^|[\s/])xcodebuild(?:[\s/]|$)/i.test(raw)) return 'xcodebuild';
  if (/(?:^|[\s/])xctest(?:[\s/]|$)/i.test(raw)) return 'xctest';
  if (/(?:^|[\s/])adb(?:\.exe)?(?:[\s/]|$)/i.test(raw)) return 'adb';
  const normalized = basename(name || '').trim();
  // macOS `ps comm=` truncates long executable paths (for example
  // `/opt/homebrew/Cellar/node/.../node` becomes `/opt/homebrew/Ce`).
  // Prefer the basename of a path-bearing argv[0] when the reported comm
  // value is path-like; otherwise keep the stable comm name. Command text is
  // used only for bounded identity normalization and is never emitted.
  if (commandName && /[\\/]/.test(commandToken) && /[\\/]/.test(String(name || ''))) {
    return commandName;
  }
  return normalized || commandName || 'unknown';
}

function processName(item) {
  return canonicalProcessName(
    item.name || item.command || item.executable || '',
    rawCommandText(item),
  ).toLowerCase();
}

function executableMatches(name, bases) {
  return bases.some((base) => name === base || name === `${base}.exe`);
}

const commandMatchers = new Map();
function commandExecutableMatches(text, bases) {
  const key = bases.join('|');
  let matcher = commandMatchers.get(key);
  if (!matcher) {
    const escaped = bases.map((base) => String(base).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    matcher = new RegExp(`(?:^|[\\\\/"'\\s])(?:${escaped})(?:\\.exe|\\.cmd|\\.bat)?(?=\\s|$|["'])`, 'i');
    commandMatchers.set(key, matcher);
  }
  return matcher.test(text);
}

function firstCapture(text, patterns) {
  for (const pattern of patterns) {
    const match = String(text || '').match(pattern);
    if (match?.[1]) return match[1].trim();
  }
  return '';
}

function extractSerial(rawText) {
  const text = String(rawText || '');
  return firstCapture(text, [
    /(?:^|[\s"'])--?(?:serial|device(?:-id)?)(?:=|\s+)([A-Za-z0-9_.:-]+)/i,
    /(?:^|[\s"'])ANDROID_SERIAL=([A-Za-z0-9_.:-]+)/i,
    /\b(emulator-\d+)\b/i,
  ]);
}

function hasExplicitControllerTarget(rawText) {
  const text = String(rawText || '');
  return Boolean(firstCapture(text, [
    /(?:^|[\s"'])--?serial(?:=|\s+)([A-Za-z0-9_.:-]+)/i,
    /(?:^|[\s"'])ANDROID_SERIAL=([A-Za-z0-9_.:-]+)/i,
    /\b(emulator-\d+)\b/i,
  ]) || extractAvdName(text));
}

function extractAvdName(rawText) {
  const text = String(rawText || '');
  return firstCapture(text, [
    /(?:^|[\s"'])--?avd(?:=|\s+)([A-Za-z0-9_.-]+)/i,
    /(?:^|[\\/])([A-Za-z0-9_.-]+)\.avd(?:[\\/]|$)/i,
    /(?:^|[\s"'])avd(?:name)?(?:=|:|\s+)([A-Za-z0-9_.-]+)/i,
  ]);
}

function extractFlagValue(rawText, flag) {
  const escapedFlag = String(flag).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = String(rawText || '').match(new RegExp(
    `(?:^|[\\s"'])${escapedFlag}(?:=|\\s+)(?:"([^"]+)"|'([^']+)'|([^\\s"']+))`,
    'i',
  ));
  return match ? String(match[1] || match[2] || match[3] || '').trim() : '';
}

function xcodeTargetMetadata(rawText) {
  const projectFile = extractFlagValue(rawText, '-project');
  const workspaceFile = extractFlagValue(rawText, '-workspace');
  const scheme = extractFlagValue(rawText, '-scheme');
  const destination = extractFlagValue(rawText, '-destination');
  const projectName = basename(projectFile || workspaceFile)
    .replace(/\.(?:xcodeproj|xcworkspace)$/i, '')
    .trim();
  // `xcodebuild` commonly receives an unquoted destination value such as
  // `platform=iOS Simulator,id=<UDID>`, so the generic flag parser stops at
  // `platform=iOS`. Extract the UDID from the complete argv text as a safe,
  // bounded target hint instead.
  const destinationUdid = firstCapture(`${destination} ${rawText}`, [
    /(?:^|[\s,])id=([A-F0-9-]{36})(?=$|[\s,])/i,
  ]);
  const target = {};
  if (projectName) target.projectName = projectName;
  if (scheme) target.scheme = scheme;
  if (destinationUdid) target.destinationUdid = destinationUdid.toUpperCase();
  return Object.keys(target).length > 0 ? target : null;
}

export function processRootPid(pid, byPid) {
  let current = Number(pid || 0);
  const visited = new Set();
  while (current > 0 && !visited.has(current)) {
    visited.add(current);
    const entry = byPid.get(current);
    const parent = Number(entry?.ppid || 0);
    if (!entry || parent <= 0 || parent === current || !byPid.has(parent)) break;
    current = parent;
  }
  return current > 0 ? current : Number(pid || 0);
}

export function normalizedProcess(item) {
  const pid = Number(item.pid || item.processId || 0);
  const rawText = rawCommandText(item);
  const cpuPercent = finiteOrNull(item.cpuPercent ?? item.cpu ?? item.percentCpu);
  const rssBytes = finiteOrNull(item.rssBytes)
    ?? ((finiteOrNull(item.rssKb) ?? finiteOrNull(item.rss)) !== null
      ? (finiteOrNull(item.rssKb) ?? finiteOrNull(item.rss)) * 1024
      : finiteOrNull(item.workingSetSize));
  const elapsedSeconds = finiteOrNull(item.elapsedSeconds) ?? parseDuration(item.etime);
  const kernelModeTime = finiteOrNull(item.kernelModeTime);
  const userModeTime = finiteOrNull(item.userModeTime);
  const cpuTimeSeconds = finiteOrNull(item.cpuTimeSeconds)
    ?? parseDuration(item.cpuTime || item.time)
    ?? (kernelModeTime !== null || userModeTime !== null
      ? ((kernelModeTime ?? 0) + (userModeTime ?? 0)) / 10_000_000
      : null);
  const state = String(item.state || item.executionState || '').trim();
  const startTime = String(item.startTime || item.creationDate || '').trim();
  const threadCount = finiteOrNull(item.threadCount);
  return {
    item,
    pid,
    ppid: Number(item.ppid || item.parentProcessId || 0),
    pgid: Number(item.pgid || item.processGroupId || 0),
    name: processName({ ...item, args: rawText }) || 'unknown',
    rawText,
    state,
    cpuPercent,
    rssBytes,
    elapsedSeconds,
    cpuTimeSeconds,
    startTime,
    threadCount,
    metricsAvailable: [cpuPercent, rssBytes, elapsedSeconds, cpuTimeSeconds, threadCount].some((value) => value !== null),
  };
}

function processIsRecentlyStarted(entry, nowMs = Date.now(), graceSeconds = PROCESS_STARTUP_GRACE_SECONDS) {
  if (Number.isFinite(entry.elapsedSeconds)) return entry.elapsedSeconds <= graceSeconds;
  const startedAt = Date.parse(entry.startTime || '');
  return Number.isFinite(startedAt) && nowMs - startedAt <= graceSeconds * 1000;
}

function processHasRecentActivity(entry, cpuPercentThreshold = ACTIVE_CPU_PERCENT_THRESHOLD) {
  const state = String(entry.state || '').trim().toUpperCase();
  return ['R', 'U', 'D'].includes(state)
    || (Number.isFinite(entry.cpuPercent) && entry.cpuPercent >= cpuPercentThreshold);
}

function classifyProcessActivity(entry, lanes, {
  gradleDaemonOnly = false,
  nowMs = Date.now(),
  activityCpuPercentThreshold = ACTIVE_CPU_PERCENT_THRESHOLD,
  processStartupGraceSeconds = PROCESS_STARTUP_GRACE_SECONDS,
} = {}) {
  const text = entry.rawText.toLowerCase();
  const name = entry.name.toLowerCase();
  const state = String(entry.state || '').trim().toUpperCase();
  const zombie = state.startsWith('Z') || state === 'DEAD' || state === 'EXITED';
  const recent = processHasRecentActivity(entry, activityCpuPercentThreshold);
  const young = processIsRecentlyStarted(entry, nowMs, processStartupGraceSeconds);
  const explicitXcode = lanes.includes('xcode');
  const explicitGradle = lanes.includes('gradle') && !gradleDaemonOnly;
  const explicitInstrumentation = lanes.includes('instrumentation') && !gradleDaemonOnly;
  const explicitControllerWork = /\bdevicectl\b[^\n]*\bdevice\s+(?:install|uninstall)\s+app\b/i.test(text);
  const simulatorService = /(?:coresimulatorservice|simulatortrampoline|simaudioprocessorservice)/i.test(`${name} ${text}`);
  const emulatorRuntime = lanes.includes('emulator');
  const simulatorRuntime = lanes.includes('simulator') && !simulatorService;

  if (zombie) return { state: 'residual', reason: 'process is exiting or zombie', evidence: ['terminal-process-state'] };
  if (entry.item?.unknownController === true) {
    return { state: 'unknown', reason: 'controller identity is explicitly unresolved', evidence: ['unknown-controller'] };
  }
  if (simulatorService) return { state: 'residual', reason: 'persistent Simulator service without a user-facing runtime command', evidence: ['known-daemon-signature'] };
  if (emulatorRuntime) {
    return recent || young
      ? { state: 'active', reason: 'emulator is starting or consuming recent CPU', evidence: ['runtime-state-or-cpu'] }
      : { state: 'steady', reason: 'emulator runtime is resident but not recently active', evidence: ['resident-runtime', 'low-recent-cpu'] };
  }
  if (explicitXcode) return { state: 'active', reason: 'live Xcode build/test executable', evidence: ['explicit-build-executable'] };
  if (explicitGradle || explicitInstrumentation) {
    return { state: 'active', reason: 'explicit build or instrumentation command', evidence: ['explicit-work-command'] };
  }
  if (explicitControllerWork) {
    return { state: 'active', reason: 'explicit device controller mutation command', evidence: ['explicit-controller-command'] };
  }
  if (gradleDaemonOnly) {
    return recent || young
      ? { state: 'active', reason: 'Gradle daemon has recent execution activity', evidence: ['known-daemon-signature', 'runtime-state-or-cpu'] }
      : { state: 'residual', reason: 'idle Gradle daemon without an active client command', evidence: ['known-daemon-signature', 'low-recent-cpu'] };
  }
  if (simulatorRuntime) {
    return recent || young
      ? { state: 'active', reason: 'Simulator runtime has recent execution activity', evidence: ['runtime-state-or-cpu'] }
      : { state: 'steady', reason: 'Simulator runtime is resident but not recently active', evidence: ['resident-runtime', 'low-recent-cpu'] };
  }
  if (lanes.includes('controller') || lanes.includes('android')) {
    return recent || young
      ? { state: 'active', reason: 'controller has recent execution activity', evidence: ['runtime-state-or-cpu'] }
      : { state: 'residual', reason: 'idle controller/helper without an active target command', evidence: ['helper-signature', 'low-recent-cpu'] };
  }
  if (lanes.some((lane) => MOBILE_HEAVY_LANES.has(lane))) {
    return recent || young
      ? { state: 'active', reason: 'heavy process has recent execution activity', evidence: ['runtime-state-or-cpu'] }
      : { state: 'unknown', reason: 'heavy process lacks a recognized active or residual lifecycle', evidence: ['insufficient-lifecycle-evidence'] };
  }
  return { state: 'none', reason: 'not a mobile-heavy process', evidence: [] };
}

function classifyNormalizedProcess(entry, rootPid, options = {}) {
  const { pid, ppid, pgid, name, rawText } = entry;
  const text = rawText.toLowerCase();
  const avdName = extractAvdName(rawText);
  // Managed admission runners carry the pending child command and target in
  // their own argv. They are orchestration, not additional heavy units; the
  // child process is classified separately once it has actually spawned.
  const isManagedAndroidRunner = /(?:^|[\\/"'\s])android-heavy-run\.mjs(?:\s|$)/i.test(text);
  const isManagedHeavyRunner = (
    /(?:^|[\\/"'\s])idle-resource-maintenance\.mjs(?:\s|$)/i.test(text)
      || (
        /(?:^|[\\/"'\s])devrules(?:-legacy)?(?:\.mjs)?(?:\s|$)/i.test(text)
          && /(?:^|\s)idle\s+heavy-run(?:\s|$)/i.test(text)
      )
  ) && /(?:^|\s)(?:artifact-run|heavy-run)(?:\s|$)/i.test(text);
  if (isManagedAndroidRunner || isManagedHeavyRunner) {
    return {
      pid,
      ppid,
      pgid,
      rootPid,
      name,
      lanes: [],
      activity: 'residual',
      activityReason: 'managed admission wrapper is not the heavy child',
      activityEvidence: ['managed-wrapper-signature'],
      metricsAvailable: entry.metricsAvailable,
      occupancyEvidence: false,
    };
  }

  const isGradle = executableMatches(name, ['gradle', 'gradlew'])
    || commandExecutableMatches(text, ['gradle', 'gradlew'])
    || /(?:gradlewrappermain|gradledaemon|gradle\.launcher|org\.gradle|[\\/]gradlew(?:\.bat)?(?=\s|$|["']))/.test(text);
  // The Xcode IDE itself is a resident application, not evidence that a
  // build is running. Only the build/test executables consume Xcode capacity.
  const isXcode = executableMatches(name, ['xcodebuild', 'xcbuild', 'xctest'])
    || commandExecutableMatches(text, ['xcodebuild', 'xcbuild', 'xctest']);
  const isSimulator = executableMatches(name, ['simulator', 'coresimulatorservice', 'simctl'])
    || /(?:simulator\.app[\\/]contents[\\/]macos[\\/]simulator|coresimulatorservice|(?:^|[\\/"'\s])simctl(?:\s|$))/.test(text);
  const isEmulator = executableMatches(name, ['emulator'])
    || /^qemu-system(?:-[a-z0-9_.-]+)?(?:\.exe)?$/i.test(name)
    || /(?:^|[\\/"'\s])qemu-system(?:-[a-z0-9_.-]+)?(?:\.exe)?(?:\s|$)/i.test(text)
    || /(?:^|[\\/])emulator(?:\.exe)?(?=\s|$|["'])/i.test(text);
  const isStudio = executableMatches(name, ['studio64', 'studio', 'android-studio'])
    || /(?:android[\\/ ]studio|studio64(?:\.exe)?)/i.test(text);
  const isKnownController = executableMatches(name, [
    'adb', 'appium', 'appium-server', 'devicectl', 'maestro', 'flutter',
    'react-native', 'react-native-cli', 'metro', 'expo',
  ]) || commandExecutableMatches(text, [
    'adb', 'appium', 'appium-server', 'devicectl', 'maestro', 'flutter',
    'react-native', 'react-native-cli', 'metro', 'expo',
  ]) || /(?:flutter_tools\.snapshot|@react-native-community[\\/]cli|react-native|appium(?:-server)?|devicectl|maestro(?:\.jar)?)/i.test(text);
  const controllerMarker = /(?:\badb\b|\bam\s+instrument\b|\buiautomator\b|\bappium(?:-server)?\b|\bdevicectl\b|\bmaestro(?:\.jar)?\b|(?:^|[\s"'])flutter(?:\.bat|\.exe)?\s+(?:drive|test|run)\b|flutter_tools\.snapshot|react-native|@react-native-community[\\/]cli|\bmetro\b)/i.test(text);
  const gradleDaemonOnly = isGradle
    && /(?:gradledaemon|gradle\.launcher|org\.gradle)/i.test(text)
    && !/(?:gradlew|connected[^\s\\/]*androidtest|androidx?\.test|\bam\s+instrument\b|\bflutter\s+(?:drive|test)|react-native[^\n]*\btest\b)/i.test(text);
  const isInstrumentation = !gradleDaemonOnly && (
    executableMatches(name, ['uiautomator', 'instrumentation', 'am'])
      || /(?:\bam\s+instrument\b|androidx?\.test|connected[^\s\\/]*androidtest|\b(?:instrumentation|uiautomator|espresso)\b|(?:appium|maestro)\s+(?:test|run)|\bflutter\s+(?:drive|test)|flutter_tools\.snapshot\s+(?:drive|test|run)|react-native[^\n]*\btest\b)/i.test(text)
  );
  const isAndroid = isStudio
    || executableMatches(name, ['adb', 'sdkmanager', 'aapt2', 'd8', 'r8'])
    || /(?:com\.android|androidx|android\.studio|connected[^\s\\/]*androidtest|(?:^|[\\/"'\s])(?:adb|sdkmanager|aapt2|d8|r8)(?:\.exe)?(?:\s|$))/i.test(text);
  const target = isXcode ? xcodeTargetMetadata(rawText) : null;
  const serial = extractSerial(rawText) || ((isKnownController || isAndroid)
    ? firstCapture(rawText, [/(?:^|[\s"'])-s\s+([A-Za-z0-9_.:-]+)/i])
    : '');
  // AVD/serial arguments on an emulator, Gradle, or instrumentation process
  // are expected targeting evidence, not an unknown controller by
  // themselves. Only an otherwise unclassified process becomes unresolved.
  const recognizedMobileProcess = isKnownController || isInstrumentation || isGradle
    || isEmulator || isAndroid || isStudio;
  // CoreDevice and other Apple developer services may carry a generic
  // `--device <UDID>` argument while their executable is not a controller.
  // A generic device target alone is therefore not occupancy evidence. An
  // unresolved process needs a controller marker or an explicit serial/AVD
  // target, while recognized devicectl/adb/etc. processes remain classified
  // by their executable/tool marker above.
  const unknownController = !recognizedMobileProcess
    && (hasExplicitControllerTarget(rawText) || controllerMarker);

  const lanes = [];
  if (isGradle) lanes.push('gradle');
  if (isXcode) lanes.push('xcode');
  if (isSimulator) lanes.push('simulator');
  if (isEmulator) lanes.push('emulator');
  if (isAndroid) lanes.push('android');
  if (isKnownController || isStudio || unknownController) lanes.push('controller');
  if (isInstrumentation) lanes.push('instrumentation');

  if (
    executableMatches(name, ['cargo', 'rustc', 'rustdoc'])
      || commandExecutableMatches(text, ['cargo', 'rustc', 'rustdoc'])
  ) lanes.push('rust');
  if (
    executableMatches(name, ['swift', 'swiftc', 'swift-build', 'swift-driver', 'swift-frontend'])
      || commandExecutableMatches(text, ['swift', 'swiftc', 'swift-build', 'swift-driver', 'swift-frontend'])
  ) lanes.push('swift');
  if (
    executableMatches(name, ['npm', 'pnpm', 'yarn', 'bun', 'vite', 'next', 'webpack', 'rollup', 'esbuild', 'tsc', 'swc', 'metro', 'react-native', 'expo'])
      || /(?:node_modules[\\/]\.bin[\\/](?:vite|next|webpack|rollup|esbuild|tsc|swc|metro|react-native|expo)(?:\.cmd)?(?:\s|$)|(?:^|[\s])(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:build|dev|start|preview|watch)|(?:^|[\s])(?:vite|next|webpack|rollup|esbuild|tsc|swc|metro|react-native|expo)(?:\s|$))/.test(text)
  ) lanes.push('web');
  if (
    executableMatches(name, ['jest', 'vitest', 'pytest', 'mocha', 'playwright', 'cypress'])
      || /(?:node_modules[\\/]\.bin[\\/](?:jest|vitest|mocha|playwright|cypress)|(?:^|[\s])(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test(?:\s|$)|(?:^|[\s])(?:pytest|jest|vitest|mocha|playwright|cypress)(?:\s|$))/.test(text)
  ) lanes.push('tests');

  const activity = classifyProcessActivity(entry, lanes, { ...options, gradleDaemonOnly });
  const unknown = unknownController;
  const controllerKind = unknown
    ? 'unknown'
    : isStudio
      ? 'android-studio'
      : isKnownController
      ? (executableMatches(name, ['devicectl']) || commandExecutableMatches(text, ['devicectl']) ? 'devicectl'
        : executableMatches(name, ['adb']) || /(?:^|[\\/])adb(?:\.exe)?(?:\s|$)/i.test(text) ? 'adb'
        : /appium/i.test(text) ? 'appium'
          : /maestro/i.test(text) ? 'maestro'
            : /flutter/i.test(text) ? 'flutter'
              : /react-native|metro|expo/i.test(text) ? 'react-native' : 'controller')
      : '';
  const uniqueLanes = [...new Set(lanes)];
  const occupancyEvidence = uniqueLanes.some((lane) => MOBILE_HEAVY_LANES.has(lane))
    && activity.state !== 'residual';
  return {
    pid,
    ppid,
    pgid,
    rootPid,
    name,
    lanes: uniqueLanes,
    activity: activity.state,
    activityReason: activity.reason,
    activityEvidence: activity.evidence,
    ...(entry.cpuPercent !== null ? { cpuPercent: Number(entry.cpuPercent.toFixed(2)) } : {}),
    ...(entry.rssBytes !== null ? { rssBytes: Math.round(entry.rssBytes) } : {}),
    ...(entry.startTime ? { startTime: entry.startTime } : {}),
    ...(entry.elapsedSeconds !== null ? { elapsedSeconds: Number(entry.elapsedSeconds.toFixed(2)) } : {}),
    ...(entry.cpuTimeSeconds !== null ? { cpuTimeSeconds: Number(entry.cpuTimeSeconds.toFixed(2)) } : {}),
    ...(entry.threadCount !== null ? { threadCount: Math.round(entry.threadCount) } : {}),
    metricsAvailable: entry.metricsAvailable,
    ...(avdName ? { avdName } : {}),
    ...(serial ? { serial } : {}),
    ...(target ? { target } : {}),
    ...(controllerKind ? { controllerKind } : {}),
    ...(unknown ? { unknownController: true } : {}),
    occupancyEvidence,
  };
}

export function classifyBuildProcesses(processes, currentPid = process.pid, options = {}) {
  const lanes = Object.fromEntries(LANES.map((lane) => [lane, []]));
  const normalized = (Array.isArray(processes) ? processes : [])
    .map(normalizedProcess)
    .filter((entry) => entry.pid > 0 && entry.pid !== currentPid);
  const byPid = new Map(normalized.map((entry) => [entry.pid, entry]));
  const summaries = normalized.map((entry) => classifyNormalizedProcess(
    entry,
    processRootPid(entry.pid, byPid),
    options,
  ));
  for (const summary of summaries) {
    for (const lane of summary.lanes) lanes[lane].push(summary);
  }
  return {
    ...Object.fromEntries(LANES.map((lane) => [lane, {
    active: lanes[lane].length > 0,
    count: lanes[lane].length,
    processes: lanes[lane],
    }])),
    // Keep one deduplicated process list so downstream occupancy code never
    // has to reconstruct it from overlapping lane arrays. Entries contain
    // only bounded identity/target metadata, never command lines or argv.
    processes: summaries,
  };
}
