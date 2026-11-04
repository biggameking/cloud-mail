#!/usr/bin/env node
import path from 'node:path';
import process from 'node:process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { planAppleVerification } from './devrules-lib/apple-verification-stage.mjs';

import { canonicalProjectId } from './devrules-lib/project-build-cache.mjs';

const DEFAULT_REQUIRED_BYTES = 10 * 1024 ** 3;
const DEFAULT_RESERVE_BYTES = 5 * 1024 ** 3;
const CACHE_IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;

function parseArgs(argv) {
  const options = { tests: [], tier: 'focused', destination: 'simulator', retryReason: '', json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--project') options.project = argv[++index];
    else if (token === '--workspace') options.workspace = argv[++index];
    else if (token === '--scheme') options.scheme = argv[++index];
    else if (token === '--udid') options.udid = argv[++index];
    else if (token === '--derived-data') options.derivedData = argv[++index];
    else if (token === '--destination') options.destination = argv[++index];
    else if (token === '--verification-context') {
      const value = argv[++index];
      if (!value || value.startsWith('--')) throw new Error('--verification-context requires a file');
      options.verificationContextPath = path.resolve(value);
    }
    else if (token === '--tier') options.tier = argv[++index];
    else if (token === '--only-testing') options.tests.push(argv[++index]);
    else if (token === '--project-id') options.projectId = argv[++index];
    else if (token === '--task-id') options.taskId = argv[++index];
    else if (token === '--attempt-key') options.attemptKey = argv[++index];
    else if (token === '--retry-reason') {
      const value = argv[++index];
      if (!value || value.startsWith('--')) throw new Error('--retry-reason requires a one-line diagnosis');
      options.retryReason = value;
    }
    else if (token === '--artifact-id') options.artifactId = argv[++index];
    else if (token === '--artifact-root') options.artifactRoot = argv[++index];
    else if (token === '--required-bytes') options.requiredBytes = Number(argv[++index]);
    else if (token === '--reserve-bytes') options.reserveBytes = Number(argv[++index]);
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}

function validate(options) {
  if (Boolean(options.project) === Boolean(options.workspace)) throw new Error('Provide exactly one of --project or --workspace');
  for (const key of options.destination === 'generic-simulator' ? ['scheme'] : ['scheme', 'udid']) {
    if (!options[key]) throw new Error(`--${key === 'derivedData' ? 'derived-data' : key} is required`);
  }
  if (!['low', 'focused', 'broad'].includes(options.tier)) throw new Error('--tier must be low, focused, or broad');
  if (!['simulator', 'physical', 'generic-simulator'].includes(options.destination)) {
    throw new Error('--destination must be simulator, physical or generic-simulator');
  }
  if (options.destination === 'generic-simulator' && (options.udid || options.tests.length || options.tier === 'low')) {
    throw new Error('generic-simulator is compile-only: use focused/broad without --udid or --only-testing');
  }
  if (options.tier === 'focused' && options.tests.length === 0 && options.destination !== 'generic-simulator') throw new Error('focused tier requires at least one --only-testing target');
  if (options.destination !== 'generic-simulator' && !/^[A-F0-9-]{8,}$/i.test(options.udid)) {
    throw new Error('--udid must be an explicit destination device identifier');
  }
  const identityKeys = ['projectId', 'taskId'];
  const identityCount = identityKeys.filter((key) => options[key]).length;
  if (identityCount > 0 && identityCount !== identityKeys.length) {
    throw new Error('--project-id and --task-id must be provided together');
  }
  if (options.tier !== 'low' && (!options.projectId || !options.taskId || !options.attemptKey)) {
    throw new Error('focused and broad tiers require --project-id, --task-id, and --attempt-key');
  }
  for (const key of ['requiredBytes', 'reserveBytes']) {
    if (options[key] !== undefined && (!Number.isFinite(options[key]) || options[key] <= 0)) {
      throw new Error(`--${key === 'requiredBytes' ? 'required-bytes' : 'reserve-bytes'} must be greater than zero`);
    }
  }
  if (options.retryReason && (
    options.retryReason.trim().length === 0
    || options.retryReason.length > 500
    || /[\r\n]/.test(options.retryReason)
  )) {
    throw new Error('--retry-reason must be a non-empty one-line diagnosis of at most 500 characters');
  }
  if (options.verificationContextPath) {
    options.verification = planAppleVerification(JSON.parse(readFileSync(options.verificationContextPath, 'utf8')));
    const expected = { 'compile-only': 'generic-simulator', simulator: 'simulator', 'physical-development': 'physical' }[options.verification.environment];
    if (expected !== options.destination) {
      throw new Error(`verification selects ${options.verification.environment}; this Xcode destination cannot satisfy it`);
    }
  }
}

function normalizedPaths(options) {
  const containerPath = path.resolve(options.project || options.workspace);
  const projectRoot = path.dirname(containerPath);
  const cacheRoot = path.resolve(projectRoot, '.build', 'devrules', 'xcode-derived-data');
  const artifactId = String(options.artifactId || 'xcode-derived-data').trim();
  if (!CACHE_IDENTIFIER_PATTERN.test(artifactId)) {
    throw new Error(`--artifact-id must match ${CACHE_IDENTIFIER_PATTERN}; received ${artifactId}`);
  }
  const normalizedArtifactId = artifactId.toLowerCase();
  const expectedDerivedData = normalizedArtifactId === 'xcode-derived-data'
    ? cacheRoot
    : path.join(cacheRoot, normalizedArtifactId);
  const derivedData = path.resolve(options.derivedData || expectedDerivedData);
  const relative = path.relative(cacheRoot, derivedData);
  const relativeSegments = relative ? relative.split(path.sep) : [];
  const isControlledPath = (
    (relativeSegments.length === 0 || relativeSegments.length === 1)
    && relativeSegments.every((segment) => CACHE_IDENTIFIER_PATTERN.test(segment))
    && relativeSegments.every((segment) => segment.toLowerCase() === normalizedArtifactId)
  );
  if (!isControlledPath || derivedData !== expectedDerivedData) {
    throw new Error(
      `--derived-data is nonstandard; use the stable project cache ${expectedDerivedData}`,
    );
  }
  if (options.artifactRoot && path.resolve(options.artifactRoot) !== projectRoot) {
    throw new Error(`--artifact-root must be the project root ${projectRoot}`);
  }
  return { containerPath, projectRoot, derivedData, artifactId: normalizedArtifactId };
}

function shellQuote(value) {
  const text = String(value);
  return /^[A-Za-z0-9_./:=-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;
}

function command(args) {
  return args.map(shellQuote).join(' ');
}

function evidenceSegment(value, fallback) {
  const raw = String(value || '').trim();
  const readable = raw.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 48) || fallback;
  const digest = createHash('sha256').update(raw).digest('hex').slice(0, 12);
  return `${readable}-${digest}`;
}

function buildPlan(options) {
  const compileOnly = options.destination === 'generic-simulator';
  const paths = normalizedPaths(options);
  const projectId = canonicalProjectId(options.projectId || path.basename(paths.projectRoot));
  const requiredBytes = options.requiredBytes ?? DEFAULT_REQUIRED_BYTES;
  const reserveBytes = options.reserveBytes ?? DEFAULT_RESERVE_BYTES;
  const evidenceRoot = options.tier === 'low' ? null : path.join(
    paths.projectRoot,
    '.build', 'devrules', 'evidence', evidenceSegment(options.taskId, 'task'),
  );
  const resultBundles = evidenceRoot ? {
    build: path.join(evidenceRoot, `${evidenceSegment(`${options.attemptKey}:build`, 'build')}.xcresult`),
    test: options.destination === 'generic-simulator'
      ? null
      : path.join(evidenceRoot, `${evidenceSegment(`${options.attemptKey}:test`, 'test')}.xcresult`),
    uiTest: options.destination === 'generic-simulator'
      ? null
      : path.join(evidenceRoot, `${evidenceSegment(`${options.attemptKey}:ui-test`, 'ui-test')}.xcresult`),
  } : null;
  const container = options.project ? ['-project', paths.containerPath] : ['-workspace', paths.containerPath];
  const xcodebuild = [
    'xcodebuild',
    ...container,
    '-scheme', options.scheme,
    '-destination', options.destination === 'physical'
      ? `platform=iOS,id=${options.udid}`
      : compileOnly ? 'generic/platform=iOS Simulator' : `platform=iOS Simulator,id=${options.udid}`,
    '-derivedDataPath', paths.derivedData,
  ];
  const common = options.destination === 'physical'
    ? ['caffeinate', '-i', '--', ...xcodebuild]
    : xcodebuild;
  const testArgs = options.tests.flatMap((test) => [`-only-testing:${test}`]);
  const retryScope = options.verification?.criterionRef || options.taskId;
  const artifactRun = (child) => [
    'devrules', 'idle', 'artifact-run',
    '--project-id', projectId,
    '--task-id', options.taskId,
    '--artifact-id', paths.artifactId,
    '--project-root', paths.projectRoot,
    '--artifact-root', paths.projectRoot,
    '--artifact-path', paths.derivedData,
    '--artifact-kind', 'xcode-derived-data',
    '--artifact-lifecycle', 'reusable-cache',
    '--required-bytes', String(requiredBytes),
    '--reserve-bytes', String(reserveBytes),
    '--run-cwd', paths.projectRoot,
    '--apply', '--', ...child,
  ];
  const heavyRun = (kind, suffix, child) => command([
    'devrules', 'idle', 'heavy-run', '--lane', 'ios-heavy',
    '--project-id', projectId, '--project-root', paths.projectRoot,
    '--task-id', options.taskId, '--attempt-key', `${options.attemptKey}:${suffix}`,
    '--retry-scope', retryScope,
    ...(options.retryReason ? ['--retry-reason', options.retryReason] : []),
    '--workload-kind', kind, '--run-cwd', paths.projectRoot, '--', ...artifactRun(child),
  ]);
  const executionLane = options.tier === 'low' ? null : {
    mode: 'process-bound-heavy-run',
    build: heavyRun('xcode-build', 'build', [
      ...common,
      compileOnly ? 'build' : 'build-for-testing',
      '-resultBundlePath', resultBundles.build,
    ]),
    test: compileOnly ? null : heavyRun('xcode-test', 'test', [
      ...common, 'test-without-building', ...testArgs,
      '-resultBundlePath', resultBundles.test,
    ]),
    uiTest: compileOnly ? null : heavyRun('xcode-ui-test', 'ui-test', [
      ...common, 'test-without-building', ...testArgs,
      '-resultBundlePath', resultBundles.uiTest,
    ]),
  };
  const lifecycle = options.tier !== 'low' ? {
    mode: 'process-bound-artifact-run',
    preflight: command([
      'devrules', 'idle', 'artifact-preflight',
      '--artifact-root', paths.projectRoot,
      '--required-bytes', String(requiredBytes),
      '--reserve-bytes', String(reserveBytes),
    ]),
    prepare: command(['mkdir', '-p', paths.derivedData, evidenceRoot]),
    owner: 'nested-inside-heavy-run-after-admission',
  } : null;
  const installArgs = [
    'node', path.join(paths.projectRoot, 'devrules', 'scripts', 'ios-app-install.mjs'),
    '--repo', paths.projectRoot,
    '--destination', options.destination,
    '--udid', options.udid,
    '--app', '<built-app>.app',
  ];
  const physicalProfileScript = path.join(paths.projectRoot, 'devrules', 'scripts', 'ios-physical-device-profile.mjs');
  return {
    tier: options.tier,
    ...(options.verification ? { verification: options.verification } : {}),
    destination: options.destination,
    destinationUdid: options.udid,
    projectId,
    projectRoot: paths.projectRoot,
    derivedDataPath: paths.derivedData,
    cacheArtifactId: paths.artifactId,
    resultBundles,
    preflight: compileOnly ? [] : options.destination === 'physical'
      ? [
        command([
          'node', physicalProfileScript,
          '--repo', paths.projectRoot,
          '--udid', options.udid,
          '--require-exact-destination',
          ...(options.verificationContextPath ? ['--verification-context', options.verificationContextPath] : []),
          '--json',
        ]),
        command([
          'xcrun', 'devicectl', 'device', 'info', 'details',
          '--device', options.udid,
          '--json-output', `${paths.derivedData}-device-preflight.json`,
        ]),
        'Complete the one-time Trust This Computer, Developer Mode, reboot, and first-unlock gates before unattended execution.',
      ]
      : [
        command(['xcrun', 'simctl', 'list', 'devices', options.udid]),
        `Confirm ${options.udid} is Booted; boot only this device if needed, then run ${command(['xcrun', 'simctl', 'bootstatus', options.udid, '-b'])}`,
      ],
    build: options.tier === 'low' ? [] : [executionLane.build],
    test: options.tier === 'low' || compileOnly ? [] : [executionLane.test],
    executionLane,
    artifactLifecycle: lifecycle,
    installationPolicy: compileOnly ? null : {
      mode: 'single-canonical-app-replace',
      profile: path.join(
        paths.projectRoot,
        'devrules',
        'memory',
        options.destination === 'physical'
          ? 'ios-physical-device-profile.json'
          : 'ios-simulator-device-profile.json',
      ),
      dryRun: command([...installArgs, '--dry-run']),
      apply: command([...installArgs, '--apply']),
      notes: [
        'Run after the build produces the .app; it replaces the canonical Bundle ID in place and removes only profile-registered legacy aliases.',
        'Never use a versioned Bundle ID to preserve an older development build. UI-test runners, widgets, and extensions remain separate allowed secondary bundles.',
        'Before install or relaunch after a crash or version-mismatch signal, read the exact DEVELOPER_DIR, xcodebuild version, SDK/runtime, app bundle identity, and destination runtime; stop on mismatch and rebuild the canonical app before retrying.',
        'Dismissing a crash or warning dialog is not compatibility evidence. Do not repeat relaunch or modal-dismissal cycles until a fresh readback proves the producer/runtime state changed.',
        ...(options.destination === 'physical'
          ? ['The project physical-device profile is the source of truth: the preferred runtime identifier wins when connected; if unavailable, the resolver records and uses the configured connected-physical-iPhone fallback before any lock-state, inventory, install, or launch command. Use --allow-nonpreferred-device only with an explicit user request.']
          : []),
      ],
    },
    notes: [
      ...(executionLane ? [
        'Generated commands admit heavy-run first, then run artifact-run around xcodebuild; the live artifact-run PID owns the reusable-cache lease and its finalizer releases it on every child outcome.',
        'Each keyed build, test, and UI-test attempt writes a distinct .xcresult below .build/devrules/evidence/<task>; use a fresh attempt key for each retry.',
        'Do not run artifact-claim, artifact-heartbeat, or artifact-release as separate calls for generated Xcode work; those commands cannot keep one owner alive across independent tool calls.',
        'When a verification context supplies criterionRef, generated heavy-run commands scope their bounded retry budget to that criterion; without it, the task ID remains the retry scope.',
        'The Agent task remains free for independent work; never create a second unmanaged xcodebuild to bypass a waiting heavy-run.',
        'Build and test occupancy use the existing device policy and live measurements, not fixed process counts. A phone does not remove Mac compiler or test-controller cost.',
      ] : []),
      'Reuse the same DerivedData path for retries and additional focused suites.',
      ...(compileOnly ? ['Compile only: do not boot, discover, install to or launch a device; compilation is not runtime acceptance.'] : options.destination === 'simulator'
        ? ['Run UI tests only with Simulator foreground ownership.']
        : [
          'Keep the iPhone unlocked for the XCTest session; do not use iPhone Mirroring as the XCTest control plane.',
          'The process-bounded caffeinate -i wrapper keeps the Mac awake only while xcodebuild is alive; it does not bypass Mac or iPhone security locks.',
          'At finalization, stop every task-owned device client and take one fresh devicectl or xcdevice inventory; Finder sidebar row count is not device-count or mount evidence.',
          'Do not automate Finder eject, Finder or AMP restart, device unpairing, or system/developer-volume unmounting in the Xcode finalizer; use the request-scoped recovery in ios-physical-device-testing.md.',
          'Audit the completed repository receipt with devrules apple physical-device audit before TestFlight, full-audit, or Apple Launch consumption.',
        ]),
      ...(lifecycle ? ['The nested artifact-run finalizer releases the writer lease; heavy-run then releases lane capacity.'] : ['Register material DerivedData with the task-artifact lifecycle before execution.']),
    ],
  };
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log('Usage: node xcode-verification-plan.mjs (--project <path>|--workspace <path>) --scheme <name> --destination simulator|physical|generic-simulator [--udid <UDID>] --tier low|focused|broad [--verification-context <json>] [--only-testing <target> ...] [--project-id <id> --task-id <id> --attempt-key <key>] [--retry-reason <one-line-diagnosis>] [--artifact-id <stable-cache-id> --derived-data <project>/.build/devrules/xcode-derived-data[/<stable-cache-id>]] [--required-bytes <n> --reserve-bytes <n>] [--json]');
} else {
  validate(options);
  const plan = buildPlan(options);
  if (options.json) console.log(JSON.stringify(plan, null, 2));
  else {
    console.log(`Xcode verification tier: ${plan.tier}`);
    for (const item of plan.preflight) console.log(`Preflight: ${item}`);
    if (plan.artifactLifecycle) {
      console.log(`Artifact preflight: ${plan.artifactLifecycle.preflight}`);
      console.log(`Artifact prepare: ${plan.artifactLifecycle.prepare}`);
      console.log(`Artifact lease mode: ${plan.artifactLifecycle.mode} (${plan.artifactLifecycle.owner})`);
    }
    if (plan.installationPolicy) {
      console.log(`App install preflight: ${plan.installationPolicy.dryRun}`);
      console.log(`App install (replace): ${plan.installationPolicy.apply}`);
    }
    if (plan.executionLane) {
      console.log(`Execution lane: ${plan.executionLane.mode}`);
      if (plan.executionLane.uiTest) console.log(`UI test with build reuse: ${plan.executionLane.uiTest}`);
    }
    if (plan.resultBundles) {
      for (const [kind, bundlePath] of Object.entries(plan.resultBundles)) {
        if (bundlePath) console.log(`Result bundle (${kind}): ${bundlePath}`);
      }
    }
    for (const item of plan.build) console.log(`Build once: ${item}`);
    for (const item of plan.test) console.log(`Test with build reuse: ${item}`);
    for (const item of plan.notes) console.log(`Note: ${item}`);
  }
}
