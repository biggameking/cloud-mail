import { deviceBaselinePaths, privatePathPermissions, readPrivateJson, writePrivateJson } from './device-baseline-storage.mjs';
import { withFileLock } from './safe-files.mjs';
import {
  confirmSpeechCorrection,
  emptySpeechPreferences,
  resolveSpeechText,
  retireSpeechCorrection,
  validateSpeechPreferences,
} from './speech-preferences.mjs';

async function load(paths) {
  return await readPrivateJson(paths.speechPreferencesPath) || emptySpeechPreferences(paths.deviceId);
}

async function persistMutation(paths, state, apply, reason) {
  const actions = [{ action: apply ? 'write' : 'plan-write', path: paths.speechPreferencesPath, reason }];
  if (apply) await withFileLock(paths.lockPath, () => writePrivateJson(paths.speechPreferencesPath, state));
  return actions;
}

export async function runSpeechPreferencesCommand(action, options = {}) {
  const paths = deviceBaselinePaths(options);
  const state = await load(paths);
  const issues = validateSpeechPreferences(state, paths.deviceId);
  if (issues.length) return { schemaVersion: 1, command: action, status: 'fail', apply: false, paths, issues };
  if (action === 'list') return { schemaVersion: 1, command: action, status: 'pass', apply: false, paths, entries: state.entries, issues: [] };
  if (action === 'resolve') {
    if (options.text === undefined) throw new Error('preferences speech resolve requires --text <text>');
    return { schemaVersion: 1, command: action, apply: false, paths, ...resolveSpeechText(state, options.text, { context: options.context, deviceId: paths.deviceId }) };
  }
  if (action === 'confirm') {
    const mutation = confirmSpeechCorrection(state, { heard: options.heard, canonical: options.canonical, context: options.context, now: options.now });
    const actions = await persistMutation(paths, mutation.state, options.apply === true, 'confirm user-approved speech correction');
    return { schemaVersion: 1, command: action, status: options.apply ? 'applied' : 'dry-run', apply: options.apply === true, paths, entry: mutation.entry, actions, issues: [] };
  }
  if (action === 'retire') {
    if (!options.id) throw new Error('preferences speech retire requires --id <entry-id>');
    const mutation = retireSpeechCorrection(state, String(options.id), options.now);
    const actions = await persistMutation(paths, mutation.state, options.apply === true, 'retire speech correction without deleting history');
    return { schemaVersion: 1, command: action, status: options.apply ? 'applied' : 'dry-run', apply: options.apply === true, paths, entry: mutation.entry, actions, issues: [] };
  }
  if (action === 'audit') {
    const permissions = await privatePathPermissions(paths);
    const auditIssues = [...issues];
    if (permissions.supported && permissions.root !== null && permissions.root !== 0o700) auditIssues.push('device state directory must have mode 700');
    if (permissions.supported && permissions.speechPreferences !== null && permissions.speechPreferences !== 0o600) auditIssues.push('speech preferences file must have mode 600');
    return { schemaVersion: 1, command: action, status: auditIssues.length ? 'fail' : 'pass', apply: false, paths, permissions, entryCount: state.entries.length, issues: auditIssues };
  }
  throw new Error(`unknown speech preferences action: ${action}`);
}

export function renderSpeechPreferencesResult(result) {
  const lines = [`Speech preferences ${result.command}: ${result.status}`, `Device: ${result.paths.deviceId}`];
  if (result.interpretedText !== undefined) lines.push(`Interpreted: ${result.interpretedText}`);
  for (const entry of result.entries || (result.entry ? [result.entry] : [])) lines.push(`- ${entry.id}: ${entry.heard} -> ${entry.canonical}${entry.context ? ` [${entry.context}]` : ''} (${entry.status})`);
  for (const ambiguity of result.ambiguities || []) lines.push(`- ambiguous ${ambiguity.heard}: ${ambiguity.candidates.join(', ')}`);
  for (const issue of result.issues || []) lines.push(`- ${issue}`);
  for (const action of result.actions || []) lines.push(`- ${action.action}: ${action.path} (${action.reason})`);
  return lines.join('\n');
}
