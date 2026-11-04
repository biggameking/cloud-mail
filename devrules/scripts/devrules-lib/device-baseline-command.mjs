import { collectDeviceBaseline, deviceBaselineFreshness, sharedDeviceBaseline, validateDeviceBaseline } from './device-baseline.mjs';
import { deviceBaselinePaths, privatePathPermissions, readPrivateJson, writePrivateJson } from './device-baseline-storage.mjs';
import { withFileLock } from './safe-files.mjs';

function contextOptions(options, context, paths, previous = null) {
  return {
    ...options,
    previous,
    deviceId: paths.deviceId,
    platform: options.platform || process.platform,
    templateManifest: context.templateManifest,
    version: context.version,
  };
}

async function inspect(options, context, paths) {
  const previous = await readPrivateJson(paths.baselinePath);
  const trustedPrevious = previous && validateDeviceBaseline(previous, paths.deviceId).length === 0 ? previous : null;
  const baseline = await collectDeviceBaseline(contextOptions(options, context, paths, trustedPrevious));
  return { schemaVersion: 1, command: 'inspect', status: validateDeviceBaseline(baseline, paths.deviceId).length ? 'fail' : 'pass', apply: false, paths, baseline: sharedDeviceBaseline(baseline), issues: validateDeviceBaseline(baseline, paths.deviceId) };
}

async function status(options, context, paths) {
  const stored = await readPrivateJson(paths.baselinePath);
  if (!stored) return { schemaVersion: 1, command: 'status', status: 'missing', apply: false, paths, stored: null, freshness: { state: 'unknown', ageDays: null }, issues: ['device baseline is missing'] };
  const issues = validateDeviceBaseline(stored, paths.deviceId);
  const freshness = deviceBaselineFreshness(stored, {
    maxAgeDays: options.maxAgeDays || options['max-age-days'],
    now: options.now,
  });
  if (options.quick === true) {
    return {
      schemaVersion: 1,
      command: 'status',
      status: issues.length ? 'fail' : freshness.state,
      apply: false,
      paths,
      stored: sharedDeviceBaseline(stored),
      current: null,
      freshness,
      drifted: null,
      verificationScope: 'stored-evidence',
      issues,
    };
  }
  const current = await collectDeviceBaseline(contextOptions(options, context, paths, issues.length ? null : stored));
  const drifted = stored.fingerprint !== current.fingerprint;
  return { schemaVersion: 1, command: 'status', status: issues.length ? 'fail' : drifted ? 'drifted' : freshness.state, apply: false, paths, stored: sharedDeviceBaseline(stored), current: sharedDeviceBaseline(current), freshness, drifted, issues };
}

async function refresh(options, context, paths) {
  const previous = await readPrivateJson(paths.baselinePath);
  const previousIssues = previous ? validateDeviceBaseline(previous, paths.deviceId) : [];
  if (previousIssues.length) {
    return { schemaVersion: 1, command: 'refresh', status: 'fail', apply: false, paths, baseline: null, issues: previousIssues, actions: [] };
  }
  const baseline = await collectDeviceBaseline(contextOptions(options, context, paths, previous));
  const issues = validateDeviceBaseline(baseline, paths.deviceId);
  if (issues.length) return { schemaVersion: 1, command: 'refresh', status: 'fail', apply: false, paths, baseline: null, issues, actions: [] };
  const changed = JSON.stringify(previous) !== JSON.stringify(baseline);
  const actions = [{ action: changed ? (options.apply ? 'write' : 'plan-write') : 'skip', path: paths.baselinePath, reason: changed ? 'refresh device-local baseline' : 'already current' }];
  if (options.apply && changed) await withFileLock(paths.lockPath, () => writePrivateJson(paths.baselinePath, baseline));
  return { schemaVersion: 1, command: 'refresh', status: options.apply ? 'applied' : 'dry-run', apply: options.apply === true, paths, baseline: sharedDeviceBaseline(baseline), issues: [], actions };
}

async function audit(options, _context, paths) {
  const stored = await readPrivateJson(paths.baselinePath);
  const issues = validateDeviceBaseline(stored, paths.deviceId);
  const permissions = await privatePathPermissions(paths);
  if (permissions.supported && permissions.root !== null && permissions.root !== 0o700) issues.push('device baseline directory must have mode 700');
  if (permissions.supported && permissions.baseline !== null && permissions.baseline !== 0o600) issues.push('device baseline file must have mode 600');
  const freshness = deviceBaselineFreshness(stored, {
    maxAgeDays: options.maxAgeDays || options['max-age-days'],
    now: options.now,
  });
  if (freshness.state === 'stale') issues.push(`device baseline is stale (${freshness.ageDays.toFixed(1)} days)`);
  return { schemaVersion: 1, command: 'audit', status: issues.length ? 'fail' : 'pass', apply: false, paths, freshness, permissions, issues, shared: sharedDeviceBaseline(stored) };
}

export async function runDeviceBaselineCommand(action, options = {}, context = {}) {
  const paths = deviceBaselinePaths(options);
  if (action === 'inspect') return inspect(options, context, paths);
  if (action === 'status') return status(options, context, paths);
  if (action === 'refresh') return refresh(options, context, paths);
  if (action === 'audit') return audit(options, context, paths);
  throw new Error(`unknown device baseline action: ${action}`);
}

export function renderDeviceBaselineResult(result) {
  const lines = [`Device baseline ${result.command}: ${result.status}`, `Device: ${result.paths.deviceId}`];
  const baseline = result.baseline || result.stored || result.current;
  if (baseline?.platform) lines.push(`Platform: ${baseline.platform.productName} ${baseline.platform.productVersion} (${baseline.platform.arch})`);
  if (baseline?.hardware) {
    const model = [baseline.hardware.manufacturer, baseline.hardware.modelName, baseline.hardware.modelIdentifier].filter(Boolean).join(' ');
    const memory = baseline.hardware.memoryBytes ? `, ${Math.round(baseline.hardware.memoryBytes / (1024 ** 3))} GB` : '';
    if (model || baseline.hardware.chip) lines.push(`Hardware: ${model || 'unknown'}${baseline.hardware.chip ? `, ${baseline.hardware.chip}` : ''}${memory}`);
  }
  if (baseline?.devrules?.version) lines.push(`devrules: ${baseline.devrules.version} revision ${baseline.devrules.revision}`);
  for (const client of baseline?.network?.clients || []) lines.push(`Network client: ${client.name}${client.version ? ` ${client.version}` : ''}`);
  for (const issue of result.issues || []) lines.push(`- ${issue}`);
  for (const action of result.actions || []) lines.push(`- ${action.action}: ${action.path} (${action.reason})`);
  return lines.join('\n');
}
